// Local rendering and optional server-backed video editing. The local route never submits media.
const videoRestyle=(()=>{
  const looks=[
    ['自然提亮','brightness(1.08) contrast(1.04) saturate(1.04)'],
    ['暖光','sepia(.16) saturate(1.16) brightness(1.05)'],
    ['清透','contrast(1.10) saturate(.91) brightness(1.08)'],
    ['黑白','grayscale(1) contrast(1.10)']
  ];
  const styles=[
    ['柔和窗光','保留商品原本的颜色、包装和形状。将光线改成窗边的柔和自然光，减弱杂乱反光。'],
    ['简洁背景','把背景换成简洁、浅色的台面，保留原镜头运动、商品细节和包装文字。'],
    ['暖色氛围','让背景带一点傍晚的暖光，保持主体颜色真实，不添加店内没有的物品。']
  ];
  const mb=1024*1024;
  const canceled=()=>new DOMException('已取消','AbortError');
  const available=()=>window.MediaRecorder&&HTMLCanvasElement.prototype.captureStream&&
    (window.AudioContext||window.webkitAudioContext)&&'filter' in document.createElement('canvas').getContext('2d');
  function loaded(video,signal){
    return new Promise((resolve,reject)=>{
      const timer=setTimeout(()=>finish(Error('读取视频超时，请换一条视频。')),15000);
      const abort=()=>finish(canceled());
      function finish(err){
        clearTimeout(timer);signal.removeEventListener('abort',abort);
        video.onloadeddata=video.onerror=null;
        if(err)reject(err);else resolve();
      }
      if(signal.aborted)return abort();
      signal.addEventListener('abort',abort);
      video.onloadeddata=()=>finish();
      video.onerror=()=>finish(Error('无法播放此视频，请尝试 MP4 格式。'));
      if(video.readyState>=2)finish();
    });
  }
  async function render(file,look,signal,progress){
    const input=document.createElement('video');
    input.playsInline=true;input.preload='auto';
    const canvas=document.createElement('canvas'),ctx=canvas.getContext('2d');
    const audio=new (window.AudioContext||window.webkitAudioContext)();
    const src=URL.createObjectURL(file);
    let stream,recorder,raf,timer;
    try{
      const source=audio.createMediaElementSource(input);
      const dest=audio.createMediaStreamDestination();
      source.connect(dest); // Route the audio only into the recording, never to the speakers.
      input.src=src;
      await Promise.all([audio.resume(),loaded(input,signal)]);
      const sec=input.duration;
      if(!(Number.isFinite(sec)&&sec>=1&&input.videoWidth&&input.videoHeight))
        throw Error('请选择时长至少 1 秒且能正常播放的视频。');
      const scale=Math.min(1,1280/Math.max(input.videoWidth,input.videoHeight));
      canvas.width=Math.max(2,Math.round(input.videoWidth*scale/2)*2);
      canvas.height=Math.max(2,Math.round(input.videoHeight*scale/2)*2);
      ctx.filter=look[1];
      const draw=()=>ctx.drawImage(input,0,0,canvas.width,canvas.height);
      draw();
      stream=canvas.captureStream(25);
      stream.addTrack(dest.stream.getAudioTracks()[0]);
      const formats=['video/mp4;codecs=avc1.42E01F,mp4a.40.2','video/mp4','video/webm;codecs=vp8,opus','video/webm'];
      const chunks=[];
      let bytes=0;
      await new Promise((resolve,reject)=>{
        let ended=false,prev=-1;
        const fail=()=>reject(Error('此设备无法完成录制，请换用新版 Edge 或 Chrome。'));
        if(signal.aborted)return reject(canceled());
        for(const mimeType of formats){
          if(!MediaRecorder.isTypeSupported(mimeType))continue;
          try{
            recorder=new MediaRecorder(stream,{mimeType,videoBitsPerSecond:3800000,audioBitsPerSecond:128000});
            recorder.ondataavailable=e=>{
              if(!e.data.size)return;
              bytes+=e.data.size;
              if(bytes>200*mb)return reject(Error('调色后超过 200 MB，请先截短原片。'));
              chunks.push(e.data);
            };
            recorder.onerror=fail;
            recorder.onstop=()=>ended?resolve():fail();
            recorder.start(1000);
            break;
          }catch{recorder=null}
        }
        if(!recorder)return fail();
        signal.addEventListener('abort',()=>reject(canceled()),{once:true});
        timer=setTimeout(()=>reject(Error('视频播放中断，请在前台重新调色。')),sec*1300+14000);
        input.onerror=fail;
        function tick(){
          if(ended)return;
          if(prev!==input.currentTime){
            prev=input.currentTime;
            draw();
            progress(Math.min(99,Math.floor(prev/sec*100)));
          }
          raf=requestAnimationFrame(tick);
        }
        input.onended=()=>{
          ended=true;
          if(recorder.state!=='inactive')recorder.stop();
        };
        input.play().then(tick,fail);
      });
      if(signal.aborted)throw canceled();
      if(!chunks.length)throw Error('未能保存视频，请换一条原片试试。');
      const type=(chunks[0].type||recorder.mimeType).split(';')[0],webm=type==='video/webm';
      let blob=new Blob(chunks,{type});
      if(webm)blob=await captureDevice.timedWebM(blob,sec*1000);
      return new File([blob],look[0]+'-'+Date.now()+(webm?'.webm':'.mp4'),{type});
    }finally{
      cancelAnimationFrame(raf);
      clearTimeout(timer);
      input.onended=input.onerror=null;
      if(recorder&&recorder.state!=='inactive')recorder.stop();
      stream?.getTracks().forEach(t=>t.stop());
      input.pause();input.removeAttribute('src');input.load();
      URL.revokeObjectURL(src);
      audio.close().catch(()=>{});
    }
  }

  function encode(file,signal){
    return new Promise((resolve,reject)=>{
      const reader=new FileReader();
      if(signal.aborted)return reject(canceled());
      const abort=()=>reader.abort();
      signal.addEventListener('abort',abort,{once:true});
      reader.onloadend=()=>signal.removeEventListener('abort',abort);
      reader.onabort=()=>reject(canceled());
      reader.onerror=()=>reject(Error('未能读取原片。'));
      reader.onload=()=>resolve(reader.result);
      const ext=(file.name||'').split('.').pop().toLowerCase();
      const type=({mov:'video/quicktime',webm:'video/webm',mp4:'video/mp4'})[ext]||file.type;
      reader.readAsDataURL(file.slice(0,file.size,type));
    });
  }

  function mount(root,{file,preview,onResult,onBusy=()=>{},initialMode='local',initialPrompt=''}){
    let closed=false,job=null,look=0,style=0,ai=initialMode==='ai',config=null,hideStop=false,ready=false;
    const priorFilter=preview?.style.filter||'';
    const uid=window.TRIAL_USER?.id, check=new AbortController();
    const url='/api/video-remix',sameSite={credentials:'same-origin',redirect:'error',cache:'no-store'};
    const pill=(key,index,name)=>'<button type="button" data-restyle-'+key+'="'+index+'" aria-pressed="false">'+name+'</button>';
    root.innerHTML='<section class="restyle-panel">'+
      '<div class="rs-tabs">'+pill('mode','local','本机调色')+pill('mode','ai','AI 修改画面')+'</div>'+
      '<div class="rs-group" data-rs-local><div class="rs-line"><b>选个色调</b><button type="button" data-restyle-compare>对比原片</button></div>'+
      '<div class="rs-options">'+looks.map(([n],i)=>pill('look',i,n)).join('')+'</div>'+
      '<small>在本机调整整条视频的色彩，保留原声。导出长边最多 1280 像素，请保持页面在前台。</small>'+
      '<section class="creation-note"><label>调色提示词<textarea rows="3" maxlength="500" data-rs-color></textarea></label><small>本机按所选色调处理，提示词供记录和复制。</small><div><button type="button" data-restyle-copy>复制提示词</button><button type="button" data-restyle-reset>恢复推荐</button></div></section>'+
      '<button type="button" class="rs-action" data-restyle-local>生成调色版</button></div>'+
      '<div class="rs-group" data-rs-ai hidden>'+
      '<div class="rs-options">'+styles.map(([n],i)=>pill('style',i,n)).join('')+'</div>'+
      '<label>画面修改提示词<textarea data-restyle-prompt maxlength="500" rows="3" placeholder="例如，把背景换成浅色桌面，保留商品和包装原色。"></textarea></label>'+
      '<div class="rs-line"><small data-restyle-limit></small><button type="button" data-restyle-copy>复制提示词</button><button type="button" data-restyle-reset>恢复推荐</button></div>'+
      '<label class="rs-consent" hidden><input type="checkbox" data-restyle-consent><span>我有权使用此素材，同意将视频画面与要求发送给模型服务，可能消耗一次 AI 额度。生成后请核对商品细节和声音。</span></label>'+
      '<button type="button" class="rs-action" data-restyle-send disabled>提交 AI 修改</button></div>'+
      '<div class="rs-state" data-restyle-state role="status"></div>'+
      '<progress max="100" hidden aria-label="调色进度"></progress>'+
      '<button type="button" data-restyle-stop hidden>取消调色</button>'+
      '<small data-restyle-info></small></section>';
    const $=s=>root.querySelector(s);
    const panel=$('.restyle-panel'),prompt=$('[data-restyle-prompt]'),consent=$('[data-restyle-consent]');
    const stop=$('[data-restyle-stop]'),bar=$('progress'),info=$('[data-restyle-info]'),status=$('[data-restyle-state]');
    const send=$('[data-restyle-send]'),local=$('[data-restyle-local]'),compare=$('[data-restyle-compare]');
    prompt.value=initialPrompt||styles[0][1];
    const color=$('[data-rs-color]'),colorText=()=>'将整条视频调为「'+looks[look][0]+'」，保留商品细节和现场原声。';
    color.value=colorText();
    function syncPrompt(field,previous,next){
      if(previous===next)return;
      field.value=field.value===previous?next:mergeMerchantPrompt(previous,field.value,next);
    }
    const mark=(key,val)=>panel.querySelectorAll('[data-restyle-'+key+']').forEach(el=>
      el.setAttribute('aria-pressed',el.getAttribute('data-restyle-'+key)===String(val)?'true':'false'));
    function message(text='',error=false){
      status.textContent=text;status.classList.toggle('rs-error',error);
    }
    function apply(){
      if(!preview)return;
      preview.style.filter=ai||compare.getAttribute('aria-pressed')==='true'?priorFilter:looks[look][1];
    }
    function update(){
      if(closed)return;
      mark('mode',ai?'ai':'local');mark('look',look);mark('style',style);
      $('[data-rs-ai]').hidden=!ai;
      $('[data-rs-local]').hidden=ai;
      compare.hidden=!preview;
      panel.querySelectorAll('button,input,textarea').forEach(el=>el.disabled=!!job&&el!==stop);
      local.disabled=!!job||!available();
      stop.hidden=bar.hidden=!job||ai||ready;
      apply();
      const active=!!config?.available;
      const maxBytes=Math.min(32*mb,config?.max_bytes||32*mb),minSec=config?.min_seconds||1,maxSec=config?.max_seconds||30;
      const seconds=preview?.duration;
      const reason=!/^(video\/(mp4|webm|quicktime))$/i.test(file.type)&&!/\.(mp4|webm|mov)$/i.test(file.name)?'请选择 MP4、MOV 或 WebM 视频。':
        file.size>maxBytes?'原片超过 '+Math.floor(maxBytes/mb)+' MB，请先截短。':
        Number.isFinite(seconds)&&(seconds<minSec||seconds>maxSec)?'原片需为 '+minSec+' 至 '+maxSec+' 秒，请换一条或先截短。':'';
      $('[data-restyle-limit]').textContent=reason||minSec+' 至 '+maxSec+' 秒，最多 '+Math.floor(maxBytes/mb)+' MB';
      info.textContent=!ai&&!available()?'此设备暂不支持本机调色，请换用新版 Edge 或 Chrome。':
        !config?'正在检查 AI 修改权限…':active?'AI 修改已开通。':(config.reason||'AI 修改尚未开通。')+(ai?' 可先复制要求。':' 可先用本机调色。');
      $('.rs-consent').hidden=!active||!!reason;
      send.hidden=!active||!!reason;
      send.disabled=!!job||!active||!!reason||!consent.checked||!prompt.value.trim();
    }
    async function verify(){
      const timer=setTimeout(()=>check.abort(),6500);
      try{
        if(!uid||!/^https?:$/.test(location.protocol))throw Error();
        const response=await fetch(url,{...sameSite,headers:{'X-Trial-User':uid},signal:check.signal});
        if(!response.ok)throw Error();
        const body=await response.json();
        config={...body,available:body.available===true};
      }catch{config={available:false,reason:'当前环境无法连接 AI 修改服务。'}}
      finally{clearTimeout(timer);update()}
    }
    function visibility(){
      if(document.hidden&&job&&!ai&&!ready){hideStop=true;job.abort()}
    }
    async function start(){
      if(job||closed||(ai?send.disabled:local.disabled))return;
      const controller=new AbortController();
      const signal=controller.signal;
      job=controller;ready=hideStop=false;
      let waiting=false;
      const label=ai?styles[style][0]:looks[look][0];
      compare.setAttribute('aria-pressed','false');compare.textContent='对比原片';
      preview?.pause();bar.value=0;
      onBusy(true);update();
      try{
        let result;
        if(!ai){
          message('正在调色，请保持页面在前台。');
          result=await render(file,looks[look],signal,n=>bar.value=n);
        }else{
          message('正在准备原片…');
          const source_video=await encode(file,signal);
          if(signal.aborted)throw canceled();
          const payload={source_video,prompt:prompt.value.trim(),style:label,consent:true,request_id:crypto.randomUUID()};
          message('已提交 AI 修改，请勿重复提交。可能需要几分钟。');
          waiting=true;
          const response=await fetch(url,{...sameSite,method:'POST',signal,
            headers:{'Content-Type':'application/json','X-Trial-User':uid},body:JSON.stringify(payload)});
          if(!response.ok){
            const body=await response.json().catch(()=>({}));
            waiting=false;
            throw Error(body.error||'AI 服务未返回成片，请检查开通情况及可用额度。');
          }
          const blob=await response.blob();
          if(!blob.size||!/^video\/mp4/i.test(blob.type))throw Error('未收到有效的 MP4 文件。');
          result=new File([blob],'AI修改-'+Date.now()+'.mp4',{type:'video/mp4'});
          waiting=false;
        }
        if(closed||signal.aborted)throw canceled();
        ready=true;update();message('正在保存新视频…');
        await onResult(result,{ai,style:label,videoPrompt:ai?prompt.value:color.value});
        if(!closed)message('新视频已生成。');
      }catch(error){
        if(closed)return;
        if(signal.aborted)message(hideStop?'页面离开前台，已停止调色。':'已取消，原片保留。');
        else message(waiting?'请求状态不明，请先核对任务及额度，避免重复提交。':error.message||'处理失败，请检查视频格式。',true);
      }finally{
        job=null;consent.checked=false;
        if(!closed){onBusy(false);update()}
      }
    }
    async function copy(prompt){
      prompt.focus();prompt.select();
      try{
        if(navigator.clipboard)await navigator.clipboard.writeText(prompt.value);
        else if(!document.execCommand('copy'))throw Error();
        if(!closed&&!job)message('已复制修改要求。');
      }catch{if(!closed&&!job)message('已选中文字，可长按或按 Ctrl+C 复制。')}
    }
    panel.onclick=e=>{
      const target=e.target.closest('button');
      if(!target||target.disabled||closed)return;
      if(target===stop){job?.abort();return}
      if(job)return;
      const data=target.dataset;
      if(target===send||target===local)return start();
      if('restyleCopy' in data)return copy(ai?prompt:color);
      if('restyleReset' in data){
        if(ai){prompt.value=styles[style][1];consent.checked=false}
        else color.value=colorText();
        update();message('已按当前设置恢复。');return;
      }
      message();
      if(target===compare){
        const original=compare.getAttribute('aria-pressed')!=='true';
        compare.setAttribute('aria-pressed',String(original));compare.textContent=original?'查看调色':'对比原片';
      }else{
        compare.setAttribute('aria-pressed','false');compare.textContent='对比原片';
        if('restyleMode' in data)ai=data.restyleMode==='ai';
        if('restyleLook' in data){const previous=colorText();look=Number(data.restyleLook);syncPrompt(color,previous,colorText())}
        if('restyleStyle' in data){const previous=styles[style][1];style=Number(data.restyleStyle);syncPrompt(prompt,previous,styles[style][1])}
        consent.checked=false;
      }
      update();
    };
    prompt.oninput=()=>{consent.checked=false;message();update()};
    consent.onchange=update;
    preview?.addEventListener('loadedmetadata',update);
    document.addEventListener('visibilitychange',visibility);
    update();verify();
    return ()=>{
      if(closed)return;
      closed=true;check.abort();job?.abort();
      if(job)onBusy(false);
      document.removeEventListener('visibilitychange',visibility);
      preview?.removeEventListener('loadedmetadata',update);
      if(preview)preview.style.filter=priorFilter;
      panel.remove();
    };
  }
  return {mount};
})();
