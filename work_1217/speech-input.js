// Voice commands use a separate recognizer. Only a confirmed text message enters chat.
const speechInput=(()=>{
 const icon='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" aria-hidden="true"><rect x="8" y="2.5" width="8" height="12.5" rx="4"/><path d="M5 11.5a7 7 0 0 0 14 0M12 19v2.5m-3 0h6"/></svg>';
 const button=()=>'<button type="button" class="speech-launch" title="语音输入" aria-label="语音输入" aria-haspopup="dialog">'+icon+'</button>';
 const api='/api/speech-input';
 function open(input,send){
   if(!input||document.getElementById('speechBox'))return;
   const prefix=input.value.trim();
   const example=input.id==='message'?'今天想推草莓，十九块九一盒':'改成十五秒，开头先拍特写';
   const box=document.createElement('dialog');
   box.id='speechBox';box.setAttribute('aria-labelledby','sp-title');
   box.innerHTML='<div class="sp-header"><h2 id="sp-title">语音输入</h2><button type="button" id="sp-close" aria-label="关闭语音输入">'+I('close')+'</button></div>'+
    '<div class="sp-body"><div id="sp-meter" aria-hidden="true">'+icon+'<div>'+Array.from({length:15},()=>'<i></i>').join('')+'</div></div>'+
    '<strong id="sp-state" role="status" aria-live="polite">正在连接语音服务…</strong><div id="sp-clock"></div>'+
    '<p id="sp-example">试着说「'+example+'」</p>'+
    '<textarea id="sp-text" rows="3" aria-label="核对语音消息" hidden></textarea>'+
    '<p id="sp-tip">录音仅用于转文字，确认后再发给助手。</p>'+
    '<button id="sp-file" type="button" hidden>选择一段录音</button><input type="file" id="sp-upload" accept="audio/*,.m4a,.mp3,.wav,.webm" hidden></div>'+
    '<div class="sp-foot"><button id="sp-cancel" type="button">取消</button><button id="sp-retry" type="button" hidden>重新说</button>'+
    '<button id="sp-done" type="button" hidden>说完了</button><button id="sp-send" type="button" hidden>发送</button></div>';
   const q=name=>box.querySelector('#sp-'+name),bars=[...box.querySelectorAll('#sp-meter i')];
   const abort=new AbortController();
   let stream,recorder,ctx,interval,closed=false,available=false;
   const request=async data=>{
      const uid=document.querySelector('meta[name="merchant-workspace"]')?.content;
      const headers=uid?{'X-Trial-User':uid}:{};
      const options={signal:abort.signal,headers,cache:'no-store',redirect:'error'};
      if(data){headers['Content-Type']='application/json';options.method='POST';options.body=JSON.stringify(data)}
      const res=await fetch(api,options);
      const result=await res.json().catch(()=>({}));
      if(!res.ok||result.available===false)throw Error(result.error||result.reason||'此版本未启用语音输入，请使用带语音识别的预览服务。');
      return result;
   };
   function state(key,message){
     box.dataset.state=key;q('state').textContent=message;
     q('meter').hidden=q('example').hidden=!['listening','start'].includes(key);
     q('clock').hidden=q('done').hidden=key!=='listening';
     q('retry').hidden=!available||!['error','review'].includes(key);
     q('file').hidden=!available||key!=='error';
     q('send').hidden=q('text').hidden=key!=='review';
     q('tip').textContent=key==='review'?'请核对商品、价格和时长，文字可以直接改。':
        key==='error'?'可以取消并继续打字，已输入的内容会保留。':'录音只用来转文字，确认后再发给助手。';
   }
   function stop(){
     clearInterval(interval);
     stream?.getTracks().forEach(t=>t.stop());stream=null;
     if(ctx&&ctx.state!=='closed')ctx.close().catch(()=>{});
     ctx=null;
   }
   function cancel(){
     if(closed)return;
     closed=true;abort.abort();
     if(recorder?.state==='recording')recorder.stop();
     stop();window.removeEventListener('pagehide',cancel);
     box.close();box.remove();
   }
   function problem(e,fallback){
     if(!closed)state('error',/[一-龥]/.test(e.message)?e.message:fallback);
   }
   function sync(){
     const value=q('text').value.trim();
     q('send').disabled=!value||value.length>500;
     q('tip').textContent=value.length>500?'消息最多 500 字，请删减后发送。':'请核对商品、价格和时长，文字可以直接改。';
   }
   async function transcribe(blob){
     if(closed)return;
     state('busy','正在转成文字…');
     try{
       const clip=await prepareNarration(blob,16000,'speech');
       const audio=await new Promise((resolve,reject)=>{
         const reader=new FileReader();
         reader.onload=()=>resolve(reader.result.split(',')[1]);reader.onerror=()=>reject(Error('无法读取这段语音。'));
         reader.readAsDataURL(clip.file);
       });
       if(closed)return;
       const result=await request({audio});
       if(closed)return;
       const words=result.text?.trim();
       if(!words)throw Error('没有听清，请靠近麦克风再说一遍。');
       q('text').value=prefix+(prefix&&!/[。！？，、,!?]$/.test(prefix)?'，':'')+words;
       state('review','准备发送这条消息');sync();
     }catch(e){problem(e,'未能识别，请再说一遍或换一段录音。')}
   }
   async function begin(){
     state('start','请允许浏览器使用麦克风');
     try{
       if(!isSecureContext||!navigator.mediaDevices?.getUserMedia||!window.MediaRecorder)
         throw Error('这里无法直接录音，请用 HTTPS 或本机预览，也可以选择录音。');
       stream=await navigator.mediaDevices.getUserMedia({audio:true});
       if(closed){stop();return}
       const chunks=[],session=recorder=new MediaRecorder(stream);
       let failed=false;
       session.ondataavailable=e=>{if(e.data.size)chunks.push(e.data)};
       session.onerror=()=>{failed=true;stop();if(!closed)state('error','录音意外中断，请重试。')};
       session.onstop=()=>{
         stop();recorder=null;
         if(!closed&&!failed)transcribe(new Blob(chunks,{type:session.mimeType}));
       };
       let analyser,buffer;
       try{
         ctx=new AudioContext();analyser=ctx.createAnalyser();analyser.fftSize=64;
         ctx.createMediaStreamSource(stream).connect(analyser);
         buffer=new Uint8Array(analyser.frequencyBinCount);
       }catch{analyser=null}
       session.start();state('listening','正在听，请说普通话');
       const started=performance.now();
       function tick(){
         const seconds=(performance.now()-started)/1000;
         q('clock').textContent=Math.floor(seconds)+' 秒 / 25 秒';
         if(analyser){
           analyser.getByteFrequencyData(buffer);
           bars.forEach((bar,i)=>bar.style.height=(4+Math.round(buffer[Math.abs(i-7)+1]*.13))+'px');
         }
         if(seconds>24.3&&session.state==='recording')session.stop();
       }
       tick();interval=setInterval(tick,100);
     }catch(e){stop();problem(e,e.name==='NotAllowedError'?'没有麦克风权限。请允许访问后重试，或选择录音。':'未能使用麦克风，可以选择一段 25 秒以内的录音。')}
   }
   q('close').onclick=q('cancel').onclick=cancel;
   q('done').onclick=()=>{if(recorder?.state==='recording')recorder.stop()};
   q('retry').onclick=begin;
   q('file').onclick=()=>q('upload').click();
   q('upload').onchange=()=>{const f=q('upload').files[0];q('upload').value='';if(f)transcribe(f)};
   q('text').oninput=sync;
   q('send').onclick=()=>{
     if(q('send').disabled)return;
     const text=q('text').value.trim();
     if(!input.isConnected){state('error','当前页面已切换，请回到对话后再试。');return}
     cancel();
     input.value=text;
     input.dispatchEvent(new Event('input',{bubbles:true}));
     send.click();
   };
   box.oncancel=e=>{e.preventDefault();cancel()};
   document.body.append(box);box.showModal();
   window.addEventListener('pagehide',cancel,{once:true});
   (async()=>{
     try{
       if(location.protocol==='file:')throw Error('请打开带语音服务的本地预览，再使用麦克风。');
       const caps=await request();
       if(!caps.available)throw Error('此服务未安装语音识别模型。');
       if(!closed){available=true;begin()}
     }catch(e){problem(e,'暂时无法连接语音服务。')}
   })();
 }
 document.addEventListener('click',e=>{
   const mic=e.target.closest('.video-chat-compose .speech-launch');
   if(!mic)return;
   const form=mic.closest('form');
   open(form.querySelector('textarea'),form.querySelector('[type=submit]'));
 });
 return {button,open};
})();
