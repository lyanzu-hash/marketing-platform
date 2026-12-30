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


class HostedScreenTest(unittest.TestCase):
    def test_hosted(self):
        # The app binds server.py to a single data directory per process.
        import subprocess
        import sys
        subprocess.run([sys.executable, '-B', __file__, 'hosted'], check=True, timeout=45)


def hosted():
    import http.client
    import json
    import threading
    import trial_server
    from urllib.parse import urlsplit

    with tempfile.TemporaryDirectory() as folder:
        root = Path(folder)
        db = trial_server.account_store(root)
        db.create_admin('testadmin', 'TestOnly123')
        token, user = db.login('testadmin', 'TestOnly123', '127.0.0.1')
        host = 'merchant.example:3007'
        origin = 'https://' + host
        with trial_server.build_service(root, 0, public=origin) as server:
            app = server.app
            job = dict(id='b'*32, owner=user['id'], status='completed',
                       kind='cm_clip', request={'client_store':'7'})
            app.JOBS[job['id']] = job
            app.write(job, 'video.mp4', b'video')
            thread = threading.Thread(target=server.serve_forever, daemon=True)
            thread.start()

            def call(path, status=200, *, auth=False, action=None, headers=None):
                h = {'Host':host, 'X-Forwarded-Proto':'https', 'Origin':origin}
                if auth:
                    h['Cookie'] = server.RequestHandlerClass.cookie_name+'='+token
                    h['X-Trial-User'] = user['id']
                h.update(headers or {})
                body = None
                if action:
                    h['Content-Type'] = 'application/json'
                    body = json.dumps(dict(action=action, store='7', revision=int(action=='disable'),
                                           clips=[[job['id'], 'video.mp4', 0]]))
                c = http.client.HTTPConnection('127.0.0.1', server.server_port, timeout=8)
                try:
                    c.request('POST' if action else 'GET', path, body, h)
                    response = c.getresponse()
                    data = response.read()
                    assert response.status == status, (path, response.status, data[:150])
                    return data
                finally:
                    c.close()

            try:
                for page in ('/latest/desktop','/latest/mobile'):
                    assert b'"/lan-screen.js" data-hosted' in call(page, auth=True)
                assert '启用播放链接'.encode() in call('/lan-screen.js')
                api = '/api/lan-screen'
                call(api, 401, action='enable')
                call(api, 403, auth=True, action='enable', headers={'Origin':'https://other.example'})
                link = json.loads(call(api, auth=True, action='enable'))['url']
                assert link.startswith(origin+'/player/')
                player = urlsplit(link).path
                assert b'<video' in call(player)
                clip, = json.loads(call(player+'/list'))
                assert call(player+'/'+clip, 206, headers={'Range':'bytes=1-3'}) == b'ide'
                call(player+'/'+'0'*24+'.mp4', 404)
                call(api, auth=True, action='disable')
                for path in (player, player+'/list', player+'/'+clip):
                    call(path, 404)
            finally:
                server.shutdown()
                thread.join()


if __name__ == '__main__':
    import sys
    if sys.argv[1:] == ['hosted']:
        hosted()
    else:
        unittest.main()
