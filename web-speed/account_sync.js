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
async function obtain(ref){
  if(!ref?.cloudFile)return ref;
  const res=await fetch(sourceUrl(ref),{cache:'no-store'});
  if(!res.ok)throw Error('无法下载素材');
  const blob=await res.blob();
  if(blob.size!==ref.size)throw Error('素材不完整');
  const file=new File([blob],ref.name||'素材',{type:ref.type});
  syncFiles.set(file,ref);
  return file;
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
async function localFile(i){
  const m=media[i];
  if(!m?.file?.cloudFile)return;
  if(!loadingMedia.has(m))loadingMedia.set(m,(async()=>{
    const file=await obtain(m.file);
    const loaded=await loadPicture({...m,file},[],new Map());
    Object.assign(m,loaded);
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
async function fileReference(file,video){
  if(!file||file.cloudFile)return file;
  if(syncFiles.has(file))return syncFiles.get(file);
  if(!(file instanceof Blob)||file.size>128*1024*1024)throw Error('素材过大或不可读');
  const ref=await apiSync('upload',{data:await toDataURL(file),name:file.name,type:file.type,video});
  syncFiles.set(file,ref);
  return ref;
}
async function cacheSync(item,expected){
  if(memoryOnly)return;
  return new Promise((resolve,reject)=>{
    const tx=db.transaction('state','readwrite'),store=tx.objectStore('state'),rq=store.get('accountQueue');
    tx.oncomplete=resolve;tx.onabort=()=>reject(Error('本机缓存写入失败'));
    rq.onsuccess=()=>{
      if(rq.result&&rq.result.ticket!==expected){tx.abort();return}
      if(item)store.put(item,'accountQueue');else store.delete('accountQueue');
    };
  });
}
function flagConflict(){
  syncConflict=true;
  syncLabel('有其他设备更新 · 本机更改已保留');
  if(!document.getElementById('syncConflict')){
    const b=document.createElement('button');
    b.id='syncConflict';b.className='btn';
    b.style='position:fixed;bottom:84px;left:50%;transform:translateX(-50%);z-index:99999;background:white;white-space:nowrap';
    b.textContent='账号有更新 · 选择保留版本';
    b.onclick=async()=>{
      if(!dirty||!confirm('其他设备也有更改，自动同步已暂停。点击确定将本机副本保留在此设备并载入账号最新版本，取消则继续保留当前页面。'))return;
      if(!memoryOnly){
        const tx=db.transaction('state','readwrite'),store=tx.objectStore('state');
        store.put(dirty,'conflict-'+Date.now());
        store.delete('accountQueue');
        await new Promise((ok,fail)=>{tx.oncomplete=ok;tx.onabort=fail});
      }
      readyForSync=false;dirty=null;location.reload();
    };
    document.body.appendChild(b);
  }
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
  let queued;
  if(!memoryOnly)queued=await read(db.transaction('state').objectStore('state'),'accountQueue');
  let cloud;
  if(queued){version=queued.version;dirty=queued;cloud=queued}
  else {
    const result=await apiSync('state');
    version=result.version;cloud=result.data;
    if(cloud&&(cloud.ownerId!==trialIdentity||cloud.schema!=='editor-v1'))throw Error('账号数据不匹配');
  }
  if(!cloud)return [null,[],[]];
  const {state,media:pictures,tracks:songs}=cloud;
  state.page='home';
  try{
    const pref=JSON.parse(sessionStorage.getItem('layout-route:'+trialIdentity));
    sessionStorage.removeItem('layout-route:'+trialIdentity);
    if(pref&&new Map(state.branches).has(pref.store)){
      state.activeStoreId=pref.store;
      state.sector=new Map(state.branches).get(pref.store).industry;
      if(['home','queue','works','materials','store','manual','mt','generations'].includes(pref.page))state.page=pref.page;
    }
  }catch{}
  const load=async row=>{if(row.file?.cloudFile&&!row.video)row.file=await obtain(row.file)};
  await Promise.all([...pictures,...songs].map(load));
  return [{data:state,revision:version},pictures,songs];
}
function syncedStart(){
  if(!trialIdentity)return;
  if(!db||status==='unavailable')throw Error('未能读取账号数据');
  readyForSync=true;
  if(!dirty)syncedWorkspace=fingerprint(snapshot());
  try{
    const key='sync-route:'+trialIdentity,route=sessionStorage.getItem(key);
    sessionStorage.removeItem(key);
    if(['works','materials'].includes(route))page=route;
  }catch{}
  syncLabel(syncScope+(dirty?' · 同步中…':' · 已同步'));
  setStatus('saved');
  if(dirty)pushAccount();
}
function refreshAccount(){
  if(page==='queue')return;
  if(!readyForSync||checking||document.hidden||dirty||upload||pending||saving||syncConflict)return;
  checking=true;
  apiSync('meta').then(result=>{
    if(page==='queue'||result.version===version||dirty||pending||saving||upload)return;
    if(['works','home','materials'].includes(page)&&!modal.open&&!playing&&!document.querySelector('input:focus,textarea:focus,[contenteditable]:focus')&&Date.now()-lastInteraction>1800){
      try{sessionStorage.setItem('sync-route:'+trialIdentity,page)}catch{}
      readyForSync=false;location.reload();
    }else syncLabel('其他设备已更新 · 刷新查看');
  }).catch(()=>syncLabel('暂时无法检查账号更新')).finally(()=>checking=false);
}
if(trialIdentity){
  window.addEventListener('online',()=>{pushAccount();refreshAccount()});
  document.addEventListener('visibilitychange',()=>{if(!document.hidden){refreshAccount();watchQueue()}else flush().then(pushAccount)});
  document.addEventListener('input',()=>lastInteraction=Date.now(),true);
  setInterval(refreshAccount,12000);
  window.flushTrialWorkspace=async()=>{const ok=await flush();await pushAccount();return ok&&!dirty&&!syncConflict&&readyForSync};
  window.merchantCloud={
    meta:()=>apiSync('meta'),
    upload:async()=>{schedule();await flush();await pushAccount();if(dirty)throw Error('账号尚未同步，请先处理冲突或网络问题。')},
    restore:async()=>{await flush();if(dirty)throw Error('本机尚有未同步的修改。');location.replace('/')},
    remove:async()=>{throw Error('账号正在跨设备共享，已禁用整库删除。')}
  };
}
