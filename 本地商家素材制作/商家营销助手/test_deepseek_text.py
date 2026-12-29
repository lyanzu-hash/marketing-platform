"""Offline routing tests. Never use a real service or key."""
import base64
import io
import json
import unittest
from unittest.mock import Mock, patch
from types import SimpleNamespace
from PIL import Image
import deepseek_text as ds
import live_chat
from lan_codex import LanCodex


class DeepSeekRouting(unittest.TestCase):
    def setUp(self):
        ds._CACHE.clear()
        self.addCleanup(ds._CACHE.clear)
        self.request=patch.object(ds.http.client,'HTTPSConnection').start().return_value
        patch.object(ds,'credential',return_value='test-offline').start()
        patch.object(ds,'enabled',return_value=True).start()
        self.addCleanup(patch.stopall)
        self.res=self.request.getresponse.return_value
        self.res.status=200
        self.reply=dict(reply='请看方案',subject='猫碗',size='16:9',channel='美团',seconds=10,roles=[],
                        options=[],prompt='展示猫碗',generate=False,
                        audio=dict(track='warm',scene=False,voice='marin',line=''))
        self.res.read.side_effect=lambda n:json.dumps(dict(choices=[dict(message=dict(content=json.dumps(self.reply)))])).encode()
        self.data=dict(creative=True,message='请写一条猫碗视频方案')
        self.worker=Mock()
        self.lan=LanCodex(SimpleNamespace(before_request=Mock(),models={}))

    def test_text(self):
        out=live_chat.infer(self.data,'test',self.worker)
        self.assertEqual(out['model'],ds.MODEL)
        self.worker.ask.assert_not_called()
        self.assertEqual(self.lan.guide(self.data,None)['model'],ds.MODEL)
        self.assertEqual(self.lan.call('text',{'prompt':'营销文案'}),self.reply)
        self.assertEqual(self.request.request.call_count,3)
        method,path,raw,headers=self.request.request.call_args.args
        self.assertEqual((method,path),('POST','/v1/chat/completions'))
        self.assertEqual(json.loads(raw)['model'],'deepseek-v4.1-flash')
        self.assertNotIn('test-offline',raw.decode())

    @staticmethod
    def image(color):
        buf=io.BytesIO()
        Image.new('RGB',(100,100),color).save(buf,'JPEG')
        return 'data:image/jpeg;base64,'+base64.b64encode(buf.getvalue()).decode()

    def test_photos(self):
        self.lan.owner=lambda: 'merchant-a'
        self.lan.executable=None
        self.reply['roles']=['外观']
        self.res.read.side_effect=lambda n:json.dumps({'choices':[{'message':{'content':json.dumps(
            {'observations':['红色猫碗']} if isinstance(json.loads(self.request.request.call_args.args[2])['messages'][1]['content'],list) else self.reply)}}]}).encode()
        data=dict(self.data,branchId='12',refs=[self.image('red')])
        for message in ('拍摄猫碗','改成温馨风格'):
            out=live_chat.infer(dict(data,message=message),'test',self.worker)
            self.assertEqual(out['roles'],['外观'])
        self.assertEqual(self.request.request.call_count,3)
        requests=[json.loads(c.args[2])['messages'][1]['content'] for c in self.request.request.call_args_list]
        self.assertTrue(requests[0][1]['image_url']['url'].startswith('data:image/jpeg;base64,'))
        self.assertNotIn('base64,',requests[1])
        self.assertIn('红色猫碗',requests[2])
        for _ in range(2):
            self.assertEqual(self.lan.guide(data,None)['model'],ds.MODEL)
        self.assertEqual(self.request.request.call_count,6)
        self.lan.owner=lambda:'merchant-b'
        self.lan.guide(data,None)
        self.lan.guide(dict(data,branchId='13'),None)
        self.assertEqual(self.request.request.call_count,10)
        self.worker.ask.assert_not_called()

    def test_video_group_cache(self):
        a,b,c=[self.image(color) for color in ('red','blue','yellow')]
        brief={'videoNotes':[{'note':'视频','pages':2},{'note':'','pages':1}],'imageCount':2}
        with patch.object(ds,'ask',side_effect=[{'observations':['片段','商品']},{'observations':['新片段']}]) as ask:
            see=lambda images:ds.observations(brief,images,('test','store'),None,None)
            self.assertEqual(see([a,b,c]),['片段','商品'])
            self.assertEqual(see([a,b,c]),['片段','商品'])
            self.assertEqual(see([b,a,c]),['新片段','商品'])
            self.assertEqual(ask.call_args.kwargs['images'],[b,a])
            self.assertEqual(ask.call_count,2)

    def test_rank(self):
        self.lan.owner=lambda:'merchant'
        self.lan.executable=None
        params=dict(prompt='选图',reference_data_url=self.image('green'),branchId='1',selection=(2,1))
        with patch.object(ds,'ask',side_effect=[{'indices':[8],'reason':'无效'},
                  {'indices':[2],'reason':'正面'},{'indices':[1],'reason':'侧面'}]) as ask:
            from model_bridge import ModelError
            with self.assertRaises(ModelError):
                self.lan.call('vision',params)
            for _ in range(2):
                self.assertEqual(self.lan.call('vision',params)['indices'],[2])
            self.assertEqual(self.lan.call('vision',dict(params,prompt='改选侧面'))['indices'],[1])
            self.assertEqual(ask.call_count,3)

    def test_cache_lifecycle(self):
        group=[('photo','a'),('photo','b')]
        loader=Mock(return_value=['A','B'])
        with patch.object(ds.time,'monotonic',return_value=10) as clock:
            self.assertEqual(ds._cached('test',group,loader),['A','B'])
            self.assertEqual(ds._cached('test',group[::-1],loader),['B','A'])
            loader.assert_called_once()
            clock.return_value=4000
            ds._cached('test',group,loader)
            self.assertEqual(loader.call_count,2)

    def test_errors(self):
        self.res.status=503
        with self.assertRaisesRegex(ds.TextError,'503'):
            live_chat.infer(self.data,'test',self.worker)
        self.worker.ask.assert_not_called()
        self.assertNotIn('DEEPSEEK_API_KEY',live_chat.chat_environment())

    def test_advice(self):
        self.reply={k:'门店好物' for k in live_chat.ADVICE_FIELDS}
        brief=dict(industry='宠物',photos=1,seconds=10)
        self.assertEqual(live_chat.home_advice(brief,self.worker),self.reply)
        self.assertEqual(self.lan.guide(brief,None,home=True),self.reply)
        self.worker.ask.assert_not_called()
