"""Offline transfer for the trial service. The CLI holds its data-directory lock.

Backups contain private merchant data. SHA-256 checks detect damage, not forgery.
Only restore a trusted archive.
"""
from contextlib import closing, contextmanager
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import sqlite3
import stat
import tempfile
import zipfile


_ACCOUNTS = 'accounts.sqlite3'
_JOBS = 'workspace.sqlite3'
_MANIFEST = 'manifest.json'
_MAX_MANIFEST = 32 * 1024 * 1024
_TABLES = {
    _ACCOUNTS: {
        'trial_users': 'id username role enabled salt rounds verifier local_limit ai_limit created',
        'trial_sessions': 'digest uid expires',
        'trial_invites': 'digest expires',
        'trial_attempts': 'id action source account created',
        'trial_usage': 'uid day local_used ai_used cost_fen',
        'trial_workspaces': 'uid version snapshot',
    },
    _JOBS: {'jobs': 'id payload', 'job_inputs': 'id data'},
}
# Keep published files, the source for retrying partial renders, and reusable
# storyboard shots. Do not archive temporary cuts, logs or provider settings.
_MEDIA = re.compile(
    r'generated/[0-9a-f]{32}/(?:image_[0-9]+\.png|poster\.png|video_cover\.png|'
    r'video\.mp4|soundtrack\.mp4|reference\.png|part[0-5]\.mp4|audio\.wav|voice\.wav|subtitles\.srt|raw_video\.bin|'
    r'shots/[0-9a-f]{64}\.(?:mp4|wav|txt))'
)


def _check_path(path, *, directory=False):
    details = path.lstat()
    kind = stat.S_ISDIR if directory else stat.S_ISREG
    if (not kind(details.st_mode) or
            getattr(details, 'st_file_attributes', 0) & stat.FILE_ATTRIBUTE_REPARSE_POINT):
        raise ValueError(f'不支持链接或特殊文件：{path.name}')


def _media_files(data):
    root = data / 'generated'
    if not os.path.lexists(root):
        return
    _check_path(root, directory=True)
    for job in root.iterdir():
        if not re.fullmatch(r'[0-9a-f]{32}', job.name):
            continue
        _check_path(job, directory=True)
        folders = [job]
        if os.path.lexists(job / 'shots'):
            _check_path(job / 'shots', directory=True)
            folders.append(job / 'shots')
        for folder in folders:
            for item in folder.iterdir():
                name = item.relative_to(data).as_posix()
                if _MEDIA.fullmatch(name):
                    _check_path(item)
                    yield name, item


def _database(path, *, readonly=False):
    uri = path.absolute().as_uri() + ('?mode=ro' if readonly else '?mode=rw')
    db = sqlite3.connect(uri, uri=True, timeout=30)
    db.execute('PRAGMA trusted_schema=OFF')
    return db


def _check_and_revoke(path):
    with closing(_database(path)) as db:
        db.execute('PRAGMA journal_mode=DELETE')
        schema = db.execute("SELECT type,name,sql FROM sqlite_master WHERE type!='index'").fetchall()
        tables = _TABLES[path.name]
        # Older trial archives predate the remix request ledger. TrialStore
        # creates it on first launch, and new backups preserve its replay guard.
        if path.name == _ACCOUNTS and any(name == 'trial_remix_requests' for _, name, _ in schema):
            tables = {**tables, 'trial_remix_requests': 'uid request_id created'}
        if path.name == _ACCOUNTS and any(name == 'trial_consents' for _, name, _ in schema):
            tables = {**tables, 'trial_consents': 'uid policy accepted'}
        if path.name == _ACCOUNTS and any(name == 'trial_editor_workspaces' for _, name, _ in schema):
            tables = {**tables, 'trial_editor_workspaces': 'uid version updated snapshot'}
        if path.name == _ACCOUNTS and any(name == 'merchant_history' for _, name, _ in schema):
            tables = {**tables, 'merchant_history':'uid kind item title updated content refs'}
        if path.name == _ACCOUNTS and any(name == 'merchant_history_store' for _, name, _ in schema):
            tables = {**tables, 'merchant_history_store':'uid kind item branch'}
        if path.name == _ACCOUNTS and any(name == 'material_batches' for _, name, _ in schema):
            tables = {**tables, 'material_batches': 'owner local_id upstream_id created'}
        if (any(kind != 'table' or not sql or not sql.upper().startswith('CREATE TABLE')
                for kind, _, sql in schema)
                or {name for _, name, _ in schema} - {'sqlite_sequence'} != set(tables)):
            raise ValueError(f'数据库结构不匹配：{path.name}')
        for table, fields in tables.items():
            # All table names are constants. Verify column order as well, since
            # the service uses positional INSERTs for some of these tables.
            columns = [row[1] for row in db.execute(f'PRAGMA table_info({table})')]
            if columns != fields.split():
                raise ValueError(f'数据库字段不匹配：{table}')
        if db.execute('PRAGMA integrity_check').fetchone() != ('ok',):
            raise ValueError(f'数据库完整性检查失败：{path.name}')
        if db.execute('PRAGMA foreign_key_check').fetchone():
            raise ValueError(f'数据库引用检查失败：{path.name}')
        if path.name == _ACCOUNTS:
            # Do this only on the copy. Do not carry live access across a
            # backup boundary, even if an older archive still has sessions.
            db.execute('PRAGMA secure_delete=ON')
            with db:
                db.execute('DELETE FROM trial_sessions')
                db.execute('DELETE FROM trial_invites')
                db.execute('DELETE FROM trial_attempts')


def _snapshot(source, target):
    _check_path(source)
    for suffix in ('-wal', '-shm', '-journal'):
        sidecar = source.with_name(source.name + suffix)
        if os.path.lexists(sidecar):
            _check_path(sidecar)
    with closing(_database(source, readonly=True)) as src, closing(sqlite3.connect(target)) as dest:
        src.backup(dest, pages=512)
    _check_and_revoke(target)


def _transfer(source, dest):
    digest = hashlib.sha256()
    while block := source.read(1024 * 1024):
        digest.update(block)
        dest.write(block)
    return digest.hexdigest()


@contextmanager
def _exclusive_file(path):
    fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL | getattr(os, 'O_BINARY', 0), 0o600)
    try:
        with os.fdopen(fd, 'wb') as output:
            yield output
    except BaseException:
        path.unlink(missing_ok=True)
        raise


def backup(data: Path, output: Path) -> Path:
    """Snapshot both SQLite files and permitted generated media without overwriting."""
    data, output = Path(data), Path(output)
    _check_path(data, directory=True)
    if os.path.lexists(output):
        raise FileExistsError(f'备份文件已存在：{output}')
    output.parent.mkdir(parents=True, exist_ok=True)
    try:
        with tempfile.TemporaryDirectory(dir=output.parent) as temp:
            files = {}
            for name in _TABLES:
                files[name] = Path(temp) / name
                _snapshot(data / name, files[name])
            files.update(_media_files(data))
            hashes = {}
            # Stored entries permit one-pass streaming and an exact disk-size
            # check before restore, including large videos and SQLite files.
            with _exclusive_file(output) as handle, zipfile.ZipFile(handle, 'w') as archive:
                for name, path in files.items():
                    with path.open('rb') as source, archive.open(name, 'w', force_zip64=True) as dest:
                        hashes[name] = _transfer(source, dest)
                manifest = json.dumps({'format': 1, 'files': hashes}, sort_keys=True).encode('utf-8')
                if len(manifest) > _MAX_MANIFEST:
                    raise ValueError('备份文件清单过大')
                archive.writestr(_MANIFEST, manifest)
    except sqlite3.Error as error:
        raise ValueError('无法备份，请检查两个数据库的完整性和磁盘空间') from error
    return output


def _unique_object(items):
    result = dict(items)
    if len(items) != len(result):
        raise ValueError('备份清单包含重复项目')
    return result


def _validate(archive, folder):
    names = set()
    size = 0
    for info in archive.infolist():
        name = info.filename
        if (info.orig_filename != name or name in names or
                (name not in _TABLES and name != _MANIFEST and not _MEDIA.fullmatch(name)) or
                stat.S_IFMT(info.external_attr >> 16) not in (0, stat.S_IFREG) or
                info.external_attr & (stat.FILE_ATTRIBUTE_REPARSE_POINT | stat.FILE_ATTRIBUTE_DIRECTORY) or
                info.flag_bits & 1 or info.compress_type != zipfile.ZIP_STORED or
                info.file_size != info.compress_size):
            raise ValueError('备份包含不支持、重复或不安全的文件')
        names.add(name)
        size += info.file_size
    if not set(_TABLES).issubset(names) or _MANIFEST not in names:
        raise ValueError('备份缺少数据库或文件清单')
    if archive.getinfo(_MANIFEST).file_size > _MAX_MANIFEST:
        raise ValueError('备份文件清单过大')
    if size > shutil.disk_usage(folder).free:
        raise ValueError('恢复目录所在磁盘空间不足')
    manifest = json.loads(archive.read(_MANIFEST), object_pairs_hook=_unique_object)
    if not isinstance(manifest, dict) or type(manifest.get('format')) is not int or manifest['format'] != 1:
        raise ValueError('不支持的备份格式')
    hashes = manifest.get('files')
    if (not isinstance(hashes, dict) or set(hashes) != names - {_MANIFEST} or
            any(not isinstance(v, str) or not re.fullmatch('[0-9a-f]{64}', v) for v in hashes.values())):
        raise ValueError('备份文件与清单不匹配')
    return hashes


def restore(archive: Path, target: Path) -> Path:
    """Publish a new data directory only after every staged file has passed validation."""
    archive, target = Path(archive), Path(target)
    _check_path(archive)
    if os.path.lexists(target):
        raise FileExistsError(f'恢复目录已存在，请换用全新目录：{target}')
    target.parent.mkdir(parents=True, exist_ok=True)
    try:
        with tempfile.TemporaryDirectory(dir=target.parent) as temp:
            stage = Path(temp) / 'restore'
            stage.mkdir(mode=0o700)
            (stage / 'generated').mkdir()
            with zipfile.ZipFile(archive, 'r') as source:
                hashes = _validate(source, stage)
                for name, expected in hashes.items():
                    path = stage / name
                    path.parent.mkdir(parents=True, exist_ok=True)
                    with source.open(name) as entry, path.open('xb') as dest:
                        actual = _transfer(entry, dest)
                    if actual != expected:
                        raise ValueError(f'备份校验失败：{name}')
            for name in _TABLES:
                _check_and_revoke(stage / name)
            if os.path.lexists(target):
                raise FileExistsError(f'恢复目录已存在：{target}')
            stage.rename(target)
    except (sqlite3.Error, zipfile.BadZipFile, json.JSONDecodeError, RecursionError,
            NotImplementedError, EOFError) as error:
        raise ValueError('备份文件损坏或格式错误') from error
    return target
