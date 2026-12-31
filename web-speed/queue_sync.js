// Installed inside localWorkspace by workspace_page.py, on both hosted layouts.
let queueTimer,queueRequest,queueStore;
const onQueue=()=>readyForSync&&page==='queue'&&!document.hidden;
function watchQueue(){
  if(!onQueue()){
    clearInterval(queueTimer);queueTimer=null;queueStore=null;
    return;
  }
  if(queueTimer&&queueStore===activeStoreId)return;
  clearInterval(queueTimer);
  queueStore=activeStoreId;
  setTimeout(()=>{if(onQueue())requestQueue()},0);
  queueTimer=setInterval(()=>{if(onQueue())requestQueue()},2000);
}

function layoutButton(){
  const phone=document.title.includes('手机版');
  return '<button type="button" class="btn wide" data-layout-switch="'+(phone?'desktop':'mobile')+'">'+I(phone?'tv':'swap')+(phone?'切换至 PC 端':'切换至手机端')+'</button>';
}
window.addEventListener('click',async e=>{
  const button=e.composedPath().find(x=>x.matches?.('[data-fetch-queue],[data-layout-switch]'));
  if(!button)return;
  e.preventDefault();e.stopImmediatePropagation();
  if(button.disabled)return;
  const mode=button.dataset.layoutSwitch;
  button.disabled=true;
  try{
    if(mode){
      schedule();
      if(!await window.flushTrialWorkspace()||pending||saving||dirty)return toast('有未同步的修改，保存成功后再切换');
      sessionStorage.setItem('layout-route:'+trialIdentity,JSON.stringify({store:activeStoreId,page}));
      localStorage.setItem('merchant-layout',mode);
      if(location.pathname==='/')location.reload();
      else location.replace('/'+location.search+location.hash);
      return;
    }
    button.textContent='获取中…';
    const message=await requestQueue(true);
    if(button.isConnected)toast(message);
  }catch{
    toast(mode?'无法保存，已保留当前页面':'获取失败，请重试');
  }finally{
    button.disabled=false;
    if(!mode)button.textContent='获取最新数据';
  }
},true);

async function requestQueue(manual=false){
  if(queueRequest){
    if(!manual)return;
    await queueRequest;
  }
  if(!onQueue())return '同步尚未就绪';
  queueRequest=pullQueue(manual).catch(err=>{
    const message=err.status===401?(window.TRIAL_USER?.shared?'共享账号已变更，请刷新页面':'登录已过期，请重新登录'):'获取失败，请重试';
    if(!dirty&&!syncConflict&&syncText!==message)syncLabel(message);
    return message;
  }).finally(()=>queueRequest=null);
  return queueRequest;
}
const sameFile=(m,row)=>row.file?.cloudFile&&
  (m?.file?.cloudFile||syncFiles.get(m?.file)?.cloudFile)===row.file.cloudFile;
async function pullQueue(manual){
  const store=activeStoreId;
  if(pending||saving)await flush();
  if(manual&&dirty)await pushAccount();
  const base=version;
  const blocked=()=>!onQueue()||store!==activeStoreId||base!==version||dirty||upload||
    syncConflict||pending||saving||modal.open||document.querySelector('dialog[open]')||status==='unavailable';
  const wait='本机有操作进行中，稍后再试';
  if(blocked())return wait;
  if(!manual){
    const meta=await apiSync('meta');
    if(blocked())return wait;
    if(meta.version===version){
      if(syncText!==syncScope+' · 已同步')syncLabel(syncScope+' · 已同步');
      return '已是最新数据';
    }
  }
  const latest=await apiSync('state');
  if(blocked())return wait;
  const cloud=latest.data;
  if(!cloud&&latest.version===version)return '已是最新数据';
  if(!cloud||cloud.ownerId!==trialIdentity||cloud.schema!=='editor-v1'||latest.version<version)throw Error();
  const {state,media:pictures,tracks:songs}=cloud;
  const branches=new Map(state.branches),branch=branches.get(store);
  if(!branch)return '当前门店已变更，请重新选择';
  if(latest.version===version&&JSON.stringify(branch.queues)===JSON.stringify(queues))return '已是最新数据';
  if(state.mediaCount!==pictures.length||state.trackCount!==songs.length)throw Error();
  const urls=[];
  let applied=false;
  try{
    const loadedPictures=await Promise.all(pictures.map(async(row,i)=>{
      const old=media[i];
      if(old&&old.branch===row.branch&&old.original===row.original&&
         (row.original>=0||sameFile(old,row)))return old;
      if(!row.video&&row.file?.cloudFile)row.file=await obtain(row.file);
      return loadPicture(row,urls,branches);
    }));
    const loadedTracks=await Promise.all(songs.map(async(row,i)=>{
      if(sameFile(tracks[i],row))return tracks[i];
      const file=await obtain(row.file),src=URL.createObjectURL(file);
      urls.push(src);
      return {...row,file,src};
    }));
    if(blocked()||fingerprint(snapshot())!==syncedWorkspace)return wait;
    const before=queues,previous=playable(),selected=current;
    const sameSource=d=>loadedPictures[d.m]===media[d.m]&&
      (d.cuts||[]).every(c=>loadedPictures[c.m]===media[c.m]);
    const changed=JSON.stringify(branch.queues)!==JSON.stringify(before)||!branch.queues.every(sameSource);
    const keep=selected&&branch.queues.find(d=>d.id===selected.id&&d.uid===selected.uid&&
      d.enabled&&!expired(d)&&sameSource(d)&&d.m===selected.m&&JSON.stringify(d.cuts)===JSON.stringify(selected.cuts));
    // Apply one consistent account version, keeping this tab's navigation and player.
    if(state.activeStoreId!==store)state.homeChat=null;
    Object.assign(state,{activeStoreId:store,sector:branch.industry,page,step,shot,mtTab});
    // homeChat belongs to the remote device's active store. Preserve its
    // draft via the per-store chat map when viewing a different store.
    homeVideoChat=null;
    shelf.clear();stores.clear();historyMap.clear();videoConsultations.clear();
    applyAccount({revision:latest.version},state,branches,store,pictures,songs,loadedPictures,loadedTracks);
    applied=true;
    version=latest.version;
    syncedWorkspace=fingerprint(snapshot());
    syncLabel(syncScope+' · 已同步');
    if(!changed)return '已是最新数据';
    patchQueue(previous,keep);
    return '播放列表已更新';
  }finally{
    if(!applied)urls.forEach(url=>URL.revokeObjectURL(url));
  }
}
function patchQueue(previous,keep){
  const grid=main.querySelector('.playgrid');
  if(!grid)return;
  const list=playable(),box=grid.querySelector('.queue'),preview=grid.querySelector('.preview');
  const entries=new Map([...box.querySelectorAll('[data-num]')].map(el=>[el.dataset.num,el]));
  const template=document.createElement('template');
  box.querySelector('.empty')?.remove();
  queues.forEach((item,i)=>{
    const old=entries.get(String(item.id));
    template.innerHTML=queueEntry(item,i);
    let row=template.content.firstElementChild;
    if(old){
      entries.delete(String(item.id));
      if(old.querySelector('[aria-current]'))row.querySelector('.queue-select').setAttribute('aria-current','true');
      if(old.innerHTML===row.innerHTML&&old.classList.contains('off')===row.classList.contains('off'))row=old;
      else old.replaceWith(row);
    }
    if(box.children[i]!==row)box.insertBefore(row,box.children[i]||null);
  });
  entries.forEach(el=>el.remove());
  if(!queues.length)box.innerHTML='<div class="empty">还没有视频，请添加视频。</div>';
  const summary=grid.querySelector('.summary');
  summary.children[0].textContent=list.length+' 条启用';
  summary.children[1].textContent='每轮 '+Number(list.reduce((sum,d)=>sum+d.sec,0).toFixed(3))+' 秒';
  preview.querySelector('[data-act="cast"]').disabled=!list.length;
  if(!list.length){
    if(fullKind!=='live')resetPlayer();
    preview.querySelector('.stage')?.remove();
    preview.querySelector('.queue-audio-tools')?.remove();
    if(!preview.querySelector('.empty'))preview.querySelector('.device').insertAdjacentHTML('beforebegin','<div class="empty">暂无可播内容</div>');
    preview.querySelector('#now').textContent='';
    return;
  }
  if(!preview.querySelector('.stage')){
    preview.querySelector('.empty')?.remove();
    preview.querySelector('.device').insertAdjacentHTML('beforebegin',player()+'<div class="queue-audio-tools">'+queueSoundButton()+'</div>');
  }
  if(fullKind==='live')return;
  if(keep){idx=list.indexOf(keep);current=keep}
  else{
    const candidates=previous.slice(idx+1).concat(previous.slice(0,idx));
    const next=candidates.find(d=>list.some(x=>x.id===d.id));
    idx=next?list.findIndex(x=>x.id===next.id):0;
    current=null;elapsed=0;t0=performance.now();
  }
  refreshPlayer(true);
}
