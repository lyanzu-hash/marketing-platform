"""Read-only post-deploy checks through this project's nginx listener."""
import http.client
import json
from pathlib import Path
import sys

def get(path):
    conn = http.client.HTTPConnection('127.0.0.1',3007,timeout=20)
    conn.request('GET',path,headers={'Host':sys.argv[1]})
    res = conn.getresponse()
    body = res.read()
    conn.close()
    if res.status != 200:
        raise RuntimeError((path,res.status))
    return body

cfg = Path('http-private/workspace.json')
settings = json.loads(cfg.read_bytes()) if cfg.exists() else {}
if settings.get('shared_id'):
    if b'merchant-layout' not in get('/'):
        raise RuntimeError('missing entry')
    user = json.loads(get('/api/trial/me'))['user']
    if not user.get('shared') or user['id'] != settings['shared_id'] or user['role'] != 'merchant':
        raise RuntimeError('shared account mismatch')
    for path in ['/latest/desktop','/latest/mobile']:
        page = get(path)
        if b'data-layout-switch' not in page or b'data-fetch-queue' not in page:
            raise RuntimeError('missing workspace controls')
        if settings.get('films') and settings.get('film_owner')==user['id'] and b'const accountFilms=' not in page:
            raise RuntimeError('missing film library')
else:
    if b'TRIAL_SETUP' not in get('/'):
        raise RuntimeError('missing login')
