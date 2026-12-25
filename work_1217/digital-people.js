// Uploaded portraits stay outside the project, synced workspace and chat reference list.
const digitalPeople=(()=>{
 let choice=null;
 const scope=()=>JSON.stringify([document.querySelector('meta[name="merchant-workspace"]')?.content||'local',activeStoreId]);
 const current=()=>choice?.scope===scope()?choice:null;
 function dbAction(action,record){
   return new Promise((resolve,reject)=>{
     const open=indexedDB.open('merchant-portraits-v1',1);
     open.onupgradeneeded=()=>open.result.createObjectStore('portraits',{keyPath:'id'}).createIndex('scope','scope');
     open.onerror=()=>reject(open.error);
     open.onsuccess=()=>{
       const db=open.result,tx=db.transaction('portraits',action==='list'?'readonly':'readwrite'),store=tx.objectStore('portraits');
       const request=action==='list'?store.index('scope').getAll(record):action==='put'?store.put(record):store.delete(record.id);
       tx.oncomplete=()=>{db.close();resolve(request.result)};
       tx.onabort=()=>{db.close();reject(tx.error)};
     };
   });
 }
 async function thumbnail(file){
   if(!['image/jpeg','image/png','image/webp'].includes(file.type)||file.size>15*1024*1024)throw Error('请使用 15 MB 以内的 JPG、PNG 或 WebP 照片。');
   const url=URL.createObjectURL(file),im=new Image();
   try{
     im.src=url;await im.decode();
     if(Math.min(im.naturalWidth,im.naturalHeight)<100)throw Error('照片太小，请换一张更清晰的照片。');
     const scale=Math.min(1,960/Math.max(im.naturalWidth,im.naturalHeight)),c=document.createElement('canvas');
     c.width=Math.round(im.naturalWidth*scale);c.height=Math.round(im.naturalHeight*scale);
     const ctx=c.getContext('2d');
     ctx.fillStyle='white';ctx.fillRect(0,0,c.width,c.height);ctx.drawImage(im,0,0,c.width,c.height);
     return c.toDataURL('image/jpeg',.9);
   }finally{URL.revokeObjectURL(url)}
 }
 function draw(ctx,x,y,w,h,card=false){
   const face=current()?.image;
   if(!face)return false;
   const scale=card?Math.min(w/face.width,h/face.height):Math.max(w/face.width,h/face.height);
   const sw=face.width*scale,sh=face.height*scale;
   ctx.save();ctx.beginPath();
   if(card)ctx.roundRect(x+(w-sw)/2,y+h-sh,sw,sh,Math.min(sw,sh)*.09);
   else ctx.rect(x,y,w,h);
   ctx.clip();ctx.drawImage(face,x+(w-sw)/2,card?y+h-sh:y+(h-sh)*.32,sw,sh);ctx.restore();
   return true;
 }
 function open(onUse,withQuestions=false){
   if(document.querySelector('#dh-picker'))return;
   const branch=scope(),dlg=document.createElement('dialog');
   dlg.id='dh-picker';dlg.setAttribute('aria-labelledby','dh-title');
   document.body.append(dlg);
   dlg.innerHTML='<header><h2 id="dh-title">我的数字人</h2><button data-dh="close" aria-label="关闭">×</button></header><main></main><div class="dh-error" role="status"></div>';
   dlg.onclose=()=>dlg.remove();
   dlg.showModal();
   const body=dlg.querySelector('main'),status=dlg.querySelector('.dh-error');
   let records=[],selected=current()?.id||'',draft=null,busy=false,saved=true;
   const nameOf=r=>r?esc(r.name):'系统形象';
   const item=()=>records.find(r=>r.id===selected);
   const button=(key,title,desc,icon)=>'<button data-dh="'+key+'" class="dh-mode"><span>'+I(icon)+'</span><span><b>'+title+'</b><small>'+desc+'</small></span>'+I('next')+'</button>';
   function list(){
     status.textContent='';draft=null;
     const cards=[null,...records].map((r,i)=>'<button data-dh="pick:'+i+'" aria-pressed="'+((r?.id||'')===selected)+'"><img alt="" src="'+(r?.src||clerkImage)+'"><span>'+nameOf(r)+'</span></button>');
     body.innerHTML='<div class="dh-row"><b>选择形象</b><button data-dh="add" class="dh-link">＋ 上传本人照片</button></div>'+
       '<div class="dh-people">'+cards.join('')+'</div>'+
       (item()?'<div class="dh-row"><span>已选 · '+nameOf(item())+'</span><div><button data-dh="rename" class="dh-link">改名</button><button data-dh="delete" class="dh-danger">删除</button></div></div>':'')+
       '<small>'+(item()?'本人照片以静态形象展示，不生成口型或克隆声音。':'系统根据用途使用内置出镜人或卡通店员。')+'</small>'+
       '<h3>想让数字人做什么？</h3>'+
       button('speaker','正面口播','编辑口播稿，选择 AI 配音或导入本人录音。','play')+
       button('avatar','商品旁讲解','商品为主，人物在画面一侧讲解。','shop')+
       (withQuestions?button('qa','门店问答','根据轮播商品资料回答价格、特点等问题。','spark'):'')+
       '<small class="dh-foot">照片只保存在此浏览器的当前门店，不作为 AI 对话附件。切换形象或刷新可结束本次选用。</small>';
     if(!saved)status.textContent='此浏览器无法访问本地照片，请检查存储权限。';
   }
   function edit(r){
     status.textContent='';draft=r?{...r}:{scope:branch,name:'',src:''};
     body.innerHTML='<h3>'+(r?'修改名称':'添加本人形象')+'</h3>'+
       (r?'<img class="dh-shot" alt="当前形象" src="'+r.src+'">':
       '<button class="dh-upload" data-dh="file"><img hidden alt="本人照片预览"><span>＋ 选择本人正面照</span><small>建议五官清晰、光线均匀 · 最大 15 MB</small></button><input type="file" accept="image/jpeg,image/png,image/webp" hidden>')+
       '<label class="dh-name">形象名称<input type="text" maxlength="20" placeholder="例如  店长小李" value="'+esc(draft.name)+'"></label>'+
       (r?'':'<label class="dh-confirm"><input type="checkbox"> 我确认是本人照片，同意在本机保存和使用。</label>')+
       '<small>只保存照片与名称，清除浏览器站点数据后无法恢复。</small>'+
       '<footer><button data-dh="back">取消</button><button data-dh="save" class="dh-save">保存到本机</button></footer>';
     const picker=body.querySelector('[type=file]');
     if(picker)picker.onchange=async()=>{
       const file=picker.files[0];if(!file||busy)return;
       busy=true;status.textContent='';
       try{
         draft.src=await thumbnail(file);
         const preview=body.querySelector('img');preview.src=draft.src;preview.hidden=false;
         body.querySelector('.dh-upload span').textContent='重新选择';
       }catch(e){status.textContent=e.name==='EncodingError'?'照片无法读取，请换一张。':e.message}
       finally{busy=false;picker.value=''}
     };
   }
   dlg.onclick=async e=>{
     const action=e.target.closest('[data-dh]')?.dataset.dh;
     if(!action||busy)return;
     if(action==='close'||scope()!==branch)return dlg.close();
     if(action==='file')return body.querySelector('[type=file]').click();
     if(action==='add')return edit();
     if(action==='rename')return edit(item());
     if(action==='back')return list();
     if(action.startsWith('pick:')){selected=records[+action.slice(5)-1]?.id||'';return list()}
     busy=true;status.textContent='';
     try{
       if(action==='save'){
         draft.name=body.querySelector('[type=text]').value.trim();
         if(!draft.src)throw Error('请先选择照片。');
         if(!draft.name)throw Error('请填写形象名称。');
         if(!draft.id&&!body.querySelector('[type=checkbox]').checked)throw Error('请确认照片为本人所有。');
         draft.id||=crypto.randomUUID();
         await dbAction('put',draft);
         selected=draft.id;records=[draft,...records.filter(r=>r.id!==selected)];
         if(current()?.id===selected)choice.name=draft.name;
         list();status.textContent='已保存到本机。';return;
       }
       if(action==='delete'){
         if(!confirm('从此浏览器删除「'+item().name+'」的照片和名称？'))return;
         await dbAction('delete',item());
         if(current()?.id===selected)choice=null;
         records=records.filter(r=>r.id!==selected);selected='';return list();
       }
       const r=item();
       if(r){
         const image=new Image();image.src=r.src;await image.decode();
         if(!dlg.open||branch!==scope())return;
         choice={...r,image};
       }else choice=null;
       dlg.close();
       onUse(action);
     }catch(e){status.textContent=e instanceof DOMException?'无法保存或读取照片，请检查浏览器存储空间。':e.message}
     finally{busy=false}
   };
   busy=true;
   dbAction('list',branch).then(rows=>{records=rows;if(!item())selected=''}).catch(()=>{saved=false}).finally(()=>{busy=false;list()});
 }
 function install(root){
   const speak=root.querySelector('[data-start=speak]'),avatar=root.querySelector('[data-start=avatar]');
   if(!speak||!avatar)return;
   const host=speak.onclick,side=avatar.onclick;
   avatar.remove();speak.lastChild.textContent='数字人';speak.setAttribute('aria-haspopup','dialog');
   speak.parentElement.classList.add('dh-grid');
   speak.onclick=()=>open(mode=>{
     if(mode==='qa'){
       go('queue');document.querySelector('[data-act="clerkKiosk"]')?.click();return;
     }
     if(mode==='speaker')host();else side();
   },true);
 }
 document.addEventListener('click',e=>{
   if(e.target.closest('[data-act="peoplePicker"]'))open(mode=>{selectMaking(mode);render()});
 });
 return {open,install,current,draw};
})();
