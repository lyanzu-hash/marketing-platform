// Local, visual shot-boundary analysis. No source bytes leave the browser.
const videoScenes = (() => {
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const median = xs => xs.slice().sort((a, b) => a - b)[Math.floor(xs.length / 2)] || 0;
  const cancelled = () => new DOMException('已取消视频分析。', 'AbortError');

  // Use both spatial change and the colour distribution. A pan can change
  // most pixels while leaving the overall distribution largely unchanged.
  function describe(pixels, time) {
    const hist = new Uint16Array(64);
    const luma = new Float32Array(pixels.length / 4);
    let light = 0, edges = 0;
    for (let i = 0; i < luma.length; i++) {
      const r = pixels[4*i], g = pixels[4*i+1], b = pixels[4*i+2];
      hist[((r >> 6) << 4) | ((g >> 6) << 2) | (b >> 6)]++;
      const y = (.299*r + .587*g + .114*b) / 255;
      luma[i] = y;
      light += y;
      if (i % 32) edges += Math.abs(y - luma[i-1]);
      if (i >= 32) edges += Math.abs(y - luma[i-32]);
    }
    return {time, pixels, hist, brightness:light/luma.length,
      sharpness:Math.min(1, edges / (luma.length * .18))};
  }

  function difference(a, b) {
    let spatial = 0, colour = 0;
    for (let i = 0; i < a.pixels.length; i += 4) {
      spatial += Math.abs(a.pixels[i] - b.pixels[i]) +
        Math.abs(a.pixels[i+1] - b.pixels[i+1]) + Math.abs(a.pixels[i+2] - b.pixels[i+2]);
    }
    for (let i = 0; i < a.hist.length; i++) colour += Math.abs(a.hist[i] - b.hist[i]);
    const n = a.pixels.length / 4;
    const rgb = spatial / (765*n);
    // Cap the histogram term so noise near a colour-bin edge cannot create a cut.
    return .72*rgb + .28*Math.min(colour/(2*n), 3*rgb);
  }

  function boundaries(frames, duration) {
    const changes = frames.slice(1).map((f, i) => difference(frames[i], f));
    const baseline = median(changes);
    const threshold = Math.max(.09, baseline + Math.max(.035, 3.5*median(changes.map(x => Math.abs(x-baseline)))));
    const margin = Math.min(.9, duration / 6);
    const selected = [], candidates = [];
    frames.forEach((f, i) => {
      // Ignore an isolated cut when measuring movement *within* a shot.
      f.motion = Math.min(changes[i-1] ?? changes[i], changes[i] ?? changes[i-1]);
      const exposure = Math.min(1, f.brightness/.30, (1-f.brightness)/.24);
      const movement = clamp(1 - Math.abs(f.motion-.06)/.09, 0, 1);
      f.quality = .42*exposure + .37*f.sharpness + .21*movement;
      if (!i) return;
      const score = changes[i-1], left = changes[i-2] || 0, right = changes[i] || 0;
      const at = (f.time + frames[i-1].time) / 2;
      if (at < margin || duration-at < margin || score < threshold ||
          score < 1.3*Math.max(left, right)) return;
      candidates.push({i, at, strength:score - (left+right)/2});
    });
    for (const cut of candidates.sort((a,b) => b.strength-a.strength)) {
      if (selected.every(other => Math.abs(cut.at-other.at) >= margin)) selected.push(cut);
      if (selected.length === 2) break;
    }
    return selected.sort((a,b) => a.at-b.at);
  }

  async function analyze(file, {signal, onProgress} = {}) {
    if (signal?.aborted) throw cancelled();
    if (!(file instanceof Blob) || !file.size) throw Error('请先选择一段视频。');
    const video = document.createElement('video');
    video.muted = true;
    video.playsInline = true;
    video.preload = 'auto';
    const url = URL.createObjectURL(file);
    const deadline = performance.now() + 30000;
    function check() {
      if (signal?.aborted) throw cancelled();
      if (performance.now() >= deadline) throw Error('分析超时，请剪短视频或降低分辨率后再试。');
    }
    function wait(event, load) {
      check();
      return new Promise((resolve, reject) => {
        const error = () => finish(Error('视频无法解码，请换用浏览器可播放的 MP4 或 WebM。'));
        const abort = () => finish(cancelled());
        const ready = () => finish();
        const timer = setTimeout(() => finish(Error('读取画面超时，请尝试较短的视频。')),
          Math.min(event === 'loadeddata' ? 9000 : 4000, deadline-performance.now()));
        function finish(err) {
          clearTimeout(timer);
          video.removeEventListener(event, ready);
          video.removeEventListener('error', error);
          signal?.removeEventListener('abort', abort);
          if (err) reject(err); else resolve();
        }
        video.addEventListener(event, ready);
        video.addEventListener('error', error);
        signal?.addEventListener('abort', abort, {once:true});
        try { load(); } catch { error(); }
      });
    }
    try {
      onProgress?.(0);
      await wait('loadeddata', () => {video.src = url;});
      const {duration, videoWidth:width, videoHeight:height} = video;
      if (!Number.isFinite(duration) || !width || !height) throw Error('无法识别视频的画面或时长。');
      if (duration < 1) throw Error('请使用至少 1 秒的视频。');
      const small = document.createElement('canvas'), thumb = document.createElement('canvas');
      small.width = 32; small.height = 18;
      thumb.width = Math.max(1, Math.min(200, Math.round(360*width/height)));
      thumb.height = Math.max(1, Math.round(thumb.width*height/width));
      const ctx = small.getContext('2d', {willReadFrequently:true});
      const picture = thumb.getContext('2d');
      async function sample(t) {
        check();
        if (Math.abs(video.currentTime-t) > .0001)
          await wait('seeked', () => {video.currentTime = t;});
        check();
        ctx.drawImage(video, 0, 0, 32, 18);
        return describe(ctx.getImageData(0, 0, 32, 18).data, t);
      }
      const count = clamp(Math.ceil(duration*2.5), 12, 54), frames = [];
      for (let i = 0; i < count; i++) {
        frames.push(await sample((i+.5)*duration/count));
        onProgress?.(.8*(i+1)/count);
      }
      const cuts = boundaries(frames, duration);
      // Refine only the two strongest transitions, at most eight extra seeks.
      for (const cut of cuts) {
        let a = frames[cut.i-1], b = frames[cut.i];
        for (let i = 0; i < 4 && b.time-a.time > .075; i++) {
          const middle = await sample((a.time+b.time)/2);
          if (difference(a, middle) < difference(middle, b)) a = middle;
          else b = middle;
        }
        cut.at = (a.time+b.time)/2;
      }
      const points = cuts.map(c => c.at);
      if (!points.length) points.push(duration/3, duration*2/3);
      if (points.length === 1) {
        if (points[0] >= duration/2) points.unshift(points[0]/2);
        else points.push((duration+points[0])/2);
      }
      points.unshift(0);
      points.push(duration);
      const scenes = [];
      for (let i = 0; i < 3; i++) {
        const start = points[i], end = points[i+1], centre = (start+end)/2;
        const inShot = frames.filter(f => f.time >= start && f.time < end);
        const rank = f => f.quality - .28*Math.abs(f.time-centre)/(end-start);
        const pick = inShot.sort((a,b) => rank(b)-rank(a))[0];
        await sample(pick?.time ?? centre);
        picture.drawImage(video, 0, 0, thumb.width, thumb.height);
        const mean = key => inShot.reduce((sum, f) => sum+f[key], 0) / Math.max(1, inShot.length);
        scenes.push({start,end,thumbnail:thumb.toDataURL('image/jpeg',.8),
          brightness:mean('brightness'),motion:mean('motion')});
        onProgress?.(.85+(i+1)*.05);
      }
      check();
      const note = ['未发现明显切点，已按时长均分为三段。','识别到 1 处明显切点，较长的一段已对半分。','已按 2 处明显切点分成三段。'][cuts.length];
      return {duration,width,height,scenes,note,detected:!!cuts.length,cutCount:cuts.length,
        samples:frames.map(({time,quality}) => ({time,quality}))};
    } finally {
      video.pause();
      video.removeAttribute('src');
      video.load();
      URL.revokeObjectURL(url);
    }
  }

  // Integer seconds are required by the existing three-shot timeline.
  // Honour the source rhythm for a reference, soften long holds for a highlight.
  function plan(result, targetDuration, {reference=false} = {}) {
    const {duration, scenes, samples=[]} = result;
    if (!Number.isInteger(targetDuration) || targetDuration < 3 || targetDuration > 90)
      throw Error('成片时长须为 3 到 90 之间的整秒。');
    const weights = scenes.map(s => reference ? s.end-s.start : Math.sqrt(s.end-s.start));
    const total = weights.reduce((a,b) => a+b, 0);
    const targets = weights.map(w => w*targetDuration/total);
    const secs = [1,1,1];
    for (let left = targetDuration-3; left; left--) {
      const best = [1,0,2].filter(i => secs[i]<30)
        .sort((i,j) => Math.round(1e6*((targets[j]-secs[j])-(targets[i]-secs[i]))))[0];
      secs[best]++;
    }
    let cursor = 0, remaining = targetDuration;
    return scenes.map((shot, i) => {
      const sec = secs[i];
      const centre = (shot.start+shot.end)/2;
      let start = shot.start;
      // Reserve the remaining duration so a first highlight near the end of
      // a long shot cannot push later shots outside the source or overlap them.
      if (duration >= targetDuration) {
        let lo = Math.max(cursor, shot.start), hi = Math.min(duration-remaining, shot.end-sec);
        if (lo > hi) { lo = cursor; hi = duration-remaining; }
        start = clamp(centre-sec/2, lo, hi);
        if (!reference && samples.length && hi>lo) {
          const score = t => {
            const window = samples.filter(f => f.time >= t && f.time < t+sec);
            const quality = window.length ? window.reduce((sum,f) => sum+f.quality,0)/window.length : 0;
            return quality - .15*Math.abs(t+sec/2-centre)/(shot.end-shot.start);
          };
          let best = score(start);
          for (const frame of samples) {
            const t = clamp(frame.time-sec/2, lo, hi), candidate = score(t);
            if (candidate > best) {start = t;best = candidate;}
          }
        }
        start = clamp(Math.round(start*1000)/1000, cursor, duration-remaining);
        cursor = start+sec;
      }
      remaining -= sec;
      return {start, sec, thumbnail:shot.thumbnail, short:duration<targetDuration && shot.end-shot.start<sec};
    });
  }
  return {analyze,plan};
})();
