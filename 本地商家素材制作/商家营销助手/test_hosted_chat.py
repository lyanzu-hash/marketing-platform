"""Isolated hosted consultation, no real credentials or model calls."""
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

class HostedChatTest(unittest.TestCase):
    def test_hosted(self):
        # The app binds server.py to a single data directory per process.
        import subprocess
        import sys
        subprocess.run([sys.executable, '-B', __file__, 'hosted'], check=True, timeout=45)


def hosted():
    import http.client
    import json
    import threading
    import os
    os.environ.update(DEEPSEEK_API_KEY='offline-test',TRIAL_GLOBAL_AI_DAILY_LIMIT='20')
    import trial_server
    import deepseek_text as ds

    with tempfile.TemporaryDirectory() as folder:
        root = Path(folder)
        db = trial_server.account_store(root)
        uid = db.create_admin('testadmin', 'TestOnly123')['id']
        db.update_user(uid,uid,True,10,2)
        token, _ = db.login('testadmin', 'TestOnly123', '127.0.0.1')
        host = 'merchant.example:3007'
        origin = 'https://' + host
        with trial_server.build_service(root, 0, public=origin, ai_enabled=True) as server:

            thread = threading.Thread(target=server.serve_forever, daemon=True)
            thread.start()
            def request(path, payload=None, status=200):
                h = {'Host':host, 'X-Forwarded-Proto':'https', 'Origin':origin,
                     'Cookie':server.RequestHandlerClass.cookie_name+'='+token,
                     'X-Trial-User':uid, 'Content-Type':'application/json'}
                c = http.client.HTTPConnection('127.0.0.1',server.server_port,timeout=10)
                try:
                    c.request('POST' if payload else 'GET',path,json.dumps(payload) if payload else None,h)
                    r = c.getresponse()
                    raw = r.read().decode()
                    assert r.status == status,(r.status,raw[:100])
                    return raw
                finally:
                    c.close()
            try:
                path='/api/consultation'
                payload=dict(creative=True,director=True,message='给橘子写一条广告')
                for page in ('/latest/desktop','/latest/mobile'):
                    html=request(page)
                    assert '"hosted_deepseek": true' in html and '开启 DeepSeek 识图与对话' in html
                with patch.object(ds.http.client,'HTTPSConnection') as conn:
                    res=conn.return_value.getresponse.return_value
                    res.status=200
                    answer=dict(reply='展示橘子',subject='橘子',size='16:9',channel='门店屏幕',
                                seconds=10,roles=[],options=[],prompt='拍橘子',generate=False)
                    res.read.return_value=json.dumps(dict(choices=[dict(message=dict(content=json.dumps(answer)))])).encode()
                    out=json.loads(request(path,payload).splitlines()[-1])
                    assert out['result']['model']==ds.MODEL
                    assert db.get_user(uid)['ai_used']==1
                    res.status=401
                    out=json.loads(request(path,payload).splitlines()[-1])
                    assert 'DeepSeek 401' in out['error']
                    request(path,payload,403)
                    assert conn.return_value.request.call_count==2
                    db.update_user(uid,uid,True,10,0)
                    assert '"hosted_deepseek": false' in request('/')
                    request(path,payload,403)
            finally:
                server.shutdown()
                thread.join()


if __name__ == '__main__':
    hosted()
