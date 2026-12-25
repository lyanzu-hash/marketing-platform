"""Offline contract tests for LAN and personal photo ranking."""
import base64
import io
import unittest
from unittest.mock import Mock
from PIL import Image
from online_materials import select_photos, OnlineMaterials, ModelError


class PhotoSelection(unittest.TestCase):
    def setUp(self):
        out=io.BytesIO()
        Image.new('RGB',(1700,1360),'white').save(out,'JPEG')
        self.payload=dict(confirmed=True,count=20,limit=3,goal='突出商品细节',
                          image='data:image/jpeg;base64,'+base64.b64encode(out.getvalue()).decode())

    def test_vision(self):
        service=Mock()
        service.bridge.call.return_value=dict(indices=[20,3,11],reason='角度互补')
        result=OnlineMaterials.generate(service,'select-photos',self.payload)
        self.assertEqual(result['indices'],[20,3,11])
        service.bridge.call.assert_called_once()
        kind,args=service.bridge.call.call_args.args
        self.assertEqual(kind,'vision')
        self.assertEqual(args['reference_data_url'],self.payload['image'])
        self.assertIn(self.payload['goal'],args['prompt'])

    def test_before_call(self):
        rank=Mock()
        for change in [dict(count=21),dict(count=0),dict(limit=4),dict(confirmed=False)]:
            with self.assertRaises(ValueError):
                select_photos({**self.payload,**change},rank)
        rank.assert_not_called()

    def test_bad_response(self):
        for indices in [[],[0],[21],[1,2,3,4],[2,2],[True],['3']]:
            with self.assertRaises(ModelError):
                select_photos(self.payload,lambda *_:dict(indices=indices,reason='理由'))
        self.payload['limit']=1
        with self.assertRaises(ModelError):
            select_photos(self.payload,lambda *_:dict(indices=[1,2],reason='理由'))
