// Lives inside localWorkspace. Keep pending edits local until the server accepts their base revision.
const syncRoot='/api/trial/sync/',syncFiles=new WeakMap();
let version=0, dirty=null, upload=null, retryTimer, syncedWorkspace='', syncText='', readyForSync=false;
let syncConflict=false,checking=false,lastInteraction=0,memoryOnly=false;
const syncUser=window.TRIAL_USER;
const syncScope='账号 '+syncUser.username;
function syncLabel(text){
  syncText=text;
  if(status==='saved'||status==='ready')setStatus(status);
}
async function apiSync(op,body){
  const headers={'X-Trial-User':trialIdentity};
  const opt={headers,cache:'no-store',signal:AbortSignal.timeout(op==='meta'?8000:150000)};
  if(body!==undefined){
    headers['Content-Type']='application/json';
    opt.method='POST';opt.body=JSON.stringify(body);
    if(opt.body.length<54000)opt.keepalive=true;
  }
  const response=await fetch(syncRoot+op,opt);
  if(!response.ok){
    const err=Error('账号同步失败');err.status=response.status;throw err;
  }
  return response.json();
}
function fingerprint(state){
  const {page,step,shot,mtTab,activeStoreId,sector,...rest}=state;
  const branches=rest.branches.map(([id,store])=>{
    const {sel,...record}=store;return [id,record];
  });
  return JSON.stringify({...rest,branches});
}
function sourceUrl(file){
  if(!/^[0-9a-f]{64}$/.test(file.cloudFile))throw Error('文件编号不正确');
  return syncRoot+'file/'+trialIdentity+'/'+file.cloudFile;
}
// File hashes are immutable. Share in-flight reads without caching account state.
const readingFiles=new Map();
async function obtain(ref){
  if(!ref?.cloudFile)return ref;
  const url=sourceUrl(ref);
  if(!readingFiles.has(url)){
    const task=fetch(url,{cache:'no-store'}).then(res=>{
      if(!res.ok)throw Error('无法下载素材');
      return res.blob();
    }).finally(()=>readingFiles.delete(url));
    readingFiles.set(url,task);
  }
  const blob=await readingFiles.get(url);
  if(blob.size!==ref.size)throw Error('素材不完整');
  const file=new File([blob],ref.name||'素材',{type:ref.type});
  syncFiles.set(file,ref);
  return file;
}
// Keep original cloud references in snapshots until the bytes have been decoded.
// The home and works screens can render from metadata and existing posters.
function remotePicture(record){
  const src=sourceUrl(record.file);
  return {...record,src,poster:src,el:new Image()};
}
function updatePhotoCard(m,failed=false){
  if(page!=='materials')return;
  const i=media.indexOf(m);
  if(i<0)return;
  const card=main.querySelector('[data-act="viewOriginal:'+i+'"]')?.closest('.library-clip');
  if(!card)return;
  const label=card.querySelector('small');
  if(label)label.textContent=(personalImage.isGenerated(m)?'AI 生图 · ':'')+
    (failed?'照片 · 点击重试':mediaLabel(m));
  if(!failed)card.querySelector('img').src=m.poster;
}
async function warmPictures(){
  const rows=media;
  const groups=new Map();
  for(const m of rows){
    if(m.video||!m.file?.cloudFile)continue;
    const key=m.file.cloudFile;
    if(!groups.has(key))groups.set(key,[]);
    groups.get(key).push(m);
  }
  const pendingImages=[...groups.values()].sort((a,b)=>
    Number(b.some(m=>m.branch===activeStoreId))-Number(a.some(m=>m.branch===activeStoreId)));
  async function worker(){
    while(pendingImages.length&&rows===media){
      const batch=pendingImages.shift();
      await Promise.allSettled(batch.map(loadOriginal));
    }
  }
  await Promise.all([worker(),worker(),worker()]);
}
function remoteVideo(record){
  const ref=record.file;
  const el=document.createElement('video');
  el.muted=true;el.playsInline=true;el.loop=true;el.preload='none';
  const src=sourceUrl(ref);
  el.src=src;
  const info=ref.spec;
  if(info){
    for(const [key,index] of [['duration',0],['videoWidth',1],['videoHeight',2]]){
      Object.defineProperty(el,key,{configurable:true,value:info[index]});
    }
    el.addEventListener('loadedmetadata',()=>{
      for(const k of ['duration','videoWidth','videoHeight'])delete el[k];
    },{once:true});
  }else el.preload='metadata';
  return {...record,src,el};
}
const loadingMedia=new Map();
function localFile(i){return loadOriginal(media[i])}
async function loadOriginal(m){
  if(!m?.file?.cloudFile)return;
  if(!loadingMedia.has(m))loadingMedia.set(m,(async()=>{
    const urls=[];
    try{
      const file=await obtain(m.file);
      const loaded=await loadPicture({...m,file},urls,new Map());
      if(!media.includes(m)){urls.forEach(url=>URL.revokeObjectURL(url));return}
      Object.assign(m,{file:loaded.file,src:loaded.src,poster:loaded.poster,el:loaded.el});
    }catch(error){
      urls.forEach(url=>URL.revokeObjectURL(url));
      if(!m.video)updatePhotoCard(m,true);
      throw error;
    }
    if(!m.video)updatePhotoCard(m);
    if(!m.video&&(page==='queue'||page==='edit')&&current)refreshPlayer(true);
  })().finally(()=>loadingMedia.delete(m)));
  return loadingMedia.get(m);
}
window.addEventListener('click',event=>{
  const button=event.composedPath().find(node=>node.dataset?.act);
  if(!button)return;
  const [cmd,val]=button.dataset.act.split(':'),id=Number(val);
  if(!Number.isInteger(id)||id<0)return;
  const d=['open','fromwork','filmPreview'].includes(cmd)?worklist[id]?.d:null;
  const indices=d?[d.m,...(d.cuts||[]).map(c=>c.m)]:
    ['viewOriginal','libraryPick','smartVideo','fromSource'].includes(cmd)?[id]:[];
  const ids=[...new Set(indices.filter(i=>media[i]?.file?.cloudFile))];
  if(!ids.length)return;
  event.preventDefault();event.stopImmediatePropagation();
  if(button.disabled)return;
  button.disabled=true;
  const store=activeStoreId;
  toast('正在加载原片…');
  Promise.all(ids.map(localFile)).then(()=>{
    button.disabled=false;
    if(button.isConnected&&activeStoreId===store)button.click();
  }).catch(()=>{button.disabled=false;toast('原片下载失败，请重试')});
},true);
// Send one original at a time. Restart the idle timer as bytes leave the device.
function sendVideo(file,progress){
  return new Promise((resolve,reject)=>{
    const xhr=new XMLHttpRequest();
    xhr.open('POST',syncRoot+'video');
    xhr.setRequestHeader('X-Trial-User',trialIdentity);
    xhr.setRequestHeader('Content-Type','application/octet-stream');
    xhr.setRequestHeader('X-Video-Type',file.type);
    xhr.responseType='json';
    let timer;
    function arm(){
      clearTimeout(timer);
      timer=setTimeout(()=>xhr.abort(),120000);
    }
    xhr.upload.onprogress=e=>{
      arm();
      if(e.lengthComputable)progress(Math.floor(e.loaded*100/e.total));
    };
    xhr.onloadend=()=>clearTimeout(timer);
    xhr.onerror=()=>reject(Error('网络中断，请重新上传'));
    xhr.onabort=()=>reject(Error('上传中断超过 2 分钟，请重试'));
    xhr.onload=()=>{
      const ref=xhr.response;
      if(xhr.status!==200||!ref?.cloudFile||ref.size!==file.size){
        reject(Error(xhr.status===413?'视频超过上传限制':ref?.error||'视频上传失败（'+xhr.status+'）'));
        return;
      }
      ref.name=file.name.slice(0,256);
      resolve(ref);
    };
    arm();xhr.send(file);
  });
}
async function importWork(file,name,store,progress){
  if(!readyForSync||syncConflict)throw Error('请先处理账号同步提示');
  const ref=await sendVideo(file,progress);
  if(!ref.spec)throw Error('无法识别视频，请使用 MP4 或 WebM');
  if(ref.spec[0]<1)throw Error('视频至少需要 1 秒');
  // The server supplies dimensions and duration. A missing first frame must
  // never stall a batch or keep multiple mobile decoders alive.
  const poster=await videoCover(file);
  if(store!==activeStoreId)throw Error('门店已切换，请重新选择视频');
  return media.push(remoteVideo({video:true,original:-1,branch:store,guideLabel:name,file:ref,poster}))-1;
}
async function videoCover(file){
  const video=document.createElement('video'),canvas=document.createElement('canvas');
  const url=URL.createObjectURL(file);
  video.muted=true;video.playsInline=true;video.preload='auto';
  try{
    await new Promise(resolve=>{
      const timer=setTimeout(finish,2500);
      function finish(){clearTimeout(timer);video.onloadeddata=video.onerror=null;resolve()}
      video.onloadeddata=video.onerror=finish;video.src=url;
    });
    const ctx=canvas.getContext('2d');
    canvas.width=320;canvas.height=video.videoWidth?Math.min(640,Math.max(1,Math.round(320*video.videoHeight/video.videoWidth))):180;
    if(video.readyState>=2)ctx.drawImage(video,0,0,320,canvas.height);
    else{
      ctx.fillStyle='#e1ecfc';ctx.fillRect(0,0,320,canvas.height);
      ctx.fillStyle='#2263c1';ctx.font='bold 20px sans-serif';ctx.textAlign='center';
      ctx.fillText('▶  视频',160,canvas.height/2+7);
    }
    return canvas.toDataURL('image/jpeg',0.72);
  }finally{
    video.removeAttribute('src');video.load();URL.revokeObjectURL(url);
  }
}
async function fileReference(file,video){
  if(!file||file.cloudFile)return file;
  if(syncFiles.has(file))return syncFiles.get(file);
  if(!(file instanceof Blob)||file.size>128*1024*1024)throw Error('素材过大或不可读');
  const ref=await apiSync('upload',{data:await toDataURL(file),name:file.name,type:file.type,video});
  syncFiles.set(file,ref);
  return ref;
}
// Each page owns a distinct draft. A reload or second tab never consumes
// someone else's pending changes, even when both use the same IndexedDB.
const draftKey='draft-'+Date.now()+'-'+historyId();
let backupKeys=[];
const recoveryKey='sync-recovery:'+trialIdentity;
async function findBackups(){
  if(memoryOnly)return;
  const keys=await new Promise((resolve,reject)=>{
    const req=db.transaction('state').objectStore('state').getAllKeys();
    req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error);
  });
  backupKeys=keys.filter(k=>k!==draftKey&&typeof k==='string'&&
    (k==='accountQueue'||k.startsWith('conflict-')||k.startsWith('draft-'))).reverse();
}
function backupButton(){
  return backupKeys.length?'<button type="button" class="btn wide" data-local-copies>本机未同步副本 ('+backupKeys.length+')</button>':'';
}
function backupDate(key){
  const time=Number(key.split('-')[1]);
  return time?new Date(time).toLocaleString():'旧版未同步副本';
}
window.addEventListener('click',async event=>{
  const b=event.composedPath().find(el=>el.matches?.('[data-local-copies],[data-local-copy],[data-copy-file]'));
  if(!b)return;
  event.preventDefault();event.stopImmediatePropagation();
  try{
    if(b.hasAttribute('data-local-copies')){
      await findBackups();
      pop('本机未同步副本','<p>当前页面显示服务器数据。以下副本仅保存在此浏览器中，不会自动覆盖账号。</p>'+
        (backupKeys.map((key,i)=>'<button class="btn wide" data-local-copy="'+i+'">'+esc(backupDate(key))+'</button>').join('')||'<p>暂无副本</p>'));
      return;
    }
    const key=backupKeys[Number(b.dataset.localCopy)];
    const item=await read(db.transaction('state').objectStore('state'),key);
    if(!item)throw Error('副本已同步或不可用');
    const files=[...item.media,...item.tracks].map(row=>row.file);
    if(b.hasAttribute('data-copy-file')){
      const i=Number(b.dataset.copyFile);
      const file=i<0?new Blob([JSON.stringify(item.state)],{type:'application/json'}):await obtain(files[i]);
      const link=document.createElement('a');
      link.href=URL.createObjectURL(file);link.download=file.name||(i<0?'工作区记录.json':'素材');
      link.click();setTimeout(()=>URL.revokeObjectURL(link.href),60000);return;
    }
    const download=(n,label)=>'<button class="btn wide" data-local-copy="'+Number(b.dataset.localCopy)+'" style="white-space:normal;overflow-wrap:anywhere;height:auto" data-copy-file="'+n+'">'+esc(label)+'</button>';
    pop('本机副本 · 只读',item.state.branches.map(([,s])=>'<p>'+esc(s.shop)+' · '+s.worklist.length+' 个作品 · '+s.queues.length+' 条轮播</p>').join('')+
      download(-1,'下载工作区记录（不含原文件）')+
      files.map((f,i)=>f?download(i,'下载 '+(f.name||'素材 '+(i+1))):'').join('')+backupButton());
  }catch{toast('暂时无法读取副本，请稍后重试')}
},true);
async function cacheSync(item,expected){
  if(memoryOnly)return;
  return new Promise((resolve,reject)=>{
    const tx=db.transaction('state','readwrite'),store=tx.objectStore('state'),rq=store.get(draftKey);
    tx.oncomplete=resolve;tx.onabort=()=>reject(Error('本机缓存写入失败'));
    rq.onsuccess=()=>{
      if(rq.result&&rq.result.ticket!==expected){tx.abort();return}
      if(item)store.put(item,draftKey);else store.delete(draftKey);
    };
  });
}
function flagConflict(){
  syncConflict=true;
  syncLabel('其他设备已更新 · 本机修改待保留');
  if(document.getElementById('syncConflict'))return;
  const b=document.createElement('button');
  b.id='syncConflict';b.className='btn';
  b.style='position:fixed;bottom:84px;left:50%;transform:translateX(-50%);z-index:99999;background:white;white-space:nowrap';
  b.textContent='保留本机副本并获取最新数据';
  const recover=async automatic=>{
    if(!dirty||memoryOnly)return toast('本机存储不可用，请勿关闭页面');
    try{
      if(!await flush())throw Error();
      const saved=await read(db.transaction('state').objectStore('state'),draftKey);
      if(!saved||saved.ticket!==dirty.ticket||pending||saving)throw Error();
      // Only reload automatically when the editor is idle and the draft is durable.
      if(automatic&&!idleForRecovery())return;
      try{sessionStorage.setItem(recoveryKey,draftKey)}catch{if(automatic)return}
      readyForSync=false;location.reload();
    }catch{toast('无法确认副本已保存，请勿关闭页面')}
  };
  function idleForRecovery(){
    return readyForSync&&!memoryOnly&&!saving&&!pending&&!document.hidden&&
      syncViews.includes(page)&&!playing&&!modal.open&&!document.querySelector('dialog[open]')&&!workManager.active()&&
      !document.querySelector('input:focus,textarea:focus,[contenteditable]:focus')&&
      !portalHome.activeElement?.matches('input,textarea,[contenteditable]')&&Date.now()-lastInteraction>1800;
  }
  b.onclick=()=>recover(false);
  document.body.appendChild(b);
  setTimeout(()=>{if(syncConflict&&idleForRecovery())recover(true)},2000);
}
async function pushAccount(){
  if(upload)return upload;
  if(!dirty||syncConflict||!readyForSync)return;
  upload=(async()=>{
    while(dirty&&!syncConflict){
      const next=dirty;
      const packed={schema:'editor-v1',ownerId:trialIdentity,state:next.state,media:[],tracks:[]};
      for(const m of next.media)packed.media.push({...m,file:await fileReference(m.file,m.video)});
      for(const t of next.tracks)packed.tracks.push({...t,file:await fileReference(t.file,false)});
      const result=await apiSync('state',{version,data:packed});
      version=result.version;syncedWorkspace=fingerprint(next.state);
      if(dirty===next){
        dirty=null;
        await cacheSync(null,next.ticket);
      }else{
        dirty.version=version;
        await cacheSync(dirty,dirty.ticket);
      }
    }
    if(!dirty)syncLabel(syncScope+' · 已同步');
  })().catch(err=>{
    if(err.status===409)flagConflict();
    else{
      syncLabel(memoryOnly?'同步失败 · 请勿关闭':'本机有更改 · 同步失败');
      clearTimeout(retryTimer);retryTimer=setTimeout(pushAccount,15000);
    }
  }).finally(()=>{upload=null;if(dirty&&!syncConflict&&syncText.endsWith('同步中…'))setTimeout(pushAccount,200)});
  return upload;
}
async function accountCommit(data){
  if(!readyForSync)return;
  if(fingerprint(data)===(dirty?fingerprint(dirty.state):syncedWorkspace))return;
  const pictures=media.map(({branch,original,file,video,poster,guideLabel,remoteEdit})=>({
    branch,original,file,video,guideLabel,remoteEdit,poster:video?poster:undefined}));
  const songs=tracks.map(({file,duration,reel})=>({file,duration,reel}));
  const prev=dirty;
  const item={version,state:data,media:pictures,tracks:songs,ticket:historyId()};
  dirty=item;
  try{await cacheSync(item,prev?.ticket)}catch{flagConflict();return}
  if(!syncConflict){
    syncLabel(syncScope+' · 同步中…');
    clearTimeout(retryTimer);retryTimer=setTimeout(pushAccount,480);
  }
}
async function accountRead(){
  // Only a validated server snapshot can become the live account.
  const result=await apiSync('state');
  const cloud=result.data;
  if(!Number.isSafeInteger(result.version)||result.version<0||
     (cloud===null?result.version!==0:(!cloud||cloud.ownerId!==trialIdentity||cloud.schema!=='editor-v1'))){
    throw Error('账号数据不匹配');
  }
  version=result.version;
  await findBackups().catch(()=>{memoryOnly=true});
  if(!cloud)return [null,[],[]];
  const {state,media:pictures,tracks:songs}=cloud;
  state.page='home';
  try{
    const pref=JSON.parse(sessionStorage.getItem('layout-route:'+trialIdentity));
    sessionStorage.removeItem('layout-route:'+trialIdentity);
    if(pref&&new Map(state.branches).has(pref.store)){
      if(state.activeStoreId!==pref.store)state.homeChat=null;
      state.activeStoreId=pref.store;
      state.sector=new Map(state.branches).get(pref.store).industry;
      if(pref.page==='queue'||syncViews.includes(pref.page))state.page=pref.page;
    }
  }catch{}
  const load=async row=>{if(row.file?.cloudFile&&!row.video)row.file=await obtain(row.file)};
  const defer=state.page==='home'||state.page==='works';
  await Promise.all((defer?songs:[...pictures,...songs]).map(load));
  return [{data:state,revision:version},pictures,songs];
}
function syncedStart(){
  if(!trialIdentity)return;
  if(!db||status==='unavailable')throw Error('未能读取账号数据');
  readyForSync=true;
  syncedWorkspace=fingerprint(snapshot());
  if(media.some(m=>!m.video&&m.file?.cloudFile)){
    if(window.requestIdleCallback)window.requestIdleCallback(warmPictures,{timeout:500});
    else setTimeout(warmPictures,60);
  }
  syncLabel(syncScope+' · 已同步');
  setStatus('saved');
  try{
    const recovered=sessionStorage.getItem(recoveryKey);
    sessionStorage.removeItem(recoveryKey);
    if(recovered&&backupKeys.includes(recovered)){
      const note=document.createElement('button');
      note.className='btn';note.dataset.localCopies='';
      note.textContent='同步冲突，已保留本机修改 · 查看';
      note.style='position:fixed;bottom:84px;left:50%;transform:translateX(-50%);z-index:99999;background:white';
      document.body.appendChild(note);
      setTimeout(()=>note.remove(),20000);
    }
  }catch{}
}
// Never replace an open dialog, an active edit or unsaved local work.
const syncViews=['works','home','materials','store','store-products','generations','manual','mt'];
function refreshAccount(){
  if(page==='queue')return;
  if(!readyForSync||checking||document.hidden||dirty||upload||pending||saving||syncConflict)return;
  checking=true;
  apiSync('meta').then(result=>{
    if(!readyForSync||document.hidden||page==='queue'||dirty||pending||saving||upload||syncConflict)return;
    if(result.version<=version){
      if(result.version===version&&syncText==='暂时无法检查账号更新')syncLabel(syncScope+' · 已同步');
      return;
    }
    if(syncViews.includes(page)&&!modal.open&&!document.querySelector('dialog[open]')&&!playing&&!workManager.active()&&
       !portalHome.activeElement?.matches('input,textarea,[contenteditable]')&&
       !document.querySelector('input:focus,textarea:focus,[contenteditable]:focus')&&
       Date.now()-lastInteraction>1800){
      try{sessionStorage.setItem('layout-route:'+trialIdentity,JSON.stringify({store:activeStoreId,page}))}catch{}
      readyForSync=false;location.reload();
    }else syncLabel('其他设备已更新 · 刷新查看');
  }).catch(()=>{if(!dirty&&!syncConflict)syncLabel('暂时无法检查账号更新')}).finally(()=>checking=false);
}
if(trialIdentity){
  window.addEventListener('online',()=>{pushAccount();refreshAccount();if(readyForSync)warmPictures()});
  document.addEventListener('visibilitychange',()=>{if(!document.hidden){refreshAccount();watchQueue()}else flush().then(pushAccount)});
  document.addEventListener('input',()=>lastInteraction=Date.now(),true);
  setInterval(refreshAccount,4000);
  window.addEventListener('focus',refreshAccount);
  window.addEventListener('pageshow',refreshAccount);
  window.flushTrialWorkspace=async()=>{const ok=await flush();await pushAccount();return ok&&!dirty&&!syncConflict&&readyForSync};
  window.merchantCloud={
    importWork,
    meta:()=>apiSync('meta'),
    upload:async()=>{
      schedule();
      if(!readyForSync||!await flush())throw Error('本机保存失败，请检查存储空间');
      await pushAccount();
      if(syncConflict)throw Error('其他设备也有修改，请先处理版本冲突');
      if(dirty)throw Error('本机已保留，尚未同步，请检查网络或存储空间');
    },
    restore:async()=>{await flush();if(dirty)throw Error('本机尚有未同步的修改。');location.replace('/')},
    remove:async()=>{throw Error('账号正在跨设备共享，已禁用整库删除。')}
  };
}
