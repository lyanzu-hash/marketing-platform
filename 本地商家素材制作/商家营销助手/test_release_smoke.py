"""No model calls. Isolated release smoke checks; run from this directory."""
import base64
import http.cookiejar
import io
import json
import os
from pathlib import Path
import subprocess
import tempfile
import threading
import time
import unittest
from urllib import request, error
from PIL import Image
from trial_server import build_service
from trial_backup import backup, restore
from trial_store import TrialStore, TrialError

class ReleaseSmoke(unittest.TestCase):
    def test_release(self):
        with tempfile.TemporaryDirectory(prefix='merchant-smoke-') as folder:
            root=Path(folder)
            data=root/'live';data.mkdir()
            service=build_service(data,0)
            origin=f'http://127.0.0.1:{service.server_port}'
            thread=threading.Thread(target=service.serve_forever,daemon=True);thread.start()
            def client():
                return request.build_opener(request.ProxyHandler({}),request.HTTPCookieProcessor(http.cookiejar.CookieJar()))
            def call(c,path,payload=None,uid=None,request_origin=None):
                headers={}
                if uid:headers['X-Trial-User']=uid
                if payload is not None:headers.update({'Content-Type':'application/json','Origin':request_origin or origin})
                req=request.Request(origin+path,data=json.dumps(payload).encode() if payload is not None else None,headers=headers)
                try:r=c.open(req,timeout=40)
                except error.HTTPError as e:r=e
                with r:
                    raw=r.read();typ=r.headers.get('Content-Type','')
                    return r.code,json.loads(raw) if 'application/json' in typ else raw
            admin,a,b,anon=client(),client(),client(),client()
            def register(c,name,code,consent=True):
                return call(c,'/api/trial/register',{'username':name,'password':'Isolated!Test123','invite':code,'accept_terms':consent})
            try:
                self.assertEqual(call(anon,'/healthz')[0],200)
                self.assertEqual(call(anon,'/privacy')[0],200)
                self.assertEqual(call(anon,'/api/trial/me')[0],401)
                creds={'username':'auditadmin','password':'Isolated!Test123'}
                self.assertEqual(call(admin,'/api/trial/bootstrap',creds,request_origin='https://invalid.example')[0],403)
                self.assertEqual(call(admin,'/api/trial/bootstrap',creds)[0],200)
                code=call(admin,'/api/trial/invite',{})[1]['code']
                self.assertEqual(register(a,'auditshopA',code,False)[0],400)
                status,user=register(a,'auditshopA',code);self.assertEqual(status,200);uid=user['user']['id']
                self.assertEqual(register(anon,'auditshopC',code)[0],400)
                code2=call(admin,'/api/trial/invite',{})[1]['code']
                status,user=register(b,'auditshopB',code2);self.assertEqual(status,200);other=user['user']['id']
                self.assertEqual(call(a,'/api/trial/users')[0],403)
                self.assertEqual(call(a,'/api/trial/health')[0],403)
                self.assertEqual(call(admin,'/api/trial/health')[0],200)
                self.assertEqual(call(a,'/api/intent',{'text':'test'})[0],403)
                self.assertEqual(call(a,'/')[0],200)
                self.assertEqual(call(a,'/api/trial/editor-meta',uid=other)[0],401)
                state={'activeStoreId':7,'branches':[[7,{'shop':'审查门店'}]],'stores':[],'mediaCount':0,'trackCount':0}
                snapshot={'schema':'editor-v1','ownerId':uid,'state':state,'media':[],'tracks':[]}
                self.assertEqual(call(a,'/api/trial/editor-workspace',{'version':0,'data':snapshot},uid)[0],200)
                self.assertEqual(call(a,'/api/trial/editor-workspace',{'version':0,'data':snapshot},uid)[0],409)
                self.assertEqual(call(b,'/api/trial/editor-workspace',uid=other)[1]['data'],None)
                self.assertEqual(call(b,'/api/trial/editor-workspace',{'version':0,'data':snapshot},other)[0],400)
                self.assertEqual(call(a,'/api/trial/editor-workspace',uid=uid)[1]['data'],snapshot)
                self.assertEqual(call(a,'/api/trial/editor-delete',{'version':1},uid)[0],200)
                self.assertEqual(call(a,'/api/trial/editor-meta',uid=uid)[1]['size'],0)
                self.assertEqual(call(a,'/api/trial/editor-workspace',{'version':1,'data':snapshot},uid)[0],409)
                self.assertEqual(call(a,'/api/trial/editor-workspace',{'version':2,'data':snapshot},uid)[0],200)
                print('PASS accounts, invite consent, cloud isolation, restore, conflict and deletion',flush=True)
                photo=io.BytesIO();Image.new('RGB',(360,480),'#aa3322').save(photo,format='PNG')
                img='data:image/png;base64,'+base64.b64encode(photo.getvalue()).decode()
                st,j=call(a,'/api/local-materials',{'platform':'小红书','formats':['poster'],'facts':{'subject':'草莓','price':'19.9元'},'source_images':[img]})
                self.assertEqual(st,202)
                for _ in range(200):
                    j=call(a,'/api/jobs/'+j['id'])[1]
                    if j['status'] in ('completed','failed'):break
                    time.sleep(.2)
                self.assertEqual(j['status'],'completed',j.get('error'))
                self.assertEqual(call(b,'/api/jobs/'+j['id'])[0],404)
                self.assertEqual(call(b,j['output']['poster'])[0],404)
                print('PASS poster generation and cross-account access denial',flush=True)
                video=root/'sample.webm'
                subprocess.run(['ffmpeg','-v','error','-y','-f','lavfi','-i','color=c=blue:s=320x240:d=1:r=12','-f','lavfi','-i','sine=frequency=440:duration=1','-c:v','libvpx','-c:a','libopus','-shortest',str(video)],check=True,timeout=30)
                payload={'video':base64.b64encode(video.read_bytes()).decode()}
                self.assertEqual(call(anon,'/api/editor-transcode',payload)[0],401)
                self.assertEqual(call(a,'/api/editor-transcode',{'video':'bad'},uid)[0],400)
                st,mp4=call(a,'/api/editor-transcode',payload,uid);self.assertEqual(st,200,mp4 if st!=200 else None)
                out=root/'converted.mp4';out.write_bytes(mp4)
                probe=json.loads(subprocess.check_output(['ffprobe','-v','error','-show_entries','stream=codec_name,width,height:format=duration','-of','json',str(out)]))
                self.assertEqual(probe['streams'][0]['codec_name'],'h264')
                self.assertEqual(probe['streams'][1]['codec_name'],'aac')
                self.assertEqual(probe['streams'][0]['width'],320)
                print('PASS server WebM→MP4 with H.264/AAC',flush=True)
                self.assertEqual(call(admin,'/api/trial/user',{'id':other,'enabled':False,'local_limit':20,'ai_limit':0})[0],200)
                self.assertEqual(call(b,'/api/trial/me')[0],401)
            finally:
                service.shutdown();service.server_close();service.app.POOL.shutdown(wait=True);thread.join(2)
            archive=root/'backup.zip';target=root/'restored'
            backup(data,archive);restore(archive,target)
            restored=TrialStore(target/'accounts.sqlite3')
            self.assertTrue(restored.has_admin())
            self.assertEqual(restored.editor_meta(uid)['version'],3)
            self.assertEqual(json.loads(restored.editor_bytes(uid)[1]),snapshot)
            self.assertFalse(restored.get_user(other)['enabled'])
            print('PASS backup and restore including cloud workspace',flush=True)
            # Global cap is atomic across all accounts, when configured.
            prev=os.environ.get('TRIAL_GLOBAL_AI_DAILY_LIMIT')
            try:
                os.environ['TRIAL_GLOBAL_AI_DAILY_LIMIT']='1'
                db=TrialStore(target/'accounts.sqlite3')
                with restored._db() as con:
                    admin_id=con.execute('SELECT id FROM trial_users WHERE role=?',('admin',)).fetchone()['id']
                db.update_user(admin_id,uid,True,20,5)
                db.consume(uid,'ai')
                with self.assertRaises(TrialError) as ex:db.consume(uid,'ai')
                self.assertEqual(ex.exception.status,429)
                print('PASS global AI quota',flush=True)
            finally:
                if prev is None:os.environ.pop('TRIAL_GLOBAL_AI_DAILY_LIMIT',None)
                else:os.environ['TRIAL_GLOBAL_AI_DAILY_LIMIT']=prev

if __name__=='__main__': unittest.main(verbosity=2)
