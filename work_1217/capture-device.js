const captureDevice = (() => {
  let closeActive;

  // Chrome's streaming WebM has an unknown-sized Segment and usually no
  // Duration. Add the elapsed time to its first Info block, before the
  // unindexed media. Never touch files supplied from an album.
  async function timedWebM(blob, ms) {
    const bytes = new Uint8Array(await blob.slice(0, 4096).arrayBuffer());
    const read = (pos, n) => bytes.slice(pos, pos+n).reduce((a,b)=>a*256+b,0);
    function block(pos) {
      if (!bytes[pos]) return {};
      const width = Math.clz32(bytes[pos])-23, sizePos = pos+width;
      if (width>4 || !bytes[sizePos]) return {};
      const n = Math.clz32(bytes[sizePos])-23, start = sizePos+n;
      if (start>bytes.length) return {};
      const size = (bytes[sizePos] & (255 >> n))*256**(n-1) + read(sizePos+1,n-1);
      return {id:read(pos,width),sizePos,start,size,end:start+size};
    }
    const header = block(0), segment = block(header.end);
    if (header.id!==0x1a45dfa3 || segment.id!==0x18538067 || segment.end<=blob.size) return blob;
    const info = block(segment.start);
    if (info.id!==0x1549a966 || info.end>bytes.length) return blob;
    let scale=1000000;
    for (let pos=info.start;pos<info.end;) {
      const field=block(pos);
      if (!field.id || field.end>info.end || field.id===0x4489 || field.id===0xbf) return blob;
      if (field.id===0x2ad7b1) scale=read(field.start,field.size);
      pos=field.end;
    }
    if (!scale) return blob;
    const duration=new Uint8Array(11);
    duration.set([0x44,0x89,0x88]);
    new DataView(duration.buffer).setFloat64(3, ms*1e6/scale);
    const size=info.size+duration.length;
    const length=size<127 ? [128+size] : [64+(size>>8),size&255];
    return new Blob([blob.slice(0,info.sizePos),new Uint8Array(length),
      blob.slice(info.start,info.end),duration,blob.slice(info.end)],{type:'video/webm'});
  }

  function open({kind,title,tip,onFile,onBack}) {
    closeActive?.();
    const photo=kind==='image', noun=photo?'照片':'视频';
    const mobile=/Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent)||
      (navigator.platform==='MacIntel' && navigator.maxTouchPoints>1);
    const dialog=document.createElement('dialog');
    dialog.id='captureDeviceBox';
    dialog.setAttribute('aria-labelledby','captureDeviceTitle');
    dialog.innerHTML=`
      <style>
        #captureDeviceBox{width:min(580px,94vw);max-height:93svh;padding:20px;overflow:auto}
        #captureDeviceBox .cap-header,#captureDeviceBox .cap-actions{display:flex;align-items:center;gap:10px;justify-content:space-between}
        #captureDeviceBox h2{overflow-wrap:anywhere;font-size:18px}
        #captureDeviceBox .cap-close{font-size:24px;width:36px;height:36px;flex:none;border-radius:50%;background:#f1f4fa}
        #captureDeviceBox .cap-tip{color:#536581;line-height:1.65;margin:5px 0 13px;overflow-wrap:anywhere}
        #captureDeviceBox .cap-frame{position:relative;background:#14233b;border-radius:14px;overflow:hidden;display:grid;place-items:center}
        #captureDeviceBox .cap-frame video{display:block;width:100%;height:clamp(135px,35svh,320px);object-fit:contain;background:#101725}
        #captureDeviceBox .cap-empty{position:absolute;inset:15%;display:grid;place-content:center;justify-items:center;gap:9px;color:#d3dcf1;text-align:center;font-size:13px}
        #captureDeviceBox .cap-empty svg{height:40px;width:46px}
        #captureDeviceBox .cap-status{margin:12px 0;font-size:13px;line-height:1.6;color:#51627a}
        #captureDeviceBox .cap-status[data-recording="true"]{font-weight:600;color:#b23636}
        #captureDeviceBox .cap-actions button{flex:1;min-height:44px;padding:8px;white-space:normal}
        #captureDeviceBox button[data-recording="true"]{background:#c03838}
        #captureDeviceBox [hidden]{display:none!important}
      </style>
      <div class="cap-header"><h2 id="captureDeviceTitle"></h2><button class="cap-close" type="button" aria-label="关闭拍摄">×</button></div>
      <p class="cap-tip"></p>
      <div class="cap-frame">
        <video muted autoplay playsinline aria-label="摄像头预览"></video>
        <div class="cap-empty"><svg viewBox="0 0 48 40" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M6 10h8l4-6h12l4 6h8q4 0 4 4v18q0 4-4 4H6q-4 0-4-4V14q0-4 4-4Z"/><circle cx="24" cy="22" r="8"/></svg><span></span></div>
      </div>
      <p role="status" class="cap-status"></p>
      <div class="cap-actions"><button class="primary" type="button"></button><button class="btn" type="button"></button></div>
      <input type="file" hidden capture="environment"><input type="file" hidden>
    `;
    const find=s=>dialog.querySelector(s), preview=find('video'), empty=find('.cap-empty');
    const record=find('.primary'), choose=find('.btn'), status=find('.cap-status');
    const [native,manual]=dialog.querySelectorAll('input');
    native.accept=manual.accept=photo?'image/*':'video/*';
    find('h2').textContent=title||'拍摄'+noun;
    find('.cap-tip').textContent=tip||'将主体放在画面中间，保持镜头平稳。';
    choose.textContent=mobile?'从相册选择':'选择本机'+noun;
    const idle=mobile?'打开手机相机':'打开摄像头';
    const unavailable=!mobile && (!navigator.mediaDevices?.getUserMedia||(!photo&&!window.MediaRecorder));
    const defaultNote=mobile?'可直接拍摄，也可选择已有'+noun+'。':
      unavailable?'此浏览器无法调用摄像头，请直接选择本机'+noun+'。':
      photo?'开启后可预览取景，确认构图再拍照。':'开启后先预览，再点「开始录制」。本机录制不使用麦克风。';
    let stream, recorder, timer, generation=0, closed=false;

    function stop() {
      generation++;
      clearInterval(timer);
      if (recorder && recorder.state!=='inactive') recorder.stop();
      recorder=null;
      stream?.getTracks().forEach(track=>track.stop());
      stream=null;
      preview.srcObject=null;
    }
    function reset(message=defaultNote) {
      stop();
      empty.hidden=false;
      empty.querySelector('span').textContent=mobile?'使用手机相机拍摄'+noun:'摄像头未开启';
      status.dataset.recording=record.dataset.recording='false';
      status.textContent=message;
      record.textContent=idle;
      record.hidden=unavailable;
      record.disabled=choose.disabled=false;
    }
    function hideCamera() {
      if(document.hidden && !mobile && (stream||record.disabled))reset('切换页面时已关闭摄像头，可以重新拍摄。');
    }
    function dispose() {
      if(closed)return;
      closed=true;
      closeActive=null;
      stop();
      document.removeEventListener('visibilitychange',hideCamera);
      window.removeEventListener('pagehide',dispose);
      dialog.close();
      dialog.remove();
    }
    function back() {
      if(closed)return;
      dispose();
      onBack?.();
    }
    function accept(file) {
      if(closed||!file)return;
      if(!file.size||!file.type.startsWith(kind+'/'))return reset('文件无效，请选择可用的'+noun+'。');
      dispose();
      onFile(file);
    }
    function take(blob,extension) {
      if(!blob?.size)return reset('没有采集到有效画面，请重试或从本机选择。');
      accept(new File([blob],'门店实拍-'+Date.now()+'.'+extension,{type:blob.type}));
    }
    async function startPreview() {
      const id=++generation;
      record.disabled=true;
      status.textContent='请允许使用摄像头，或选择本机'+noun+'。';
      try {
        const camera=await navigator.mediaDevices.getUserMedia({
          video:{width:{ideal:1280},height:{ideal:720},facingMode:{ideal:'environment'}},audio:false
        });
        if (generation!==id) {camera.getTracks().forEach(track=>track.stop());return}
        stream=camera;
        camera.getVideoTracks()[0].onended=()=>{
          if(id===generation)reset('摄像头已断开，请重新连接或选择本机文件。');
        };
        preview.muted=true;
        preview.srcObject=camera;
        await preview.play();
        if(id!==generation)return;
        empty.hidden=true;
        record.disabled=false;
        record.textContent=photo?'拍照':'开始录制';
        status.textContent=photo?'确认画面清晰后拍照。':'预览中，尚未录制。开始后请拍满 1 秒。';
      } catch(e) {
        if(id!==generation)return;
        reset((e.name==='NotAllowedError'?'未获得摄像头权限。':'摄像头暂不可用。')+'可以重试或选择本机'+noun+'。');
      }
    }
    function shoot() {
      const id=generation;
      function fail() {
        if(id===generation)reset('拍摄失败，请重新拍摄或选择本机'+noun+'。');
      }
      try {
        if(photo){
          record.disabled=choose.disabled=true;
          const canvas=document.createElement('canvas');
          canvas.width=preview.videoWidth;canvas.height=preview.videoHeight;
          canvas.getContext('2d').drawImage(preview,0,0);
          canvas.toBlob(data=>{if(id===generation)take(data,'jpg')},'image/jpeg',.95);
          return;
        }
        const formats=['video/mp4;codecs=avc1.42E01F','video/mp4','video/webm;codecs=vp8','video/webm'];
        const parts=[];
        for(const mimeType of formats){
          if(!MediaRecorder.isTypeSupported(mimeType))continue;
          try {
            recorder=new MediaRecorder(stream,{mimeType});
            recorder.start(1000);
            break;
          } catch {recorder=null}
        }
        if(!recorder)return fail();
        const start=performance.now(), type=recorder.mimeType;
        recorder.onerror=fail;
        recorder.ondataavailable=e=>{if(e.data.size&&generation===id)parts.push(e.data)};
        recorder.onstop=async()=>{
          if(id!==generation)return;
          try {
            const ms=performance.now()-start;
            const mime=(parts[0]?.type||type).split(';')[0];
            let blob=new Blob(parts,{type:mime});
            if(mime==='video/webm')blob=await timedWebM(blob,ms);
            if(id===generation)take(blob,mime==='video/mp4'?'mp4':'webm');
          } catch {fail()}
        };
        record.textContent='完成录制';
        record.disabled=choose.disabled=true;
        status.dataset.recording=record.dataset.recording='true';
        const tick=()=>{
          const ms=performance.now()-start;
          if(ms>1250)record.disabled=false;
          status.textContent='● 正在录制　'+Math.floor(ms/1000)+' 秒　·　不录声音';
        };
        tick();timer=setInterval(tick,250);
      }catch{fail()}
    }
    record.onclick=()=>{
      if(mobile)return native.click();
      if(!stream)return startPreview();
      if(!recorder)return shoot();
      clearInterval(timer);
      record.disabled=true;
      status.textContent='正在保存实拍视频…';
      if(recorder.state!=='inactive')recorder.stop();
    };
    choose.onclick=()=>{reset();manual.click()};
    for(const input of [native,manual]){
      input.onchange=()=>{
        const file=input.files?.[0];
        input.value='';
        accept(file);
      };
    }
    find('.cap-close').onclick=back;
    dialog.oncancel=e=>{e.preventDefault();back()};
    dialog.onclose=back;
    dialog.onclick=e=>{if(e.target===dialog){
      const r=dialog.getBoundingClientRect();
      if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)back();
    }};
    closeActive=dispose;
    reset();
    document.body.append(dialog);
    dialog.showModal();
    document.addEventListener('visibilitychange',hideCamera);
    window.addEventListener('pagehide',dispose);
  }
  return {open,timedWebM,close:()=>closeActive?.()};
})();
