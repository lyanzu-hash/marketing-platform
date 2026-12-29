"""Create a single edit from explicitly approved, sequential short orders."""
import tempfile
from pathlib import Path


def segments(seconds):
    count=(seconds+14)//15
    return [seconds//count + int(i<seconds%count) for i in range(count)]


def project(data):
    meta=data.get('project')
    if meta is None:
        return {}
    seconds=data.get('duration')
    if not isinstance(meta,dict) or type(seconds)!=int or not 4<=seconds<=90 or meta.get('parts')!=segments(seconds):
        raise ValueError('分段已变化，请核对数量、时长和费用')
    if seconds>15 and meta.get('confirmed') is not True:
        raise ValueError('请确认所有分段的费用')
    return dict(channel=meta.get('channel') if meta.get('channel') in ('mt','tv') else '',
                storeName=str(meta.get('storeName') or '')[:80], preview=meta.get('preview') is True,
                parts=segments(seconds), estimate=str(meta.get('estimate',''))[:80],
                chat=str(meta.get('chat',''))[:36], prompt=str(data.get('prompt',''))[:4096],
                materials=[x for x in meta.get('materials',[])[:3] if type(x)==int] if isinstance(meta.get('materials'),list) else [],
                refs=[str(x)[:60] for x in meta.get('refs',[])[:3]] if isinstance(meta.get('refs'),list) else [])


def join(app,paths,seconds,dest):
    args=[];chains=[];tags=[]
    infos=[app.probe(path) for path in paths]
    video=next(x for x in infos[0]['streams'] if x['codec_type']=='video')
    w,h=video['width'],video['height']
    audio=any(x['codec_type']=='audio' for info in infos for x in info['streams'])
    for i,(path,d,info) in enumerate(zip(paths,seconds,infos)):
        args.extend(['-i',path])
        chains.append(f'[{i}:v]scale={w}:{h},setsar=1,fps=25,tpad=stop_mode=clone:stop_duration=1,trim=duration={d},setpts=PTS-STARTPTS[v{i}]')
        tags.append(f'[v{i}]')
        if audio:
            src=f'[{i}:a]aresample=44100,aformat=channel_layouts=stereo,apad' if any(x['codec_type']=='audio' for x in info['streams']) else 'anullsrc=r=44100:cl=stereo'
            chains.append(f'{src},atrim=duration={d},asetpts=PTS-STARTPTS[a{i}]')
            tags.append(f'[a{i}]')
    chains.append(''.join(tags)+f'concat=n={len(paths)}:v=1:a={int(audio)}[v]'+('[a]' if audio else ''))
    with tempfile.TemporaryDirectory(dir=dest.parent) as tmp:
        output=Path(tmp)/'joined.mp4'
        app.ff(args+['-filter_complex',';'.join(chains),'-map','[v]']+(['-map','[a]','-c:a','aac'] if audio else [])+
               ['-c:v','libx264','-preset','veryfast','-pix_fmt','yuv420p','-movflags','+faststart',output])
        if abs(app.wav_length(output)-sum(seconds))>.25:
            raise ValueError('合成时长不符')
        output.replace(dest)


def run(app,j):
    r=j['request']
    parts=r['project']['parts']
    photo=j['kind']=='cm_i2v'
    paths=[]
    try:
        app.setstate(j,'running','正在准备长视频',1,'')
        if photo:
            cfg=app.SETTINGS['cm_i2v']
            if app.cm_i2v.fingerprint(cfg)!=j.get('protocol_hash'):
                raise app.ModelError('视频协议已变动')
            cfg=app.deepcopy(cfg)
            cfg['ratio']=r['ratio']
            if r['sound']:cfg['request'].setdefault('metadata',{})['generate_audio']=True
            img=app.Image.open(app.io.BytesIO(app.data_parts(r['source_image'])[1]))
            buf=app.io.BytesIO()
            img.convert('RGB').save(buf,format='PNG')
            app.write(j,'reference.png',buf.getvalue())
        for i,d in enumerate(parts):
            path=app.file(j,f'part{i}.mp4')
            path.parent.mkdir(parents=True,exist_ok=True)
            paths.append(path)
            if i<j.get('completed_parts',0):
                if not path.is_file():raise app.ModelError('缺失已付费片段，未重新提交')
                continue
            title=f'第 {i+1}/{len(parts)} 段'
            def update(*args):
                app.setstate(j,stage=title+' · 制作中',progress=int(90*i/len(parts))+2)
            def ticket(value):
                j['cm_ticket']=value
                update()
            def before():
                if app.BRIDGE.before_request:app.BRIDGE.before_request('cm_i2v')
            update()
            prev=j.get('cm_ticket')
            if j.get('started_part')==i and not prev:
                raise app.ModelError('上笔无回执，请先核对，未重复提交')
            j['started_part']=i
            app.checkpoint(j)
            start=sum(parts[:i])
            role='开场引入' if i==0 else '展示成果并收尾' if i==len(parts)-1 else '展开细节，衔接前后镜头'
            prompt=app.soundtrack.prompt(r,i)+f'\n本次只生成完整方案第{start}至{start+d}秒，{role}。保持主体、场景和光线一致，不重复其他段落。'
            if photo:
                raw=app.cm_i2v.make({**cfg,'duration':d},dict(prompt=prompt,references=r.get('source_images'),reference_data_url=r['source_image']),before,ticket,update,prev,update)
            else:
                raw=app.BRIDGE.call('video',dict(prompt=prompt,duration=d,ratio=r['ratio'],on_ticket=ticket,on_progress=update,resume_task_id=prev,scene_sound=r['sound']))
            path.write_bytes(raw)
            info=app.probe(path)
            stream=next((x for x in info['streams'] if x['codec_type']=='video'),None)
            w,h=map(int,r['ratio'].split(':'))
            if (not stream or abs(stream['width']/stream['height']/(w/h)-1)>.06
                    or abs(float(info['format']['duration'])-d)>1):
                raise app.ModelError('片段无效，已停止后续提交')
            j['completed_parts']=i+1
            j.pop('cm_ticket',None)
            app.checkpoint(j)
        app.setstate(j,stage='正在拼接画面',progress=93)
        dest=app.file(j,'video.mp4')
        if r.get('sound') and (r.get('audio') or {}).get('native'):
            j['missing_audio']=[i+1 for i,path in enumerate(paths)
                                if not any(s['codec_type']=='audio' for s in app.probe(path)['streams'])]
        join(app,paths,parts,dest)
        j['output']=dict(video=app.url(j,'video.mp4'),model_generated=True,video_duration=sum(parts),requires_review=True)
        if photo:j['output']['reference']=app.url(j,'reference.png')
        app.finish_sound(j)
        app.setstate(j,'completed','已合成完整视频',100)
    except app.JobCancelled:
        pass
    except Exception as exc:
        if isinstance(exc,app.VideoTerminalError):j['cm_terminal']=True
        app.setstate(j,'failed','分段制作暂停',error=f"已完成 {j.get('completed_parts',0)}/{len(parts)} 段，保留已完成片段，请核对记录后再操作。")
