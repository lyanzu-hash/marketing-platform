// Photo production uses the authenticated job API. Only decoded MP4s enter the editor.
const seedanceProduction=(()=>{
 const owner=()=>document.querySelector('meta[name="merchant-workspace"]')?.content;
 const generated=m=>m?.guideLabel?.startsWith('AI生成片段');
 const photos=ids=>ids.some(id=>media[id]&&!media[id].video);
 function plan(ids,seconds){
   const count=ids.length;
   const lengths=ids.map(()=>1);
   for(let i=count;i<seconds;i++){
     const candidates=ids.map((id,k)=>k).filter(k=>!media[ids[k]].video||lengths[k]<Math.floor(media[ids[k]].el.duration));
     if(!candidates.length)throw Error('请缩短视频时长或补充素材。');
     lengths[candidates.sort((a,b)=>lengths[a]-lengths[b])[0]]++;
   }
   return ids.flatMap((m,i)=>{
     const video=media[m].video,parts=video?1:Math.ceil(lengths[i]/15);
     return Array.from({length:parts},(_,k)=>{
       const sec=Math.floor(lengths[i]/parts)+(k<lengths[i]%parts?1:0);
       return {m,sec,fit:'fit',start:0,caption:'',kind:i,
         cinemaTitle:(video?'视频 ':'照片 ')+(i+1)+(parts>1?' · 第 '+(k+1)+' 段':''),
         camera:video?'保留原视频':'Seedance 生成 '+Math.max(4,sec)+' 秒'+(sec<4?'，取前 '+sec+' 秒':'')};
     });
   });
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
   const rows=plan(ids,seconds),jobs=rows.filter(c=>!media[c.m].video);
   const dlg=document.createElement('dialog');
   dlg.id='seedance-order';
   dlg.setAttribute('aria-labelledby','seedance-title');
   dlg.innerHTML='<h2 id="seedance-title">Seedance 2.0 · 图生视频</h2>'+
     '<p>'+esc(subject)+' · '+seconds+' 秒 · '+esc(ratio)+' · 720p</p>'+
     '<div class="sd-shots">'+jobs.map((c,i)=>'<div><img alt="" src="'+esc(media[c.m].poster)+'"><label>'+esc(c.cinemaTitle)+' · '+esc(c.camera)+'<textarea rows="3" maxlength="4096" required></textarea></label></div>').join('')+'</div>'+
     '<p>仅上传所选照片、名称和画面要求。模型生成无声视频，字幕在成片时添加。'+(b.channel==='mt'&&route==='flash'?' AI 画面属于合成内容，请核实闪购的实拍要求。':'')+'</p>'+
     '<label class="sd-permit"><input type="checkbox">我有权使用图片，同意发送给丛茂智算并按 '+jobs.length+' 次生成计费</label>'+
     '<div role="status">正在检查模型权限…</div><div class="sd-actions"><button type="button" class="btn" data-back>返回修改</button>'+
     '<button type="button" class="primary" data-submit disabled>提交生成</button></div>';
   const status=dlg.querySelector('[role=status]'),consent=dlg.querySelector('input'),submit=dlg.querySelector('[data-submit]'),back=dlg.querySelector('[data-back]');
   const prompts=[...dlg.querySelectorAll('textarea')];
   const fallback='保持照片中的主体和背景，镜头平稳缓慢推近，保留真实光影和细节。';
   prompts.forEach((el,i)=>{el.value=(session.seedancePrompt||b.prompt||b.requirements||b.focus||fallback).trim()});
   let ready=false,busy=false,stopped=false;
   const pendingKey='merchant-i2v-pending:'+account+':'+branch;
   function active(){if(stopped||!own()||!dlg.open)throw Error('制作已中断，可在图生视频中查看任务。')}
   function enable(){submit.disabled=busy||!ready||!consent.checked||prompts.some(el=>!el.value.trim()||el.value.length>4096)}
   function report(error){status.textContent=error.message;status.className='sd-error'}
   function history(){
     submit.textContent='查看生成任务';submit.disabled=false;
     submit.onclick=()=>{dlg.close();if(own())aiVideoFlow.open(subject)};
   }
   dlg.oncancel=e=>{if(busy)e.preventDefault()};
   dlg.onclose=()=>{stopped=true;dlg.remove()};
   back.onclick=()=>{if(!busy||confirm('已提交的任务会继续生成，剩余任务将停止提交。可在图生视频中查看已提交的任务。'))dlg.close()};
   consent.onchange=enable;prompts.forEach(el=>el.oninput=enable);
   document.body.append(dlg);dlg.showModal();
   async function check(){
     if(!account)throw Error('请从登录版 127.0.0.1:8767 打开，离线预览无法调用 Seedance。');
     if(branch<types.length)throw Error('请先创建自己的门店，再提交照片。');
     if(!subject||subject.length>48)throw Error('请填写 1–48 字的商品或服务名称。');
     for(const c of jobs){
       const m=media[c.m];
       if(m.original>=0||!m.file||m.branch!==branch)throw Error('请使用自己门店的原图。');
       if(m.file.size>15*1048576||Math.min(m.el.naturalWidth,m.el.naturalHeight)<240)throw Error('照片须小于等于 15 MiB，短边至少 240 像素。');
     }
     const v=(await api('/api/capabilities')).cm_i2v;
     if(!v?.available)throw Error(v?.reason||'未配置图生视频接口。');
     if(v.model!=='doubao-seedance-2-0-260128')throw Error('服务端尚未配置 Seedance 2.0。');
     if(!v.can_submit||v.remaining!=null&&v.remaining<jobs.length)throw Error('今日 AI 剩余额度不足，请联系管理员。');
     if(localStorage.getItem(pendingKey)){
       history();throw Error('上一笔提交的回执待确认，请先查看任务，避免重复计费。');
     }
     status.textContent='预计提交 '+jobs.length+' 个任务，共生成 '+jobs.reduce((sum,c)=>sum+Math.max(4,c.sec),0)+' 秒。';
     ready=true;enable();
   }
   check().catch(report);
   submit.onclick=async()=>{
     if(!ready||busy||submit.disabled)return;
     busy=true;enable();consent.disabled=true;prompts.forEach(el=>el.readOnly=true);
     back.textContent='离开进度页';
     try{
       for(const [i,c] of jobs.entries()){
         active();
         const progress=msg=>status.textContent='第 '+(i+1)+' / '+jobs.length+' 段 · '+msg;
         progress('准备参考图…');
         const image=await fileData(media[c.m].file),request_id='quick_'+token(),prompt=prompts[i].value.trim();
         active();
         if(localStorage.getItem(pendingKey))throw Error('已有提交等待核对。');
         localStorage.setItem(pendingKey,request_id);
         progress('正在提交 Seedance…');
         let job;
         try{
           job=await api('/api/cm-i2v',{request_id,client_store:String(branch),subject,prompt,image,ratio,
             duration:Math.max(4,c.sec),shot_title:c.cinemaTitle,confirm_cost:true});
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
         Object.assign(c,{m:id,aiOrigin:true,camera:prompt.slice(0,400),cinemaTitle:'Seedance · 第 '+(i+1)+' 段'});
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
