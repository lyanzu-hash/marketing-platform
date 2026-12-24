"""Unit tests for structured vision plans; no real provider calls."""
import unittest
from online_materials import OnlineMaterials
from model_bridge import ModelError

# class is looked up by explicit import; fake bridge only controls result, not network.
class FakeBridge:
    def __init__(self, result): self.result=result;self.calls=[]
    def call(self,kind,params): self.calls.append((kind,params));return self.result

class Plan(unittest.TestCase):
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
