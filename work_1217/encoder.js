// 单轨、静音视频。优先将 WebCodecs 输出封装成可直接定位播放的 MP4。
(() => {
  'use strict';
  const FPS = 25;
  const bytes = (...a) => Uint8Array.of(...a);
  const u16 = n => bytes(n >>> 8,n);
  const u32 = n => bytes(n >>> 24,n >>> 16,n >>> 8,n);
  const zeros = n => new Uint8Array(n);
  const str = s => new TextEncoder().encode(s);
  function join(...a) {
    const buf = zeros(a.reduce((n,x) => n+x.length,0));
    let offset=0;
    for (const x of a) {buf.set(x,offset);offset+=x.length;}
    return buf;
  }
  const box = (type,...parts) => join(u32(8+parts.reduce((n,x)=>n+x.length,0)),str(type),...parts);
  const full = (type,flags,...parts) => box(type,u32(flags),...parts);
  const matrix = join(u32(65536),zeros(12),u32(65536),zeros(12),u32(0x40000000));
  function movie(w,h,ms,avcC,samples) {
    if (!avcC || !samples.length || !samples[0].key) throw new Error('视频编码失败，请换用新版浏览器。');
    const ftyp = box('ftyp',str('isom'),u32(512),str('isomiso2avc1mp41'));
    const timing = join(zeros(8),u32(1000),u32(ms));
    const mvhd = full('mvhd',0,timing,u32(65536),u16(256),zeros(10),matrix,zeros(24),u32(2));
    const tkhd = full('tkhd',7,zeros(8),u32(1),zeros(4),u32(ms),zeros(16),matrix,u32(w*65536),u32(h*65536));
    const mdhd = full('mdhd',0,timing,u16(0x55c4),zeros(2));
    const hdlr = full('hdlr',0,zeros(4),str('vide'),zeros(12),str('VideoHandler\0'));
    const vmhd = full('vmhd',1,zeros(8));
    const dinf = box('dinf',full('dref',0,u32(1),full('url ',1)));
    const avc1 = box('avc1',zeros(6),u16(1),zeros(16),u16(w),u16(h),u32(72*65536),u32(72*65536),
      zeros(4),u16(1),zeros(32),u16(24),u16(65535),box('avcC',avcC));
    const stsd = full('stsd',0,u32(1),avc1);
    const keyframes=[], runs=[];
    samples.forEach((s,i) => {
      const dt = (samples[i+1]?.time ?? ms) - s.time;
      if (dt<1 || (i===0 && s.time!==0)) throw new Error('视频帧顺序异常，请重新导出。');
      if (s.key) keyframes.push(u32(i+1));
      if (runs.length && runs[runs.length-1].dt===dt) runs[runs.length-1].n++;
      else runs.push({n:1,dt});
    });
    const stts = full('stts',0,u32(runs.length),...runs.map(x=>join(u32(x.n),u32(x.dt))));
    const stss = full('stss',0,u32(keyframes.length),...keyframes);
    const stsc = full('stsc',0,u32(1),u32(1),u32(samples.length),u32(1));
    const stsz = full('stsz',0,u32(0),u32(samples.length),...samples.map(s=>u32(s.data.length)));
    function makeMoov(offset) {
      const stbl = box('stbl',stsd,stts,stss,stsc,stsz,full('stco',0,u32(1),u32(offset)));
      const mdia = box('mdia',mdhd,hdlr,box('minf',vmhd,dinf,stbl));
      return box('moov',mvhd,box('trak',tkhd,mdia));
    }
    const moov=makeMoov(ftyp.length+makeMoov(0).length+8);
    const mdatHeader=join(u32(8+samples.reduce((n,s)=>n+s.data.length,0)),str('mdat'));
    return new Blob([ftyp,moov,mdatHeader,...samples.map(s=>s.data)],{type:'video/mp4'});
  }

  window.encodeMovie = async function({width,height,seconds,draw,progress,signal,realtime=false}) {
    const ms = Math.round(seconds*1000);
    if (![width,height].every(n=>Number.isInteger(n) && n>0 && n%2===0 && n<=4096)
       || !Number.isFinite(ms) || ms<40 || ms>120000 || typeof draw!=='function')
      throw new Error('请检查画面尺寸和视频时长。');
    const deadline = performance.now()+Math.max(45000,ms*4);
    function check() {
      if (signal?.aborted) throw new DOMException('已取消导出','AbortError');
      if (performance.now()>deadline) throw new Error('导出超时，请降低分辨率后重试。');
    }
    check();
    // 编码器能力查询、等待队列和结束写入都可取消。
    function guard(promise,timeout=12000) {
      return new Promise((resolve,reject)=>{
        const finish=(f,value)=>{
          clearTimeout(timer);
          signal?.removeEventListener('abort',abort);
          f(value);
        };
        const abort=()=>finish(reject,new DOMException('已取消导出','AbortError'));
        const timer=setTimeout(()=>finish(reject,new Error('浏览器编码超时，请重试。')),timeout);
        signal?.addEventListener('abort',abort,{once:true});
        if(signal?.aborted) abort();
        Promise.resolve(promise).then(x=>finish(resolve,x),e=>finish(reject,e));
      });
    }
    const canvas = document.createElement('canvas');
    canvas.width=width; canvas.height=height;
    const ctx=canvas.getContext('2d',{alpha:false});
    if (!ctx) throw new Error('无法创建视频画面，请关闭其他窗口重试。');
    const bitrate=Math.round(Math.max(2000000,Math.min(12000000,width*height*4.5)));
    const wait = t => new Promise(r=>setTimeout(r,t));
    let encoder,track,recorder,failure,recording;
    let avcC;
    const samples=[],parts=[];
    const codec='avc1.42E028';
    try {
      if (window.VideoEncoder && window.VideoFrame) {
        const config={codec,width,height,framerate:FPS,bitrate,latencyMode:'realtime',avc:{format:'avc'}};
        try {
          if ((await guard(VideoEncoder.isConfigSupported(config),3500)).supported) {
            encoder = new VideoEncoder({
              output(chunk,metadata){
                if(metadata?.decoderConfig?.description)
                  avcC=new Uint8Array(metadata.decoderConfig.description).slice();
                const data = zeros(chunk.byteLength);
                chunk.copyTo(data);
                samples.push({data,time:Math.round(chunk.timestamp/1000),key:chunk.type==='key'});
              },
              error(){failure=new Error('MP4 编码失败，请降低分辨率后重试。');}
            });
            encoder.configure(config);
          }
        } catch (e) {
          check();
          if (encoder && encoder.state!=='closed') encoder.close();
          encoder=null;
        }
      }
      if (!encoder) {
        const mimeType=window.MediaRecorder && canvas.captureStream &&
          ['video/mp4;codecs='+codec,'video/mp4;codecs=avc1.420028','video/webm;codecs=vp8','video/webm']
          .find(t=>MediaRecorder.isTypeSupported(t));
        if(!mimeType) throw new Error('浏览器不支持本地视频导出，请用新版 Edge 或 Chrome 打开。');
        track = canvas.captureStream(FPS).getVideoTracks()[0];
        recorder = new MediaRecorder(new MediaStream([track]),{mimeType,videoBitsPerSecond:bitrate});
        recording = new Promise(resolve=>{
          recorder.ondataavailable=e=>{if(e.data?.size) parts.push(e.data);};
          recorder.onerror=()=>{failure=new Error('录制失败，请使用新版浏览器重试。');resolve();};
          recorder.onstop=resolve;
        });
        realtime=true;
      }
      check();
      progress?.(0);
      const start=performance.now(),step=1000/FPS;
      for(let time=0,i=0;time<ms;i++,time+=step) {
        check();
        if (failure) throw failure;
        if (realtime && i>0) {
          const remaining=start+time-performance.now();
          if(remaining>0) await wait(remaining);
          check();
          const now=performance.now()-start;
          if (now-time>1500) throw new Error('导出被中断，请保持本页在前台并重试。');
          time=Math.max(time,Math.floor(now/step)*step);
          if(time>=ms) break;
        }
        ctx.save();
        try { draw(ctx,time/1000); } finally { ctx.restore(); }
        if(encoder) {
          const frame=new VideoFrame(canvas,{timestamp:time*1000,duration:Math.min(step,ms-time)*1000});
          try { encoder.encode(frame,{keyFrame:i%(2*FPS)===0}); } finally { frame.close(); }
          if (encoder.encodeQueueSize>=6) {
            while (encoder.encodeQueueSize>2) {
              await wait(5);check();if(failure) throw failure;
            }
          } else if(i%5===4) await wait(0);
        } else if(i===0) recorder.start();
        progress?.(time/ms);
      }
      check();
      if(failure) throw failure;
      let blob;
      if(encoder) {
        await guard(encoder.flush());
        if(failure) throw failure;
        blob=movie(width,height,ms,avcC,samples);
      } else {
        await wait(Math.max(0,start+ms-performance.now()));
        check();
        recorder.stop();
        await guard(recording);
        if(failure) throw failure;
        if(!parts.length) throw new Error('未能录制视频，请使用新版浏览器重试。');
        blob=new Blob(parts,{type:parts[0].type.split(';')[0] || recorder.mimeType.split(';')[0]});
      }
      check();
      progress?.(1);
      return blob;
    } catch (e) {
      if (e?.name==='AbortError' || /[\u4e00-\u9fff]/.test(e?.message)) throw e;
      throw failure || new Error('导出失败，请检查素材并使用新版 Edge 或 Chrome 重试。');
    } finally {
      if (encoder && encoder.state!=='closed') encoder.close();
      if (recorder && recorder.state!=='inactive') recorder.stop();
      track?.stop();
      canvas.width=canvas.height=0;
    }
  };
})();
