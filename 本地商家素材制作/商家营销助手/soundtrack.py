"""Render a separate edition. Never re-submit or overwrite the video order."""
import hashlib
from pathlib import Path
import tempfile
import threading

locks = [threading.Lock() for _ in range(32)]
mixing = set()


def validate(p,seconds=None):
    if p is None:
        return None
    if (not isinstance(p,dict) or p.get('track') not in ('warm','bright','calm','off')
            or p.get('voice') not in ('marin','cedar') or type(p.get('scene')) is not bool
            or not isinstance(p.get('line'),str) or len(p['line'])>240
            or any(type(p.get(k)) is not int or not 0<=p[k]<=100 for k in ('musicVol','voiceVol'))):
        raise ValueError('请核对声音设置和口播长度')
    if seconds==4 and len(p['line'].strip())>16:
        raise ValueError('4 秒口播请缩短至 16 字以内，再确认生成。')
    if p['line'] and p.get('voiceConsent') is not True:
        raise ValueError('请确认配音费用')
    return {k:p[k] for k in ('track','voice','line','scene','musicVol','voiceVol')}


def native(p,seconds):
    plan=validate(p,seconds)
    if plan:
        plan['native']=True
    return plan


def requested(plan):
    return bool(plan['scene'] or (plan['track']!='off' and plan['musicVol'])
                or (plan['line'] and plan['voiceVol']))


def segment_lines(text,parts):
    result=[]
    for i,d in enumerate(parts[:-1]):
        n=round(len(text)*d/sum(parts[i:]))
        breaks=[j+1 for j,ch in enumerate(text) if ch in '，。！？；、,.!? ' and abs(j+1-n)<=min(6,n//3)]
        cut=min(breaks,key=lambda j:abs(j-n),default=n)
        result.append(text[:cut])
        text=text[cut:]
    return result+[text]


def prompt(r,index=0):
    p=r.get('audio')
    if not p or not p.get('native'):
        return r['prompt']
    parts=r.get('project',{}).get('parts') or [r['duration']]
    line=segment_lines(p['line'],parts)[index].strip() if p['voiceVol'] else ''
    text=r['prompt']
    if p['line']:
        text=text.replace(p['line'],'（见本段声音要求）')
    if not requested(p):
        return text+'\n全程静音。'
    style={'warm':'温馨轻快','bright':'活力动感','calm':'舒缓钢琴','off':''}[p['track']]
    music=f'原创{style}纯器乐配乐，参考音量{p["musicVol"]}%，人声时压低伴奏' if style and p['musicVol'] else '无音乐'
    voice='男声' if p['voice']=='cedar' else '女声'
    talk=f'用自然普通话{voice}清楚说完以下台词，仅朗读一次，参考音量{p["voiceVol"]}%：“{line}”。画面有讲述者时同步口型，否则用画外音' if line else '无人声、无旁白'
    fx='保留自然动作音效' if p['scene'] else '无环境音效'
    return text+f'\n本段声音仅按以下要求同步生成，忽略其他声音指令。{music}。{fx}。{talk}。'


def speech(app,owner,p):
    key = hashlib.sha256(repr((owner,p['voice'],p['line'])).encode()).hexdigest()
    root = app.DATA_ROOT/'sound-cache'
    root.mkdir(exist_ok=True)
    path = root/(key+'.wav')
    with locks[int(key[:2],16)%32]:
        if not path.exists():
            if not app.BRIDGE.ready('speech'):
                raise ValueError('配音服务未配置，可先用纯音乐。')
            try:
                wav = app.BRIDGE.call('speech',dict(text=p['line'],language='普通话',voice=p['voice']))
                with tempfile.TemporaryDirectory(dir=root) as tmp:
                    f = Path(tmp)/'voice.wav'
                    f.write_bytes(wav)
                    if not 0<app.wav_length(f)<120:
                        raise ValueError()
                    f.replace(path)
            except Exception:
                raise ValueError('配音未完成，请检查语音服务和额度，可单独重试。') from None
    return path


def mix(app,job,p):
    src = app.file(job,'video.mp4')
    info = app.probe(src)
    dur = float(info['format']['duration'])
    args = ['-i',src]
    filters,inputs = [],[]
    def add(index,chain):
        name = f'[a{len(inputs)}]'
        filters.append(f'[{index}:a:0]aresample=44100,aformat=channel_layouts=stereo,{chain},apad,atrim=duration={dur}{name}')
        inputs.append(name)
    warning = ''
    music = p['track']!='off'
    if p['scene']:
        if any(x.get('codec_type')=='audio' for x in info['streams']):
            add(0,'volume=0.55' if music or p['line'] else 'anull')
        else:
            warning = '原片没有现场声。'
    if music:
        args += ['-stream_loop','-1','-i',Path(__file__).with_name('music')/(p['track']+'.m4a')]
        add(1,'volume=%.3f,afade=t=in:d=0.15,afade=t=out:st=%.3f:d=0.65'%(p['musicVol']/65,max(0,dur-.65)))
    if p['line']:
        try:
            wav = speech(app,job['owner'],p)
            speed = max(1,app.wav_length(wav)/max(.5,dur-.35))
            if speed>1.35:
                raise ValueError('口播过长，请缩短文案后重新配音。')
            args += ['-i',wav]
            add(1+int(music),'atempo=%.5f,loudnorm=I=-16:TP=-2:LRA=8,aresample=44100,volume=%.3f,adelay=150:all=1'%(speed,p['voiceVol']/75))
            if music and p['voiceVol']:
                filters += [inputs[-1]+'asplit=2[vo][key]',inputs[-2]+'[key]sidechaincompress=threshold=0.03:ratio=6:attack=15:release=350[duck]']
                inputs[-2:] = ['[duck]','[vo]']
        except ValueError as exc:
            kept='上次混音版' if src.with_name('soundtrack.mp4').is_file() else '原片'
            raise ValueError(f'{exc} 已保留{kept}，未保存不完整的混音。') from None
    if inputs:
        filters.append(''.join(inputs)+f'amix=inputs={len(inputs)}:normalize=0,alimiter=limit=0.94:latency=1[out]')
        args += ['-filter_complex',';'.join(filters),'-map','0:v:0','-map','[out]','-c:a','aac','-b:a','160k']
    elif warning:
        raise ValueError(warning)
    else:
        args += ['-map','0:v:0','-an']
    with tempfile.TemporaryDirectory(dir=src.parent) as tmp:
        out = Path(tmp)/'mix.mp4'
        app.ff(args+['-c:v','copy','-t',dur,'-movflags','+faststart',out])
        if inputs and not any(x['codec_type']=='audio' for x in app.probe(out)['streams']):
            raise ValueError('音轨未生成，请单独重试。')
        out.replace(src.with_name('soundtrack.mp4'))
    return warning


def render(app,job,plan,editing=False):
    with app.LOCK:
        if job['id'] in mixing:
            raise ValueError('正在混音，请稍后查看。')
        mixing.add(job['id'])
    try:
        try:
            notice = mix(app,job,plan)
        except Exception as exc:
            notice = str(exc) if type(exc) is ValueError else '混音失败，已保留原片，可单独重试。'
            if editing:
                raise ValueError(notice) from None
        with app.LOCK:
            job['output'].update(sound_plan=plan,sound_notice=notice,
                                 has_soundtrack=app.file(job,'soundtrack.mp4').is_file())
            if editing:
                job['output']['mix_audio']=bool(plan['scene'] or plan['line'] or plan['track']!='off')
                app.checkpoint(job)
        return dict(notice=notice)
    finally:
        with app.LOCK:
            mixing.discard(job['id'])


def action(app,owner,data):
    p = validate(data.get('audio')) if isinstance(data,dict) else None
    if not p:
        raise ValueError('缺少声音方案')
    if data.get('preview') is True and p['line']:
        return speech(app,owner,p).read_bytes()
    with app.LOCK:
        job = next((j for j in app.JOBS.values() if j.get('owner')==owner and
                    j.get('kind') in ('cm_i2v','cm_clip') and j['status']=='completed' and
                    j['request']['request_id']==data.get('request_id') and j['output'].get('model_generated')),None)
    if not job:
        raise ValueError('未找到可编辑的成片')
    return render(app,job,p,True)
