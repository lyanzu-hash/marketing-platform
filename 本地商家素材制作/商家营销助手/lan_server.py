"""LAN listener and separate loopback-only admin for the invitation pilot."""
import argparse
import ipaddress
import os
import threading
import video_key
import workbench_images
import live_video
from lan_codex import LanCodex
import trial_server as trial
from runtime import ROOT, load_merchant_env

DATA=ROOT/'lan-data'
PRIVATE=tuple(map(ipaddress.ip_network,('10.0.0.0/8','172.16.0.0/12','192.168.0.0/16')))

def configure_credentials():
    load_merchant_env()
    os.environ['TRIAL_IMAGE_PROVIDER']='openai'
    for name,filename in [('OPENAI_API_KEY','image-key.dpapi'),('MARKETING_VIDEO_KEY','video-key.dpapi')]:
        if not os.environ.get(name,'').strip():
            try:
                key=video_key.load(ROOT/'.personal-video'/filename)
            except ValueError:
                key=''
            if key:
                os.environ[name]=key


def configure_models(local):
    local.db.new_account_ai_limits={'admin':-1,'merchant':-1}
    local.db.global_ai_limit=None
    app=local.app
    if app.CONFIG==ROOT/'config.example.json':
        cfg=live_video.seedance_references(app.SETTINGS['cm_i2v'])
        cfg['enabled']=bool(os.environ.get('MARKETING_VIDEO_KEY','').strip())
        app.SETTINGS['cm_i2v']=cfg
    if not workbench_images.install(app.BRIDGE) and app.CONFIG==ROOT/'config.example.json':
        edit=app.BRIDGE.models['image_edit']
        request=dict(edit['request'])
        request.pop('input_fidelity',None)
        app.BRIDGE.models['image']={**edit,'url':'https://api.openai.com/v1/images/generations',
            'request':request,'mode':'json','files':{}}


    # Both listeners share login, metering and the same restricted inference adapter.
    app.BRIDGE=LanCodex(app.BRIDGE,owner=trial.actor.get)
    local.online.bridge=app.BRIDGE


def serve(interface,data=DATA,port=18770):
    address=ipaddress.IPv4Interface(interface)
    if not any(address.network.subnet_of(n) for n in PRIVATE):
        raise ValueError('请选择本机局域网 IPv4 地址及子网前缀')
    data.mkdir(exist_ok=True)
    with trial.exclusive(data):
        (data/'.stop').unlink(missing_ok=True)
        configure_credentials()
        with trial.build_service(data,port+1,ai_enabled=True) as local:
            configure_models(local)
            local.app.BRIDGE.warm()
            local.share_url=f'http://{address.ip}:{port}/'
            local.RequestHandlerClass=type('LocalAdmin',(local.RequestHandlerClass,),{'cookie_name':'merchant_lan_admin'})
            import lan_screen
            lan_screen.install(local, data)
            class Guest(local.RequestHandlerClass):
                cookie_name='merchant_lan_member'
                lan_guest=True
            class Network(trial.PilotHTTP):
                def verify_request(self,request,client_address):
                    return ipaddress.ip_address(client_address[0]) in address.network
                def service_actions(self):
                    pass  # Only the loopback listener owns shutdown.
            with Network((str(address.ip),port),Guest) as lan:
                lan.app,lan.db=local.app,local.db
                lan.online=getattr(local,'online',None)
                worker=threading.Thread(target=lan.serve_forever,daemon=True)
                worker.start()
                try:
                    local.serve_forever()
                finally:
                    lan.shutdown()
                    worker.join()
                    local.app.BRIDGE.close()
                    local.app.cm_i2v.STOP.set()
                    local.app.POOL.shutdown(wait=True)

if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('interface')
    serve(parser.parse_args().interface)
