// Keep a reference clip only inside this dialog. Only an accepted result belongs to a draft.
const voiceClone=(()=>{
 const reference='大家好，欢迎来到我的店。今天给大家介绍一下店里的新鲜好物。';
 const script=item=>item?.voiceDraft?.text;
 const take=item=>item?.voiceDraft?.file;
 const url='/api/voice-clone';
 function headers(){
   const who=document.querySelector('meta[name="merchant-workspace"]')?.content;
   return who?{'X-Trial-User':who}:{};
 }
 function encode(file){
   return new Promise((resolve,reject)=>{
     const reader=new FileReader();
     reader.onload=()=>resolve(reader.result.split(',')[1]);
     reader.onerror=()=>reject(Error('无法读取这段录音。'));
     reader.readAsDataURL(file);
   });
 }
 async function errorFor(response){
   const info=await response.json().catch(()=>({}));
   return Error(info.error||info.reason||info.message||'当前预览未启用声音克隆，请打开带声音服务的版本。');
 }
 function open({text,editable=false,onUse,previous=null,onRemove=null,review=false,currentPrice=''}){
   if(document.querySelector('#voiceCloneBox'))return;
   const box=document.createElement('dialog');
   box.id='voiceCloneBox';box.setAttribute('aria-labelledby','vc-title');
   const button=(id,title,cls='')=>'<button type="button" id="vc-'+id+'" class="'+cls+'">'+title+'</button>';
   box.innerHTML='<header><div><small>数字主播</small><h2 id="vc-title">克隆我的声音</h2></div>'+
     '<button id="vc-close" type="button" aria-label="关闭声音克隆">'+I('close')+'</button></header>'+
     '<div class="vc-scroll"><div id="vc-status" role="status" aria-live="polite"></div>'+
     '<div id="vc-content"><div class="vc-label">用平时说话的语气，读一遍这句话</div>'+
     '<p class="vc-quote">'+reference+'</p><div class="vc-buttons">'+button('record','开始录音')+button('upload','上传本人录音')+'</div>'+
     '<input type="file" accept="audio/*,.m4a,.wav,.mp3,.webm" id="vc-file" hidden>'+
     '<small id="vc-guide">3–15 秒，安静环境下录制，不要配乐。也可以上传一段其他内容的录音。</small>'+
     '<div id="vc-source" hidden><audio aria-label="本人样音" controls preload="metadata"></audio>'+
     '<label for="vc-transcript">录音里说了什么？</label><textarea id="vc-transcript" maxlength="180" rows="2" placeholder="逐字填写录音原话，和声音保持一致"></textarea></div>'+
     '<label for="vc-script">让数字人说</label><textarea id="vc-script" rows="3" maxlength="120"></textarea>'+
     '<small id="vc-count"></small><label class="vc-consent"><input id="vc-consent" type="checkbox"><span>我确认是本人录音，同意用它生成本次数字人配音。</span></label>'+
     '<small>点生成后才提交样音。本服务不保存原始录音，确认使用的配音会随作品保存在此浏览器。</small></div>'+
     '<div id="vc-result" hidden><div class="vc-label">试听数字人配音</div><p id="vc-spoken"></p>'+
     '<audio aria-label="试听数字人配音" controls preload="auto"></audio><small>请核对音色、读音和价格。保存后视频时长将跟随配音。</small>'+
     '<div class="vc-buttons">'+button('again','重新调整')+(previous?button('remove','移除配音'):'')+'</div></div></div>'+
     '<footer>'+button('cancel','取消')+button('generate','生成试听','primary')+button('use',editable?'用于数字主播':'使用这段配音','primary')+'</footer>';
   document.body.appendChild(box);
   const q=id=>box.querySelector('#vc-'+id);
   const sample=q('source').querySelector('audio'),preview=q('result').querySelector('audio');
   let stream=null,recorder=null,timer=0,refFile=null,generated=null;
   let ready=false,busy=false,closed=false,bad=false;
   const abort=new AbortController();
   const revoke=el=>{el.pause();if(el.src){URL.revokeObjectURL(el.src);el.removeAttribute('src');el.load()}};
   const show=(msg='',error=false)=>{
     q('status').textContent=msg;q('status').classList.toggle('error',error);
     if(msg)box.querySelector('.vc-scroll').scrollTop=0;
   };
   const guide='3–15 秒，安静环境下录制，不要配乐。也可以上传一段其他内容的录音。';
   function sync(){
     const recording=!!recorder, words=q('script').value.trim();
     const invalid=!words||words.length>120||/[<>\x00-\x09\x0b-\x1f\x7f\u202a-\u202e\u2066-\u2069]/.test(words);
     q('count').textContent=words.length+' / 120 字'+(invalid?' · 请核对口播稿，最多 120 字':editable?'':' · 可返回主播页修改口播稿');
     q('count').classList.toggle('error',invalid);
     q('content').hidden=!!generated;q('result').hidden=!generated;
     q('use').hidden=!generated;q('use').disabled=busy;
     q('generate').hidden=!!generated;
     q('generate').disabled=busy||!ready||recording||invalid||!refFile||!q('transcript').value.trim()||!q('consent').checked;
     q('generate').textContent=busy&&refFile?'正在生成…':'生成试听';
     q('upload').disabled=recording||busy||!ready;
     q('record').disabled=busy||!ready;
     q('record').classList.toggle('recording',recording);
     q('record').textContent=recording?'停止录音':refFile?'重新录音':'开始录音';
     for(const k of ['script','transcript','consent','again','remove'])if(q(k))q(k).disabled=busy||recording;
   }
   function stopTracks(){
     clearInterval(timer);
     stream?.getTracks().forEach(t=>t.stop());stream=null;
   }
   function close(){
     if(closed)return;
     closed=true;abort.abort();
     if(recorder?.state==='recording')recorder.stop();
     stopTracks();revoke(sample);revoke(preview);
     refFile=null;generated=null;
     window.removeEventListener('pagehide',close);
     box.close();box.remove();
   }
   async function receive(file,live=false){
     if(!file||closed||busy)return;
     busy=true;
     revoke(sample);refFile=null;q('source').hidden=true;q('consent').checked=false;
     q('guide').textContent=guide;
     show('正在检查录音…');sync();
     try{
       const clip=await prepareNarration(file,24000,true);
       if(closed)return;
       refFile=clip.file;sample.src=URL.createObjectURL(refFile);
       q('transcript').value=live?reference:'';
       q('guide').textContent='已选样音 · '+clip.duration.toFixed(1)+' 秒。请核对录音原话。';
       q('source').hidden=false;show();
     }catch(e){show(/[一-龥]/.test(e.message)?e.message:'无法播放这段录音，请换用 WAV 或 MP3。',true)}
     finally{busy=false;sync()}
   }
   async function record(){
     if(recorder){if(recorder.state==='recording')recorder.stop();return}
     if(!navigator.mediaDevices?.getUserMedia||!window.MediaRecorder){
       return show('这里无法直接录音，请使用 HTTPS 或本机预览，也可以上传录音。',true);
     }
     busy=true;sample.pause();sync();show('请允许浏览器使用麦克风。');
     try{
       stream=await navigator.mediaDevices.getUserMedia({audio:true});
       if(closed){stopTracks();return}
       const chunks=[];
       recorder=new MediaRecorder(stream);
       recorder.ondataavailable=e=>{if(e.data.size)chunks.push(e.data)};
       recorder.onstop=()=>{
         const mime=recorder.mimeType;
         stopTracks();recorder=null;
         if(!closed)receive(new Blob(chunks,{type:mime}),true);
       };
       recorder.start();
       const from=performance.now();
       const tick=()=>{
          const elapsed=(performance.now()-from)/1000;
          q('guide').textContent='正在录音 · '+elapsed.toFixed(1)+' 秒，读完点「停止录音」。';
          if(elapsed>=14.4&&recorder?.state==='recording')recorder.stop();
       };
       show();tick();timer=setInterval(tick,150);
     }catch{stopTracks();recorder=null;show('麦克风不可用。可以检查浏览器权限，或直接上传本人录音。',true)}
     finally{busy=false;sync()}
   }
   function present(result){
     generated=result;preview.src=URL.createObjectURL(result.file);
     q('spoken').textContent=result.text;
     show();sync();box.querySelector('.vc-scroll').scrollTop=0;
   }
   async function generate(){
     if(q('generate').disabled||closed)return;
     busy=true;sample.pause();sync();show('正在用你的声音读口播稿，可能需要一分钟。');
     try{
       const target=q('script').value.trim();
       const payload={audio:await encode(refFile),transcript:q('transcript').value.trim(),text:target,consent:q('consent').checked};
       const r=await fetch(url,{method:'POST',signal:abort.signal,cache:'no-store',redirect:'error',
          headers:{...headers(),'Content-Type':'application/json'},body:JSON.stringify(payload)});
       if(!r.ok||!r.headers.get('content-type')?.startsWith('audio/wav'))throw await errorFor(r);
       const file=new File([await r.blob()],'数字主播配音.wav',{type:'audio/wav'});
       const info=await prepareNarration(file);
       if(!closed)present({file,text:target,duration:info.duration});
     }catch(e){if(!closed)show(/[一-龥]/.test(e.message)?e.message:'未能生成配音，请确认声音服务可用后重试。',true)}
     finally{busy=false;sync()}
   }
   q('use').onclick=async()=>{
      if(!generated||busy)return;
      busy=true;preview.pause();sync();
      try{
        if(await onUse(generated.file,generated.text,generated.duration)!==false)return close();
        show('未能应用配音，请返回检查口播稿或重新生成。',true);
      }catch{show('暂时无法使用配音，请重试。',true)}
      finally{busy=false;sync()}
   };
   q('again').onclick=()=>{revoke(preview);generated=null;show(bad||'',!!bad);sync()};
   if(q('remove'))q('remove').onclick=()=>{onRemove?.();close()};
   q('upload').onclick=()=>q('file').click();
   q('file').onchange=()=>{const f=q('file').files[0];q('file').value='';receive(f)};
   q('record').onclick=record;
   q('generate').onclick=generate;
   q('cancel').onclick=q('close').onclick=close;
   box.oncancel=e=>{e.preventDefault();close()};
   box.oninput=sync;
   q('script').value=text;q('script').readOnly=!editable;
   window.addEventListener('pagehide',close,{once:true});
   if(previous){
     present(previous);
     if(review){
       show((currentPrice?'方案现价为 '+currentPrice+'。':'方案有变动。')+'这段配音还是原稿，请核对后使用，或点「重新调整」按新稿生成。',true);
       q('use').textContent='继续用原配音';
       q('again').addEventListener('click',()=>{q('use').textContent='用于数字主播'});
     }
   }
   sync();box.showModal();
   (async()=>{
     try{
       if(location.protocol==='file:')throw Error('声音克隆需要本地预览或已启用模型的试用服务。');
       const result=await fetch(url,{headers:headers(),signal:abort.signal,cache:'no-store'});
       if(!result.ok)throw await errorFor(result);
       const status=await result.json();
       if(!status.available)throw Error(status.reason);
       ready=true;
     }catch(e){
       bad=/[一-龥]/.test(e.message)?e.message:'当前版本未启用声音克隆，请使用已安装声音模型的预览服务。';
       if(!closed&&!generated)show(bad,true);
     }
     sync();
   })();
 }
 return {open,script,take};
})();
