// Optional, real server model workflow. Never simulate a model output.
const aiVideoFlow=(()=>{
 const user=()=>document.querySelector('meta[name="merchant-workspace"]')?.content;
 const clean=(value,n)=>String(value??'').replace(/[<>\x00-\x1f\x7f]/g,' ').trim().slice(0,n);
 const fileData=file=>new Promise((resolve,reject)=>{const r=new FileReader();r.onload=()=>resolve(r.result);r.onerror=()=>reject(Error('图片读取失败'));r.readAsDataURL(file)});
 async function api(path,data,binary=false){
   const owner=user();if(!owner)throw Error('请使用已登录的试用服务器');
   const options={cache:'no-store',headers:{'X-Trial-User':owner}};
   if(data!==undefined){options.method='POST';options.headers['Content-Type']='application/json';options.body=JSON.stringify(data);}
   const response=await fetch(path,options);
   if(!response.ok){const result=await response.json().catch(()=>({}));throw Object.assign(Error(result.error||'服务器暂时无法处理'),{status:response.status});}
   return binary?response.blob():response.json();
 }
 const token=()=>crypto.randomUUID?.()||String(Date.now())+'-'+Math.random().toString(36).slice(2);
 function guidePrompt(){return '保持真实商品外观，镜头稳定缓慢推近，展示实际细节，不添加文字、手部、假商品或促销信息。'}
 let request=null,dispose=null;
 function open(product='',photoFile=null,carry=null){
   request={product,photoFile,carry,branch:activeStoreId};
   go('i2v');
 }
 function leave(){dispose?.();dispose=null;request=null}
 function mount(){
   if(main.querySelector('#aiVideoFlow')&&request?.branch===activeStoreId)return;
   dispose?.();dispose=null;
   if(request?.branch!==activeStoreId)request={product:'',photoFile:null,branch:activeStoreId};
   const {product,photoFile}=request;
   const owner=user(),branch=activeStoreId,key='merchant-i2v-pending:'+owner+':'+branch;
   const box=document.createElement('section');box.id='aiVideoFlow';box.setAttribute('aria-labelledby','aiv-title');
   main.replaceChildren(box);
   const sample=activeStoreId<types.length,carry=request.carry;
   request.carry=null;
   box.innerHTML='<div class="aiv-content"><div class="aiv-head"><h2 id="aiv-title">图生视频</h2><button type="button" data-av="close" aria-label="关闭">×</button></div>'+
    '<p>从真实照片开始，先确认三镜头方案，再逐镜生成、核对及合成。每次生成一段，可能单独计费。</p>'+
    '<label>商品名称<input id="aiv-subject" maxlength="48" value="'+esc(product)+'" placeholder="如：招牌红烧肉"></label>'+
    '<label>商品原图<input hidden style="display:none" id="aiv-source" type="file" accept="image/*"></label><button type="button" style="width:100%;min-height:46px" id="aiv-upload">＋ 选择商品照片</button><div class="aiv-images"><figure hidden id="aiv-original-figure"><figcaption>商品原图</figcaption><img id="aiv-original" alt="商品原图"></figure><figure hidden id="aiv-edit-figure"><figcaption>AI 优化图 · 待核对</figcaption><img id="aiv-edit" alt="AI 优化图"></figure></div>'+
    '<label>营销目的<select id="aiv-goal">'+Object.entries(cinemaEngine.goals).map(([k,g])=>'<option value="'+k+'">'+esc(g.label)+'</option>').join('')+'</select></label>'+
    '<section class="aiv-plan"><b>分镜方案</b><small id="aiv-plan-origin">本地行业建议 · 非AI识图结果</small><div id="aiv-shots"></div><button type="button" data-av="vision" class="aiv-secondary" disabled>AI识图并优化分镜（可选）</button><div id="aiv-observed"></div><label class="aiv-check" id="aiv-confirm-plan" hidden><input type="checkbox" id="aiv-confirmed">已核实可见特征及模型建议，采用该分镜</label></section>'+
    '<label>当前镜头提示词（可直接修改）<textarea id="aiv-prompt" rows="3" maxlength="400">'+esc(guidePrompt())+'</textarea></label>'+
    '<p id="aiv-capabilities" role="status">正在检查模型开通状态…</p>'+
    '<button type="button" data-av="edit" class="aiv-secondary" disabled>可选：AI 优化商品图</button>'+
    '<label id="aiv-use-edited" hidden class="aiv-check"><input type="checkbox" id="aiv-choose">优化图与原商品一致，可以采用</label>' +
    '<button type="button" data-av="photo" class="aiv-secondary" disabled>用已核对的优化图制作照片视频</button>'+
    '<label class="aiv-check"><input id="aiv-consent" type="checkbox">我有权使用此图，同意发送给配置的模型服务，了解生成可能计费</label>'+
    '<button type="button" data-av="submit" class="aiv-primary" disabled>生成当前镜头</button>'+
    '<div class="aiv-notice" id="aiv-status" role="status"></div>'+
    '<section class="aiv-plan"><b>已审核片段</b><div id="aiv-approved"></div><button type="button" class="aiv-primary" data-av="assemble" disabled>合成三个已审核镜头</button><small>可重新选用其他片段，重新生成可能计费。</small></section>'+
    '<details open><summary>生成进度与片段</summary><div id="aiv-tasks"></div><button type="button" data-av="refresh" class="aiv-secondary">更新进度</button></details></div>';
   const $=id=>box.querySelector('#'+id),btn=action=>box.querySelector('[data-av="'+action+'"]');
   let caps={},original='',edited='',editURL='',editBlob=null,busy=false,closed=false,stopped=false,taskRows=[],timer;
   const own=()=>!closed&&user()===owner&&branch===activeStoreId;
   const industry=['生鲜果蔬','服饰零售','生活服务','餐饮','通用'][sector]||'通用';
   const shotPrompts=[null,null,null];
   function fitPrompt(){
     const input=$('aiv-prompt');input.style.height='auto';input.style.height=input.scrollHeight+4+'px';
   }
   $('aiv-prompt').addEventListener('input',()=>{shotPrompts[selectedShot]=$('aiv-prompt').value;fitPrompt()});
   let selectedShot=0,suggestions=null,story=[],approved=[null,null,null];
   function renderPlan(resetPrompt=true){
     story=cinemaEngine.plan(sector,$('aiv-goal').value,15);
     const accepted=suggestions&&$('aiv-confirmed').checked;
     if(accepted)story=story.map((s,i)=>({...s,title:suggestions.shots[i].title,prompt:suggestions.shots[i].camera}));
     $('aiv-plan-origin').textContent=accepted?'已确认模型辅助分镜':'本地行业建议 · 非AI识图结果';
     $('aiv-shots').innerHTML=story.map((s,i)=>'<button type="button" data-av="shot" data-shot="'+i+'" aria-pressed="'+(i===selectedShot)+'" class="aiv-secondary">'+(i+1)+'. '+esc(s.title)+'</button>').join('');
     if(resetPrompt)$('aiv-prompt').value=shotPrompts[selectedShot]??cinemaEngine.prompt(story[selectedShot],clean($('aiv-subject').value,48)||'商品',accepted?suggestions.observed:[]);
     fitPrompt();refreshPrompt();
   }
   function renderApproved(){
     $('aiv-approved').innerHTML=approved.map((j,i)=>'<div><b>第 '+(i+1)+' 镜</b> '+(j?esc(j.subject)+' · '+Number(j.output.video_duration).toFixed(1)+'秒 <button type="button" data-av="unapprove" data-shot="'+i+'">移除</button>':'待核对')+'</div>').join('');
     btn('assemble').closest('section').hidden=!approved.some(Boolean);
     btn('assemble').disabled=busy||!approved.every(Boolean);
   }
   function invalidateSuggestions(){
     suggestions=null;$('aiv-confirmed').checked=false;$('aiv-confirm-plan').hidden=true;$('aiv-observed').textContent='';renderPlan();
   }
   $('aiv-goal').onchange=()=>{invalidateSuggestions();approved=[null,null,null];renderApproved();};
   let previousName=clean($('aiv-subject').value,48);
   $('aiv-subject').addEventListener('input',()=>{
     if(shotPrompts[selectedShot]===null&&!suggestions)renderPlan();
   });
   $('aiv-subject').onchange=()=>{
     const name=clean($('aiv-subject').value,48);
     if(previousName&&previousName!==name){shotPrompts.fill(null);selectedShot=0}
     previousName=name;
     $('ap-previous')?.remove();
     invalidateSuggestions();
     if(name&&shotPrompts.every(x=>x===null))restorePromptDraft(true);
     if(name&&shotPrompts.some(x=>x!==null))savePrompt();approved=[null,null,null];renderApproved();};
   $('aiv-confirmed').onchange=()=>renderPlan();
   renderPlan();renderApproved();
   const pending=()=>{try{return localStorage.getItem(key)||''}catch{return ''}};
   let memoryPending=pending();
   function savePending(value){memoryPending=value;try{if(value)localStorage.setItem(key,value);else localStorage.removeItem(key)}catch{}}
   function notice(value){if(own())$('aiv-status').textContent=value}
   function refreshButtons(){
     if(!own())return;
     btn('edit').hidden=!caps.imageEdit;
     btn('vision').hidden=!caps.vision;
     btn('photo').hidden=!editBlob;
     btn('edit').disabled=busy||!caps.imageEdit||!original;
     btn('vision').disabled=busy||!caps.vision||!original;
     $('aiv-goal').disabled=busy;
     $('aiv-confirmed').disabled=busy;
     box.querySelectorAll('[data-av="shot"]').forEach(b=>b.disabled=busy);
     renderApproved();
     btn('photo').disabled=busy||!editBlob||!$('aiv-choose').checked;
     $('ad-pick').disabled=busy;
     $('aiv-upload').disabled=busy;$('aiv-upload').textContent=original?'更换商品照片':'＋ 选择商品照片';$('aiv-source').disabled=busy;$('aiv-subject').disabled=busy;$('aiv-prompt').disabled=busy;
     btn('submit').disabled=busy||!caps.canSubmit||!original||!!memoryPending;
     btn('submit').hidden=!caps.canSubmit;
     $('aiv-consent').parentNode.hidden=!(caps.canSubmit||caps.imageEdit||caps.vision);
   }
   function check(){
     if(!own())throw Error('门店或账号已切换，请重新打开');
     if(!$('aiv-consent').checked)throw Error('请先确认素材授权和本次可能计费');
     if(getter('ad-price')&&!/^\d{1,5}(?:\.\d{1,2})?$/.test(getter('ad-price')))throw Error('请先核对价格，最多保留两位小数');
     const subject=clean($('aiv-subject').value,48),prompt=clean($('aiv-prompt').value,400);
     if(!subject||!prompt||!original)throw Error('请填写商品名称、运镜要求并上传原图');
     return {subject,prompt};
   }
   function paintRows(){
     if(!own())return;
     const found=taskRows.find(j=>j.request_id===memoryPending);if(found)savePending('');
     const prefix=memoryPending?'<div class="aiv-warning">上一次提交回执未确认。请刷新并核对平台任务，勿重复生成。<button type="button" data-av="clearPending">已核对平台记录，解除等待</button></div>':'';
     tasks.hidden=!taskRows.length&&!memoryPending;
     $('aiv-tasks').innerHTML=prefix+(taskRows.length?taskRows.map(j=>{
       const shot=/^shot([123])_/.exec(j.request_id||'');const name=(shot?'第 '+shot[1]+' 镜 · ':'')+esc(j.subject||'商品视频'),status=esc(j.stage||j.status);
       return '<div class="aiv-task"><b>'+name+'</b><small>'+status+' · '+Number(j.progress||0)+'%</small>'+
        (j.error?'<p>'+esc(j.error)+'</p>':'')+(j.status==='completed'&&j.output?.video?'<button type="button" data-av="view" data-job="'+esc(j.id)+'" class="aiv-secondary">预览片段</button>':j.can_resume?'<button type="button" data-av="retry" data-job="'+esc(j.id)+'" class="aiv-secondary">继续查询进度</button>':'')+'</div>';
     }).join(''):'');
     refreshButtons();
   }
   async function refresh(){
     if(!owner||!own()||stopped)return;
     try{
       const result=await api('/api/jobs');
       if(!own())return;
       taskRows=(result.jobs||[]).filter(j=>j.kind==='cm_i2v'&&String(j.client_store)===String(branch));
       paintRows();
       if(taskRows.some(j=>['queued','running','cancelling'].includes(j.status))||memoryPending){clearTimeout(timer);timer=setTimeout(refresh,3500);}
     }catch(error){notice(error.message+'；可手动更新进度。')}
   }
   async function discover(){
     try{
       const c=await api('/api/capabilities');
       if(!own())return;
       const v=c.cm_i2v||{};
       caps={vision:c.models?.vision===true,imageEdit:c.models?.image_edit===true,canSubmit:v.available&&v.can_submit,voice:c.models?.speech===true,limits:v};
       $('aiv-capabilities').textContent=(caps.vision?'商品理解：已配置；':'商品理解：未开通；')+(caps.imageEdit?'商品图优化：已配置（待实际效果确认）':'商品图优化：未开通')+'；'+(v.available?'图生视频：已配置 · '+v.duration+'秒 · '+v.ratio+' · '+v.resolution:(v.reason||'图生视频未配置接口'))+(v.available&&!v.can_submit?'；当前账号无剩余额度':'');
       if(!v.available&&!caps.vision&&!caps.imageEdit)$('aiv-capabilities').textContent=v.reason||'当前未开通视频模型。';
       refreshButtons();
     }catch(error){banner.textContent=error.message;notice(error.message)}
   }
   $('aiv-upload').onclick=()=>$('aiv-source').click();
   $('aiv-source').onchange=async()=>{
     if(!own()||busy)return;
     list.querySelector('.ad-photo')?.remove();
     const f=$('aiv-source').files[0];editBlob=null;original='';edited='';invalidateSuggestions();
     $('aiv-original-figure').hidden=true;$('aiv-edit-figure').hidden=true;$('aiv-use-edited').hidden=true;$('aiv-choose').checked=false;$('aiv-consent').checked=false;
     if(editURL){URL.revokeObjectURL(editURL);editURL=''}
     refreshButtons();
     if(!f)return;
     if(!f.type.startsWith('image/')||f.size>15*1048576){log('请选择 15 MiB 以内的商品照片。');return}
     busy=true;refreshButtons();
     try{const value=await fileData(f);if(!own())return;original=value;$('aiv-original').src=original;$('aiv-original-figure').hidden=false;notice('');
       const pic=document.createElement('img');pic.src=original;pic.className='ad-photo';pic.alt='本次商品照片';list.append(pic);
       log(getter('aiv-subject')?'原图已添加，可以补充卖点或直接修改分镜。':'原图已添加，告诉我商品名称。')}
     catch(error){notice(error.message)}
     finally{busy=false;refreshButtons()}
   };
   const close=()=>{if(busy){notice('正在读取或提交请求，请稍候；已提交的任务可返回继续查看。');return}box.close()};
   box.addEventListener('cancel',e=>{if(busy)e.preventDefault()});
   box.addEventListener('close',()=>{closed=true;clearTimeout(timer);if(editURL)URL.revokeObjectURL(editURL);box.remove()},{once:true});
   async function showVideo(job){
     if(!own())return;
     const url='/generated/'+job.id+'/video.mp4';
     const form=document.createElement('section');form.className='aiv-review';form.setAttribute('aria-label','核对 AI 视频片段');
     form.innerHTML='<div class="aiv-content"><div class="aiv-head"><h2>核对 AI 视频片段</h2><button data-close>×</button></div>'+
       (job.output.reference?'<figure><figcaption>本次模型采用的参考图</figcaption><img src="/generated/'+job.id+'/reference.png" alt="本次生成参考图"></figure>':'')+
       '<p>实际规格：'+Number(job.output.width)+'×'+Number(job.output.height)+' · '+Number(job.output.video_duration).toFixed(1)+' 秒</p><video controls playsinline preload="metadata" src="'+url+'"></video><p>请与原商品对照，检查颜色、数量、包装、文字、形状和镜头是否失真。AI 生成片段不等于真实拍摄。</p>'+
       (job.output.review_flags||[]).map(x=>'<p class="aiv-warning">'+esc(x)+'</p>').join('')+
       '<label class="aiv-check"><input type="checkbox" data-review>已完整观看，确认画面符合本店实际商品</label>'+
       '<label>制作渠道<select data-channel><option value="mt">美团视频</option><option value="tv">门店屏幕</option></select></label>'+
       '<label>用于三镜头成片的位置<select data-slot><option value="0">第1镜</option><option value="1">第2镜</option><option value="2">第3镜</option></select></label><button type="button" data-approve class="aiv-primary" disabled>确认此片段并加入分镜</button>'+
       '<button type="button" data-import class="aiv-secondary" disabled>仅用此片段制作视频</button><div role="status" data-status></div>'+
       '<a href="'+url+'" download="AI商品片段.mp4">下载原始 AI 片段</a></div>';
     let importing=false;
     const review=form.querySelector('[data-review]'),importBtn=form.querySelector('[data-import]'),approveBtn=form.querySelector('[data-approve]');
     const slot=form.querySelector('[data-slot]');const inferred=/^shot([123])_/.exec(job.request_id||'');slot.value=inferred?String(Number(inferred[1])-1):String(selectedShot);
     approveBtn.onclick=()=>{
       if(!own()||!review.checked||importing)return;
       const i=Number(slot.value),subject=clean($('aiv-subject').value,48);
       if(!subject||job.subject!==subject){form.querySelector('[data-status]').textContent='请核对商品名称，与该片段任务保持一致。';return;}
       if(Number(job.output?.video_duration)<1.05){form.querySelector('[data-status]').textContent='片段实际时长不足。';return;}
       if(approved.some((j,k)=>k!==i&&j?.id===job.id)){form.querySelector('[data-status]').textContent='此片段已用于其他镜头，请选择不同片段。';return;}
       approved[i]=job;renderApproved();form.close();notice('第 '+(i+1)+' 镜已核对，继续审核其他片段。');
     };
     const reviewClose=()=>{if(!importing)form.close()};
     form.querySelector('[data-close]').onclick=reviewClose;review.onchange=()=>{importBtn.disabled=approveBtn.disabled=!review.checked||importing};
     form.addEventListener('cancel',e=>{if(importing)e.preventDefault()});
     form.addEventListener('close',()=>{form.querySelector('video').pause();form.remove()},{once:true});
     importBtn.onclick=async()=>{
       if(!own()||!review.checked||importing)return;
       if(getter('aiv-subject')&&job.subject!==getter('aiv-subject')){form.querySelector('[data-status]').textContent='请先将商品名与片段核对一致。';return}
       importing=true;importBtn.disabled=true;const status=form.querySelector('[data-status]');status.textContent='正在保存到本店素材库…';
       try{
         const blob=await api(url,undefined,true);
         if(!own()||!blob.type.startsWith('video/mp4'))throw Error('未取得有效视频文件');
         const id=await readShopAsset(new File([blob],'AI商品片段-'+job.id.slice(0,8)+'.mp4',{type:'video/mp4'}),'AI生成片段 · '+job.subject);
         localWorkspace.schedule();
         const actual=Math.floor(media[id].el.duration+.05);if(actual<3)throw Error('生成片段不足 3 秒，请添加更多素材后制作');
         if(!own())return;const channel=form.querySelector('[data-channel]').value;
         importing=false;form.close();box.close();p0Workflow.open(channel,job.subject,[id],Math.min(15,actual),'intro',[],ad());
       }catch(error){status.textContent=error.message;importing=false;importBtn.disabled=!review.checked;}
     };
     box.querySelector('.aiv-review')?.close();
     form.close=()=>{form.dispatchEvent(new Event('close'));tasks.scrollIntoView({block:'nearest'})};
     tasks.after(form);form.scrollIntoView({block:'start'});
   }
   $('aiv-choose').onchange=refreshButtons;
   box.addEventListener('click',async event=>{
     const el=event.target.closest('[data-av]');if(!el||!own())return;
     const act=el.dataset.av;
     if(act==='close')return close();
     if(act==='refresh'){await refresh();await discover();return}
     if(act==='clearPending'){
       if(!memoryPending)return;
       if(el.dataset.checked==='yes'){savePending('');paintRows()}
       else{el.dataset.checked='yes';el.textContent='已核对账单和任务且无未处理提交，确认解除等待'}
       return;
     }
     const job=taskRows.find(j=>j.id===el.dataset.job);
     if(act==='view'&&job)return showVideo(job);
     if(busy)return;
     if(act==='shot'){selectedShot=Number(el.dataset.shot);renderPlan();return}
     if(act==='unapprove'){approved[Number(el.dataset.shot)]=null;renderApproved();return}
     if(act==='assemble'){
       if(!approved.every(Boolean))return;
       const subject=clean($('aiv-subject').value,48);
       if(!subject||approved.some(j=>j.subject!==subject)){notice('三个片段必须属于同一商品。');return}
       busy=true;refreshButtons();
       try{
         let ids=[],plan=[];
         for(const job of approved){
           notice('正在导入已确认片段 '+(ids.length+1)+'/3…');
           const blob=await api('/generated/'+job.id+'/video.mp4',undefined,true);
           if(!own()||!blob.type.startsWith('video/mp4'))throw Error('未取得有效视频');
           ids.push(await readShopAsset(new File([blob],'AI商品片段-'+job.id.slice(0,8)+'.mp4',{type:'video/mp4'}),'AI生成片段 · '+subject));
           let rec;try{rec=JSON.parse(localStorage.getItem(key+':plan:'+job.request_id))}catch{}
           plan.push({id:ids.at(-1),title:clean(job.shot_title||rec?.title||'已审核片段',24),prompt:clean(job.camera_note||rec?.prompt||'依据实际片段核对画面',400)});
           localWorkspace.schedule();
         }
         const available=ids.reduce((n,id)=>n+Math.floor(media[id].el.duration+.00001),0);
         const seconds=Math.min(15,available);
         if(seconds<3)throw Error('三个片段的实际时长不足，请重新选择');
         const goal=$('aiv-goal').value;busy=false;box.close();p0Workflow.open('mt',subject,ids,seconds,goal,plan,ad());
       }catch(error){notice(error.message);busy=false;refreshButtons()}
       return;
     }
     if(act==='retry'&&job?.can_resume){
       busy=true;refreshButtons();
       try{await api('/api/jobs/'+job.id+'/retry',{});notice('继续查询进度，不重复生成。');await refresh()}
       catch(error){notice(error.message)}finally{busy=false;refreshButtons()}
       return;
     }
     if(act==='photo'){
       if(!editBlob||!$('aiv-choose').checked)return;
       busy=true;refreshButtons();
       try{
         const subject=clean($('aiv-subject').value,28);
         if(!subject)throw Error('请填写商品名称');
         const id=await readShopAsset(new File([editBlob],'AI优化商品图.png',{type:editBlob.type}),'AI优化图 · '+subject);
         localWorkspace.schedule();
         busy=false;box.close();p0Workflow.open('tv',subject,[id],6,'intro',[],ad());
       }catch(error){notice(error.message);busy=false;refreshButtons()}
       return;
     }
     if(!['edit','submit','vision'].includes(act))return;
     try{
       const {subject,prompt}=check();
       busy=true;refreshButtons();
       if(act==='vision'){
         if(!caps.vision)throw Error('商品理解模型未配置');
         notice('正在分析商品外观并拟定镜头建议…');
         const result=await api('/api/materials/video-plan',{confirmed:true,product:subject,industry,goal:cinemaEngine.goals[$('aiv-goal').value].label,image:original});
         if(!own())return;
         suggestions=result;$('aiv-confirmed').checked=false;$('aiv-confirm-plan').hidden=false;
         $('aiv-observed').innerHTML='<b>可见特征（待核对）</b><p>'+esc(result.observed.join('；')||'无明确特征')+'</p><b>素材提醒</b><p>'+esc(result.risks.join('；')||'请自行核对原图')+'</p><b>模型建议</b>'+result.shots.map((s,i)=>'<p>'+Number(i+1)+'. '+esc(s.title)+'：'+esc(s.camera)+'</p>').join('');
         renderPlan(false);notice('模型已返回建议。确认后方可采用，不自动改写商品事实。');
       }else if(act==='edit'){
         if(!caps.imageEdit)throw Error('图片优化接口未开通');
         notice('正在请求真实图片编辑服务…');
         const blob=await api('/api/materials/edit',{confirmed:true,purpose:'video_reference',store:shop,product:subject,visual:'只改善背景与真实光线，保留商品包装、颜色、比例与数量，不生成任何文字。',size:'1200x1200',references:[original]},true);
         if(!own()||!blob.type.startsWith('image/'))throw Error('图片服务未返回图片');
         const file=new File([blob],'AI商品优化图.png',{type:blob.type});
         edited=await fileData(file);editBlob=blob;
         if(editURL)URL.revokeObjectURL(editURL);editURL=URL.createObjectURL(blob);
         $('aiv-edit').src=editURL;$('aiv-edit-figure').hidden=false;$('aiv-use-edited').hidden=false;$('aiv-choose').checked=false;
         notice('图片已返回。请与原图对照后决定是否采用。');
       }else{
         if(!caps.canSubmit||memoryPending)throw Error('接口未开通或已有待核对任务');
         const image=$('aiv-choose').checked&&edited?edited:original;
         const request_id='shot'+(selectedShot+1)+'_'+token();
         try{localStorage.setItem(key+':plan:'+request_id,JSON.stringify({title:story[selectedShot].title,prompt}))}catch{}savePending(request_id);
         notice('正在提交第 '+(selectedShot+1)+' 镜真实图生视频任务…');
         const job=await api('/api/cm-i2v',{subject,prompt,image,request_id,client_store:String(branch),confirm_cost:true,shot_title:clean(story[selectedShot].title,24)});
         savePending('');notice('已提交生成，片段完成后可以预览。');await refresh();
       }
     }catch(error){notice(error.message+(memoryPending?'；回执待核对，不会自动重新提交。':''))}
     finally{busy=false;refreshButtons();discover()}
   });
   const originalContent=box.firstElementChild;
   const head=originalContent.querySelector('.aiv-head');
   head.querySelector('button').textContent='返回首页';
   head.querySelector('button').setAttribute('aria-label','返回首页');
   const first=document.createElement('section'),second=document.createElement('section');
   first.className=second.className='aiv-content ad-panel';
   first.innerHTML='<h3>1　商品与原图</h3>';
   first.append($('aiv-subject').parentNode,$('aiv-source').parentNode,$('aiv-upload'),box.querySelector('.aiv-images'),$('aiv-goal').parentNode,btn('edit'),$('aiv-use-edited'),btn('photo'));
   first.insertAdjacentHTML('beforeend','<h3>2　广告内容</h3><div class="ad-pair"><label>店内价（元）<input id="ad-price" inputmode="decimal" placeholder="选填" maxlength="8"></label><label>计价单位<select id="ad-unit">'+units.map(u=>'<option '+(u===profile.unit?'selected':'')+'>'+esc(u)+'</option>').join('')+'</select></label></div><label>真实卖点<input id="ad-focus" placeholder="顾客最关心的特点" maxlength="26"></label><label>收尾引导<input id="ad-close" maxlength="18" placeholder="欢迎到店了解"></label><label>讲解稿（可修改）<textarea id="ad-script" rows="3" maxlength="108"></textarea></label><button type="button" class="aiv-secondary" id="ad-write">按商品信息重新整理讲解稿</button><small>合成时加入价格、卖点和讲解字幕。配音需另行添加录音或开通语音服务。</small>');
   box.append(first,second);
   const getter=id=>$(id).value.trim();
   let manualScript=false,lastAdBrief='',customAdBrief=null;
   function ad(){
     return {customAdBrief,lastAdBrief,price:getter('ad-price'),unit:getter('ad-unit'),focus:getter('ad-focus'),closing:getter('ad-close')||'欢迎到店了解',script:getter('ad-script')};
   }
   function write(){
     const a=ad(),name=getter('aiv-subject');
     $('ad-script').value=[name?'今天给大家介绍'+name:'',a.focus,a.price?'店内价每'+a.unit+a.price+'元':'',a.closing].filter(Boolean).join('，')+'。';
   }
   $('ad-script').oninput=()=>{manualScript=!!getter('ad-script')};
   $('ad-write').onclick=()=>{manualScript=false;write()};
   first.addEventListener('input',e=>{if(!manualScript&&e.target.id!=='ad-script')write()});
   write();
   second.innerHTML='<h3>分镜与生成</h3>';
   second.append(box.querySelector('.aiv-plan'),$('aiv-prompt').parentNode,$('aiv-consent').parentNode,btn('submit'),$('aiv-status'));
   const results=box.querySelector('.aiv-plan:has(#aiv-approved)');
   const tasks=box.querySelector('details');
   const grid=document.createElement('div');grid.className='ad-grid';grid.append(first,second);
   originalContent.firstElementChild?.remove();
   const banner=$('aiv-capabilities');
   box.replaceChildren(head,banner,grid,tasks,results);
   results.classList.add('ad-panel','aiv-content');tasks.classList.add('ad-panel','aiv-content');
   const backToLocal=document.createElement('button');
   backToLocal.className='ad-primary';backToLocal.textContent='用这张图制作 Seedance 广告';
   first.append(backToLocal);
   backToLocal.onclick=async()=>{
     if(busy)return;
     if(sample){chooseShop();return}
     localStatus.textContent='';
     busy=true;refreshButtons();
     try{
       const file=$('aiv-source').files[0],ids=[];
       if(file){if(!original)throw Error('请先更换为有效的商品原图');ids.push(await readShopAsset(file))}
       if(!own())return;
       conversationFlow.start('','photo',ids,{channel:'tv',subject:getter('aiv-subject'),photoAd:true,ad:ad(),goal:getter('aiv-goal')});
     }catch(err){localStatus.textContent=err.message}finally{busy=false;refreshButtons()}
   };
   dispose=()=>{if(!closed)box.dispatchEvent(new Event('close'))};
   box.close=()=>{dispose?.();go('home')};
   const ads=document.createElement('section');ads.className='aiv-content ad-panel';
   const pivot=first.querySelectorAll('h3')[1];
   while(pivot.nextSibling)ads.append(pivot.nextSibling);
   ads.prepend(pivot);
   const chat=document.createElement('section');chat.className='ad-dialog';
   const stage=document.createElement('div');stage.className='ad-stage';
   const feed=document.createElement('div');feed.className='ad-feed';
   const dock=document.createElement('div');dock.className='ad-dock';
   const svg=path=>'<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="'+path+'"/></svg>';
   const spark=svg('M10 3Q11 11 19 12Q11 13 10 21Q9 13 1 12Q9 11 10 3Z M19 2V8 M16 5H22');
   chat.innerHTML='<div class="ad-title"><span class="ad-mark">'+spark+'</span>商家营销助手</div><div id="ad-log" role="log" aria-label="对话记录"></div>';
   dock.innerHTML='<div class="ad-tools"><button type="button" data-ask="怎么拍">怎么拍</button><button type="button" data-ask="看看讲解稿">看讲解稿</button><button type="button" data-ask="看看分镜">看分镜</button></div>'+
     '<form id="ad-chat"><button type="button" id="ad-pick" aria-label="添加商品照片" title="添加商品照片">'+svg('M5 12H19 M12 5V19')+'</button><textarea id="ad-msg" rows="1" aria-label="告诉助手你的需求" maxlength="400" placeholder="说说想拍什么…" enterkeyhint="send"></textarea><button type="submit" class="ad-send" aria-label="发送" title="发送">'+svg('M12 20V4 M5 11L12 4L19 11')+'</button></form>';
   grid.replaceChildren(feed,dock);feed.append(chat,stage);
   stage.append(first,ads,second,tasks,results);
   tasks.hidden=true;results.hidden=true;
   const localStatus=document.createElement('small');localStatus.setAttribute('role','status');
   const makeHeading=(panel,title,path)=>{
     const h=panel.querySelector('h3');h.innerHTML=svg(path)+'<span>'+title+'</span>';
   };
   makeHeading(first,'商品信息','M3 7L12 2L21 7V17L12 22L3 17Z M3 7L12 12L21 7 M12 12V22 M7.5 4.5L16.5 9.5');
   makeHeading(ads,'广告文案','M5 3H15L19 7V21H5Z M9 9H13 M9 13H15 M9 17H13');
   makeHeading(second,'生成视频','M3 5H21V19H3Z M10 9L15 12L10 15Z');
   const pair=document.createElement('div');pair.className='ad-pair';
   const pricePair=ads.querySelector('.ad-pair');
   $('aiv-source').parentNode.hidden=true;
   const photoButton=$('aiv-upload');
   first.querySelector('h3').after(photoButton);
   photoButton.after(first.querySelector('.aiv-images'),pair,pricePair,$('ad-focus').parentNode);
   pair.append($('aiv-subject').parentNode,$('aiv-goal').parentNode);
   const updateOnInput=e=>{if(!manualScript&&e.target.id!=='ad-script')write()};
   ads.addEventListener('input',updateOnInput);
   $('ad-write').textContent='重新整理';
   ads.querySelector('h3').append($('ad-write'));
   ads.querySelector('small').textContent='讲解默认显示为字幕，配音可在制作时添加。';
   ads.append(backToLocal,localStatus);
   second.querySelector('h3').after(banner);
   const chooseShop=()=>{
     $('ad-shop').scrollIntoView({block:'center'});$('ad-shop').focus({preventScroll:true});
   };
   if(sample){
     const shopSection=document.createElement('section');
     shopSection.className='aiv-content ad-panel ad-store';
     shopSection.innerHTML='<h3></h3><small>先聊需求，制作时再建店。已填内容会一起带过去。</small><div class="ad-pair"><label>店名<input id="ad-shop" maxlength="12" placeholder="输入门店名称"></label><label>所属行业<select id="ad-kind">'+types.map((t,i)=>'<option value="'+i+'" '+(i===sector?'selected':'')+'>'+esc(t.label)+'</option>').join('')+'</select></label></div><small role="status"></small><button type="button" class="aiv-secondary" data-create>创建并继续</button>';
     makeHeading(shopSection,'保存到我的门店','M4 10V21H20V10 M2 10L5 3H19L22 10 M2 10Q5 15 9 10Q12 15 15 10Q19 15 22 10');
     ads.before(shopSection);
     shopSection.querySelector('[data-create]').onclick=()=>{
       if(!own()||busy)return;
       const name=clean(getter('ad-shop'),12),kind=Number(getter('ad-kind'));
       if(!name||storeByName(kind,name)){shopSection.querySelector('[role=status]').textContent='请输入新店名，或切换至已有门店。';chooseShop();return}
       const state={values:{},manualScript,customAdBrief,lastAdBrief,selectedShot,shots:shotPrompts.slice(),input:$('ad-msg').value,
         lines:Array.from($('ad-log').querySelectorAll('p'),p=>[p.textContent,p.classList.contains('mine')])};
       for(const id of ['aiv-subject','aiv-goal','ad-price','ad-focus','ad-close','ad-script','ad-unit'])state.values[id]=$(id).value;
       const file=original?$('aiv-source').files[0]:null;
       changeSector(newStoreId(),kind,name);
       open('',file,state);
     };
   }
   // Fit the workbench between the page heading and the actual navigation/keyboard.
   const view=homeFind('#view'),vv=window.visualViewport;
   const size=()=>{
     if(!own()||!grid.isConnected)return;
     const padding=getComputedStyle(view);
     grid.classList.toggle('ad-keyboard',!!vv&&vv.height<innerHeight-100);
     const viewportEnd=vv?vv.offsetTop+vv.height:innerHeight;
     // The view may size itself from this grid. Its bottom cannot bound the grid.
     const bottomNav=homeFind('.bottom');
     const navRect=bottomNav?.getBoundingClientRect();
     const navVisible=navRect&&navRect.height>0&&getComputedStyle(bottomNav).display!=='none';
     const end=Math.min(viewportEnd,navVisible?navRect.top:viewportEnd)-(parseFloat(padding.paddingBottom)||8);
     const h=Math.max(150,Math.floor(end-grid.getBoundingClientRect().top-view.scrollTop));
     if(grid.style.height!==h+'px')grid.style.height=h+'px';
   };
   const observer=new ResizeObserver(size);observer.observe(head);
   window.addEventListener('resize',size);
   vv?.addEventListener('resize',size);vv?.addEventListener('scroll',size);
   box.addEventListener('close',()=>{observer.disconnect();window.removeEventListener('resize',size);vv?.removeEventListener('resize',size);vv?.removeEventListener('scroll',size)},{once:true});
   view.scrollTop=0;size();
   const list=$('ad-log'),message=$('ad-msg');
   const grow=()=>{message.style.height='44px';if(message.value)message.style.height=Math.min(110,message.scrollHeight)+'px'};
   message.addEventListener('input',grow);
   message.addEventListener('keydown',e=>{
     if(e.key==='Enter'&&!e.shiftKey&&!e.isComposing&&e.keyCode!==229){
       e.preventDefault();if(!e.repeat)$('ad-chat').requestSubmit();
     }
   });
   $('ad-pick').onclick=()=>photoButton.click();
   for(const b of dock.querySelectorAll('[data-ask]'))b.onclick=()=>interpret(b.dataset.ask,false);
   const welcome=()=>{
     list.innerHTML='<div class="ad-welcome"><span class="ad-hero">'+spark+'</span><strong>想给什么商品拍短片？</strong><span>先发一张商品照，或告诉我商品、价格和卖点。</span><button type="button" id="ad-example">试试「葡萄，19.9 元一盒，主打当天采摘」</button></div>';
     $('ad-example').onclick=()=>{if(!message.value.trim())message.value='葡萄，19.9 元一盒，主打当天采摘';grow();message.focus()};
   };
   const log=(text,mine=false)=>{
     list.querySelector('.ad-welcome')?.remove();
     const p=document.createElement('p');p.className=mine?'mine':'reply';p.textContent=text;
     list.append(p);list.scrollTop=list.scrollHeight;
     if(getComputedStyle(feed).display!=='contents')feed.scrollTop=0;
   };

   const prompts=document.createElement('section');prompts.className='aiv-content ad-panel ad-prompts';
   prompts.innerHTML='<h3></h3><div class="ap-state"><span id="ap-status" role="status"></span><button type="button" id="ap-reset">恢复推荐</button></div>';
   makeHeading(prompts,'视频提示词','M4 16L16 4L20 8L8 20H4Z M14 6L18 10');
   const editor=$('aiv-prompt'),label=editor.parentNode;
   label.firstChild.remove();editor.setAttribute('aria-label','当前镜头提示词');
   editor.placeholder='直接输入这个镜头的画面和动作要求…';
   prompts.querySelector('h3').insertAdjacentHTML('beforeend','<button type="button" id="ap-copy">复制本镜</button><button type="button" id="ap-all">复制全部</button>');
   prompts.querySelector('h3').after($('aiv-shots'),label);
   stage.prepend(prompts);
   const reveal=()=>{
     if(getComputedStyle(feed).display==='contents')stage.scrollTop+=prompts.getBoundingClientRect().top-stage.getBoundingClientRect().top;
     else feed.scrollTop=prompts.getBoundingClientRect().top-feed.getBoundingClientRect().top+feed.scrollTop;
   };
   const jump=document.createElement('button');
   jump.type='button';jump.id='ap-open';jump.textContent='提示词';jump.onclick=reveal;
   dock.querySelector('.ad-tools').prepend(jump);
   const preview=document.createElement('button');preview.type='button';preview.id='ap-current';preview.onclick=reveal;
   banner.after(preview);
   const plan=second.querySelector('.aiv-plan');
   plan.querySelector('b').textContent='分镜来源';
   plan.querySelector('small').before(document.createTextNode(' '));
   const info=$('ap-status');
   function notifyPrompt(text){
     info.textContent=text;
   }
   function savePrompt(){
     const k=draftKey();
     const values=shotPrompts.slice();
     try{
       const prev=readDraft();
       if(values.some(x=>x!==null)){
         const entry={product:getter('aiv-subject'),values,selectedShot};
         sessionStorage.setItem(k,JSON.stringify([entry,...prev.filter(d=>d.product!==entry.product)].slice(0,8)));
       }else sessionStorage.setItem(k,JSON.stringify(prev.filter(d=>d.product!==getter('aiv-subject'))));
       return true;
     }catch{return false}
   }
   function draftKey(){return 'i2v-prompt-v1:'+JSON.stringify([owner,branch,shop])}
   function readDraft(){
     try{const data=JSON.parse(sessionStorage.getItem(draftKey())||'[]');
       return data.filter(d=>typeof d?.product==='string'&&Array.isArray(d.values)&&d.values.length===3&&d.values.every(x=>x===null||typeof x==='string'&&x.length<=400)&&[0,1,2].includes(d.selectedShot));
     }catch{return []}
   }
   function promptFor(i){
     const accepted=suggestions&&$('aiv-confirmed').checked;
     return shotPrompts[i]??cinemaEngine.prompt(story[i],clean($('aiv-subject').value,48)||'商品',accepted?suggestions.observed:[]);
   }
   function refreshPrompt(){
     if(!$('ap-status'))return;
     const changed=shotPrompts[selectedShot]!==null;
     $('ap-reset').disabled=!changed||busy;
     $('ap-current').textContent='第 '+(selectedShot+1)+' 镜 · '+story[selectedShot].title+'　编辑提示词 ↑';
     notifyPrompt(changed?'已修改 · '+editor.value.length+'/400':'可直接编辑 · '+editor.value.length+'/400');
     $('aiv-shots').querySelectorAll('button').forEach((e,i)=>e.classList.toggle('ap-edited',shotPrompts[i]!==null));
   }
   function promptEdited(){
     $('ap-previous')?.remove();refreshPrompt();
     if(!savePrompt())notifyPrompt('无法暂存，请复制留用');
   }
   editor.addEventListener('input',promptEdited);
   $('ap-reset').onclick=()=>{if(!busy){shotPrompts[selectedShot]=null;renderPlan();promptEdited()}};
   async function copyShots(all){
     const content=all?story.map((s,i)=>'第 '+(i+1)+' 镜 · '+s.title+'\n'+promptFor(i)).join('\n\n'):editor.value;
     if(!content.trim())return notifyPrompt('请先填写提示词');
     try{
       await navigator.clipboard.writeText(content);
       notifyPrompt(all?'已复制三个镜头的提示词':'已复制本镜提示词');
     }catch{
       const temp=document.createElement('textarea');temp.value=content;temp.style.cssText='position:fixed;left:-5000px;top:0';box.append(temp);temp.select();
       let ok=false;try{ok=document.execCommand('copy')}catch{}temp.remove();
       if(!ok){editor.focus();editor.select()}
       notifyPrompt(ok?'已复制':'已选中本镜，请手动复制');
     }
   }
   $('ap-copy').onclick=()=>copyShots(false);
   $('ap-all').onclick=()=>copyShots(true);
   function restorePromptDraft(onChange=false){
     if((carry&&!onChange)||shotPrompts.some(x=>x!==null))return;
     const name=getter('aiv-subject'),entries=readDraft();
     const existing=entries.find(d=>d.product===name);
     const apply=d=>{selectedShot=d.selectedShot;shotPrompts.splice(0,3,...d.values);renderPlan();notifyPrompt('已恢复本标签页的修改')};
     if(existing)apply(existing);
     else if(!name&&entries.length){
       const pick=document.createElement('button');pick.type='button';pick.id='ap-previous';
       pick.textContent='继续编辑「'+entries[0].product+'」的提示词';
       pick.onclick=()=>{
         if(busy||getter('aiv-subject')||shotPrompts.some(x=>x!==null))return;
         $('aiv-subject').value=entries[0].product;
         $('aiv-subject').dispatchEvent(new Event('change'));if(!manualScript)write();apply(entries[0]);writeFull();pick.remove();
       };
       prompts.append(pick);
       $('aiv-subject').addEventListener('input',()=>pick.remove(),{once:true});
       editor.addEventListener('input',()=>pick.remove(),{once:true});
     }
   }
   const resizePrompt=new ResizeObserver(()=>fitPrompt());resizePrompt.observe(prompts.querySelector('h3'));
   box.addEventListener('close',()=>resizePrompt.disconnect(),{once:true});
   refreshPrompt();


   // Keep commercial copy separate from the per-shot model instruction.
   const concept=document.createElement('section');
   concept.className='aiv-content ad-panel ad-concept';
   concept.innerHTML='<h3></h3><textarea id="ad-brief" rows="4" maxlength="4000" aria-label="成片提示词" placeholder="告诉我商品、卖点或价格，我会在这里整理成片提示词。"></textarea><small id="ad-brief-state" role="status"></small>';
   makeHeading(concept,'成片提示词','M3 5H21V19H3Z M10 9L15 12L10 15Z');
   concept.querySelector('h3').insertAdjacentHTML('beforeend','<button type="button" id="ad-brief-copy">复制</button><button type="button" id="ad-brief-reset">恢复推荐</button>');
   stage.prepend(concept);
   const full=$('ad-brief'),fullState=$('ad-brief-state');
   const writeFull=()=>{
     const title=getter('aiv-subject'),focus=getter('ad-focus'),price=getter('ad-price'),unit=getter('ad-unit'),closing=getter('ad-close');
     // Keep a base to merge against while the merchant is replacing the last field.
     const ready=title||focus||price||closing||manualScript||(customAdBrief!=null&&lastAdBrief);
     const next=ready?merchantAdBrief({title,focus,price,unit,closing,script:getter('ad-script'),goal:$('aiv-goal').value,storeName:sample?getter('ad-shop'):shop}):'';
     if(next&&!lastAdBrief&&customAdBrief?.trim())customAdBrief=next+'\n'+customAdBrief;
     if(lastAdBrief!==next&&customAdBrief!=null&&lastAdBrief){
       customAdBrief=mergeMerchantPrompt(lastAdBrief,customAdBrief,next);
       if(customAdBrief===next)customAdBrief=null;
     }
     lastAdBrief=next;
     const value=customAdBrief??next;
     if(full.value!==value)full.value=value;
     full.style.height='auto';full.style.height=Math.max(92,full.scrollHeight+4)+'px';
     $('ad-brief-reset').disabled=customAdBrief===null;
     $('ad-brief-copy').disabled=!value.trim();
     fullState.textContent=customAdBrief===null?'随商品资料同步更新，可直接修改。':'已保留手写内容，请核对价格和卖点。';
   };
   full.oninput=()=>{customAdBrief=full.value===lastAdBrief?null:full.value;writeFull()};
   $('ad-brief-copy').onclick=async()=>{
     try{await navigator.clipboard.writeText(full.value);fullState.textContent='已复制成片提示词。'}
     catch{full.focus();full.select();fullState.textContent='已选中，请手动复制。'}
   };
   $('ad-brief-reset').onclick=()=>{customAdBrief=null;writeFull()};
   const focusFull=()=>{
     if(getComputedStyle(feed).display==='contents')stage.scrollTop=0;
     else feed.scrollTop=concept.getBoundingClientRect().top-feed.getBoundingClientRect().top+feed.scrollTop;
   };
   jump.onclick=focusFull;
   const goShots=document.createElement('button');goShots.type='button';goShots.textContent='镜头提示词 ↓';goShots.onclick=reveal;
   const pairRow=document.createElement('div');pairRow.className='ap-state';fullState.before(pairRow);pairRow.append(fullState,goShots);
   prompts.querySelector('h3 span').textContent='镜头提示词';
   first.after(prompts);
   for(const el of [first,ads]){
     el.addEventListener('input',writeFull);el.addEventListener('change',writeFull);
   }
   $('ad-write').addEventListener('click',writeFull);
   const observeFull=new ResizeObserver(writeFull);observeFull.observe(concept.querySelector('h3'));
   box.addEventListener('close',()=>observeFull.disconnect(),{once:true});
   if(carry){lastAdBrief=carry.lastAdBrief||'';customAdBrief=carry.customAdBrief??null}
   else writeFull();
   if(sample)$('ad-shop').addEventListener('input',writeFull);


   const hint=()=>!getter('aiv-subject')?'想介绍什么商品？可以说“葡萄，19.9 元一盒，主打当天采摘”。':
     !original?'请添加一张清楚的商品原图。':!getter('ad-focus')?'你想让顾客记住什么？例如“主打当天采摘”。也可以直接看分镜。':
     '可以继续改价、改讲解，也可以说“第二镜改成靠近拍果皮细节”。';
   fitPrompt();
   function interpret(text,typed=true){
     if(busy)return log('正在处理，请稍后再修改。');
     text=text.trim();if(!text)return;
     log(text,true);if(typed){message.value='';grow()}
     const name=getter('aiv-subject');
     if(/^(怎么拍|怎么拍摄|拍摄建议)[?？。]*$/.test(text))return log('用自然光，先拍清'+(name||'商品')+'的整体和包装，再靠近拍细节。选最清楚的一张，点输入框旁的 ＋ 发给我。');
     if(/^(你好|您好|在吗|可以聊天吗|可以对话吗|能对话吗|怎么用|你能做什么|能做什么|帮助)[？?！!。]*$/.test(text))return log('可以直接告诉我商品、价格和卖点。我会整理讲解稿和分镜，你可以随时改。'+hint());
     if(/^(看看|看|查看|写|帮我写|生成)?(讲解稿|讲解|文案|口播稿)[？?。]*$/.test(text))return log(name?getter('ad-script')||'讲解稿还是空的，告诉我想怎么介绍。':'想介绍什么商品？告诉我名称和一个真实卖点，我来整理讲解稿。');
     if(/^(看看|看|查看|写|帮我写|生成)?(分镜|分镜方案)[？?。]*$/.test(text))return log((name?'「'+name+'」':'')+'可以这样拍\n'+story.map((s,i)=>(i+1)+'  '+(shotPrompts[i]||s.prompt)).join('\n')+'\n想换个拍法，可以说“第二镜改成拍包装细节”。');
     if(/^(怎么|如何)?(上传|添加|选择)(图片|照片|原图|商品照|商品照片)[?？]*$/.test(text))return log('点输入框左边的 ＋，选一张清晰的商品照片。');
     if(/^(开始|帮我|直接|现在)?(生成|制作)(视频|短片|广告|广告短片)?[？?。]*$/.test(text))return log(!name||!original?hint():sample?'先在商品信息下方填写店名，创建后就能制作。':caps.canSubmit?'请核对分镜、授权和费用，再点击“生成当前镜头”。':'请先登录并开通图生视频，确认账号有剩余额度。');
     if(/^(下一步|继续|怎么做)$/.test(text))return log(hint());

     if(/^(?:查看|看看|我的|给我)?(?:成片|完整|最终|整片)?提示词(?:呢|在哪|是什么)?[?？。]*$/.test(text)){
       return log(full.value||'先说商品名称、卖点或价格，我会在制作前整理成片提示词。');
     }
     const whole=text.match(/^(?:成片|完整|最终|整片)?提示词(?:改成|换成|改为|[:：])(.+)$/s);
     if(whole){customAdBrief=whole[1].trim();writeFull();return log('成片提示词已修改。各镜头的画面要求保持原样。')}
     const question=text.match(/^(?:查看|看看|看|显示|我的|给我|给我看看)?(?:第?([123一二三])(?:个)?镜(?:头)?)?(?:的)?(?:当前|视频|最终|全部)?提示词(?:在哪儿?|是什么|呢)?[？?。]*$/);
     if(question){
       if(/全部/.test(text))return log(story.map((s,i)=>'第 '+(i+1)+' 镜 · '+s.title+'\n'+promptFor(i)).join('\n\n'));
       const i=question[1]?'123一二三'.indexOf(question[1])%3:selectedShot;
       return log('第 '+(i+1)+' 镜 · '+story[i].title+'\n'+(promptFor(i)||'还没有填写提示词。')+'\n\n点输入框上方的“提示词”可直接编辑和复制。');
     }
     const current=text.match(/^(?:当前(?:镜头)?)?提示词(?:改成|改为|换成|[:：])\s*(.+)$/s);
     if(current){
       shotPrompts[selectedShot]=current[1].trim();renderPlan();promptEdited();
       return log('已更新第 '+(selectedShot+1)+' 镜提示词。');
     }
     const shot=text.match(/^第?([123一二三])(?:个)?镜(?:头)?(?:提示词)?(?:改成|改为|换成|[:：])?\s*(.+)$/);
     if(shot){
       
       selectedShot='123一二三'.indexOf(shot[1])%3;
       shotPrompts[selectedShot]=shot[2];renderPlan();promptEdited();
       return log('第 '+(selectedShot+1)+' 镜已改为「'+shot[2]+'」，其他镜头保持原样。');
     }
     const fields=[];
     const change=(id,val,title)=>{
       if(!val)return;
       const field=$(id);field.value=val.slice(0,field.maxLength>0?field.maxLength:100);
       if(id==='aiv-subject'||id==='aiv-goal')field.dispatchEvent(new Event('change'));
       fields.push(title+'「'+field.value+'」');
     };
     const script=text.match(/^(?:讲解稿|口播稿|讲解)(?:改为|改成|是|[:：])(.+)/);
     if(script){change('ad-script',script[1],'讲解稿');manualScript=true}
     else for(const part of text.split(/[，,。；;\n]/).map(s=>s.trim()).filter(Boolean)){
       const label=part.match(/^(商品名称|商品名|品名|商品|卖点|主打|突出|收尾引导|收尾|结尾|片尾)(?:改为|改成|换成|是|为|[:：])?\s*(.+)$/);
       if(label){
         const id=/收尾|结尾|片尾/.test(label[1])?'ad-close':/卖点|主打|突出/.test(label[1])?'ad-focus':'aiv-subject';
         change(id,label[2],id==='ad-focus'?'卖点':id==='ad-close'?'收尾':'商品');continue;
       }
       if(/^(不显示价格|去掉价格|删除价格)$/.test(part)){$('ad-price').value='';fields.push('已移除价格');continue}
       const price=part.match(/^(?:(?:价格|售价|店内价|单价|改价)(?:改成|改为|是|为|[:：])?|[¥￥])?\s*(\d{1,5}(?:\.\d{1,2})?)\s*(?:元|块)?\s*(?:每|一|\/)?\s*([^\d\s]{0,3})$/);
       if(price&&(!price[2]||units.includes(price[2]))){
         change('ad-price',price[1],'价格');if(price[2])change('ad-unit',price[2],'单位');continue;
       }
       const goal=Object.keys(cinemaEngine.goals).find(k=>cinemaEngine.goals[k].label===part);
       if(goal){$('aiv-goal').value=goal;$('aiv-goal').dispatchEvent(new Event('change'));fields.push(part);continue}
       if(/怎么|如何|为什么|[？?]$/.test(part))continue;
       if(!getter('aiv-subject')&&part.length<=48)change('aiv-subject',part.replace(/^(?:请)?(?:帮我|给我|我想|想|我要)?(?:宣传|介绍|主推|推广|拍|做)(?:一个|一条|个)?/,'').replace(/(?:的)?(?:宣传短片|短视频|广告短片|宣传视频|视频广告)$/,''),'商品');
       else if(!getter('ad-focus')&&part.length<=26&&!/怎么|如何|生成|价格|下一步|改成|[?？]/.test(part))change('ad-focus',part,'卖点');
     }
     if(!fields.length)return log('可以说“商品改成葡萄”“价格改成 19.9 元一盒”“卖点是当天采摘”或“下一步”。');
     if(!manualScript)write();
     writeFull();
     if(script)return log('已换成你写的讲解稿，后续改价会保留这版。');
     if(manualScript)return log('商品信息已更新。手写稿保留了原文，请核对里面的价格和卖点。');
     if(!getter('aiv-subject'))return log('记下了。想介绍什么商品？');
     if(name&&fields.every(f=>/^(价格|单位)/.test(f)))return log('已改为每'+getter('ad-unit')+' '+getter('ad-price')+' 元，讲解稿也同步改好了。');
     if(fields.includes('已移除价格')&&fields.length===1)return log('已移除店内价，讲解稿也同步更新了。');
     log('试试这版讲解稿\n'+getter('ad-script')+(name?'':'\n\n'+hint()));
   }
   $('ad-chat').onsubmit=e=>{e.preventDefault();interpret(message.value)};

   if(carry){
     for(const [id,val] of Object.entries(carry.values))$(id).value=val;
     previousName=getter('aiv-subject');selectedShot=carry.selectedShot;shotPrompts.splice(0,3,...carry.shots);manualScript=carry.manualScript;
     message.value=carry.input;grow();renderPlan();
     for(const [text,mine] of carry.lines)log(text,mine);
     log('已创建「'+shop+'」，可以接着修改或制作。');
   }else if(product&&/[，,；;]/.test(product)){$('aiv-subject').value='';interpret(product)}
   else if(product)log('准备介绍「'+product+'」。'+hint());
   else welcome();
   writeFull();
   if(carry&&shotPrompts.some(x=>x!==null))savePrompt();
   restorePromptDraft();
   if(memoryPending)paintRows();



   refreshButtons();
   if(sample){banner.textContent='可先修改分镜，创建门店后再制作。';refreshButtons()}
   else if(owner){discover();refresh()}
   else {banner.textContent='请登录试用服务使用 Seedance 生成视频。';$('aiv-tasks').textContent='登录后查看任务';btn('refresh').disabled=true;refreshButtons()}



   if(photoFile?.type?.startsWith('image/')){const dt=new DataTransfer();dt.items.add(photoFile);$('aiv-source').files=dt.files;$('aiv-source').dispatchEvent(new Event('change'))}
 }
 // AI narration for regular marketing videos, not just digital avatars.
 function voice(d){
   if(!user()||!window.TRIAL_USER?.online_materials){toast('请由管理员开通在线配音服务');return}
   if(!d||mode!=='mt'){toast('门店屏幕默认静音，可切换到美团视频添加配音');return}
   const owner=user(),branch=activeStoreId;
   const box=document.createElement('dialog');box.className='aiv-review';
   const words=clean(d.guided&&d.end?d.text:[d.name,d.text!==d.name?d.text:'','欢迎了解'].filter(Boolean).join('，'),120);
   box.innerHTML='<div class="aiv-content"><div class="aiv-head"><h2>AI 营销配音</h2><button data-close>×</button></div><p>核对口播内容，不编造商品信息。生成后先试听，语音时长不能超过 '+d.sec+' 秒。</p><textarea rows="3" maxlength="120">'+esc(words)+'</textarea><label class="aiv-check"><input type="checkbox">已确认稿件，同意本次调用可能计费</label><button data-generate class="aiv-secondary" disabled>生成配音</button><audio controls hidden></audio><button data-use class="aiv-primary" disabled>采用配音</button><div data-status role="status"></div></div>';
   let busy=false,recording=null,url='',speechReady=false;
   const $=s=>box.querySelector(s),status=$('[data-status]'),generate=$('[data-generate]'),use=$('[data-use]');
   const own=()=>owner===user()&&branch===activeStoreId&&d===getItem()&&mode==='mt';
   $('[data-close]').onclick=()=>{if(!busy)box.close()};box.addEventListener('cancel',e=>{if(busy)e.preventDefault()});
   box.addEventListener('close',()=>{if(url)URL.revokeObjectURL(url);box.remove()},{once:true});
   generate.onclick=async()=>{
     if(busy||!own()||!speechReady)return;
     const text=clean($('textarea').value,120);
     if(!text||!$('input').checked){status.textContent='请填写稿件并确认本次调用';return}
     if(text.length>Math.floor(d.sec*4)){status.textContent='口播稿太长，请压缩到适合当前视频时长';return}
     busy=true;generate.disabled=true;use.disabled=true;recording=null;$('textarea').disabled=true;$('audio').hidden=true;
     try{
       const audio=await api('/api/materials/voice',{text,language:'普通话'},true);
       if(!own())throw Error('当前作品已切换');
       const result=await prepareNarration(new File([audio],'AI营销配音.wav',{type:'audio/wav'}));
       if(result.duration>d.sec+.08)throw Error('配音长于视频，请缩短稿件再生成（再次生成可能计费）');
       recording=result;
       if(url)URL.revokeObjectURL(url);url=URL.createObjectURL(recording.file);
       $('audio').src=url;$('audio').hidden=false;use.disabled=false;status.textContent='已生成 '+result.duration.toFixed(1)+' 秒，请试听后采用。';
     }catch(error){status.textContent=error.message}finally{busy=false;generate.disabled=!speechReady;$('textarea').disabled=false}
   };
   $('textarea').oninput=()=>{recording=null;use.disabled=true;$('audio').hidden=true;};
   use.onclick=()=>{
     if(!recording||!own())return;
     d.track=tracks.push({file:recording.file,src:URL.createObjectURL(recording.file),duration:recording.duration})-1;
     d.offset=0;d.volume=90;d.aiVoice=true;localWorkspace.schedule();box.close();rerun();toast('AI配音已加入，核对字幕与口播后下载');
   };
   document.body.append(box);box.showModal();
   status.textContent='正在检查配音模型…';
   api('/api/capabilities').then(c=>{speechReady=c.models?.speech===true;generate.disabled=!speechReady;status.textContent=speechReady?'配音模型已配置，实际效果以返回音频为准。':'配音模型尚未开通。';}).catch(e=>{status.textContent=e.message});
 }
 document.addEventListener('click',e=>{if(e.target.closest('[data-av-voice]'))voice(getItem())});
 return {open,mount,leave,voice,api,fileData,token};
})();
