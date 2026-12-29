"""Server-side trial accounts, daily counters and private workspace snapshots."""
from contextlib import closing, contextmanager
import hashlib
import hmac
import io
import json
import os
import re
import secrets
import sqlite3
import time
import unicodedata


SESSION_TTL = 7 * 86400
INVITE_TTL = 86400
MAX_WORKSPACE_BYTES = 160 * 1024 * 1024
MAX_LIMIT = 1_000_000
MAX_EDITOR_BYTES = 80 * 1024 * 1024
_ROUNDS = 600_000
_WINDOW = 300

def has_ai_quota(user, count=1):
    return ((user['ai_limit'] == -1 and (user['role'] == 'admin' or user.get('lan_ai')))
            or user['ai_used'] + count <= user['ai_limit'])


class TrialError(ValueError):
    def __init__(self, message, status=400):
        super().__init__(message)
        self.status = status


def _now():
    return int(time.time())


def _day(now):
    # UTC+08:00 day number, independent of the server's timezone.
    return (now + 8 * 3600) // 86400


def _name(value):
    if isinstance(value, str) and len(value) <= 128:
        value = unicodedata.normalize('NFKC', value.strip())
        if re.fullmatch(r'[A-Za-z0-9\u3400-\u4dbf\u4e00-\u9fff_.-]{3,32}', value):
            return value
    raise TrialError('账号须为 3–32 位中英文、数字、下划线、点或短横线')


def _password(value):
    if isinstance(value, str) and 8 <= len(value) <= 128 and value.strip():
        try:
            return value.encode('utf-8')
        except UnicodeError:
            pass
    raise TrialError('密码须为 8–128 位，不能全为空白')


def _derive(password, salt, rounds):
    return hashlib.pbkdf2_hmac('sha256', password, salt, rounds)


def _digest(value):
    return hashlib.sha256(value.encode('utf-8')).digest()


def _snapshot(data):
    if not isinstance(data, dict):
        raise TrialError('工作区须为 JSON 对象')
    # Encode large uploads one JSON fragment at a time, so a single emoji does
    # not turn the entire base64 payload into a four-byte-per-character string.
    output = io.BytesIO()
    try:
        for part in json.JSONEncoder(ensure_ascii=False, allow_nan=False,
                                     separators=(',', ':')).iterencode(data):
            output.write(part.encode('utf-8'))
            if output.tell() > MAX_WORKSPACE_BYTES:
                raise TrialError('工作区超过 160 MiB，请先精简素材', 413)
    except TrialError:
        raise
    except (ValueError, TypeError, RecursionError):
        raise TrialError('工作区内容无法保存') from None
    return output.getvalue()


_SCHEMA = """
CREATE TABLE IF NOT EXISTS material_batches (
    owner TEXT NOT NULL REFERENCES trial_users(id),
    local_id TEXT NOT NULL,
    upstream_id TEXT,
    created INTEGER NOT NULL,
    PRIMARY KEY (owner, local_id)
);
CREATE TABLE IF NOT EXISTS trial_users (
    id TEXT PRIMARY KEY,
    username TEXT NOT NULL UNIQUE COLLATE NOCASE,
    role TEXT NOT NULL CHECK (role IN ('admin', 'merchant')),
    enabled INTEGER NOT NULL DEFAULT 1,
    salt BLOB NOT NULL,
    rounds INTEGER NOT NULL,
    verifier BLOB NOT NULL,
    local_limit INTEGER NOT NULL DEFAULT 20,
    ai_limit INTEGER NOT NULL DEFAULT 0,
    created INTEGER NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS trial_one_admin ON trial_users(role) WHERE role='admin';
CREATE TABLE IF NOT EXISTS trial_sessions (
    digest BLOB PRIMARY KEY,
    uid TEXT NOT NULL REFERENCES trial_users(id),
    expires INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS trial_account_sessions ON trial_sessions(uid);
CREATE INDEX IF NOT EXISTS trial_expirations ON trial_sessions(expires);
CREATE TABLE IF NOT EXISTS trial_invites (
    digest BLOB PRIMARY KEY,
    expires INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS trial_attempts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    action TEXT NOT NULL,
    source BLOB NOT NULL,
    account BLOB,
    created INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS trial_recent ON trial_attempts(created);
CREATE INDEX IF NOT EXISTS trial_source ON trial_attempts(action,source);
CREATE INDEX IF NOT EXISTS trial_account ON trial_attempts(action,account);
CREATE TABLE IF NOT EXISTS trial_usage (
    uid TEXT NOT NULL REFERENCES trial_users(id),
    day INTEGER NOT NULL,
    local_used INTEGER NOT NULL,
    ai_used INTEGER NOT NULL,
    cost_fen INTEGER,
    PRIMARY KEY(uid,day)
);
CREATE TABLE IF NOT EXISTS trial_remix_requests (
    uid TEXT NOT NULL REFERENCES trial_users(id),
    request_id TEXT NOT NULL,
    created INTEGER NOT NULL,
    PRIMARY KEY(uid,request_id)
);
CREATE INDEX IF NOT EXISTS trial_remix_created ON trial_remix_requests(created);
CREATE TABLE IF NOT EXISTS trial_consents (
    uid TEXT NOT NULL REFERENCES trial_users(id),
    policy TEXT NOT NULL,
    accepted INTEGER NOT NULL,
    PRIMARY KEY(uid,policy)
);
CREATE TABLE IF NOT EXISTS merchant_history_store (
 uid TEXT NOT NULL, kind TEXT NOT NULL, item TEXT NOT NULL, branch TEXT NOT NULL,
 PRIMARY KEY(uid,kind,item),
 FOREIGN KEY(uid,kind,item) REFERENCES merchant_history(uid,kind,item) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS merchant_history (
 uid TEXT NOT NULL REFERENCES trial_users(id), kind TEXT NOT NULL, item TEXT NOT NULL,
 title TEXT NOT NULL, updated INTEGER NOT NULL, content BLOB NOT NULL, refs BLOB,
 PRIMARY KEY(uid,kind,item)
);
CREATE TABLE IF NOT EXISTS trial_editor_workspaces (
    uid TEXT PRIMARY KEY REFERENCES trial_users(id),
    version INTEGER NOT NULL,
    updated INTEGER NOT NULL,
    snapshot BLOB NOT NULL
);
CREATE TABLE IF NOT EXISTS trial_workspaces (
    uid TEXT PRIMARY KEY REFERENCES trial_users(id),
    version INTEGER NOT NULL,
    snapshot BLOB NOT NULL
);
"""

# This allowlist is shared by the session and admin endpoints. Neither query
# selects credentials, invite codes, workspace contents or job data.
_SUMMARY = """
SELECT u.id,u.username,u.role,u.enabled,u.local_limit,u.ai_limit,u.created,
       COALESCE(d.local_used,0) AS local_used, COALESCE(d.ai_used,0) AS ai_used,
       d.cost_fen
FROM trial_users u LEFT JOIN trial_usage d ON d.uid=u.id AND d.day=?
"""


class TrialStore:
    def __init__(self, db_path):
        self.path = db_path
        self.new_account_ai_limits = {}
        price = os.environ.get('TRIAL_AI_FEN_PER_CALL', '').strip()
        if price and not re.fullmatch(r'[0-9]{1,9}', price):
            raise TrialError('TRIAL_AI_FEN_PER_CALL 应为非负整数（分）')
        self.price = int(price) if price else None
        daily = os.environ.get('TRIAL_GLOBAL_AI_DAILY_LIMIT','').strip()
        if daily and not re.fullmatch(r'[0-9]{1,9}',daily):
            raise TrialError('TRIAL_GLOBAL_AI_DAILY_LIMIT 应为非负整数')
        self.global_ai_limit = int(daily) if daily else None
        with self._db() as db:
            db.execute('PRAGMA journal_mode=WAL')
            db.executescript(_SCHEMA)

    @contextmanager
    def _db(self, write=False):
        # Each request owns its connection. Lock before read-modify-write even
        # when another process handles a request for the same account.
        with closing(sqlite3.connect(self.path, timeout=30)) as db, db:
            db.row_factory = sqlite3.Row
            db.execute('PRAGMA foreign_keys=ON')
            if write:
                db.execute('BEGIN IMMEDIATE')
            yield db

    def _public(self, row):
        user = dict(row)
        if self.new_account_ai_limits.get('merchant') == -1:
            user['lan_ai']=True
        user['enabled'] = bool(user['enabled'])
        if not user['ai_used']:
            user['cost_fen'] = 0 if self.price is not None else None
        return user

    def _user(self, db, uid, now):
        row = db.execute(_SUMMARY + ' WHERE u.id=?', (_day(now), uid)).fetchone()
        return self._public(row) if row else None

    @staticmethod
    def _require(db, uid, admin=False):
        row = db.execute('SELECT role,enabled FROM trial_users WHERE id=?', (uid,)).fetchone()
        if not row or not row['enabled']:
            raise TrialError('账号已停用或不存在，请联系管理员', 403)
        if admin and row['role'] != 'admin':
            raise TrialError('仅管理员可执行此操作', 403)

    def has_admin(self):
        with self._db() as db:
            return bool(db.execute("SELECT 1 FROM trial_users WHERE role='admin'").fetchone())

    def get_user(self, uid):
        with self._db() as db:
            return self._user(db, uid, _now())

    def _insert(self, db, username, role, salt, verifier, now):
        uid = secrets.token_hex(16)
        try:
            db.execute('''INSERT INTO trial_users
                (id,username,role,salt,rounds,verifier,created,ai_limit) VALUES (?,?,?,?,?,?,?,?)''',
                       (uid, username, role, salt, _ROUNDS, verifier, now, self.new_account_ai_limits.get(role,0)))
        except sqlite3.IntegrityError:
            raise TrialError('管理员已初始化' if role == 'admin' else '该账号已被使用', 409) from None
        return uid

    def create_admin(self, username, password):
        """For interactive initialization or first use on loopback only."""
        name, salt = _name(username), secrets.token_bytes(16)
        verifier = _derive(_password(password), salt, _ROUNDS)
        with self._db(write=True) as db:
            now = _now()
            uid = self._insert(db, name, 'admin', salt, verifier, now)
            return self._user(db, uid, now)

    def _attempt(self, action, ip, account=None):
        # Reserve a slot before doing slow password work. A failed operation
        # leaves this row until expiry. Only a committed success releases it.
        source = _digest(str(ip))
        key = _digest(account.lower()) if account else None
        with self._db(write=True) as db:
            now = _now()
            db.execute('DELETE FROM trial_attempts WHERE created<=?', (now - _WINDOW,))
            by_source = db.execute('SELECT COUNT(*) FROM trial_attempts WHERE action=? AND source=?',
                                   (action, source)).fetchone()[0]
            by_name = db.execute('SELECT COUNT(*) FROM trial_attempts WHERE action=? AND account=?',
                                 (action, key)).fetchone()[0]
            if by_source >= (30 if action == 'login' else 10) or by_name >= 5:
                raise TrialError('尝试次数过多，请 5 分钟后再试', 429)
            return db.execute('INSERT INTO trial_attempts(action,source,account,created) VALUES (?,?,?,?)',
                              (action, source, key, now)).lastrowid

    def _issue(self, db, uid, attempt, now):
        token = secrets.token_urlsafe(32)
        db.execute('DELETE FROM trial_attempts WHERE id=?', (attempt,))
        db.execute('DELETE FROM trial_sessions WHERE expires<=?', (now,))
        db.execute('INSERT INTO trial_sessions VALUES (?,?,?)', (_digest(token), uid, now + SESSION_TTL))
        return token, self._user(db, uid, now)

    def invite(self, admin_uid):
        with self._db(write=True) as db:
            self._require(db, admin_uid, admin=True)
            code = secrets.token_hex(16).upper()
            now = _now()
            db.execute('DELETE FROM trial_invites WHERE expires<=?', (now,))
            db.execute('INSERT INTO trial_invites VALUES (?,?)', (_digest(code), now + INVITE_TTL))
            return {'code': code, 'expires': now + INVITE_TTL}

    def register(self, username, password, invite, ip, policy=None):
        attempt = self._attempt('register', ip)
        name, secret = _name(username), _password(password)
        invalid = '邀请码无效、已使用或已过期'
        if not isinstance(invite, str) or not re.fullmatch('[0-9a-fA-F]{32}', invite.strip()):
            raise TrialError(invalid)
        digest = _digest(invite.strip().upper())
        with self._db() as db:
            if not db.execute('SELECT 1 FROM trial_invites WHERE digest=? AND expires>?',
                              (digest, _now())).fetchone():
                raise TrialError(invalid)
        salt = secrets.token_bytes(16)
        verifier = _derive(secret, salt, _ROUNDS)
        with self._db(write=True) as db:
            now = _now()
            if not db.execute('DELETE FROM trial_invites WHERE digest=? AND expires>?',
                              (digest, now)).rowcount:
                raise TrialError(invalid)
            uid = self._insert(db, name, 'merchant', salt, verifier, now)
            if policy:
                db.execute('INSERT INTO trial_consents VALUES (?,?,?)',(uid,policy,now))
            return self._issue(db, uid, attempt, now)

    def login(self, username, password, ip):
        name = _name(username)
        attempt = self._attempt('login', ip, name)
        secret = _password(password)
        with self._db() as db:
            row = db.execute('SELECT id,salt,rounds,verifier FROM trial_users WHERE username=?',
                             (name,)).fetchone()
        # Unknown accounts take the same password derivation path.
        check = _derive(secret, row['salt'] if row else bytes(16), row['rounds'] if row else _ROUNDS)
        invalid = '账号或密码不正确'
        if not row or not hmac.compare_digest(check, row['verifier']):
            raise TrialError(invalid, 401)
        with self._db(write=True) as db:
            uid = row['id']
            self._require(db, uid)
            if not db.execute('SELECT 1 FROM trial_users WHERE id=? AND verifier=?',
                              (uid, check)).fetchone():
                raise TrialError(invalid, 401)
            return self._issue(db, uid, attempt, _now())

    def session(self, token):
        if not isinstance(token, str) or not re.fullmatch(r'[A-Za-z0-9_-]{43}', token):
            return None
        with self._db() as db:
            now = _now()
            row = db.execute(_SUMMARY + '''
                JOIN trial_sessions s ON s.uid=u.id
                WHERE s.digest=? AND s.expires>? AND u.enabled=1''',
                             (_day(now), _digest(token), now)).fetchone()
            return self._public(row) if row else None

    def logout(self, token):
        if isinstance(token, str) and re.fullmatch(r'[A-Za-z0-9_-]{43}', token):
            with self._db(write=True) as db:
                db.execute('DELETE FROM trial_sessions WHERE digest=?', (_digest(token),))

    def change_password(self, uid, old_password, new_password):
        attempt = self._attempt('change', uid, uid)
        old, new = _password(old_password), _password(new_password)
        with self._db() as db:
            self._require(db, uid)
            row = db.execute('SELECT salt,rounds,verifier FROM trial_users WHERE id=?', (uid,)).fetchone()
        check = _derive(old, row['salt'], row['rounds'])
        if not hmac.compare_digest(check, row['verifier']):
            raise TrialError('原密码不正确')
        if hmac.compare_digest(old, new):
            raise TrialError('新密码须与原密码不同')
        salt = secrets.token_bytes(16)
        verifier = _derive(new, salt, _ROUNDS)
        with self._db(write=True) as db:
            self._require(db, uid)
            if not db.execute('''UPDATE trial_users SET salt=?,rounds=?,verifier=?
                                  WHERE id=? AND verifier=?''',
                              (salt, _ROUNDS, verifier, uid, check)).rowcount:
                raise TrialError('密码已更改，请重新登录', 409)
            db.execute('DELETE FROM trial_sessions WHERE uid=?', (uid,))
            db.execute('DELETE FROM trial_attempts WHERE id=?', (attempt,))

    def reset_password(self, username, new_password):
        """Offline maintenance only. Do not expose through an HTTP handler."""
        name, salt = _name(username), secrets.token_bytes(16)
        verifier = _derive(_password(new_password), salt, _ROUNDS)
        with self._db(write=True) as db:
            row = db.execute('SELECT id FROM trial_users WHERE username=?', (name,)).fetchone()
            if not row:
                raise TrialError('账号不存在', 404)
            uid = row['id']
            db.execute('UPDATE trial_users SET salt=?,rounds=?,verifier=? WHERE id=?',
                       (salt, _ROUNDS, verifier, uid))
            db.execute('DELETE FROM trial_sessions WHERE uid=?', (uid,))
            db.execute('DELETE FROM trial_attempts WHERE account IN (?,?)',
                       (_digest(name.lower()), _digest(uid)))
            return self._user(db, uid, _now())

    def revoke_access(self):
        """Offline restore invalidates every existing session and outstanding invite."""
        with self._db(write=True) as db:
            db.execute('DELETE FROM trial_sessions')
            db.execute('DELETE FROM trial_invites')

    def list_users(self, admin_uid):
        with self._db() as db:
            self._require(db, admin_uid, admin=True)
            return [self._public(row) for row in db.execute(
                _SUMMARY + ' ORDER BY u.created,u.username', (_day(_now()),))]

    def update_user(self, admin_uid, uid, enabled, local_limit, ai_limit):
        with self._db(write=True) as db:
            self._require(db, admin_uid, admin=True)
            if not isinstance(uid, str) or not isinstance(enabled, bool):
                raise TrialError('账号或启用状态错误')
            allow_unlimited = uid == admin_uid or self.new_account_ai_limits.get('merchant') == -1
            if (type(local_limit) is not int or not 0 <= local_limit <= MAX_LIMIT
                    or type(ai_limit) is not int or not (-1 if allow_unlimited else 0) <= ai_limit <= MAX_LIMIT):
                raise TrialError('每日限额须为 0 至 1000000 的整数')
            if uid == admin_uid and not enabled:
                raise TrialError('不能停用自己的管理员账号')
            changed = db.execute('''UPDATE trial_users SET enabled=?,local_limit=?,ai_limit=?
                                    WHERE id=?''', (enabled, local_limit, ai_limit, uid))
            if not changed.rowcount:
                raise TrialError('账号不存在', 404)
            if not enabled:
                db.execute('DELETE FROM trial_sessions WHERE uid=?', (uid,))
            return self._user(db, uid, _now())

    @contextmanager
    def _slot(self, uid, kind, count, *, remix_id=None):
        if kind not in ('local', 'ai') or type(count) is not int or count < 1:
            raise TrialError('用量参数错误')
        with self._db(write=True) as db:
            now = _now()
            self._require(db, uid)
            user = self._user(db, uid, now)
            if remix_id is not None:
                # The request ID and the quota charge must commit together. A
                # browser retry must never start a second billable model call.
                if kind != 'ai' or not isinstance(remix_id, str) or not re.fullmatch(r'[a-zA-Z0-9_-]{8,96}',remix_id):
                    raise TrialError('视频修改请求编号无效')
                db.execute('DELETE FROM trial_remix_requests WHERE created<=?', (now - 7*86400,))
                try:
                    db.execute('INSERT INTO trial_remix_requests VALUES (?,?,?)', (uid, remix_id, now))
                except sqlite3.IntegrityError:
                    raise TrialError('这次视频修改已提交，请先核对原任务，避免重复计费', 409) from None
            if ((kind == 'ai' and not has_ai_quota(user, count))
                    or (kind == 'local' and user['local_used'] + count > user['local_limit'])):
                label = '本地制作' if kind == 'local' else 'AI 调用'
                raise TrialError(f'今日{label}额度不足，请联系管理员或明日再试', 429)
            if kind=='ai' and self.global_ai_limit is not None:
                used=db.execute('SELECT COALESCE(SUM(ai_used),0) FROM trial_usage WHERE day=?',(_day(now),)).fetchone()[0]
                if used+count>self.global_ai_limit:
                    raise TrialError('平台今日 AI 调用总额度已用完',429)
            user[kind + '_used'] += count
            if kind == 'ai':
                # A partially unpriced day stays unknown, never a misleading zero.
                if self.price is None or user['cost_fen'] is None:
                    user['cost_fen'] = None
                else:
                    user['cost_fen'] += count * self.price
            db.execute('INSERT OR REPLACE INTO trial_usage VALUES (?,?,?,?,?)',
                       (uid, _day(now), user['local_used'], user['ai_used'], user['cost_fen']))
            yield user

    def consume(self, uid, kind, count=1, *, remix_id=None):
        with self._slot(uid, kind, count, remix_id=remix_id) as user:
            return user

    def local_slot(self, uid):
        """Hold a local unit while persisting a job. An exception rolls it back.

        Keep only the job checkpoint in this scope, never rendering or I/O to
        clients. The accounts database holds a write lock until the scope ends.
        """
        return self._slot(uid, 'local', 1)

    def get_workspace_bytes(self, uid):
        """Return the saved UTF-8 JSON without materializing another object tree."""
        with self._db() as db:
            self._require(db, uid)
            row = db.execute('SELECT version,snapshot FROM trial_workspaces WHERE uid=?', (uid,)).fetchone()
        if not row:
            return 0, b'null'
        return row['version'], row['snapshot']

    def get_workspace(self, uid):
        version, raw = self.get_workspace_bytes(uid)
        return {'version': version, 'data': json.loads(raw)}

    def save_workspace(self, uid, version, data):
        if type(version) is not int or version < 0:
            raise TrialError('工作区版本错误')
        raw = _snapshot(data)
        with self._db(write=True) as db:
            self._require(db, uid)
            row = db.execute('SELECT version FROM trial_workspaces WHERE uid=?', (uid,)).fetchone()
            if version != (row['version'] if row else 0):
                raise TrialError('另一台设备已更新工作区，请刷新后重试', 409)
            db.execute('INSERT OR REPLACE INTO trial_workspaces VALUES (?,?,?)', (uid, version + 1, raw))
            return {'version': version + 1, 'data': data}

    def history_save(self,uid,kind,item,title,content,refs=None,branch=None):
        if not isinstance(item,str) or not re.fullmatch('[a-zA-Z0-9_-]{8,80}',item):
            raise TrialError('记录编号错误')
        with self._db(write=True) as db:
            self._require(db,uid)
            db.execute('''INSERT INTO merchant_history VALUES(?,?,?,?,?,?,?)
                ON CONFLICT(uid,kind,item) DO UPDATE SET title=excluded.title,
                updated=excluded.updated,content=excluded.content,
                refs=coalesce(excluded.refs,merchant_history.refs)''',
                (uid,kind,item,title[:140],int(time.time()*1000),content,refs))

            if branch is not None:
                db.execute('INSERT OR REPLACE INTO merchant_history_store VALUES(?,?,?,?)',(uid,kind,item,str(branch)[:64]))

    def history(self,uid,kind,item):
        with self._db() as db:
            self._require(db,uid)
            if not item:
                return [dict(row) for row in db.execute('SELECT item,title,updated,branch FROM merchant_history LEFT JOIN merchant_history_store USING(uid,kind,item) WHERE uid=? AND kind=? ORDER BY updated DESC',(uid,kind))]
            row=db.execute('SELECT content,refs FROM merchant_history WHERE uid=? AND kind=? AND item=?',(uid,kind,item)).fetchone()
            if not row:
                raise TrialError('未找到记录',404)
            return row['content'],row['refs']

    def editor_meta(self, uid):
        with self._db() as db:
            self._require(db, uid)
            row = db.execute("SELECT version,updated,CASE WHEN snapshot=x'6E756C6C' THEN 0 ELSE length(snapshot) END AS size FROM trial_editor_workspaces WHERE uid=?",(uid,)).fetchone()
            return dict(row) if row else {'version':0,'updated':0,'size':0}

    def editor_bytes(self, uid):
        with self._db() as db:
            self._require(db, uid)
            row = db.execute('SELECT version,snapshot FROM trial_editor_workspaces WHERE uid=?',(uid,)).fetchone()
            return (row['version'], row['snapshot']) if row else (0,b'null')

    def save_editor(self, uid, version, data):
        if type(version) is not int or version < 0:
            raise TrialError('云端版本错误')
        if (not isinstance(data,dict) or data.get('schema')!='editor-v1' or data.get('ownerId')!=uid
                or not isinstance(data.get('state'),dict) or not isinstance(data.get('media'),list)
                or not isinstance(data.get('tracks'),list)
                or data['state'].get('mediaCount')!=len(data['media'])
                or data['state'].get('trackCount')!=len(data['tracks'])):
            raise TrialError('云端工作区格式不完整')
        raw=_snapshot(data)
        if len(raw)>MAX_EDITOR_BYTES:
            raise TrialError('云端备份超过80 MiB，请精简素材或导出工程包',413)
        with self._db(write=True) as db:
            self._require(db,uid)
            row=db.execute('SELECT version FROM trial_editor_workspaces WHERE uid=?',(uid,)).fetchone()
            if version!=(row['version'] if row else 0):
                raise TrialError('另一设备已更新云端，请先恢复最新版本，不会覆盖云端数据',409)
            updated=_now()
            db.execute('INSERT OR REPLACE INTO trial_editor_workspaces VALUES (?,?,?,?)',(uid,version+1,updated,raw))
            return {'version':version+1,'updated':updated,'size':len(raw)}

    def delete_editor(self, uid, version):
        if type(version) is not int or version<=0:
            raise TrialError('云端版本错误')
        with self._db(write=True) as db:
            self._require(db,uid)
            row=db.execute('SELECT version FROM trial_editor_workspaces WHERE uid=?',(uid,)).fetchone()
            if not row or row['version']!=version:
                raise TrialError('云端版本已变化，请刷新后操作',409)
            # Advance version with a tombstone to prevent stale-device overwrite.
            db.execute('UPDATE trial_editor_workspaces SET version=?,updated=?,snapshot=? WHERE uid=?',(version+1,_now(),b'null',uid))
            return {'version':version+1}
