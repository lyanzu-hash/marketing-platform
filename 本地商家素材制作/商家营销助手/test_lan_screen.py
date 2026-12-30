import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import Mock

from lan_screen import install
from trial_store import TrialError


class ScreenTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        root = Path(tmp.name)
        self.clip = ['a'*32, 'video.mp4', 0]
        (root/'video.mp4').write_bytes(b'test')
        job = dict(owner='alice', status='completed', request={'client_store':'7'})
        app = SimpleNamespace(file=lambda j,n: root/n, JOBS={self.clip[0]:job})
        server = SimpleNamespace(app=app, RequestHandlerClass=object,share_url='http://lan/',
                                 db=SimpleNamespace(get_user=lambda uid:dict(enabled=True)))
        install(server,root)
        self.h = server.RequestHandlerClass()
        self.h.owner = 'alice'
        self.h.json = Mock()
        self.h.send_error = Mock()

    def update(self, action, revision=0, store='7'):
        self.h.manage(dict(store=store,action=action,revision=revision,clips=[self.clip]))
        return self.h.json.call_args.args[0]

    def test_acl(self):
        with self.assertRaises(TrialError):
            self.update('enable',store='8')
        self.h.owner='bob'
        with self.assertRaises(TrialError):
            self.update('enable')
        self.h.owner='alice'
        self.clip[1]='reference.png'
        with self.assertRaises(TrialError):
            self.update('enable')

    def test_revoke_and_expire(self):
        url=self.update('enable')['url'].replace('http://lan','')+'/list'
        self.h.read_screen(url)
        self.assertEqual(len(self.h.json.call_args.args[0]),1)
        self.clip[2]=1
        self.update('sync',1)
        self.h.read_screen(url)
        self.h.json.assert_called_with([])
        with self.assertRaises(TrialError):
            self.update('sync',1)
        self.update('disable',2)
        self.h.read_screen(url)
        self.h.send_error.assert_called_with(404)
        self.assertNotIn(self.update('enable',3)['url'].split('/')[-1],url)
