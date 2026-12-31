"""Run in a disposable, network-isolated image. Never mount the real state."""
import http.client
import json
import os
import secrets
import tempfile
import threading
from pathlib import Path
import trial_server as server
from web_speed import fast_pages

host = 'test.invalid:3007'
origin = 'http://' + host
os.environ['TRIAL_DOMAIN'] = host
try:
    server.validate_origin(origin)
except server.TrialError:
    pass
else:
    raise AssertionError('HTTP must be opt-in')
os.environ['MERCHANT_HTTP_WORKSPACE'] = '1'
assert server.validate_origin(origin) == origin
assert server.validate_origin('https://test.invalid') == 'https://test.invalid'
with tempfile.TemporaryDirectory() as tmp:
    data = Path(tmp)
    password = secrets.token_hex(16)
    user = server.account_store(data).create_admin('testmerchant', password)
    uid = user['id']
    # This directory is a disposable tmpfs supplied by update.sh.
    with Path('/run/merchant-private/workspace.json').open('x') as out:
        json.dump(dict(shared_id=uid, film_owner=uid, retired=['old-fixture-job'], films=[
            dict(title='fixture', sha='a'*64, size=1, spec=[1,1280,720])]), out)
    with server.build_service(data, port=0, public=origin) as service:
        def request(path, status=200, payload=None, **extra):
            conn = http.client.HTTPConnection('127.0.0.1', service.server_port, timeout=30)
            headers = {'Host':host, 'X-Forwarded-Proto':'http', 'Origin':origin,
                       'Content-Type':'application/json', **extra}
            if payload is None:
                conn.request('GET', path, headers=headers)
            else:
                conn.request('POST', path, json.dumps(payload), headers)
            response = conn.getresponse()
            request.cookie = response.getheader('Set-Cookie')
            body = response.read()
            conn.close()
            assert response.status == status, (path, response.status, body[:80])
            return body

        thread = threading.Thread(target=service.serve_forever, daemon=True)
        thread.start()
        try:
            assert len(fast_pages.ASSETS)>50
            assert json.loads(request('/healthz'))['ok']
            request('/healthz', 403, **{'X-Forwarded-Proto':'https'})
            assert b'merchant-layout' in request('/')
            assert b"mode='mobile'" in request('/', **{'User-Agent':'Android Mobile'})
            for mode in ['desktop','mobile']:
                page = request('/latest/'+mode).decode()
                for marker in ['data-layout-switch','data-fetch-queue','data-wm-files','workManager.actions(','workManager.queueUpload()','accountRead()', 'const accountFilms=', 'old-fixture-job']:
                    assert marker in page, (mode,marker)
            assert json.loads(request('/api/trial/me'))['user']['role']=='merchant'
            request('/api/trial/login',payload={'username':'testmerchant','password':password})
            cookie = request.cookie.split(';')[0]
            assert cookie.startswith('merchant_http_3007=')
            assert json.loads(request('/api/trial/me',Cookie=cookie))['user']['role']=='admin'
            assert b'const accountFilms=' in request('/latest/desktop',Cookie=cookie)
            path = '/api/trial/sync/state'
            request(path,403,**{'X-Trial-User':'wrong'})
            headers = {'X-Trial-User':uid}
            version = json.loads(request(path,**headers))['version']
            branch = dict(shop='sample',worklist=[],items=[],queues=[{'uid':1}])
            state = dict(branches=[[1,branch]],activeStoreId=1,stores=[],mediaCount=0,trackCount=0)
            post = dict(version=version,data=dict(schema='editor-v1',ownerId=uid,state=state,media=[],tracks=[]))
            request(path,200,post,**headers)
            request(path,409,post,**headers)
            assert json.loads(request(path,**headers))['data']['state']==state
            print('HTTP workspace smoke OK')
        finally:
            service.shutdown()
            thread.join()
