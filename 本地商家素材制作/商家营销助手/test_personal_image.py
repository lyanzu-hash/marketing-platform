"""Offline personal image orders. Only a stub bridge and a temporary store are used."""
import io
import json
import tempfile
import threading
import unittest
from http.client import HTTPConnection
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import Mock

from PIL import Image

import live_chat as chat


class PersonalImage(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        sample = io.BytesIO()
        Image.new('RGB', (48, 48), 'blue').save(sample, 'PNG')
        self.bridge = Mock(models={'image': {'api_key_env': chat.workbench_images.ENV}})
        self.bridge.ready.return_value = True
        self.bridge.call.return_value = sample.getvalue()
        app = SimpleNamespace(DATA_ROOT=Path(temp.name), BRIDGE=self.bridge)
        self.video = SimpleNamespace(allowed=True, workbench_images=True, app=app)
        self.order = dict(store='5', request_id='test_image_order_01', confirmed=True,
                          prompt='一盒草莓，白色背景', size='1024x1024')
        self.download = dict(store='5', request_id=self.order['request_id'], download=True)

    def test_only_configured_workbench_can_generate(self):
        self.video.workbench_images = False
        self.assertEqual(chat.generate_image(self.order, self.video)[0], 503)
        self.video.workbench_images = True
        self.bridge.models['image']['api_key_env'] = 'OPENAI_API_KEY'
        self.assertEqual(chat.generate_image(self.order, self.video)[0], 503)
        self.bridge.call.assert_not_called()

    def test_requires_explicit_confirmation_and_valid_input(self):
        for change in (dict(confirmed=False), dict(confirmed=1), dict(prompt='   '),
                       dict(prompt='x'*1201), dict(size='invalid'), dict(request_id='bad'),
                       dict(store=''), dict(download=False)):
            with self.subTest(field=next(iter(change))):
                self.assertEqual(chat.generate_image({**self.order, **change}, self.video)[0], 400)
        self.bridge.call.assert_not_called()

    def test_order_replay_download_and_store_isolation(self):
        self.assertEqual(chat.generate_image(self.download, self.video)[0], 404)
        result = chat.generate_image(self.order, self.video)
        self.assertEqual(result[0], 200)
        self.assertTrue(result[2].startswith('image/'))
        with Image.open(io.BytesIO(result[1])) as image:
            image.verify()
        self.assertEqual(chat.generate_image(self.order, self.video), result)
        self.assertEqual(chat.generate_image(self.download, self.video), result)
        self.assertEqual(chat.generate_image(dict(self.download, store='6'), self.video)[0], 404)
        self.assertEqual(chat.generate_image(dict(self.order, store='6'), self.video)[0], 409)
        self.assertEqual(chat.generate_image(dict(self.order, prompt='一盒蓝莓'), self.video)[0], 409)
        self.bridge.call.assert_called_once()
        kind, params = self.bridge.call.call_args.args
        self.assertEqual(kind, 'image')
        self.assertIn(self.order['prompt'], params['prompt'])
        self.assertEqual(params['size'], self.order['size'])

    def test_quota_rejection_cannot_rebill(self):
        self.bridge.call.side_effect = chat.ImageQuotaError(429, 'private upstream message')
        status, body = chat.generate_image(self.order, self.video)
        self.assertEqual(status, 429)
        self.assertNotIn('private upstream message', body['error'])
        self.assertEqual(chat.generate_image(self.download, self.video)[0], 410)
        self.assertEqual(chat.generate_image(self.order, self.video)[0], 410)
        self.bridge.call.assert_called_once()

    def test_uncertain_result_never_reissues_order(self):
        self.bridge.call.side_effect = TimeoutError('offline test')
        self.assertEqual(chat.generate_image(self.order, self.video)[0], 502)
        self.assertEqual(chat.generate_image(self.order, self.video)[0], 409)
        self.assertEqual(chat.generate_image(self.download, self.video)[0], 409)
        self.bridge.call.assert_called_once()

    def test_same_origin_and_chat_token(self):
        with chat.ThreadingHTTPServer(('127.0.0.1', 0), chat.ChatHandler) as server:
            server.host = '127.0.0.1:' + str(server.server_port)
            server.token = 'test'
            server.video = self.video
            thread = threading.Thread(target=server.serve_forever, daemon=True)
            thread.start()
            try:
                origin = 'http://' + server.host
                for source, token, expected in [('https://example.org', 'test', 403),
                                                (origin, 'wrong', 403), (origin, 'test', 200)]:
                    conn = HTTPConnection(server.host, timeout=3)
                    try:
                        conn.request('POST', '/api/generate-image', json.dumps(self.order),
                                     {'Origin': source, 'X-Chat-Token': token, 'Content-Type': 'application/json'})
                        response = conn.getresponse()
                        self.assertEqual(response.status, expected)
                        if expected == 200:
                            self.assertEqual(response.headers.get_content_type(), 'image/png')
                            self.assertEqual(response.read(), self.bridge.call.return_value)
                        else:
                            self.bridge.call.assert_not_called()
                    finally:
                        conn.close()
                self.bridge.call.assert_called_once()
            finally:
                server.shutdown()
                thread.join()


if __name__ == '__main__':
    unittest.main()
