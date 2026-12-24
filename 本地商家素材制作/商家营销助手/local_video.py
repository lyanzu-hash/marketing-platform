"""Render one to five storyboard shots. A missing bridge means strictly local editing."""
import array
import base64
import hashlib
import io
import json
import math
import os
import re
import shutil
import subprocess
import tempfile
import wave
from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter, ImageFont, ImageOps, ImageStat

from model_bridge import ModelError, data_parts


FPS = 25
RATE = 44100
FOOTAGE = ('video', 'screen')
GENERATED = ('text', 'image')
# Allow media containers only. Never let uploads open a playlist or a remote URL.
MEDIA = ['-protocol_whitelist', 'file', '-format_whitelist',
         'mov,matroska,webm,avi,asf,flv,mpegts,mpeg,wav,mp3,aac,flac,ogg,aiff']


def validate_storyboard(req, *, local=False):
    """Check shot-specific fields after the server has checked platforms and uploads."""
    rows = req.get('storyboard')
    if not isinstance(rows, list) or not 1 <= len(rows) <= 5:
        raise ModelError('请提供 1 至 5 个分镜')
    if req.get('soundtrack', 'off') not in ('off', 'light', 'pulse'):
        raise ModelError('请选择不添加、轻快或律动配乐')
    if not isinstance(req.get('voice', '普通话'), str):
        raise ModelError('声音设置无效')
    if req.get('ratio', '9:16') not in ('9:16', '16:9'):
        raise ModelError('视频比例无效')
    regen = req.get('regenerate_shot_index')
    if regen is not None and (type(regen) is not int or not 0 <= regen < len(rows)):
        raise ModelError('需要重做的镜头编号无效')
    reuse = req.get('reuse_job_id')
    if reuse is not None and (not isinstance(reuse, str) or not re.fullmatch('[a-f0-9]{32}', reuse)):
        raise ModelError('需要复用的任务编号无效')
    copy = req.get('local_copy', {})
    if local and (not isinstance(copy, dict) or any(
            not isinstance(copy.get(k, ''), str) for k in ('title', 'body', 'tags'))):
        raise ModelError('本地文案格式错误')
    total = 0
    for i, shot in enumerate(rows, 1):
        prefix = f'第 {i} 镜'
        if not isinstance(shot, dict):
            raise ModelError(prefix + '格式错误')
        source, index, seconds = shot.get('source'), shot.get('index', 0), shot.get('duration')
        if type(seconds) is not int or not 1 <= seconds <= 15:
            raise ModelError(prefix + '时长须为正整数秒')
        total += seconds
        for key, name, limit in [('role', '名称', 40), ('prompt', '画面内容', 300)]:
            value = shot.get(key)
            if not isinstance(value, str) or not value.strip() or len(value) > limit:
                raise ModelError(f'{prefix}请填写 {limit} 字以内的{name}')
        if source not in FOOTAGE + GENERATED + ('still',):
            raise ModelError(prefix + '画面来源无效')
        if local and source in GENERATED:
            raise ModelError(prefix + '需要视频模型，请改选实拍、录屏或原图展示')
        if source == 'text' and req.get('concept_ack') is not True:
            raise ModelError(prefix + '请确认文字生成画面仅作创意示意')
        assets = req.get('source_videos' if source in FOOTAGE else 'source_images', [])
        if type(index) is not int or index < 0 or (source != 'text' and index >= len(assets)):
            raise ModelError(prefix + '缺少素材，请重新选择')
        offset = shot.get('offset')
        if source in FOOTAGE and offset is not None and (
                type(offset) not in (int, float) or not 0 <= offset <= 86400):
            raise ModelError(prefix + '截取起点无效')
        original = req.get('voice') == '保留原声'
        if original and source not in FOOTAGE:
            raise ModelError(prefix + '需要带声音的视频才能保留原声')
        line = shot.get('voice', '')
        if not isinstance(line, str) or len(line) > 120:
            raise ModelError(prefix + '字幕格式错误')
        if not original and (not line.strip() or len(line) > seconds * 5):
            raise ModelError(f'{prefix}需要填写 {seconds * 5} 字以内的口播或字幕')
    if type(req.get('duration')) is not int or total != req['duration'] or not 3 <= total <= 15:
        raise ModelError('分镜时长合计须与所选视频时长一致（3 至 15 秒）')
    return req


def _run(tool, args, cwd=None):
    try:
        cmd = [tool, '-v', 'error']
        if tool == 'ffmpeg':
            cmd += ['-nostdin', '-y', '-filter_threads', '2', '-filter_complex_threads', '2']
        return subprocess.run(cmd + list(map(str, args)), cwd=cwd, check=True, timeout=120,
                              stdout=subprocess.PIPE, stderr=subprocess.PIPE,
                              creationflags=getattr(subprocess, 'CREATE_NO_WINDOW', 0)).stdout
    except FileNotFoundError as exc:
        raise ModelError('请安装 FFmpeg 和 ffprobe 后重新启动服务') from exc
    except subprocess.TimeoutExpired as exc:
        raise ModelError('视频处理超时，请压缩素材或减少分辨率后再试') from exc
    except subprocess.CalledProcessError as exc:
        raise ModelError('音视频处理失败，请检查文件是否完整，视频建议使用 MP4 或 WebM') from exc


def _probe(path):
    raw = _run('ffprobe', MEDIA + ['-show_entries',
               'format=duration:stream=codec_type,width,height,duration,nb_frames:stream_disposition=attached_pic',
               '-of', 'json', path])
    info = json.loads(raw)
    streams = info.get('streams', [])
    video = next((s for s in streams if s.get('codec_type') == 'video'
                  and not s.get('disposition', {}).get('attached_pic')), {})
    audio = any(s.get('codec_type') == 'audio' for s in streams)
    duration = float(video.get('duration') or info.get('format', {}).get('duration') or 0)
    return video, audio, duration


def _footage(path):
    video, audio, seconds = _probe(path)
    if not video or not video.get('width') or not video.get('height'):
        raise ModelError('所选文件没有可用视频画面')
    if video['width'] * video['height'] > 40_000_000:
        raise ModelError('视频分辨率过大，请先缩小画面')
    if not seconds:
        # Browser-recorded WebM often omits its duration. Remux without re-encoding.
        fixed = path.with_suffix('.mkv')
        _run('ffmpeg', MEDIA + ['-i', path, '-map', '0:V:0', '-map', '0:a:0?', '-c', 'copy', fixed])
        _, audio, seconds = _probe(fixed)
        path = fixed
    if not math.isfinite(seconds) or seconds <= 0:
        raise ModelError('无法读取视频时长，请重新导出视频')
    return path, audio, seconds


def _auto_offset(path, length, rows, position):
    """Spread repeated shots over the upload. Prefer visible detail to dark or blank frames."""
    shot = rows[position]
    duration = shot['duration']
    siblings = [(n, s['duration']) for n, s in enumerate(rows) if
                s['source'] in FOOTAGE and s.get('index', 0) == shot.get('index', 0)]
    span = sum(d for _, d in siblings)
    prior = sum(d for n, d in siblings if n < position)
    if length <= span + .1:
        return max(0, length - duration) * prior / max(.1, span - duration)
    extra = length / span - 1
    start = prior * (1 + extra)
    room = duration * extra
    if room < .6:
        return start + room / 2

    def score(raw):
        img = Image.frombytes('L', (96, 54), raw)
        stats = ImageStat.Stat(img)
        edges = img.filter(ImageFilter.FIND_EDGES).crop((1, 1, 95, 53))
        return stats.stddev[0] + ImageStat.Stat(edges).mean[0] - abs(stats.mean[0] - 128) * .25

    candidates = [start + room * f for f in (.5, .1, .9)]
    args = []
    for offset in candidates:
        args += MEDIA + ['-ss', offset + duration / 2, '-threads', '1', '-i', path]
    filters = ''.join(f'[{i}:V:0]scale=96:54,setsar=1,setpts=PTS-STARTPTS[x{i}];' for i in range(3))
    data = _run('ffmpeg', args + ['-filter_complex', filters + '[x0][x1][x2]vstack=inputs=3',
                '-frames:v', '1', '-pix_fmt', 'gray', '-f', 'rawvideo', 'pipe:1'])
    n = 96 * 54
    if len(data) != 3 * n:
        return candidates[0]
    return candidates[max(range(3), key=lambda j: score(data[j*n:(j+1)*n]))]


def _still(data, path, size):
    """Preserve the full source, including EXIF orientation and screenshot edges."""
    try:
        with Image.open(io.BytesIO(data_parts(data)[1])) as image:
            if image.width * image.height > 40_000_000:
                raise ModelError('图片像素过大')
            rgba = ImageOps.exif_transpose(image).convert('RGBA')
    except (OSError, ValueError, Image.DecompressionBombError) as exc:
        raise ModelError('无法读取图片，请使用 JPG、PNG 或 WebP') from exc
    image = Image.new('RGB', rgba.size, 'white')
    image.paste(rgba, mask=rgba.getchannel('A'))
    front = ImageOps.contain(image, size, Image.Resampling.LANCZOS)
    if front.size == size:
        front.save(path)
        return
    w, h = size
    bg = ImageOps.fit(image, (w // 6, h // 6)).filter(ImageFilter.GaussianBlur(9))
    bg = Image.blend(Image.new('RGB', bg.size, '#101c22'), bg, .5).resize(size)
    bg.paste(front, ((w - front.width) // 2, (h - front.height) // 2))
    bg.save(path)


def _clip(source, path, size, duration, offset, still):
    w, h = size
    if still:
        args = ['-i', source, '-vf', f'fps={FPS},tpad=stop_mode=clone:stop_duration={duration}']
    else:
        # The foreground fits in its entirety. The blurred extension fills unused space.
        small_w, small_h = w // 16 * 2, h // 16 * 2
        vf = (f'fps={FPS}:start_time=0,tpad=stop_mode=clone:stop_duration=0.08,split[back][front];'
              f'[back]scale={small_w}:{small_h}:force_original_aspect_ratio=increase,'
              f'crop={small_w}:{small_h},boxblur=8:2,eq=brightness=-0.18,scale={w}:{h},setsar=1[bg];'
              f'[front]scale={w}:{h}:force_original_aspect_ratio=decrease:force_divisible_by=2,setsar=1[fg];'
              '[bg][fg]overlay=(W-w)/2:(H-h)/2:shortest=1[frame]')
        args = MEDIA + ['-ss', offset, '-t', duration, '-i', source, '-filter_complex',
                        '[0:V:0]' + vf, '-map', '[frame]']
    report = _run('ffmpeg', args + ['-frames:v', duration * FPS, '-an', '-pix_fmt', 'yuv420p',
                  '-c:v', 'libx264', '-crf', '16', '-preset', 'veryfast', '-threads', '3',
                  '-progress', 'pipe:1', path])
    frames = re.findall(rb'frame=(\d+)', report)
    if not frames or int(frames[-1]) != duration * FPS:
        raise ModelError('实际可用画面不足，请缩短镜头或调整截取起点')


def _voice(bridge, req, shot, voice_map, source, path):
    """Keep the source audio cut at the exact video offset, or time a supplied TTS clip."""
    duration = shot['duration']
    line = shot['voice']
    original = req.get('voice') == '保留原声'
    if original:
        args = ['-ss', shot['offset'], '-i', source]
        speed = 1
    else:
        language = req.get('voice', '普通话')
        speech = bridge.call('speech', {'text': line, 'voice': voice_map.get(language, language),
                                        'language': language, 'duration': duration})
        raw = path.with_suffix('.bin')
        raw.write_bytes(speech)
        _, audio, seconds = _probe(raw)
        if not audio or not seconds:
            raise ModelError('配音模型未返回有效音频')
        speed = max(1., seconds / duration)
        if speed > 1.25:
            raise ModelError('配音超出本镜时长，请缩短口播或延长镜头')
        args = ['-i', raw]
    filters = ['aresample=44100:async=1:first_pts=0']
    if speed > 1:
        filters.append(f'atempo={speed:.6f}')
    filters += ['apad', f'atrim=duration={duration}']
    _run('ffmpeg', MEDIA + args + ['-map', '0:a:0', '-af', ','.join(filters), '-ac', '1',
                                   '-ar', RATE, '-c:a', 'pcm_s16le', path])
    if original and bridge is not None:
        data = 'data:audio/wav;base64,' + base64.b64encode(path.read_bytes()).decode('ascii')
        line = bridge.call('asr', {'audio_data_url': data})
        if not isinstance(line, str) or not line.strip() or len(line) > duration * 15:
            raise ModelError('原声转写结果为空或超长，请检查该镜音轨')
    return line.strip()


def _music(style, seconds):
    """Two locally synthesized arrangements with pitched attacks and a short fade."""
    pulse = style == 'pulse'
    step = round(RATE * 30 / (122 if pulse else 100))
    samples = [0.] * (RATE * seconds)
    chords = [(57, 60, 64, 67), (53, 57, 60, 64), (48, 55, 60, 64), (55, 59, 62, 69)]
    notes = {}
    for beat, start in enumerate(range(0, len(samples), step)):
        chord = chords[(beat // 8) % len(chords)]
        melody = (0, 2, 1, 2, 3, 2, 1, 2) if pulse else (2, 1, 3, 2, 1, 0, 2, 1)
        tones = [(chord[melody[beat % 8]] + 12, .11 if beat % 2 else .16)]
        if beat % (2 if pulse else 4) == 0:
            tones.append((chord[0] - 12, .2))
        for note, gain in tones:
            if note not in notes:
                omega = 2 * math.pi * 440 * 2 ** ((note - 69) / 12) / RATE
                notes[note] = [min(1, i / 150) * math.exp(-i * (4 if pulse else 2.3) / step)
                               * (math.sin(i * omega) + .24 * math.sin(2 * i * omega))
                               for i in range(3 * step)]
            tone = notes[note]
            for i in range(min(len(tone), len(samples) - start)):
                samples[start + i] += tone[i] * gain
    for i in range(min(RATE, len(samples))):
        samples[-1 - i] *= i / RATE
    return samples


def _mix(voices, style, seconds, output):
    if not voices and style == 'off':
        return False
    track = array.array('h')
    for path in voices:
        with wave.open(str(path), 'rb') as audio:
            track.frombytes(audio.readframes(audio.getnframes()))
    if not track:
        track = array.array('h', [0]) * (RATE * seconds)
    if len(track) != RATE * seconds:
        raise ModelError('音频与分镜时长不一致，请检查原声或配音')
    if style != 'off':
        gain = 7000 if voices else 24500
        for i, sample in enumerate(_music(style, seconds)):
            track[i] = max(-32768, min(32767, round(track[i] * .9 + gain * sample)))
    with wave.open(str(output), 'wb') as audio:
        audio.setnchannels(1)
        audio.setsampwidth(2)
        audio.setframerate(RATE)
        audio.writeframes(track.tobytes())
    return True


def _stamp(frame):
    seconds, ticks = divmod(frame, FPS)
    return f'00:00:{seconds:02d},{ticks * (1000 // FPS):03d}'


def _captions(rows, size, font_path, temp):
    """Rasterize Chinese text with Pillow so neither shell escaping nor libass is required."""
    w, h = size
    px = round(min(w, h) * (.050 if w > h else .058))
    try:
        font = ImageFont.truetype(str(font_path), px)
    except OSError as exc:
        raise ModelError('无法加载字幕中文字体，请检查 font_path') from exc
    bottom = round(h * (.105 if w > h else .135))
    height = bottom + 5 * px
    gradient = Image.new('RGBA', (1, height))
    for y in range(height):
        gradient.putpixel((0, y), (4, 10, 18, round(185 * min(1, y / (4 * px)))))
    gradient = gradient.resize((w, height))
    events, manifest = [], []
    for shot in rows:
        lines, line = [], ''
        for ch in ' '.join(shot['voice'].split()):
            if line and font.getlength(line + ch) > w * .86 and ch not in '，。？！、；：,.?!':
                lines.append(line)
                line = ''
            line += ch
        if line:
            lines.append(line)
        pages = [lines[i:i+2] for i in range(0, len(lines), 2)] or [[]]
        start = shot['start'] * FPS
        for i, page in enumerate(pages):
            end = shot['start'] * FPS + round((i + 1) * shot['duration'] * FPS / len(pages))
            overlay = gradient.copy() if page else Image.new('RGBA', gradient.size)
            if page:
                draw = ImageDraw.Draw(overlay)
                for j, text in enumerate(reversed(page)):
                    y = height - bottom - round((.7 + j * 1.38) * px)
                    draw.text((w // 2, y), text, font=font, anchor='mm', fill='white',
                              stroke_width=max(1, round(px * .06)), stroke_fill='#121c22')
                events.append(f'{len(events)+1}\n{_stamp(start)} --> {_stamp(end)}\n' + '\n'.join(page))
            name = f'caption{len(manifest)}.png'
            overlay.save(temp / name)
            manifest.append(f"file '{name}'\nduration {(end-start)/FPS:.3f}\n")
            start = end
    (temp / 'captions.txt').write_text(''.join(manifest) + f"file '{name}'\n", encoding='ascii')
    if events:
        (temp / 'subtitles.srt').write_text('\n\n'.join(events) + '\n', encoding='utf-8')
    return bool(events)


def _export(temp, rows, size, duration, audio, captions):
    (temp / 'clips.txt').write_text(''.join(f"file 'v{i}.mp4'\n" for i in range(len(rows))), encoding='ascii')
    inputs = ['-f', 'concat', '-safe', '1', '-i', 'clips.txt']
    if captions:
        inputs += ['-f', 'concat', '-safe', '1', '-i', 'captions.txt']
    if audio:
        inputs += ['-i', 'audio.wav']
    vf = f'[0:v]fps={FPS}'
    if captions:
        vf = f'[1:v]format=rgba,fps={FPS}[titles];' + vf + '[main];[main][titles]overlay=0:H-h'
    args = ['-filter_complex', vf + ',split[v][cover]', '-map', '[v]']
    if audio:
        args += ['-map', f'{2 if captions else 1}:a:0', '-c:a', 'aac', '-b:a', '160k']
    args += ['-t', duration, '-c:v', 'libx264', '-crf', '18', '-threads', '4', '-preset', 'veryfast',
             '-pix_fmt', 'yuv420p', '-movflags', '+faststart', 'video.mp4',
             '-map', '[cover]', '-frames:v', '1', '-update', '1', 'video_cover.png']
    _run('ffmpeg', inputs + args, cwd=temp)
    video, has_audio, seconds = _probe(temp / 'video.mp4')
    if (video.get('width'), video.get('height')) != size or int(video.get('nb_frames', 0)) != duration * FPS \
            or abs(seconds - duration) > .05 or audio != has_audio:
        raise ModelError('成片画面、音轨或时长校验失败')


def _key(*values):
    return hashlib.sha256(json.dumps(values, sort_keys=True).encode()).hexdigest()


def _link(source, target):
    try:
        os.link(source, target)
    except OSError:
        shutil.copyfile(source, target)


def _find_clip(cache, previous, name, target):
    """Private cache files never contain subtitles. A caption revision can reuse the picture."""
    path = cache / name
    if not path.is_file() and previous is not None and (previous / name).is_file():
        _link(previous / name, path)
    if not path.is_file():
        return False
    _link(path, target)
    return True


def _render_shot(i, req, size, bridge, voice_map, temp, cache, previous, videos, progress):
    rows = req['storyboard']
    shot = {k: rows[i].get(k) for k in ('role', 'prompt', 'duration', 'source')}
    index = shot['index'] = rows[i].get('index', 0)
    shot['voice'] = rows[i].get('voice', '').strip()
    kind, seconds = shot['source'], shot['duration']
    shot['offset'] = None
    source = None
    reference = req['source_images'][index] if kind in ('still', 'image') else ''
    if kind in FOOTAGE:
        if index not in videos:
            raw = data_parts(req['source_videos'][index])[1]
            upload = temp / f'input{index}.bin'
            upload.write_bytes(raw)
            videos[index] = (*_footage(upload), hashlib.sha256(raw).hexdigest())
        source, has_sound, length, fingerprint = videos[index]
        if req.get('voice') == '保留原声' and not has_sound:
            raise ModelError('素材没有音轨，请换用带声音的视频或改用字幕')
        if length + .05 < seconds:
            raise ModelError(f'视频只有 {length:.2f} 秒，请缩短镜头或更换素材')
        offset = rows[i].get('offset')
        if offset is None:
            offset = _auto_offset(source, length, rows, i)
        if offset + seconds > length + .05:
            raise ModelError('截取范围超出视频，请修改起点或缩短镜头')
        shot['offset'] = round(offset, 4)
    else:
        fingerprint = hashlib.sha256(reference.encode('ascii')).hexdigest()

    # Identical prompts are independent takes. Regenerating one must leave the others intact.
    generation = None
    if kind in GENERATED:
        prior = sum(s['source'] == kind and s['prompt'] == shot['prompt'] and
                    s.get('index', 0) == index and s['duration'] == seconds for s in rows[:i])
        generation = (shot['prompt'], prior)
    video_key = _key(kind, fingerprint, shot['offset'], seconds, size, generation)
    video = temp / f'v{i}.mp4'
    shot['reused'] = _find_clip(cache, previous, video_key + '.mp4', video)
    if not shot['reused']:
        if kind == 'still':
            source = temp / f'picture{i}.png'
            _still(reference, source, size)
        elif kind in GENERATED:
            w, h = size
            result = bridge.call('video', {
                'prompt': shot['prompt'] + '。保持已确认商品外观，不伪造真实顾客或价格，不在画面中直接绘制文字。',
                'width': w, 'height': h, 'size': f'{w}x{h}', 'duration': seconds,
                'reference_data_url': reference})
            source = temp / f'model{i}.bin'
            source.write_bytes(result)
            source, _, length = _footage(source)
            if length + .05 < seconds:
                raise ModelError(f'模型只返回 {length:.2f} 秒视频，短于所选镜头')
        _clip(source, video, size, seconds, shot['offset'] or 0, kind == 'still')
        _link(video, cache / (video_key + '.mp4'))

    lang = req.get('voice', '普通话')
    original = lang == '保留原声'
    voice = None
    if original or bridge is not None:
        if bridge is not None:
            # setstate also checks cancellation before starting a second billed model call.
            stage = '转写原声' if original else '合成配音'
            progress(f'第 {i+1}/{len(rows)} 镜{stage}', 58 + int(29 * (i+.6) / len(rows)))
        voice = temp / f'a{i}.wav'
        key = _key(lang, voice_map.get(lang), seconds, video_key if original else shot['voice'],
                   bridge is not None)
        transcript = cache / (key + '.txt')
        needs_text = original and bridge is not None
        if needs_text and not transcript.exists() and previous and (previous / transcript.name).is_file():
            _link(previous / transcript.name, transcript)
        if (not needs_text or transcript.exists()) and _find_clip(cache, previous, key + '.wav', voice):
            if needs_text:
                shot['voice'] = transcript.read_text(encoding='utf-8')
        else:
            shot['voice'] = _voice(bridge, req, shot, voice_map, source, voice)
            if needs_text:
                transcript.write_text(shot['voice'], encoding='utf-8')
            if not (cache / (key + '.wav')).exists():
                _link(voice, cache / (key + '.wav'))
    return shot, voice


def render_storyboard(j, *, store, font_path, rules, progress, bridge=None, voice_map=None, reuse=None):
    """Render a validated request and merge results into the existing job output."""
    local = bridge is None
    req = validate_storyboard(j['request'], local=local)
    out = j['output']
    orientation = 'vertical' if req.get('ratio', '9:16') == '9:16' else 'horizontal'
    size = (rules[orientation + '_width'], rules[orientation + '_height'])
    root = Path(store) / j['id']
    cache = root / 'shots'
    cache.mkdir(parents=True, exist_ok=True)
    previous = None
    if (reuse and reuse.get('status') == 'completed' and reuse['id'] == req.get('reuse_job_id')
            and reuse.get('request', {}).get('platform') == req['platform']):
        previous = Path(store) / reuse['id'] / 'shots'

    rows, voices, videos = [], [], {}
    start = 0
    soundtrack = req.get('soundtrack', 'off')
    original = req.get('voice') == '保留原声'
    duration = req['duration']
    count = len(req['storyboard'])
    with tempfile.TemporaryDirectory(dir=root, prefix='cut_') as work:
        temp = Path(work)
        for i in range(count):
            progress(f'剪辑第 {i+1}/{count} 镜', 58 + int(29 * i / count))
            try:
                base = None if req.get('regenerate_shot_index') == i else previous
                shot, voice = _render_shot(i, req, size, bridge, voice_map or {}, temp, cache,
                                           base, videos, progress)
            except ModelError as exc:
                if type(exc) is not ModelError:  # Preserve the server's JobCancelled signal.
                    raise
                raise ModelError(f'第 {i+1} 镜，{exc}') from exc
            shot['start'] = start
            start += shot['duration']
            shot['end'] = start
            rows.append(shot)
            if voice:
                voices.append(voice)
        progress('按分镜对齐声音和字幕', 88)
        audio = _mix(voices, soundtrack, duration, temp / 'audio.wav')
        captions = _captions(rows, size, font_path, temp)
        progress('合成 MP4 与封面', 93)
        _export(temp, rows, size, duration, audio, captions)
        progress('核对成片并保存', 98)
        files = {'video': 'video.mp4', 'cover': 'video_cover.png'}
        if audio:
            files['audio'] = 'audio.wav'
        if captions:
            files['subtitles'] = 'subtitles.srt'
        for filename in files.values():
            (temp / filename).replace(root / filename)
        out.update({k: f"/generated/{j['id']}/{name}" for k, name in files.items()})

    script = '\n'.join(s['voice'] for s in rows if s['voice'])
    if local:
        copy = req.get('local_copy', {})
        text = {'title': (copy.get('title') or req['facts']['subject'])[:rules.get('title_limit', 20)],
                'body': (copy.get('body') or script)[:rules.get('body_limit', 1000)],
                'tags': copy.get('tags', '')[:500]}
        out.setdefault('copy', text)
        out.setdefault('copies', {}).setdefault('video', text)
        out.setdefault('images', [])
        out.setdefault('model_generated', False)
        out.setdefault('image_mode', req.get('image_mode', 'preserve'))
        note = '已保留所选视频原声，未自动转写。' if original else '原片已静音，未生成配音。'
    else:
        note = '由原声逐镜转写。' if original else '已按分镜口播配音。'
    if captions:
        note += '已按各镜头时段合成字幕，请核对内容与时序。'
    if soundtrack != 'off':
        note += '已加入本地合成配乐。'
    out.update(local_cut=local, requires_review=True, video_duration=duration, soundtrack=soundtrack,
               original_audio=original, storyboard=rows, voice_script=script, caption_note=note)
    return out
