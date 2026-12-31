"""Offline checks using only temporary, synthetic settings."""
import os
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

import deepseek_text
import lan_codex
import lan_server
import live_chat
import runtime
import video_key
import workbench_images


class MerchantEnv(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        folder = Path(temp.name)
        for scope in (patch.object(runtime, 'ROOT', folder),
                      patch.object(lan_server, 'ROOT', folder),
                      patch.object(workbench_images, 'FILE', folder/'workbench.dpapi'),
                      patch.dict(os.environ, clear=True)):
            scope.start()
            self.addCleanup(scope.stop)
        self.env = folder/'.env'
        self.env.write_text(
            '# sample\nDEEPSEEK_API_KEY="dummy=#ds"\nOPENAI_API_KEY=offline-openai\n'
            "MARKETING_VIDEO_KEY='offline-video'\nMERCHANT_IMAGE_BASIC=ZGVtbzpwYXNzMQ==\n"
            'UNRELATED=ignored\n', encoding='utf-8-sig')

    def test_personal_and_lan_without_dpapi(self):
        for setup in (runtime.load_merchant_env, lan_server.configure_credentials):
            with self.subTest(setup=setup.__name__), patch.dict(os.environ, clear=True), \
                    patch.object(video_key, 'load', side_effect=AssertionError('unexpected DPAPI access')):
                setup()
                self.assertEqual(deepseek_text.credential(), 'dummy=#ds')
                self.assertEqual(os.environ['OPENAI_API_KEY'], 'offline-openai')
                self.assertEqual(os.environ['MARKETING_VIDEO_KEY'], 'offline-video')
                bridge = SimpleNamespace(models={})
                self.assertTrue(workbench_images.install(bridge))
                self.assertEqual(os.environ[workbench_images.ENV], 'ZGVtbzpwYXNzMQ==')
                for kind in ('image', 'image_edit'):
                    self.assertEqual(bridge.models[kind]['api_key_env'], workbench_images.ENV)
                self.assertNotIn('UNRELATED', os.environ)
                for child in (live_chat.chat_environment(), lan_codex.isolated_env()):
                    self.assertTrue(set(runtime.MERCHANT_ENV).isdisjoint(child))

    def test_process_wins_and_blank_uses_encrypted_fallback(self):
        self.env.write_text('MERCHANT_IMAGE_BASIC=\nOPENAI_API_KEY=from-file\n', encoding='utf8')
        os.environ['OPENAI_API_KEY'] = 'existing'
        runtime.load_merchant_env()
        self.assertEqual(os.environ['OPENAI_API_KEY'], 'existing')
        workbench_images.FILE.touch()
        with patch.object(video_key, 'load', return_value='offline-workbench'):
            self.assertTrue(workbench_images.install(SimpleNamespace(models={})))
        self.assertEqual(os.environ[workbench_images.ENV], 'offline-workbench')

    def test_trial_edit_isolated(self):
        bridge=SimpleNamespace(models={'image':'unchanged','image_edit':'old'})
        workbench_images.FILE.touch()
        self.assertFalse(workbench_images.install_trial_edit(bridge))
        self.assertEqual(bridge.models,{'image':'unchanged'})
        os.environ.update(WORKBENCH_USER='demo',WORKBENCH_PASSWORD='pass1')
        self.assertTrue(workbench_images.install_trial_edit(bridge))
        self.assertEqual(os.environ[workbench_images.ENV],'ZGVtbzpwYXNzMQ==')
        self.assertEqual(bridge.models['image'],'unchanged')
        self.assertTrue(bridge.models['image_edit']['url'].endswith('/v1/images/edits'))
        self.assertNotIn('pass1',str(bridge.models))

    def test_standalone_stays_video_only(self):
        runtime.load_video_env()
        self.assertEqual(set(os.environ), {'MARKETING_VIDEO_KEY'})
