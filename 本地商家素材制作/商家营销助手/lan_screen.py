"""LAN and hosted playlists. Public readers only see explicitly listed MP4s."""
from datetime import datetime, timedelta, timezone
import hashlib
import json
import re
import secrets
import sqlite3
import time
from contextlib import closing
from urllib.parse import urlsplit

from runtime import ROOT
from trial_store import TrialError


def install(server, data, *, public_origin=''):
    # Never expose previously issued LAN tokens when moving a data directory online.
    path = data / ('public-screens.sqlite3' if public_origin else 'screens.sqlite3')
    script = (b'<script src="/lan-screen.js" data-hosted></script>' if public_origin
              else b'<script src="/lan-screen.js"></script>')
    with closing(sqlite3.connect(path)) as db:
        db.execute('''CREATE TABLE IF NOT EXISTS screens(
            owner TEXT, store TEXT, token TEXT UNIQUE, revision INTEGER, clips TEXT,
            PRIMARY KEY(owner,store))''')

    class Screens(server.RequestHandlerClass):
        def send_latest_demo(self, path, workspace_owner=None, extra_head=b''):
            with server.app.LOCK:
                imports = [dict(id=j['id'], status='completed', imported=True, output=j['output'],
                                subject=j['request']['facts']['subject'], ratio=j['request']['ratio'],
                                client_store=j['request']['client_store'], project={'channel':'local'})
                           for j in server.app.JOBS.values()
                           if j.get('kind')=='imported' and j.get('owner')==workspace_owner]
            if imports:
                from html import escape
                extra_head += ('<meta name="local-films" content="' +
                               escape(json.dumps(imports)) + '">').encode()
            return super().send_latest_demo(path, workspace_owner,
                extra_head + script)

        def route(self, path):
            if self.command == 'GET' and path == '/lan-screen.js':
                self.send_page((ROOT/'lan-screen.js').read_bytes(), 'text/javascript; charset=utf-8')
                return False
            if (public_origin or self.lan_guest) and self.command in ('GET','HEAD') and path.startswith('/player/'):
                self.read_screen(path)
                return False
            allowed = super().route(path)
            if allowed and path == '/api/lan-screen':
                if self.command != 'POST' or self.headers.get('X-Trial-User') != self.owner:
                    raise TrialError('请刷新页面后重试',403)
                self.manage(self.json_body(128*1024))
                return False
            return allowed

        def manage(self, body, shared=False):
            store, action = body['store'], body['action']
            if not re.fullmatch(r'[0-9]{1,17}', store) or action not in ('status','enable','sync','disable'):
                raise TrialError('门店或操作无效')
            if shared:
                if action == 'sync':
                    raise TrialError('共享链接自动读取已保存的播单')
                # Separate tokens from links published in an authenticated session.
                store = 'shared:' + store
            key = (self.owner, store)
            with closing(sqlite3.connect(path)) as db, db:
                db.execute('BEGIN IMMEDIATE')
                row = db.execute('SELECT token,revision,clips FROM screens WHERE owner=? AND store=?',key).fetchone()
                token, rev, clips = row or ('',0,'[]')
                if action != 'status':
                    if body.get('revision') != rev or (action == 'enable') == bool(token):
                        raise TrialError('播单已变化，请重新打开门店轮播后确认',409)
                    rev += 1
                    if action == 'disable':
                        token, clips = None, '[]'
                    else:
                        token = token or secrets.token_urlsafe(24)
                        items = [] if shared else body['clips']
                        if not isinstance(items,list) or any(not isinstance(i,list) or len(i)!=3 for i in items):
                            raise TrialError('播单格式无效')
                        for item in items:
                            job = self.clip(item, self.owner)
                            if not job or str(job['request'].get('client_store') or store) != store:
                                raise TrialError('有成片缺失或归属其他门店，请检查播单')
                        clips = json.dumps([[i[0],i[1],i[2]] for i in items])
                    db.execute('INSERT OR REPLACE INTO screens VALUES(?,?,?,?,?)',(*key,token,rev,clips))
            base = public_origin+'/' if public_origin else server.share_url
            self.json(dict(url=base+'player/'+token if token else '',
                           revision=rev, clips=json.loads(clips)))

        def shared_files(self, owner, store):
            display = getattr(self, 'workspace_display', None)
            if not display or owner != display.shared_id:
                return
            workspace = display.workspace(owner)
            data = workspace.load()['data']
            if not data:
                return
            branch = dict(data['state']['branches']).get(int(store))
            if not branch:
                return
            works = {w['d'].get('uid'):w for w in branch['worklist'] if isinstance(w['d'].get('uid'),int)}
            for entry in branch['queues']:
                if not isinstance(entry,dict) or not entry.get('enabled') or not entry.get('generatedPlayback'):
                    continue
                try:
                    if entry.get('tag',0) >= 4:
                        end = datetime.fromisoformat(entry['end'])
                        if end.tzinfo is None:
                            end = end.replace(tzinfo=timezone(timedelta(hours=8)))
                        if end.timestamp() <= time.time():
                            continue
                    work = works[entry['uid']]
                    index = work['d']['m']
                    if entry['m'] != index:
                        continue
                    jid = work['jobId']
                    if jid.startswith(('upload:', 'library:')):
                        media = data['media'][index]
                        if media['branch'] != int(store) or not media.get('video'):
                            continue
                        key = media['file']['cloudFile']
                        if not re.fullmatch('[0-9a-f]{64}',key):
                            continue
                        file = workspace.files / key
                        if file.is_file():
                            yield key, file
                    else:
                        name = 'soundtrack.mp4' if work.get('memo')=='混音版' else 'video.mp4'
                        job = self.clip([jid,name,0],owner)
                        if job and str(job['request'].get('client_store')) == store:
                            yield jid + name, server.app.file(job,name)
                except (KeyError, IndexError, TypeError, ValueError, AttributeError, OverflowError):
                    continue

        def clip(self, item, owner):
            jid, name, end = item
            if not re.fullmatch('[0-9a-f]{32}',jid) or name not in ('video.mp4','soundtrack.mp4'):
                return
            if type(end) is not int or not 0 <= end < 10**15:
                return
            job = server.app.JOBS.get(jid)
            if (job and job.get('owner') == owner and job['status']=='completed'
                    and server.app.file(job,name).is_file()):
                return job

        def send_header(self, name, value):
            # Only the read-only player can be embedded in a signage frame.
            if getattr(self,'embedding',False):
                if name == 'X-Frame-Options':
                    return
                if name == 'Content-Security-Policy':
                    value = value.replace("frame-ancestors 'none';", '')
            super().send_header(name,value)

        def do_HEAD(self):
            target = urlsplit(self.path).path
            if target.startswith('/player/') and (public_origin or self.lan_guest):
                self.allowed(target)
            else:
                self.send_error(405)

        def read_screen(self, target):
            match = re.fullmatch(r'/player/([\w-]{32})(?:/(list|[0-9a-f]{24}\.mp4))?/?',target)
            if not match:
                return self.send_error(404)
            token, part = match.groups()
            with closing(sqlite3.connect(path)) as db:
                row = db.execute('SELECT owner,clips,store FROM screens WHERE token=?',(token,)).fetchone()
            if not row or not (server.db.get_user(row[0]) or {}).get("enabled"):
                return self.send_error(404)
            if not part:
                self.embedding = True
                try:
                    return self.send_page((ROOT/'lan-player.html').read_bytes())
                finally:
                    self.embedding = False
            files = {}
            if row[2].startswith('shared:'):
                for ident,file in self.shared_files(row[0],row[2][7:]):
                    key = hashlib.sha256(f'{token}:{ident}'.encode()).hexdigest()[:24]
                    files[key+'.mp4'] = file
            for item in json.loads(row[1]):
                if item[2] and item[2] <= time.time()*1000:
                    continue
                job = self.clip(item,row[0])
                if job:
                    file = server.app.file(job,item[1])
                    key = hashlib.sha256(f'{token}:{item[0]}:{item[1]}:{file.stat().st_mtime_ns}'.encode()).hexdigest()[:24]
                    files[key+'.mp4'] = file
            if part == 'list':
                return self.json(list(files))
            if part not in files:
                return self.send_error(404)
            self.stream_clip(files[part])

        def stream_clip(self,file):
            size = file.stat().st_size
            start,end = 0,size-1
            rng = self.headers.get('Range')
            if rng:
                m = re.fullmatch(r'bytes=(\d{0,18})-(\d{0,18})',rng)
                if m and any(m.groups()):
                    start = int(m[1]) if m[1] else max(0,size-int(m[2]))
                    if m[1] and m[2]:
                        end = min(end,int(m[2]))
                else:
                    start = size
                if start > end:
                    self.send_response(416)
                    self.send_header('Content-Range',f'bytes */{size}')
                    self.end_headers()
                    return
            self.send_response(206 if rng else 200)
            self.send_header('Content-Type','video/mp4')
            self.send_header('Cache-Control','private, no-store')
            self.send_header('Accept-Ranges','bytes')
            if rng:
                self.send_header('Content-Range',f'bytes {start}-{end}/{size}')
            left = end-start+1
            self.send_header('Content-Length',str(left))
            self.end_headers()
            if self.command != 'HEAD':
                with file.open('rb') as src:
                    src.seek(start)
                    while left:
                        chunk = src.read(min(left,65536))
                        if not chunk:
                            break
                        self.wfile.write(chunk)
                        left -= len(chunk)

    server.RequestHandlerClass = Screens
