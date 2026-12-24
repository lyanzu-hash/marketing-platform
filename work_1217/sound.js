// 导入音轨只接到录制流，不连接扬声器，不读取麦克风或原片音轨。
(() => {
  'use strict';
  window.encodeWithSound = async function({
    width,height,seconds,draw,progress,signal,audioFile,offset=0,volume=.7
  }) {
    const abort = () => new DOMException('已取消导出','AbortError');
    const check = () => {if (signal?.aborted) throw abort();};
    check();
    if (!audioFile) {
      if (!window.encodeMovie) throw new Error('未加载静音视频模块，请重新打开完整页面。');
      return window.encodeMovie({width,height,seconds,draw,progress,signal,realtime:true});
    }
    const duration=Math.round(seconds*1000), fps=25, step=1000/fps;
    if (![width,height].every(n=>Number.isInteger(n)&&n>=2&&n%2===0&&n<=4096)
       || !Number.isFinite(duration) || duration<40 || duration>120000 || typeof draw!=='function')
      throw new Error('请检查画面尺寸和视频时长。');
    offset=Number(offset);volume=Number(volume);
    if (!Number.isFinite(offset)||offset<0) throw new Error('音频起点不能早于 0 秒。');
    if (!Number.isFinite(volume)||volume<0||volume>1) throw new Error('请将音量设为 0% 至 100%。');
    if (!audioFile.size||!audioFile.arrayBuffer) throw new Error('请选择有效的本地音频文件。');
    const AudioCtx=window.AudioContext||window.webkitAudioContext;
    const formats=['video/mp4;codecs=avc1.42E028,mp4a.40.2','video/mp4;codecs=avc1,mp4a.40.2',
      'video/webm;codecs=vp8,opus','video/webm;codecs=vp9,opus','video/mp4'];
    const canvas=document.createElement('canvas');
    if (!AudioCtx||!canvas.captureStream||!window.MediaRecorder?.isTypeSupported)
      throw new Error('浏览器不支持带音轨导出，请用新版 Edge 或 Chrome，或改用静音导出。');
    const mimeTypes=formats.filter(t=>MediaRecorder.isTypeSupported(t));
    if (!mimeTypes.length) throw new Error('当前浏览器无法录制带音轨的视频，请换用新版浏览器。');
    canvas.width=width;canvas.height=height;
    const ctx=canvas.getContext('2d',{alpha:false});
    if (!ctx) throw new Error('无法创建视频画面，请降低分辨率后重试。');
    let audio,source,gain,sink,pad,track,rec,failed;
    const parts=[];
    function guard(promise,ms,message) {
      return new Promise((resolve,reject)=>{
        const finish=(fn,result)=>{
          clearTimeout(timer);signal?.removeEventListener('abort',cancel);fn(result);
        };
        const cancel=()=>finish(reject,abort());
        const timer=setTimeout(()=>finish(reject,new Error(message)),ms);
        signal?.addEventListener('abort',cancel,{once:true});
        if(signal?.aborted)cancel();
        Promise.resolve(promise).then(v=>finish(resolve,v),()=>finish(reject,new Error(message)));
      });
    }
    try {
      progress?.(0);
      audio=new AudioCtx({sampleRate:48000});
      if(audio.state!=='running')
        await guard(audio.resume(),4000,'无法启动音频，请保持此页面在前台，点击导出重试。');
      const bytes=await guard(audioFile.arrayBuffer(),15000,'读取音频失败，请重新选择文件。');
      const buffer=await guard(audio.decodeAudioData(bytes),25000,'无法解码此音频，请换用可播放的 MP3、WAV 或 M4A。');
      if(!buffer?.duration||offset>=buffer.duration)
        throw new Error('音频起点须小于音频总时长，请调整后重试。');
      check();
      source=audio.createBufferSource();source.buffer=buffer;source.loop=false;
      gain=audio.createGain();gain.gain.value=volume;
      sink=audio.createMediaStreamDestination();
      source.connect(gain);gain.connect(sink);
      // 维持输出流，避免浏览器在短音频结束时提前截断 AAC 轨。
      pad=audio.createBufferSource();pad.buffer=audio.createBuffer(1,128,audio.sampleRate);
      pad.loop=true;pad.connect(sink);
      track=canvas.captureStream(fps).getVideoTracks()[0];
      const stream=new MediaStream([track,...sink.stream.getAudioTracks()]);
      const bitrate=Math.round(Math.max(2000000,Math.min(12000000,width*height*4.5)));
      let ended;
      for(const mimeType of mimeTypes) {
        try {
          const r=new MediaRecorder(stream,{mimeType,videoBitsPerSecond:bitrate,audioBitsPerSecond:128000});
          ended=new Promise(resolve=>{
            r.ondataavailable=e=>{if(e.data?.size)parts.push(e.data);};
            r.onstop=resolve;
            r.onerror=()=>{failed=new Error('音视频录制失败，请降低分辨率或换用新版浏览器。');resolve();};
          });
          r.start();rec=r;break;
        } catch (_) { /* 某些设备报告支持但无法启动硬件编码，尝试下一个容器。 */ }
      }
      if(!rec)throw new Error('无法启动音视频录制，请使用新版 Edge 或 Chrome，或改用静音导出。');
      const start=performance.now();
      pad.start();
      source.start(audio.currentTime,offset,Math.min(buffer.duration-offset,duration/1000));
      for(let t=0;t<duration;t+=step) {
        const wait=start+t-performance.now();
        if(wait>0)await new Promise(r=>setTimeout(r,wait));
        check();
        if(failed)throw failed;
        if(rec.state!=='recording'||audio.state!=='running')throw new Error('音视频录制已中断，请保持本页在前台重试。');
        const now=performance.now()-start;
        if(now-t>1100)throw new Error('录制被中断，请保持本页在前台并降低分辨率重试。');
        if(t)t=Math.max(t,Math.floor(now/step)*step);
        if(t>=duration)break;
        ctx.save();
        try{draw(ctx,t/1000);}finally{ctx.restore();}
        track.requestFrame?.();
        progress?.(t/duration);
      }
      // 最后一帧绘制完再给 AAC 两至三个音频帧的编码时间。
      const remaining=start+duration+(rec.mimeType.includes('mp4a')?55:0)-performance.now();
      if(remaining>0)await new Promise(r=>setTimeout(r,remaining));
      check();
      if(failed)throw failed;
      rec.stop();
      await guard(ended,12000,'录制文件写入超时，请重新导出。');
      if(failed)throw failed;
      if(!parts.length)throw new Error('未录制到音视频数据，请重新导出。');
      check();
      const type=(parts[0].type||rec.mimeType).split(';')[0];
      const result=new Blob(parts,{type});
      progress?.(1);
      return result;
    } catch(e) {
      if(signal?.aborted||e?.name==='AbortError')throw abort();
      if(/[\u4e00-\u9fff]/.test(e?.message))throw e;
      throw failed||new Error('带音轨导出失败，请检查音频、视频素材或改用新版浏览器。');
    } finally {
      if(rec&&rec.state!=='inactive')rec.stop();
      track?.stop();sink?.stream.getTracks().forEach(t=>t.stop());
      try{source?.stop();}catch(_){}
      try{pad?.stop();}catch(_){}
      source?.disconnect();gain?.disconnect();pad?.disconnect();
      if(audio&&audio.state!=='closed')audio.close().catch(()=>{});
      canvas.width=canvas.height=0;
    }
  };
})();
