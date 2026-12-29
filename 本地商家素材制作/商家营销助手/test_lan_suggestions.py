import base64
import io
import unittest
from unittest.mock import Mock,patch
from PIL import Image
import consultation


class LanSuggestions(unittest.TestCase):
    def test_photo_options_and_roles(self):
        buf = io.BytesIO()
        Image.new('RGB', (8, 8), 'green').save(buf, 'JPEG')
        photo = 'data:image/jpeg;base64,' + base64.b64encode(buf.getvalue()).decode()
        bridge = Mock()
        bridge.call.return_value = dict(reply='想突出什么？', subject='猫碗', next='style',
            options=['完整外观', '使用场景'], roles=['碗身外观', '底座细节'])
        reply = consultation.interpret(bridge, dict(creative=True, message='怎么拍？',
            seconds=8, refs=[photo, photo]))
        self.assertEqual(bridge.call.call_args.args[0], 'vision')
        self.assertEqual(reply['options'], ['完整外观', '使用场景'])
        self.assertEqual(reply['roles'], ['碗身外观', '底座细节'])
        self.assertEqual(reply['next'], 'style')
        self.assertFalse(reply['prompt'])

    def test_update_preserves_context(self):
        bridge = Mock()
        bridge.call.return_value = dict(reply='已修改', next='ready', prompt='横屏无字幕，小猫走近')
        reply = consultation.interpret(bridge, dict(creative=True, message='小猫走近',
            draft='横屏无字幕', history='商家：青柚高脚猫碗', seconds=8))
        prompt = bridge.call.call_args.args[1]['prompt']
        for text in ('横屏无字幕', '青柚高脚猫碗', '小猫走近'):
            self.assertIn(text, prompt)
        self.assertEqual(reply['prompt'], '横屏无字幕，小猫走近')
        self.assertEqual(reply['options'], [])

class LanDirectorContract(unittest.TestCase):
    def setUp(self):
        offline=patch('deepseek_text.enabled',return_value=False)
        offline.start()
        self.addCleanup(offline.stop)
        from lan_codex import LanCodex
        self.base = Mock(models={})
        self.bridge = LanCodex(self.base)
        self.bridge.executable = 'offline-test'
        self.worker = self.bridge.workers[-1]
        self.data = dict(creative=True, message='怎么拍？', history=[
            dict(role='user' if i%2==0 else 'assistant',text=str(i)+'猫'*240) for i in range(16)])
        self.result = dict(reply='想拍哪种？',subject='猫碗',channel='',size='',seconds=0,prompt='',
                           options=['猫咪用餐','釉面特写'],roles=[],generate=False)

    def test_stream_and_context(self):
        import json
        seen=[]
        def ask(model,rules,schema,parts,emit):
            self.assertEqual(json.loads(parts[0]['text'])['history'],self.data['history'])
            self.assertIn('generate',schema['required'])
            emit('想拍')
            return self.result
        self.worker.ask=ask
        reply=self.bridge.guide(self.data,seen.append)
        self.assertEqual(seen,['想拍'])
        self.assertEqual(reply['options'],self.result['options'])
        self.assertFalse(reply['generate'])
        self.base.before_request.assert_called_once_with('text')

    def test_explicit_approval_needs_existing_draft(self):
        self.worker.ask=Mock(return_value=dict(self.result,generate=True))
        self.assertFalse(self.bridge.guide(self.data,None)['generate'])
        self.assertTrue(self.bridge.guide(dict(self.data,draft='展示猫碗'),None)['generate'])

    def test_home_uses_text_only(self):
        self.worker.ask=Mock(return_value=dict(title='高脚碗',reply='近景',opening='推近',detail='釉面',ending='全景'))
        result=self.bridge.guide(dict(photos=2,seconds=8,product='高脚碗',refs=['private']),None,home=True)
        self.assertEqual(result['detail'],'釉面')
        self.assertNotIn('private',str(self.worker.ask.call_args))
        self.base.before_request.assert_called_once_with('text')

    def test_retry_after_failure(self):
        self.worker.ask=Mock(side_effect=[RuntimeError('test'),self.result])
        with self.assertRaises(RuntimeError):
            self.bridge.guide(self.data,None)
        self.assertEqual(self.bridge.guide(self.data,None)['subject'],'猫碗')
