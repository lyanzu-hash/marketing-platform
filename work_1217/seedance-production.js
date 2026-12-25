// Photo production uses the authenticated job API. Only decoded MP4s enter the editor.
const seedanceProduction=(()=>{
 const owner=()=>document.querySelector('meta[name="merchant-workspace"]')?.content;
 const generated=m=>m?.guideLabel?.startsWith('AI生成片段');
 const photos=ids=>ids.some(id=>media[id]&&!media[id].video);
 function plan(ids,seconds){
   if(!photos(ids))return [];
   if(ids.some(id=>media[id].video)){
     const rows=ids.map((m,kind)=>({m,kind,sec:1,start:0,fit:'fit',caption:'',
       cinemaTitle:(media[m].video?'实拍':'照片')+(kind+1),camera:media[m].video?'保留实拍片段':'生成动态画面'}));
     for(let remaining=seconds-rows.length;remaining>0;remaining--){
       const available=rows.filter(c=>!media[c.m].video||c.sec<Math.floor(media[c.m].el.duration));
       available.sort((a,b)=>a.sec-b.sec)[0].sec++;
     }
     return rows;
   }
   return [{m:ids.find(id=>!media[id].video),sec:seconds,fit:'fit',start:0,caption:'',kind:0,
     cinemaTitle:'完整视频',camera:'共同参考 '+ids.length+' 张图片 · 只提交一次'}];
 }
 function label(d){
   if(isSample(d))return '含 AI 示例';
   if(d.cuts?.some(c=>c.aiOrigin||generated(media[c.m])))return '含 AI 生成视频';
   return d.cuts?.some(c=>!media[c.m]?.video)?'本地照片预览':'本地视频';
 }
 function convertButton(d){
   if(d.making==='avatar'||d.making==='speaker'||!d.cuts?.some(c=>!media[c.m]?.video&&media[c.m]?.original<0))return '';
   return '<button type="button" class="primary wide" data-seedance-convert>用原图生成 Seedance 视频</button>';
 }
 document.addEventListener('click',e=>{
   if(!e.target.closest('[data-seedance-convert]'))return;
   const d=getItem(),ids=[...new Set(d.cuts.map(c=>c.m))];
   if(ids.length>3)return toast('请在快速制作中选择最多三份原素材。');
   if(playing)togglePlay();
   const session=newVideoConsultation(false);
   session.guided=true;session.materials=ids;session.cinemaGoal=d.cinemaGoal||'intro';
   session.brief=session.engine.sync({subject:d.name,focus:d.text,price:d.price,priceUnit:d.unit,
     channel:mode,seconds:d.sec,visual:mode==='mt'?mtRatio:edRes.split('x').map(Number)[0]>Number(edRes.split('x')[1])?'16:9':'9:16'});
   if(d.videoPrompt)session.brief=session.engine.editPrompt(d.videoPrompt);
   makeVideoFromChat(session,ids);
 });
 function begin(session,ids){
   if(document.querySelector('#seedance-order'))return;
   const {api,fileData,token}=aiVideoFlow,account=owner(),branch=activeStoreId,b=session.brief;
   const own=()=>owner()===account&&branch===activeStoreId;
   const seconds=Number(b.seconds)||10,subject=String(b.subject||'').trim();
   const ratio=session.seedanceRatio||String(b.visual||'').match(/(?:16:9|9:16|1:1|3:4)/)?.[0]||b.ratios?.[0]||(/竖/.test(b.visual)?'9:16':'16:9');
   const lan=!!window.TRIAL_USER?.lan_codex,textOnly=!ids.length,pictures=ids.filter(id=>!media[id].video);
   const mixed=pictures.length<ids.length;
   if((textOnly&&!lan)||(!textOnly&&!pictures.length)||ids.length>3||!Number.isInteger(seconds)||seconds<4||seconds>15)return toast('请核对素材及 4–15 秒时长。');
   if(textOnly&&!['16:9','9:16'].includes(ratio))return toast('文字视频支持横屏或竖屏，请先调整画幅。');
   const rows=textOnly?[{m:null,sec:seconds,fit:'fit',start:0,caption:'',kind:0}]:plan(ids,seconds);
   const generatedRows=rows.filter(c=>textOnly||!media[c.m].video);
   const used=generatedRows.reduce((n,c)=>n+c.sec,0),full=Math.max(4,used);
   const jobs=[{sec:full,cinemaTitle:textOnly?'文字视频':'生成画面',camera:mixed?'实拍片段留在本机，按素材顺序剪入':'只提交一次'}];
   const dlg=document.createElement('dialog');
   dlg.id='seedance-order';
   dlg.setAttribute('aria-labelledby','seedance-title');
   dlg.innerHTML='<h2 id="seedance-title">Seedance 2.0 · '+(textOnly?'文字生成视频':mixed?'照片与实拍混剪':'图生视频')+'</h2>'+
     '<p>'+esc(subject)+' · '+esc(ratio)+' · 方案 '+seconds+' 秒</p>'+
     '<div>'+ids.map((id,i)=>'<img alt="素材'+(i+1)+'" width="84" height="64" style="object-fit:contain;margin:4px;border-radius:8px" src="'+esc(media[id].poster||media[id].src)+'">').join('')+'</div>'+
     (mixed?'<p>'+rows.map(c=>esc(c.cinemaTitle)+' '+c.sec+' 秒').join(' → ')+'。只上传照片，一次生成 '+full+' 秒，取用 '+used+' 秒。</p>':'')+
     '<div style="display:flex;gap:12px;flex-wrap:wrap"><label>时长 <select data-duration><option value="'+full+'">按方案生成 '+full+' 秒</option>'+
     (lan&&full>4?'<option value="4">仅试生成开头 4 秒</option>':'')+'</select></label>'+
     '<label '+(lan?'':'hidden')+'>声音 <select data-sound><option value="mute">静音</option><option value="scene">现场音效（无音乐和人声）</option></select></label></div>'+
     '<div class="sd-shots"><div><label>本次提示词<textarea rows="3" maxlength="'+(textOnly?800:4096)+'" required></textarea></label></div></div>'+
     '<label class="sd-permit"><input type="checkbox">我有权使用这些素材，同意发送给丛茂智算并确认付费生成 1 条视频</label>'+
     '<div role="status">正在检查模型权限…</div><div class="sd-actions"><button type="button" class="btn" data-back>返回修改</button>'+
     '<button type="button" class="primary" data-submit disabled>提交生成</button></div>';
   const duration=dlg.querySelector('[data-duration]'),sound=dlg.querySelector('[data-sound]');
   const status=dlg.querySelector('[role=status]'),consent=dlg.querySelector('input'),submit=dlg.querySelector('[data-submit]'),back=dlg.querySelector('[data-back]');
   const prompts=[...dlg.querySelectorAll('textarea')];
   const fallback='保持照片中的主体和背景，镜头平稳缓慢推近，保留真实光影和细节。';
   prompts.forEach((el,i)=>{el.value=(mixed?'只生成照片所示的动态画面，不重建实拍视频片段。':'')+photoBatch.guidance(ids)+(session.seedancePrompt||b.prompt||b.requirements||b.focus||fallback).trim()});
   let ready=false,busy=false,stopped=false,rate,resolution;
   const original=prompts[0].value;
   const sample=()=>Number(duration.value)<full;
   function quote(){
     if(!ready)return;
     const n=Number(duration.value);
     status.textContent=resolution+' · 1 个任务 · '+n+' 秒 · '+(rate!=null?'预计费用 ¥'+(rate*n).toFixed(2)+'，按参考费率估算，以实际结算为准。':'供应商未报价。')+
       (sample()?'试片也需付费，完整方案保留。':'');
     if(prompts[0].value.trim().length>prompts[0].maxLength-(sound.value==='scene'?28:0))status.textContent+=' 请缩短提示词。';
   }
   let draft=original;
   duration.onchange=()=>{
     prompts[0].value=sample()?'仅生成以下方案的开头 4 秒，保留原节奏，不压缩整条视频。'+draft:draft;
     consent.checked=false;enable();
   };
   sound.onchange=()=>{consent.checked=false;enable()};
   const pendingKey='merchant-i2v-pending:'+account+':'+branch;
   function active(){if(stopped||!own()||!dlg.open)throw Error('制作已中断，可在图生视频中查看任务。')}
   function enable(){quote();submit.disabled=busy||!ready||!consent.checked||prompts.some(el=>!el.value.trim()||el.value.length>el.maxLength-(sound.value==='scene'?28:0))}
   function report(error){status.textContent=error.message;status.className='sd-error'}
   function history(){
     submit.textContent='查看生成任务';submit.disabled=false;
     submit.onclick=()=>{dlg.close();if(own())go('generations')};
   }
   dlg.oncancel=e=>{if(busy)e.preventDefault()};
   dlg.onclose=()=>{stopped=true;dlg.remove()};
   back.onclick=()=>{if(!busy||confirm('已提交的任务会继续生成。可在图生视频中查看已提交的任务。'))dlg.close()};
   consent.onchange=enable;prompts.forEach(el=>el.oninput=()=>{if(!sample())draft=el.value;consent.checked=false;enable()});
   document.body.append(dlg);dlg.showModal();
   async function check(){
     if(!account)throw Error('离线预览不会提交或扣费。请登录后再试。');
     if(branch<types.length)throw Error('请先创建自己的门店，再提交照片。');
     if(!subject||subject.length>48)throw Error('请填写 1–48 字的商品或服务名称。');
     for(const id of pictures){
       const m=media[id];
       if(m.original>=0||!m.file||m.branch!==branch)throw Error('请使用自己门店的原图。');
       if(m.file.size>15*1048576||Math.min(m.el.naturalWidth,m.el.naturalHeight)<240)throw Error('照片须小于等于 15 MiB，短边至少 240 像素。');
     }
     const caps=await api('/api/capabilities'),v=textOnly?caps.cm_clip:caps.cm_i2v;
     resolution=textOnly?'480p':v?.resolution||'720p';
     rate=v?.price_per_second??caps.reference_rates?.[resolution];
     if(lan&&rate==null)throw Error('暂时无法估算费用，未提交任务。');
     if(!v?.available)throw Error(v?.reason||(textOnly?'未配置文字视频接口。':'未配置图生视频接口。'));
     if(!textOnly&&v.model!=='doubao-seedance-2-0-260128')throw Error('服务端尚未配置 Seedance 2.0。');
     if(pictures.length>(v.max_references||1))throw Error('当前接口未开通多图参考。已保留方案，不会拆单或扣费。');
     if((!textOnly&&!v.can_submit)||caps.cm_i2v?.remaining===0)throw Error('今日 AI 剩余额度不足，请联系管理员。');
     const pending=localStorage.getItem(pendingKey);
     if(pending){
       const recent=await api('/api/jobs');
       if(recent.jobs?.some(j=>j.request_id===pending)&&localStorage.getItem(pendingKey)===pending)localStorage.removeItem(pendingKey);
       history();throw Error('请先核对上一笔生成记录，避免重复计费。');
     }
     ready=true;enable();
   }
   check().catch(report);
   submit.onclick=async()=>{
     if(!ready||busy||submit.disabled)return;
     jobs[0].sec=Number(duration.value);sound.disabled=duration.disabled=true;busy=true;enable();consent.disabled=true;prompts.forEach(el=>el.readOnly=true);
     back.textContent='离开进度页';
     try{
       { const i=0,c=jobs[0];
         active();
         const progress=msg=>status.textContent='第 '+(i+1)+' / '+jobs.length+' 段 · '+msg;
         progress(textOnly?'准备文字方案…':'准备参考图…');
         const refs=await Promise.all(pictures.map(id=>fileData(media[id].file))),image=refs.length===1?refs[0]:refs,request_id='quick_'+token(),prompt=prompts[i].value.trim();
         active();
         if(localStorage.getItem(pendingKey))throw Error('已有提交等待核对。');
         localStorage.setItem(pendingKey,request_id);
         progress('正在提交 Seedance…');
         let job;
         try{
           const data={request_id,client_store:String(branch),subject,prompt,ratio,duration:c.sec,confirm_cost:true};
           if(!textOnly)Object.assign(data,{image,shot_title:c.cinemaTitle});
           if(lan){
             const response=await fetch(textOnly?'/api/cm-clip':'/api/cm-i2v',{method:'POST',cache:'no-store',
               headers:{'X-Trial-User':account,'X-Director-Order':'1','Content-Type':'application/json'},
               body:JSON.stringify({...data,sound:sound.value==='scene'})});
             job=await response.json();
             if(!response.ok)throw Object.assign(Error(job.error||'提交失败'),{status:response.status});
           }else job=await api('/api/cm-i2v',data);
         }catch(error){
           if(error.status>=400&&error.status<500)localStorage.removeItem(pendingKey);
           throw error;
         }
         if(!job?.id||job.request_id!==request_id)throw Error('未取得有效任务回执。');
         localStorage.removeItem(pendingKey);
         while(['queued','running','cancelling'].includes(job.status)){
           active();progress((job.stage||'生成中')+' · '+(job.progress||0)+'%');
           await new Promise(resolve=>setTimeout(resolve,2500));
           active();
           try{job=await api('/api/jobs/'+job.id)}
           catch(error){
             if(error.status&&![408,429,500,502,503,504].includes(error.status))throw error;
             progress('查询连接暂时中断，正在重新连接，原任务继续执行');
             await new Promise(resolve=>setTimeout(resolve,5000));
           }
         }
         if(job.status!=='completed'||!job.output?.model_generated||job.output.video!=='/generated/'+job.id+'/video.mp4')throw Error(job.error||'未收到有效的视频，请查看任务。');
         active();progress('正在读取生成视频…');
         const blob=await api(job.output.video,undefined,true);
         active();
         if(!blob.type.startsWith('video/mp4'))throw Error('下载的视频格式异常。');
         const id=await readShopAsset(new File([blob],'Seedance-'+job.id+'.mp4',{type:'video/mp4'}),'AI生成片段 · '+subject);
         active();
         if(media[id].el.duration+.15<c.sec)throw Error('生成视频时长不足，请在任务中核对。');
         if(sample()){
           localWorkspace.schedule();
           dlg.innerHTML='<h2>4 秒试片</h2><video playsinline controls style="width:100%;max-height:52vh"></video><p>完整方案已保留，可在 AI 生成记录中下载试片。</p><button class="btn">返回方案</button>';
           dlg.querySelector('video').src=media[id].src;dlg.querySelector('button').onclick=()=>dlg.close();busy=false;return;
         }
         let offset=0;
         for(const cut of generatedRows){
           Object.assign(cut,{m:id,start:offset,aiOrigin:true,camera:prompt.slice(0,400),cinemaTitle:'Seedance · 第 '+(cut.kind+1)+' 段'});
           offset+=cut.sec;
         }
         localWorkspace.schedule();
       }
       active();
       const finished=rows.map(c=>c.m);
       Object.assign(session,{materials:finished,cinemaCuts:rows,cinemaGoal:session.cinemaGoal||'intro',guided:true,photoAd:false});
       session.brief={...b,method:'shoot',visual:ratio,ratios:[ratio],seconds};
       makeVideoFromChat(session,finished);
       dlg.close();
     }catch(error){
       if(!dlg.open)return;
       busy=false;ready=false;consent.disabled=true;prompts.forEach(el=>el.oninput=null);
       report(error);back.textContent='返回修改';history();
     }
   };
 }
 return {begin,plan,photos,label,convertButton};
})();
