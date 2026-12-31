"""Account routing for merchant-web. Preserve the hook used by existing releases."""
import json
import re
from pathlib import Path
from .account_sync import PREFIX, Workspace

class Display:
    def __init__(self,app,db,runtime,fast):
        self.app,self.db,self.runtime,self.fast=app,db,runtime,fast
        self.workspaces={}
        cfg=Path('/run/merchant-private/workspace.json')
        settings=json.loads(cfg.read_bytes()) if cfg.is_file() else {}
        self.shared_id=settings.get('shared_id')
        self.film_owner=settings.get('film_owner')
        self.films=settings.get('films',[])
        self.retired=settings.get('retired',[])

    def account(self):
        if not self.shared_id:return None
        with self.db._db() as con:
            row=con.execute("SELECT id,username FROM trial_users WHERE id=? AND enabled=1",(self.shared_id,)).fetchone()
        if row:
            return dict(id=row[0],username=row[1],role='merchant',shared=True,ai_limit=0,ai_used=0,enabled=True)

    def video_account(self, path, post):
        # Only the configured shared workspace can use these video routes.
        # Never create a session or expose the underlying user's admin role.
        if not self.shared_id:
            return None
        if post:
            allowed = path in ('/api/cm-i2v','/api/cm-clip','/api/materials/video-plan','/api/materials/video-copy','/api/materials/edit') or re.fullmatch(
                r'/api/jobs/[0-9a-f]{32}/retry',path)
        else:
            allowed = path in ('/api/capabilities','/api/jobs') or re.fullmatch(
                r'/api/jobs/[0-9a-f]{32}|/generated/[0-9a-f]{32}/(?:video|soundtrack)\.mp4|/generated/[0-9a-f]{32}/[a-zA-Z0-9_]+\.png',path)
        if not allowed:
            return None
        user = self.db.get_user(self.shared_id)
        if not user or not user['enabled']:
            return None
        return dict(id=user['id'],role='merchant',shared=True,enabled=True,
                    ai_limit=user['ai_limit'],ai_used=user['ai_used'],
                    lan_ai=user['ai_limit']==-1 and user['role']=='admin')

    def workspace(self,uid):
        if uid not in self.workspaces:
            self.workspaces[uid]=Workspace(self.app.DATA_ROOT,uid,self.db,self.retired if uid==self.film_owner else ())
        return self.workspaces[uid]

    def handle(self,h,path,post,user):
        if not post and path in ('/screen','/login'):
            if path=='/login' and not user:h.login_page()
            else:
                h.send_response(303)
                h.send_header('Location','/')
                h.send_header('Cache-Control','no-store')
                h.end_headers()
            return True
        if path.startswith('/display/'):
            h.json({'error':'此入口已关闭'},404)
            return True
        if h.lan_guest:return False
        if path.startswith(PREFIX):
            account=user or self.account()
            if not account:return False
            h.owner=account['id']
            self.workspace(h.owner).serve(h,path,post)
            return True
        # The video allowlist is handled by the metered trial handler.
        if not post and path in self.fast.ASSETS:
            self.fast.asset(h,path)
            return True
        account=user or self.account()
        if not account:return False
        uid=account['id']
        claimed=h.headers.get('X-Trial-User')
        if claimed is not None and claimed!=uid:
            h.json({'error':'账号已切换，请刷新页面'},401)
            return True
        if uid==self.film_owner:
            h.account_films=self.films
            h.retired_films=self.retired
        if not post and re.fullmatch('/api/trial/work-(film|poster)/[0-4]',path):
            if uid!=self.film_owner or int(path[-1])>=len(self.films):
                h.json({'error':'作品不存在'},404)
                return True
            film=self.app.DATA_ROOT/'account-films'/uid/(path[-1]+'.mp4')
            if '/work-poster/' in path:
                h.send_page(self.fast.poster(film,film.stat().st_mtime_ns),'image/jpeg')
            elif claimed==uid:h.send_page(film.read_bytes(),'video/mp4')
            else:h.json({'error':'账号不匹配'},403)
            return True
        if user:return False
        h.user=account
        h.owner=uid
        if post and path=='/api/lan-screen' and claimed==uid:
            h.manage(h.json_body(128*1024),shared=True)
            return True
        if not post and path in ('/','/index.html','/latest','/latest/mobile','/latest/desktop'):
            h.workspace_page(path)
        elif not post and path=='/api/trial/me':
            h.json({'user':account})
        elif post and path in ('/api/trial/history','/api/trial/save-chat') and claimed==uid:
            h.account(path.rsplit('/',1)[1],True,None)
        else:return False
        return True
