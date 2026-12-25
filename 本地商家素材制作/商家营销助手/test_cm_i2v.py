"""Offline Seedance contract and authenticated worker tests. No model calls."""
import base64
import http.cookiejar
import io
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import threading
import time
import unittest
from unittest.mock import patch
from urllib import request, error
from PIL import Image
import cm_i2v
import model_bridge as mb
import runtime
from trial_server import build_service

class VideoIntegration(unittest.TestCase):
    def test_video_env(self):
        with tempfile.TemporaryDirectory() as folder, patch.object(runtime, 'ROOT', Path(folder)), patch.dict(os.environ, clear=True):
            runtime.load_video_env()
            self.assertNotIn('MARKETING_VIDEO_KEY', os.environ)
            (runtime.ROOT / '.env').write_text(
                '# comment\nTRIAL_ENABLE_AI=1\nMARKETING_VIDEO_KEY = "offline=#test"\nOTHER=ignored\n',
                encoding='utf-8-sig')
            os.environ['TRIAL_ENABLE_AI'] = '0'
            runtime.load_video_env()
            self.assertEqual(os.environ['TRIAL_ENABLE_AI'], '0')
            self.assertEqual(os.environ['MARKETING_VIDEO_KEY'], 'offline=#test')
            self.assertNotIn('OTHER', os.environ)

    def test_long_queue_and_transient_errors(self):
        cfg=json.loads((runtime.ROOT/'config.example.json').read_text(encoding='utf8'))['cm_i2v']
        cfg['enabled']=True
        count=0
        statuses=[]
        def gateway(url,method='GET',*args,**kwargs):
            nonlocal count
            self.assertEqual(method,'GET')
            if url.endswith('/content'):return b'\0\0\0\x18ftypisom','video/mp4'
            count+=1
            if count==1:raise mb.ModelConnectionError('timeout')
            if count==2:raise mb.UpstreamHTTPError(503,'unavailable')
            return (b'{"status":"queued"}' if count<245 else b'{"status":"completed"}'),'application/json'
        with patch.dict(os.environ,{cm_i2v.KEY_ENV:'offline-only'}),patch.object(mb,'http',side_effect=gateway),patch.object(cm_i2v.STOP,'wait',return_value=False):
            raw=cm_i2v.make(cfg,{},lambda:self.fail('must not submit'),lambda _:self.fail('already has ticket'),lambda _:None,
                            resume_id='task_existing',on_status=lambda stage,pct:statuses.append((stage,pct)))
        self.assertEqual(count,245)
        self.assertIn('排队',statuses[2][0])
        self.assertEqual(raw[4:8],b'ftyp')

    def test_seedance(self):
        cfg=json.loads((runtime.ROOT/'config.example.json').read_text(encoding='utf8'))['cm_i2v']
        self.assertFalse(cfg['enabled'])
        cfg['enabled']=True
        base='https://api-cmrouter.congmaotech.com/v1/videos'
        ref='data:image/jpeg;base64,/9j/2Q=='
        video=b'\0\0\0\x18ftypisom'
        events=[]
        def gateway(url,method='GET',payload=None,headers=None,timeout=120):
            self.assertEqual(headers.get('Authorization'),'Bearer offline-only')
            if method=='POST':
                self.assertEqual(url,base)
                self.assertEqual(json.loads(payload),{
                    'model':'doubao-seedance-2-0-260128','input_reference':ref,
                    'prompt':'镜头推近','seconds':5,
                    'metadata':{'ratio':'16:9','resolution':'720p','generate_audio':False}})
                return b'{"id":"video_123","status":"queued"}','application/json'
            if url==base+'/video_123':
                return b'{"status":"completed"}','application/json'
            self.assertEqual(url,base+'/video_123/content')
            return video,'video/mp4'
        with patch.dict(os.environ,{cm_i2v.KEY_ENV:'offline-only'}),patch.object(mb,'http',side_effect=gateway):
            params={'prompt':'镜头推近','reference_data_url':ref}
            args=(cfg,params,lambda:events.append('submit'),events.append,events.append)
            self.assertEqual(cm_i2v.make(*args),video)
            self.assertEqual(cm_i2v.make(*args,resume_id='video_123'),video)
            self.assertEqual(events,['submit','video_123',1,1])

    def test_multi_reference_one_order(self):
        cfg=json.loads((runtime.ROOT/'config.example.json').read_text(encoding='utf8'))['cm_i2v']
        cfg['enabled']=True
        calls=[]
        def gateway(url,method='GET',data=None,*args,**kwargs):
            if method=='POST':
                calls.append(json.loads(data))
                return b'{"id":"one"}','application/json'
            if url.endswith('/content'):return b'0000ftypisom','video/mp4'
            return b'{"status":"completed"}','application/json'
        with patch.dict(os.environ,{cm_i2v.KEY_ENV:'offline-only'}),patch.object(mb,'http',side_effect=gateway):
            self.assertEqual(cm_i2v.spec(cfg)['max_references'],1)
            cfg.update(multi_reference_verified=True)
            cfg['request']['input_reference']='${reference_data_urls}'
            self.assertEqual(cm_i2v.spec(cfg)['max_references'],3)
            cm_i2v.make(cfg,dict(prompt='过程',reference_data_url='a',references=['a','b']),lambda:None,lambda _:None,lambda _:None)
            self.assertEqual([x['input_reference'] for x in calls],[['a','b']])

    def test_worker(self):
        # server.py binds a single test data directory on import.
        if __name__!='__main__':
            subprocess.run([sys.executable,'-B',str(Path(__file__).resolve()),'VideoIntegration.test_worker'],
                           check=True,timeout=110)
            return
        runtime.activate()
        with tempfile.TemporaryDirectory(prefix='merchant-i2v-offline-') as directory:
            root=Path(directory)
            state=root/'state';state.mkdir()
            cfg=json.loads((runtime.ROOT/'config.example.json').read_text(encoding='utf8'))
            self.assertFalse(cm_i2v.ready(cfg['cm_i2v']))
            # Fake protocol. No HTTP call can escape the stub.
            origin='https://'+cm_i2v.HOST
            spec={'enabled':True,'protocol_verified':True,'url':origin+'/TEST_ONLY/create','model':'TEST_ONLY',
                  'duration':4,'ratio':'16:9','resolution':'480p','mode':'json',
                  'request':{'fake_model':'${model}','fake_prompt':'${prompt}','fake_image':'${reference_data_url}'},
                  'poll':{'url':origin+'/TEST_ONLY/${job_id}','id_path':'fake_id','status_path':'fake_state',
                          'success':['done'],'failure':['failed'],'content_url':origin+'/TEST_ONLY/${job_id}/content'}}
            cfg['cm_i2v']=spec
            (state/'config.json').write_text(json.dumps(cfg))
            video=root/'offline-test-clip.mp4'
            subprocess.run(['ffmpeg','-loglevel','error','-f','lavfi','-i','color=c=blue:s=640x360:d=4:r=12',
                            '-c:v','libx264','-threads','1','-pix_fmt','yuv420p',str(video)],check=True,timeout=30)
            raw=video.read_bytes()
            sent=[];queries=[]
            def stub(url,method='GET',payload=None,headers=None,timeout=120):
                self.assertTrue(url.startswith(origin+'/TEST_ONLY/'))
                self.assertEqual(headers['Authorization'],'Bearer test-only-no-actual-key')
                if method=='POST':
                    sent.append(json.loads(payload))
                    return b'{"fake_id":"fake-ticket-001"}','application/json'
                queries.append(url)
                if len(queries)==1:raise mb.ModelError('offline simulated temporary interruption')
                if url.endswith('/content'):return raw,'video/mp4'
                return b'{"fake_state":"done"}','application/json'
            with patch.dict(os.environ,{'MARKETING_VIDEO_KEY':'test-only-no-actual-key'}), patch.object(mb,'http',side_effect=stub):
                self.assertTrue(cm_i2v.ready(spec))
                self.assertFalse(cm_i2v.ready({**spec,'url':'https://untrusted.example/submit'}))
                self.assertFalse(cm_i2v.ready({**spec,'request':{'fake_model':'${model}'}}))
                service=build_service(state,0,ai_enabled=True)
                base=f'http://127.0.0.1:{service.server_port}'
                thread=threading.Thread(target=service.serve_forever,daemon=True);thread.start()
                def client():
                    return request.build_opener(request.ProxyHandler({}),request.HTTPCookieProcessor(http.cookiejar.CookieJar()))
                def call(c,path,data=None,uid=None):
                    headers={'X-Trial-User':uid} if uid else {}
                    if data is not None:headers.update({'Content-Type':'application/json','Origin':base})
                    req=request.Request(base+path,data=json.dumps(data).encode() if data is not None else None,headers=headers)
                    try:res=c.open(req,timeout=20)
                    except error.HTTPError as e:res=e
                    with res:
                        body=res.read();return res.code,json.loads(body) if 'application/json' in res.headers.get('Content-Type','') else body
                def wait(a,jid,uid):
                    for _ in range(150):
                        code,job=call(a,'/api/jobs/'+jid,uid=uid)
                        self.assertEqual(code,200)
                        if job['status'] in ('failed','completed','cancelled'):return job
                        time.sleep(.05)
                    self.fail('worker did not finish')
                admin,a,b,anon=client(),client(),client(),client()
                try:
                    code,info=call(admin,'/api/trial/bootstrap',{'username':'adminlocaltest','password':'Isolated!Test123'})
                    self.assertEqual(code,200)
                    aid=info['user']['id']
                    unlimited={'id':aid,'enabled':True,'local_limit':20,'ai_limit':-1}
                    self.assertEqual(call(admin,'/api/trial/user',unlimited)[0],200)
                    self.assertEqual(service.db.consume(aid,'ai',1000001)['ai_used'],1000001)
                    self.assertTrue(call(admin,'/api/capabilities',uid=aid)[1]['cm_i2v']['can_submit'])
                    def merchant(c,name):
                        code=call(admin,'/api/trial/invite',{})[1]['code']
                        status,out=call(c,'/api/trial/register',{'username':name,'password':'Isolated!Test123','invite':code,'accept_terms':True})
                        self.assertEqual(status,200)
                        uid=out['user']['id']
                        self.assertEqual(call(admin,'/api/trial/user',{'id':uid,'enabled':True,'local_limit':20,'ai_limit':1})[0],200)
                        return uid
                    uid=merchant(a,'localtestmerchantA');other=merchant(b,'localtestmerchantB')
                    self.assertEqual(call(admin,'/api/trial/user',{**unlimited,'id':uid})[0],400)
                    photo=io.BytesIO();Image.new('RGB',(640,360),'#aa3322').save(photo,format='PNG')
                    payload={'shot_title':'成品展示','prompt':'稳定推近','subject':'招牌商品','image':'data:image/png;base64,'+base64.b64encode(photo.getvalue()).decode(),
                             'request_id':'offline-test-0001','client_store':'test-branch','confirm_cost':True}
                    self.assertEqual(call(anon,'/api/cm-i2v',payload)[0],401)
                    self.assertEqual(call(a,'/api/cm-i2v',payload,other)[0],401)
                    self.assertEqual(call(a,'/api/cm-i2v',{**payload,'confirm_cost':False},uid)[0],400)
                    self.assertEqual(len(sent),0)
                    self.assertTrue(call(a,'/api/capabilities',uid=uid)[1]['cm_i2v']['can_submit'])
                    code,receipt=call(a,'/api/cm-i2v',payload,uid)
                    self.assertEqual(code,202,receipt)
                    jid=receipt['id'];failed=wait(a,jid,uid)
                    self.assertEqual(failed['status'],'failed',failed)
                    self.assertTrue(failed['can_resume'])
                    self.assertEqual(len(sent),1)
                    self.assertTrue(sent[0]['fake_image'].startswith('data:image/jpeg;base64,'))
                    self.assertIn('稳定推近',sent[0]['fake_prompt'])
                    self.assertFalse(call(a,'/api/capabilities',uid=uid)[1]['cm_i2v']['can_submit'])
                    code,same=call(a,'/api/cm-i2v',payload,uid)
                    self.assertEqual(code,202,same);self.assertEqual(same['id'],jid)
                    self.assertEqual(call(a,'/api/cm-i2v',{**payload,'subject':'变更'},uid)[0],400)
                    self.assertEqual(call(b,'/api/jobs/'+jid,uid=other)[0],404)
                    code,_=call(a,'/api/jobs/'+jid+'/retry',{},uid);self.assertEqual(code,202)
                    done=wait(a,jid,uid);self.assertEqual(done['status'],'completed',done)
                    self.assertEqual(len(sent),1)
                    self.assertTrue(done['output']['model_generated'])
                    self.assertTrue(done['output']['requires_review'])
                    self.assertEqual(done['shot_title'],'成品展示')
                    self.assertEqual(done['camera_note'],'稳定推近')
                    self.assertTrue(any('静态' in t for t in done['output']['review_flags']))
                    self.assertEqual(done['output']['width'],640)
                    self.assertEqual(call(a,done['output']['video'],uid=uid),(200,raw))
                    self.assertEqual(call(b,done['output']['video'],uid=other)[0],404)
                    self.assertEqual(call(a,done['output']['reference'],uid=uid)[0],200)
                    self.assertEqual(call(b,done['output']['reference'],uid=other)[0],404)
                    self.assertEqual(call(a,'/api/jobs/'+jid+'/retry',{},uid)[0],400)
                    print('PASS offline protocol, auth, reference data, one charge, interrupted task resume, MP4 probe, cross-account access')
                finally:
                    service.shutdown();service.server_close();service.app.POOL.shutdown(wait=True);thread.join(2)

if __name__=='__main__':unittest.main(verbosity=2)
