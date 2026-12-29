"""Local tests. No real account, model access or generation requests."""
from http.client import HTTPConnection
import json
from pathlib import Path
import threading
import unittest
from unittest.mock import patch
from types import SimpleNamespace
import live_chat as chat


class LocalChat(unittest.TestCase):
    def setUp(self):
        disabled = patch.object(chat.ds, 'enabled', return_value=False)
        disabled.start()
        self.addCleanup(disabled.stop)

    def test_store_industry_context(self):
        data=dict(creative=True,message='想做一段视频')
        self.assertEqual(chat.context(dict(data,industry='宠物店'))['industry'],'宠物店')
        self.assertEqual(chat.context(dict(data,industry='餐饮'))['industry'],'餐饮')
        self.assertEqual(chat.context(data)['industry'],'')
        with self.assertRaises(ValueError):
            chat.context(dict(data,industry='x'*33))

    def test_home_advice(self):
        def ask(model,rules,schema,parts,preview):
            self.assertEqual(len(parts),1)
            brief=json.loads(parts[0]['text'])
            self.assertEqual(brief['product'],'牛肉')
            self.assertNotIn('refs',brief)
            return dict.fromkeys(chat.ADVICE_FIELDS,'近景')
        worker=SimpleNamespace(ask=ask)
        data=dict(industry='餐饮',product='牛肉',seconds=6,photos=2,refs=['secret'])
        self.assertEqual(chat.home_advice(data,worker)['opening'],'近景')
        with self.assertRaises(ValueError):
            chat.home_advice(dict(data,seconds=0),worker)

    def test_video_groups(self):
        data=dict(creative=True,message='介绍商品',refs=['a','b'],videoPages=[['c','d'],[]],
                  videoNotes=['10秒，使用场景',''])
        self.assertEqual(chat.reference_pages(data),[['a','c','d'],['b']])
        payload=chat.context(data)
        self.assertEqual(payload['imageCount'],2)
        self.assertEqual(payload['videoNotes'][0]['pages'],3)
        with self.assertRaises(ValueError):
            chat.context(dict(data,videoPages=[['c']*4,[]]))
        with self.assertRaises(ValueError):
            chat.context(dict(data,videoNotes=['bad']))

    def test_streaming_image_order(self):
        def photo(color):
            output=chat.io.BytesIO()
            chat.Image.new('RGB',(8,8),color).save(output,'JPEG')
            return 'data:image/jpeg;base64,'+chat.base64.b64encode(output.getvalue()).decode()
        refs=[photo('red'),photo('blue')]
        previews=[]
        def ask(model,rules,schema,parts,preview):
            self.assertEqual(parts[0]['type'],'text')
            colors=[]
            for part in parts[1:]:
                with chat.Image.open(chat.io.BytesIO(chat.base64.b64decode(part['url'].split(',')[1]))) as im:
                    r,_,b=im.getpixel((0,0))
                    colors.append('red' if r>b else 'blue')
            self.assertEqual(colors,['red','blue'])
            preview('先拍')
            result=dict.fromkeys(chat.FIELDS,'')
            result.update(reply='先拍第一张',seconds=0,roles=['红色','蓝色'],options=[])
            return result
        with patch.object(chat.subprocess,'run') as legacy:
            data=dict(creative=True,refs=refs,message='请描述图片')
            result=chat.infer(data,'test',SimpleNamespace(ask=ask),previews.append)
            self.assertEqual(result['images'],2)
            self.assertEqual(previews,['先拍'])
            legacy.assert_not_called()

    def test_only_same_origin_consultation(self):
        with chat.ThreadingHTTPServer(('127.0.0.1',0),chat.ChatHandler) as srv:
            srv.host='127.0.0.1:'+str(srv.server_port)
            srv.token='test'
            srv.executable='test'
            srv.slot=threading.BoundedSemaphore(1)
            thread=threading.Thread(target=srv.serve_forever,daemon=True)
            thread.start()
            def status(path,token='test',origin='http://'+srv.host):
                with_connection=HTTPConnection('127.0.0.1',srv.server_port,timeout=3)
                try:
                    with_connection.request('POST',path,b'{}',{'Origin':origin,'X-Chat-Token':token,'Content-Type':'application/json'})
                    return with_connection.getresponse().status
                finally:
                    with_connection.close()
            try:
                with patch.object(chat,'infer',return_value={'reply':'ok'}) as infer:
                    self.assertEqual(status('/api/cm-i2v'),404)
                    self.assertEqual(status('/api/jobs'),404)
                    self.assertEqual(status('/api/consultation','wrong'),403)
                    self.assertEqual(status('/api/consultation',origin='https://example.org'),403)
                    infer.assert_not_called()
                    self.assertEqual(status('/api/consultation'),200)
                    infer.assert_called_once()
            finally:
                srv.shutdown()
                thread.join()

    def test_ephemeral_images_and_history(self):
        buffer=chat.io.BytesIO()
        chat.Image.new('RGB',(8,8)).save(buffer,'JPEG')
        ref='data:image/jpeg;base64,'+chat.base64.b64encode(buffer.getvalue()).decode()
        data=dict(creative=True,refs=[ref,ref],message='比较两张图片',history=[dict(role='user',text='你好')])
        files=[]
        def run(args,**kw):
            self.assertNotIn('MARKETING_VIDEO_KEY',kw['env'])
            self.assertNotIn('offline-video',kw['env'].values())
            self.assertEqual(json.loads(kw['input'].decode()[len(chat.INSTRUCTIONS):])['history'],data['history'])
            self.assertIn('--ephemeral',args)
            self.assertIn('read-only',args)
            files.extend(Path(args[i+1]) for i,arg in enumerate(args) if arg=='--image')
            self.assertEqual(len(files),2)
            self.assertTrue(all(f.exists() for f in files))
            output=dict.fromkeys(chat.FIELDS,'')
            output.update(reply='回答',roles=['成品','厨房'],options=[],seconds=0)
            Path(args[args.index('--output-last-message')+1]).write_text(json.dumps(output))
            return SimpleNamespace(returncode=0)
        with patch.dict(chat.os.environ,MARKETING_VIDEO_KEY='offline-video',OPENAI_API_KEY='offline-video'), \
             patch.object(chat.subprocess,'run',side_effect=run) as mocked:
            self.assertEqual(chat.infer(data,'test')['images'],2)
            mocked.assert_called_once()
            self.assertTrue(all(not f.exists() for f in files))
            with self.assertRaises(ValueError):
                chat.infer(dict(data,refs=[ref]*4),'test')
            mocked.assert_called_once()

