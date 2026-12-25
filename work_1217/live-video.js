// Only one action can create an order. Checking progress never retries submission.
const liveVideo=(()=>{
 const idKey='personal-video:pending';
 async function api(action,data={}){
   const res=await fetch('/api/live-video/'+action,{method:'POST',cache:'no-store',
     headers:{'Content-Type':'application/json','X-Chat-Token':director.live().content},
     signal:AbortSignal.timeout(action==='submit'||action==='download'?120000:15000),
     body:JSON.stringify(data)});
   if(res.ok&&action==='download')return res.blob();
   let result;
   try{result=await res.json()}catch{throw Error('服务未返回有效回执，请查看「AI 生成记录」。')}
   if(!res.ok)throw Object.assign(Error(result.error||'操作失败，请刷新重试。'),{status:res.status});
   return result;
 }
 function open(s){
   const client_store=String(activeStoreId);
   if(document.querySelector('#seedance-order'))return;
   const dlg=document.createElement('dialog'),q=s?.guide,d=q?.director,ids=s?.materials.slice()||[];
   dlg.id='seedance-order';dlg.setAttribute('aria-labelledby','order-title');
   dlg.innerHTML='<div class="lv-row"><h2 id="order-title">视频服务</h2><button data-k="close" aria-label="关闭">×</button></div><section></section><div role="status" aria-live="polite"></div>';
   document.body.append(dlg);dlg.showModal();
   const body=dlg.querySelector('section'),notice=dlg.querySelector('[role=status]'),find=sel=>body.querySelector(sel);
   let cap,timer,url,busy=false,epoch=0;
   function reset(title){
     epoch++;clearTimeout(timer);
     if(url){URL.revokeObjectURL(url);url=null}
     dlg.querySelector('h2').textContent=title;notice.textContent='';body.replaceChildren();
   }
   dlg.onclose=()=>{reset('');dlg.remove()};
   dlg.oncancel=e=>{if(busy)e.preventDefault()};
   const button=(key,label,primary=false)=>'<button type="button" data-k="'+key+'" class="'+(primary?'primary':'btn')+'">'+esc(label)+'</button>';
   function amount(sec){
     const res=ids.length?cap.resolution:'480p';
     const rate=ids.length&&cap.rate!=null?cap.rate:cap.rates?.[res];
     return Number.isFinite(rate)?'预计费用 ¥'+(sec*rate).toFixed(2)+' · '+sec+' 秒 / 1 条 · '+res:'暂无报价，请先核实平台费率';
   }
   function review(){
     reset('确认视频方案');
     const n=ids.length;
     const warning=!cap.configured?'视频服务暂不可用，请联系管理员。':n&&!cap.photos?cap.reason:!n&&!cap.text?'文字视频未就绪，请检查本机视频配置。':'';
     const invalid=n>cap.max_images?'当前网关只核实了单图协议。请返回保留一张参考图，或配置已核实的多图协议。不会自动拆单。':
       !n&&!['16:9','9:16'].includes(d.size)?'文字视频只支持 16:9 或 9:16。':
       !n&&d.prompt.length>800?'文字视频提示词请缩短到 800 字以内。':
       d.refsChanged?'参考图已变动，请先按新图调整提示词。':'';
     const pending=localStorage.getItem(idKey);
     const running=cap.jobs.some(j=>['running','queued','cancelling'].includes(j.status));
     const blocked=warning||invalid||pending||running;
     body.innerHTML='<p><b>'+esc(q.subject)+'</b> · '+esc(d.channel)+' · '+esc(d.size)+' · '+esc(n?cap.resolution:'480p')+'</p>'+
       '<div class="cr-summary">'+ids.map((id,i)=>'<img alt="图'+(i+1)+'" src="'+esc(media[id].poster||media[id].src)+'">').join('')+
       '<b>'+(n?n+' 张参考图 · ':'文字生成 · ')+'1 条视频 · 1 次提交</b></div>'+
       '<div class="lv-row"><label>时长 <select class="lv-length"><option value="'+d.seconds+'">按方案生成 '+d.seconds+' 秒</option>'+(d.seconds>4?'<option value="4">仅生成开头 4 秒</option>':'')+'</select></label>'+button('history','AI 生成记录')+'</div>'+
       '<label>声音 <select class="lv-sound"><option value="mute">静音</option><option value="scene">现场音效 · 无音乐和人声</option></select></label>'+
       '<label>本次提示词<textarea readonly rows="4"></textarea></label><p class="lv-cost" style="color:#1255bb;font-weight:700;font-size:16px" aria-live="polite"></p><small>按平台公开参考价估算，未计入账户优惠或倍率。以实际用量和平台结算为准。</small>'+
       (invalid?'<p class="cr-lock">'+esc(invalid)+'</p>':'')+
       (warning?'<p class="cr-lock">'+esc(warning)+'</p>':'')+
       (pending||running?'<p>有未核对或进行中的任务，请先查看「AI 生成记录」。</p>':'')+
       (!blocked?'<label class="sd-permit"><input type="checkbox">我有权使用这些素材，同意将提示词和所选图片发送给丛茂智算，确认本次付费生成 1 条视频。</label>':'')+
       '<div class="sd-actions">'+button('close','返回修改')+'<button class="primary" data-k="submit" disabled>确认付费生成</button></div>';
     const consent=find('[type=checkbox]'),submit=find('[data-k=submit]'),seconds=find('select');
     find('.lv-sound').onchange=seconds.onchange=()=>{
       const sec=Number(seconds.value);
       const prompt=sec===d.seconds?d.prompt.trim():'只制作以下方案最开头的 4 秒，保留原节奏，不压缩整条方案。原方案如下：\n'+d.prompt.trim();
       find('textarea').value=photoBatch.guidance(ids)+prompt;
       find('.lv-cost').textContent=amount(sec);
       if(consent)consent.checked=false;
       submit.disabled=true;
     };
     if(consent)consent.onchange=()=>submit.disabled=!consent.checked;
     seconds.onchange();
   }
   async function load(show){
     cap=await api('info');
     if(dlg.open)show();
   }
   async function progress(j){
     if(!dlg.open)return;
     reset(j.has_video?'查看成片':'生成进度');
     const request_id=j.request_id,rev=epoch;
     body.innerHTML='<p>'+esc(j.subject)+' · '+j.seconds+' 秒 · '+esc(j.ratio)+'</p><p>'+esc(j.stage)+'</p>'+
       (j.error?'<p class="sd-error">'+esc(j.error)+'</p>':'')+
       '<div class="lv-output"></div><div class="sd-actions">'+button('history','AI 生成记录')+
       (j.can_resume?button('resume','续查原任务',true):'')+button('close','关闭')+'</div>';
     body.dataset.request=request_id;
     if(j.has_video){
       notice.textContent='正在读取成片…';
       const blob=await api('download',{request_id});
       if(!dlg.open||rev!==epoch)return;
       if(!blob.type.startsWith('video/mp4'))throw Error('成片格式异常');
       url=URL.createObjectURL(blob);
       find('.lv-output').innerHTML='<video playsinline controls src="'+url+'"></video><a download="Seedance-'+request_id+'.mp4" href="'+url+'">下载 MP4</a>';
       notice.textContent='AI 生成内容，发布前请核对实际画面。';
     }else if(['queued','running','cancelling'].includes(j.status)){
       notice.textContent='关闭窗口后可从「作品与复盘 → AI 生成记录」查看进度，无需再次生成。';
       timer=setTimeout(async()=>{
         try{const next=await api('status',{request_id});if(dlg.open&&rev===epoch)await progress(next)}
         catch{if(rev===epoch)notice.textContent='查询中断，请从「AI 生成记录」继续查看，不要重复生成。'}
       },3500);
     }
   }
   async function submit(){
     if(!find('[type=checkbox]')?.checked||localStorage.getItem(idKey))return;
     const duration=Number(find('select').value),prompt=find('textarea').value;
     if(!prompt||prompt.length>(ids.length?4096:800))throw Error('请返回精简提示词。');
     const refs=await Promise.all(ids.map(id=>{
       const m=media[id];if(!m?.el||m.video)throw Error('请核对参考图。');
       if(m.file&&m.file.size<=15*1024*1024&&['image/png','image/jpeg','image/webp'].includes(m.file.type))return aiVideoFlow.fileData(m.file);
       return director.previewImage(id);
     }));
     if(!dlg.open||localStorage.getItem(idKey))return;
     const request_id='live_'+crypto.randomUUID();
     localStorage.setItem(idKey,request_id);
     let result;
     try{
       result=await api('submit',{request_id,client_store,subject:q.subject,prompt,ratio:d.size,duration,refs,sound:find('.lv-sound').value==='scene',confirm_cost:true});
       if(result.request_id!==request_id)throw Error('回执不匹配，请检查「AI 生成记录」。');
     }catch(e){
       if(e.status===400||e.status===413)localStorage.removeItem(idKey);
       throw e;
     }
     localStorage.removeItem(idKey);
     await progress(result);
   }
   dlg.onclick=async e=>{
     const k=e.target.closest('[data-k]')?.dataset.k;
     if(!k||busy)return;
     if(k==='close')return dlg.close();
     busy=true;body.inert=true;notice.textContent='';
     try{
       if(k==='history'){dlg.close();go('generations');return}
       if(k==='submit'){notice.textContent='正在提交，请勿重复操作…';await submit()}
       if(k==='resume')await progress(await api('resume',{request_id:body.dataset.request}));
     }catch(err){notice.textContent=err.message||'请先核对「AI 生成记录」。'}
     finally{busy=false;body.inert=false}
   };
   notice.textContent='正在核对视频方案…';
   load(review).catch(e=>notice.textContent=e.message);
 }
 return {open,api,idKey};
})();
