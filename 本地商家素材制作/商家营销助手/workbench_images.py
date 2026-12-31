"""Shared image provider credentials with Windows encrypted fallback."""
import base64
import json
import os
from pathlib import Path

import video_key
from model_bridge import IMAGE_SITE, ADAPTER_PATHS

ROOT=Path(__file__).resolve().parent
FILE=ROOT/'.personal-video'/'workbench.dpapi'
ENV='MERCHANT_IMAGE_BASIC'

def install(bridge):
    credential=os.environ.get(ENV,'').strip()
    if not credential:
        if not FILE.is_file():
            return False
        try:
            credential=video_key.load(FILE)
        except ValueError:
            credential=''
    # Invalid stored credentials disable images instead of charging a different account.
    os.environ[ENV]=credential
    configure(bridge, ('image','image_edit'))
    return True

def install_trial_edit(bridge):
    """Use only explicit server credentials. Never read personal desktop storage."""
    credential=os.environ.get(ENV,'').strip()
    if not credential:
        user,password=os.getenv('WORKBENCH_USER'),os.getenv('WORKBENCH_PASSWORD')
        if not user or not password:
            bridge.models.pop('image_edit',None)
            return False
        credential=base64.b64encode(f'{user}:{password}'.encode()).decode('ascii')
    os.environ[ENV]=credential
    configure(bridge, ('image_edit',))
    return True

def configure(bridge, kinds):
    templates=json.loads((ROOT/'config.example.json').read_text('utf-8-sig'))['models']
    templates['image_edit']['request'].update(output_format='jpeg',output_compression=92,response_format='b64_json')
    for kind,route in [('image','images'),('image_edit','image_edit')]:
        if kind not in kinds:continue
        bridge.models[kind]={**templates[kind],
            'url':'https://'+IMAGE_SITE+ADAPTER_PATHS[route],
            'api_key_env':ENV,'bearer':False,'headers':{'Authorization':'Basic ${api_key}'}}
