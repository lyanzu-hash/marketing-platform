"""Unit tests for structured vision plans; no real provider calls."""
import unittest
from online_materials import OnlineMaterials, video_copy
from model_bridge import ModelError

# class is looked up by explicit import; fake bridge only controls result, not network.
class FakeBridge:
    def __init__(self, result): self.result=result;self.calls=[]
    def ready(self,kind): return kind=="text"
    def call(self,kind,params): self.calls.append((kind,params));return self.result

class Plan(unittest.TestCase):
    def test_video_copy(self):
        facts=dict(product='葡萄',price='19.9',unit='盒',focus='当天采摘',goal='商品介绍',confirmed=True)
        model=FakeBridge(dict(script='葡萄【价格】',brief='展示葡萄，字幕【价格】'))
        result=video_copy(facts,model)
        self.assertEqual(result,dict(script='葡萄每盒19.9元',brief='展示葡萄，字幕每盒19.9元'))
        self.assertEqual(len(model.calls),1)
        self.assertEqual(model.calls[0][0],'text')
        self.assertIn('当天采摘',model.calls[0][1]['prompt'])
        with self.assertRaises(ValueError): video_copy(dict(facts,confirmed=False),model)
        self.assertEqual(len(model.calls),1)
        with self.assertRaises(ModelError): video_copy(dict(facts,price=''),model)
        with self.assertRaises(ModelError): video_copy(facts,FakeBridge(dict(script='葡萄【价格】')))
        with self.assertRaises(ModelError): video_copy(facts,FakeBridge(dict(script='每盒99元',brief='葡萄')))
        self.assertEqual(video_copy(dict(facts,price=''),FakeBridge(dict(script='葡萄',brief='展示葡萄')))['script'],'葡萄')

    def test_plan(self):
        good={'observed':['圆形餐盘','红色菜品'],'risks':['确认分量'],'shots':[{'title':x,'camera':'缓慢展示原图主体'} for x in ('整体','细节','收尾')]}
        b=FakeBridge(good)
        service=object.__new__(OnlineMaterials);service.bridge=b
        data={'confirmed':True,'product':'红烧肉','industry':'餐饮','goal':'商品介绍','image':'unused-by-fake-bridge'}
        r=service.generate('video-plan',data)
        self.assertEqual(r,good);self.assertEqual(b.calls[0][0],'vision')
        self.assertIn('禁止编造',b.calls[0][1]['prompt'])
        with self.assertRaises(ValueError):service.generate('video-plan',{**data,'confirmed':False})
        with self.assertRaises(ValueError):service.generate('video-plan',{**data,'industry':'invalid'})
        self.assertEqual(len(b.calls),1)
        for bad in ({},{**good,'shots':good['shots'][:2]},{**good,'observed':'not-list'},{**good,'shots':[None]*3}):
            b.result=bad
            with self.assertRaises(ModelError):service.generate('video-plan',data)

if __name__=='__main__': unittest.main(verbosity=2)
