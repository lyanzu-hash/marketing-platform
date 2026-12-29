"""Run as a standalone test process, with a temporary DB and offline gateway."""
import base64
import io
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import time
import unittest
from unittest.mock import patch
from types import SimpleNamespace
from threading import RLock

from PIL import Image
import live_video
import model_bridge as bridge
import runtime
import video_key


@unittest.skipUnless(os.name=='nt','Current-user DPAPI')
class SavedVideoKey(unittest.TestCase):
    def test_restart_replace_clear_and_damage(self):
        with tempfile.TemporaryDirectory() as folder, patch.dict(os.environ,clear=True):
            app=SimpleNamespace(DATA_ROOT=Path(folder),SETTINGS={},JOBS={},LOCK=RLock(),ModelError=bridge.ModelError,
                has_media_tools=lambda:False,i2v_spec=lambda:{'available':False},cm_i2v=SimpleNamespace(multi=lambda cfg:False))
            def restart():
                os.environ.pop(live_video.KEY,None)
                return live_video.VideoOrders(app)
            service=restart()
            first='offline-video-example'
            video_key.save(service.key_file,first)
            service=restart()
            info=service.info()
            self.assertTrue(info['configured'] and service.saved)
            self.assertNotIn(first,str(info))
            self.assertNotIn('configure',live_video.ACTIONS)
            path=service.key_file
            original=path.read_bytes()
            self.assertNotIn(first.encode(),original)
            service=restart()
            self.assertEqual(os.environ[live_video.KEY],first)
            self.assertTrue(service.saved)
            with patch.object(video_key,'_dpapi',side_effect=OSError), self.assertRaises(ValueError):
                video_key.save(path,'replacement-key')
            self.assertEqual(path.read_bytes(),original)
            self.assertEqual(os.environ[live_video.KEY],first)
            video_key.save(path,'replacement-key')
            self.assertEqual(video_key.load(path),'replacement-key')
            os.environ[live_video.KEY]='environment-key'
            self.assertTrue(live_video.VideoOrders(app).managed)
            self.assertEqual(os.environ[live_video.KEY],'environment-key')
            path.write_bytes(b'bad')
            service=restart()
            self.assertTrue(service.key_error)
            self.assertFalse(service.info()['configured'])
            video_key.save(path,first)
            self.assertTrue(restart().enabled)
            path.unlink()
            self.assertFalse(path.exists())
            self.assertFalse(restart().info()['configured'])


class Orders(unittest.TestCase):
    def test_preview_orders(self):
        if __name__!='__main__':
            # server.py binds its DB at import, so keep this fixture out of the trial process.
            subprocess.run([sys.executable,'-B',str(Path(__file__).resolve())],check=True,timeout=70)
            return
        with tempfile.TemporaryDirectory() as directory, patch.dict(os.environ), patch.object(bridge,'http') as http:
            os.environ.pop('MARKETING_VIDEO_KEY',None)
            runtime.TRIAL_DATA=Path(directory)
            try:
                import server as app
            finally:
                del runtime.TRIAL_DATA
            self.assertEqual(app.DB.parent,Path(directory))
            sample=Path(directory)/'sample.mp4'
            subprocess.run(['ffmpeg','-loglevel','error','-f','lavfi','-i','color=c=blue:s=640x360:d=4:r=12',
                            '-c:v','libx264','-threads','1','-pix_fmt','yuv420p',str(sample)],check=True,timeout=30)
            calls=[]
            def stub(url,method='GET',data=None,*a,**kw):
                if method=='POST':
                    calls.append(json.loads(data))
                    return b'{"id":"task-test","status":"queued"}','application/json'
                if url.endswith('/content'):return sample.read_bytes(),'video/mp4'
                if http.call_count==2:raise bridge.ModelError('interrupted for test')
                return b'{"status":"completed"}','application/json'
            http.side_effect=stub
            service=live_video.VideoOrders(app)
            call=service.dispatch
            self.assertFalse(call('info',{})['configured'])
            os.environ[live_video.KEY]='only-test-offline'
            service=live_video.VideoOrders(app)
            call=service.dispatch
            info=call('info',{})
            self.assertEqual(round(info['rates']['720p']*4,2),3.97)
            self.assertEqual(round(info['rates']['480p']*4,2),1.77)
            self.assertTrue(info['photos'],info)
            self.assertTrue(info['text'],info)
            self.assertNotIn('only-test-offline',str(info))
            buf=io.BytesIO()
            Image.new('RGB',(600,480)).save(buf,'JPEG')
            ref='data:image/jpeg;base64,'+base64.b64encode(buf.getvalue()).decode()
            body=dict(request_id='live_'+'a'*32,subject='测试',prompt='展示水果',ratio='16:9',duration=4,refs=[ref])
            with self.assertRaises(ValueError):call('submit',body)
            body['confirm_cost']=True
            with self.assertRaises(ValueError):call('submit',dict(body,refs=[ref,ref]))
            http.assert_not_called()
            def wait():
                for _ in range(180):
                    state=call('status',dict(request_id=body['request_id']))
                    if state['status'] in ('failed','completed'):return state
                    time.sleep(.05)
                self.fail('timeout')
            call('submit',body)
            call('submit',body)
            self.assertTrue(wait()['can_resume'])
            call('resume',dict(request_id=body['request_id']))
            self.assertTrue(wait()['has_video'])
            self.assertEqual(call('download',body).read_bytes(),sample.read_bytes())
            self.assertEqual(len(calls),1)
            self.assertFalse(calls[0]['metadata']['generate_audio'])
            service.cfg=live_video.seedance_references(service.cfg)
            service.update()
            self.assertEqual(call('info',{})['max_images'],3)
            with self.assertRaises(ValueError):
                call('submit',dict(body,request_id='live_'+'c'*32,refs=[ref]*4))
            body.update(request_id='live_'+'c'*32,refs=[ref,ref],sound=True,client_store='17')
            call('submit',body)
            call('submit',body)
            self.assertTrue(wait()['has_video'])
            self.assertEqual(len(calls),2)
            sent=calls[-1]
            self.assertNotIn('input_reference',sent)
            self.assertEqual(sent['seconds'],4)
            self.assertTrue(sent['metadata']['generate_audio'])
            self.assertEqual([v['role'] for v in sent['metadata']['content']],['reference_image']*2)
            body.update(request_id='live_'+'b'*32,refs=[],sound=False)
            call('submit',body)
            result=wait()
            self.assertTrue(result['has_video'],result)
            history=call('history',dict(pending=body['request_id']))
            self.assertEqual(history['counts']['completed'],3)
            self.assertTrue(history['matched'])
            with self.assertRaises(ValueError):call('download',dict(body,version='soundtrack'))
            app.file(history['jobs'][0],'soundtrack.mp4').write_bytes(b'alternate')
            self.assertTrue(call('history',{})['jobs'][0]['has_soundtrack'])
            self.assertEqual(call('download',dict(body,version='soundtrack')).read_bytes(),b'alternate')
            self.assertEqual(call('download',body).read_bytes(),sample.read_bytes())
            self.assertTrue(all(j['has_video'] and 'video' not in j['output'] for j in history['jobs']))
            self.assertEqual(call('history',dict(store='17'))['counts']['all'],2)
            self.assertEqual(call('history',dict(store='18'))['jobs'],[])
            self.assertEqual(call('history',dict(group='active'))['jobs'],[])
            self.assertEqual(len(calls),3)
            self.assertFalse(calls[2]['generate_audio'])
            body['audio']=dict(track='warm',voice='marin',line='看看新鲜水果。',voiceVol=80,musicVol=55,scene=False,voiceConsent=True)
            for letter,refs in [('d',[]),('e',[ref])]:
                body.update(request_id='live_'+letter*32,refs=refs)
                call('submit',body)
                state=wait()
                self.assertTrue(state['has_video'])
                self.assertIn('未返回音轨',state['sound_notice'])
                self.assertTrue((calls[-1]['metadata'] if refs else calls[-1])['generate_audio'])
                self.assertIn('看看新鲜水果。',calls[-1]['prompt'])
                self.assertIn('温馨轻快',calls[-1]['prompt'])
            self.assertEqual(len(calls),5)
            self.assertNotIn('configure',live_video.ACTIONS)


if __name__=='__main__':
    unittest.main()

