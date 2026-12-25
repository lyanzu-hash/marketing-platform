const localWorkspace = (() => {
  const stateKey = 'current';
  const labels = {
    ready:'本地工作区 · 云端同步见我的账号',
    pending:'正在保存到此浏览器…',
    saved:'已保存本机 · 可同步云端',
    unavailable:'当前无法保存工作区，请导出视频和工程包。',
    conflict:'工作区已在另一个页面更新，请刷新后继续。'
  };
  let db, revision = 0, lastSignature = '', timer, saving = null, pending = false;
  let savedMedia = 0, savedTracks = 0, status = 'ready';
  const trialIdentity = document.querySelector('meta[name="merchant-workspace"]')?.content;
  if(!trialIdentity){labels.ready='作品和素材保存在此浏览器';labels.saved='已保存到此浏览器';}

  function trialLink(classes = '') {
    return trialIdentity ? B('trialHome','我的账号','shop',classes) : '';
  }

  async function verifyAccount() {
    if (!trialIdentity) return true;
    try {
      const response = await fetch('/api/trial/me', {
        headers:{'X-Trial-User':trialIdentity},
        cache:'no-store',
        signal:AbortSignal.timeout(3500)
      });
      if (response.status === 401 || response.status === 403) {
        location.replace('/');
        return false;
      }
    } catch {
      // An interrupted connection still allows editing files already loaded in this browser.
    }
    return true;
  }

  function markup() {
    return '<small data-workspace-status data-state="'+status+'" role="status">'+labels[status]+'</small>';
  }

  function setStatus(next) {
    if(trialIdentity&&next==='saved'&&historyMap.size)labels.saved=uploads.size?'本机已存 · 正在保存对话':Array.from(historyMap.values()).some(row=>row.sent===false)?'对话仅保存到本机':'对话已保存 · 工程在本机';
    status = next;
    const elements = document.querySelectorAll('[data-workspace-status]');
    const atHome = homeFind('[data-workspace-status]');
    for (const node of [...elements, atHome].filter(Boolean)) {
      node.dataset.state = next;
      node.textContent = labels[next];
    }
  }

  function connect() {
    const identity = trialIdentity || 'standalone';
    return new Promise((resolve, reject) => {
      const request = indexedDB.open('merchant-marketing-workspace:'+identity, 1);
      let expired = false;
      const timeout = setTimeout(() => {
        expired = true;
        reject(new Error('Workspace database timed out'));
      }, 6000);
      request.onupgradeneeded = () => {
        for (const name of ['state','media','tracks']) request.result.createObjectStore(name);
      };
      request.onsuccess = () => {
        clearTimeout(timeout);
        if (expired) request.result.close();
        else resolve(request.result);
      };
      request.onerror = () => {
        clearTimeout(timeout);
        reject(request.error);
      };
    });
  }

  function read(store, key) {
    return new Promise((resolve,reject) => {
      const request = key === undefined ? store.getAll() : store.get(key);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  }

  function loadPicture(record, urls, branches) {
    if (record.original >= 0) {
      const industry = branches.get(record.branch)?.industry ?? record.branch;
      const index = sampleIndex(industry, record.original);
      const src = sampleAssets[index];
      if (!src || !pics[index]) throw new Error('Workspace sample is missing');
      return {...record, src, poster:src, el:pics[index], video:false};
    }
    const src = URL.createObjectURL(record.file);
    urls.push(src);
    const el = record.video ? document.createElement('video') : new Image();
    if (record.video) {
      el.muted = true;
      el.loop = true;
      el.playsInline = true;
      el.preload = 'auto';
      el.onseeked = () => {
        if (!playing && !controller && current && media[current.m]?.el === el) refreshPlayer(true);
      };
    }
    return new Promise((resolve,reject) => {
      const event = record.video ? 'onloadeddata' : 'onload';
      const timeout = setTimeout(() => finish(false), 12000);
      function finish(ok) {
        clearTimeout(timeout);
        el[event] = el.onerror = null;
        if (ok) resolve({...record,src,el,poster:record.video ? record.poster : src});
        else reject(new Error('Workspace attachment could not be opened'));
      }
      el[event] = () => finish(true);
      el.onerror = () => finish(false);
      el.src = src;
    });
  }

  const historyMap=new Map(),uploads=new Map(),synced=new Map();
  const historyId=()=>Array.from(crypto.getRandomValues(new Uint32Array(4)),v=>v.toString(16)).join('');
  const titleFor=s=>String(s.messages.find(m=>m.role==='user')?.text||s.input||s.brief?.subject||'视频方案').slice(0,68);
  function remember(s){
    if(!s||!s.engine||s.bound||(!s.input&&!s.materials?.length&&s.messages.length<2&&!s.brief))return;
    s.archiveId ||= historyId();
    const item=s.archiveId,chat=structuredClone(saveConversation(s)),signature=JSON.stringify(chat);
    if(historyMap.get(item)?.signature===signature)return;
    const entry={item,chat,branch:activeStoreId,title:shop+' · '+titleFor(s),updated:Date.now(),sent:!trialIdentity,signature};
    historyMap.set(item,entry);
    if(trialIdentity)uploadEntry(entry);
  }
  function uploadEntry(entry){
    const {item,chat,title}=entry;
    if(uploads.has(item))return;
    const sending=(async()=>{
      const ids=chat.materials||[],key=JSON.stringify(ids);
      const body={item,title,chat};
      if(synced.get(item)!==key){
        body.refs=ids.map(id=>{
          const m=media[id];if(!m?.el||m.video)return null;
          const c=document.createElement('canvas'),k=Math.min(1,1440/Math.max(m.el.naturalWidth,m.el.naturalHeight));
          c.width=Math.max(1,m.el.naturalWidth*k);c.height=Math.max(1,m.el.naturalHeight*k);
          c.getContext('2d').drawImage(m.el,0,0,c.width,c.height);
          return c.toDataURL('image/jpeg',.9);
        });
      }
      await cloudRequest('save-chat',body);
      synced.set(item,key);entry.sent=true;
      if(db&&historyMap.get(item)===entry)schedule();
    })();
    uploads.set(item,sending);
    sending.catch(()=>{entry.sent=false;}).finally(()=>{
      uploads.delete(item);
      const latest=historyMap.get(item);
      if(latest&&latest!==entry)uploadEntry(latest);
      if(status==='saved')setStatus(status);
    });
  }
  async function openHistory(kind,use){
    const photos=kind==='photo',branch=activeStoreId;
    const dlg=document.createElement('dialog');
    dlg.style.cssText='border:0;border-radius:18px;padding:18px;color:#15365d;width:min(94vw,620px);box-sizing:border-box;max-height:82dvh';
    dlg.innerHTML='<button style="float:right;padding:5px 12px;border-radius:10px;color:#1757b9;background:#eef5ff;border:0">关闭</button><strong style="font-size:18px"></strong><p style="font-size:13px" role="status">正在读取…</p><div style="display:grid;gap:10px"></div>';
    dlg.querySelector('strong').textContent=photos?'精修记录':'历史对话';
    const list=dlg.querySelector('div'),note=dlg.querySelector('p'),urls=[];
    document.body.append(dlg);dlg.querySelector('button').onclick=()=>dlg.close();
    dlg.onclose=()=>{urls.forEach(u=>URL.revokeObjectURL(u));dlg.remove()};dlg.showModal();
    const rows=new Map();
    let offline=false;
    if(trialIdentity)try{
      const data=await cloudRequest('history',{kind});
      for(const row of data.rows)rows.set(row.item,row);
    }catch{offline=true}
    if(!dlg.open)return;
    if(!photos){
      for(const row of historyMap.values())if(row.branch===branch&&(!rows.has(row.item)||row.updated>=rows.get(row.item).updated||row.sent===false))rows.set(row.item,row);
    }else media.forEach((m,id)=>{
      if(m.branch===branch&&!m.video&&/精修/.test(m.guideLabel||'')&&(!trialIdentity||offline||!m.remoteEdit))
        rows.set('local'+id,{id,title:m.guideLabel,updated:0});
    });
    note.textContent=offline?'账号记录暂时无法读取，以下为本机记录。':!rows.size?'暂无记录':photos?'选择精修图添加到当前视频，无需再次生成。':'选择一条继续制作。跨设备恢复照片会使用压缩副本，视频素材需重新添加。';
    const observer=new IntersectionObserver(entries=>entries.forEach(async e=>{
      if(!e.isIntersecting)return;
      const img=e.target;observer.unobserve(img);
      try{
        const res=await fetch('/api/trial/history',{method:'POST',headers:{'X-Trial-User':trialIdentity,'Content-Type':'application/json'},body:JSON.stringify({kind,item:img.dataset.item})});
        if(!res.ok)throw Error();
        const blob=await res.blob();if(!dlg.open)return;
        img.src=URL.createObjectURL(blob);urls.push(img.src);img.savedBlob=blob;
      }catch{img.alt='读取失败'}
    }),{root:dlg});
    dlg.addEventListener('close',()=>observer.disconnect());
    for(const row of [...rows.values()].sort((a,b)=>b.updated-a.updated)){
      const btn=document.createElement('button');
      btn.type='button';btn.style.cssText='display:flex;align-items:center;gap:12px;background:#f2f7ff;color:#143861;text-align:left;border:1px solid #deebff;border-radius:12px;padding:12px;font:14px/1.5 system-ui;overflow-wrap:anywhere;cursor:pointer';
      let img;
      if(photos){
        img=new Image();img.alt='精修图';img.style.cssText='width:84px;height:84px;object-fit:contain;border-radius:8px';btn.append(img);
        if(row.id!=null)img.src=media[row.id].src;else{img.dataset.item=row.item;observer.observe(img)}
      }
      const text=document.createElement('span');text.textContent=row.title;
      const date=document.createElement('small');date.style.cssText='display:block;color:#426aa3;margin-top:4px';date.textContent=(row.updated?new Date(row.updated).toLocaleString():'本机')+' · '+(photos?'用于视频':'继续对话');
      text.append(date);btn.append(text);list.append(btn);
      btn.onclick=async()=>{
        if(activeStoreId!==branch)return;
        list.inert=true;
        try{
          if(photos){
            if(row.id==null&&!img.savedBlob)throw Error('请等待图片加载后再点击。');
            const id=row.id??await readShopAsset(new File([img.savedBlob],'精修记录.jpg',{type:img.savedBlob.type}),'精修记录');
            if(row.id==null)media[id].remoteEdit=true;
            if(dlg.open&&branch===activeStoreId)use(id);
          }else{
            let chat=row.chat;
            if(!chat){
              const data=await cloudRequest('history',{kind,item:row.item});
              chat=data.chat;chat.materials=[];
              for(const ref of data.refs){
                if(typeof ref!=='string'||!ref.startsWith('data:image/jpeg;base64,'))continue;
                const file=unpack({$merchantBlob:true,data:ref,type:'image/jpeg',name:'参考图.jpg'});
                chat.materials.push(await readShopAsset(file,'历史对话参考图'));
              }
              chat.archiveId=row.item;
            }
            if(!dlg.open||branch!==activeStoreId)return;
            const key='proposal:'+branch;
            restoreConversations({chats:[[key,structuredClone(chat)]]},new Map());
            conversationFlow.resume();
          }
          dlg.close();schedule();flush();
        }catch(e){note.textContent=e.message||'读取失败，请重试。'}
        finally{list.inert=false}
      };
    }
  }
  function saveConversation(session) {
    if (!session) return null;
    const {engine,source,...rest} = session;
    return {...rest,sourceId:source?.id,conversation:engine.saveState()};
  }

  function restoreConversations(state, branches) {
    const byId = new Map();
    for (const branch of branches.values()) {
      for (const item of branch.items) byId.set(item.id,item);
    }
    function revive({sourceId,conversation,...rest}) {
      const engine = createVideoConsultation(conversation.context, conversation);
      // A restored page cannot receive the old fetch. Only the user may resend it.
      const directorState=rest.guide?.director;
      if(directorState?.busy){
        directorState.busy=false;
        const last=rest.messages?.at(-1);
        if(last?.role==='user'){
          last.failed=true;
          directorState.retry=last.text;
          rest.messages.push({role:'assistant',failed:true,text:'上次对话中断了，可以重试或继续修改需求。'});
        }
      }
      return {...rest,source:byId.get(sourceId),engine};
    }
    for (const [key,session] of state.chats || []) videoConsultations.set(key,revive(session));
    if (state.homeChat) homeVideoChat = revive(state.homeChat);
  }

  async function restore() {
    const urls = [];
    try {
      db = await connect();
      db.onversionchange = () => {
        db.close();
        db = null;
        setStatus('unavailable');
      };
      const tx = db.transaction(['state','media','tracks'],'readonly');
      const [saved,pictures,songs] = await Promise.all([
        read(tx.objectStore('state'),stateKey), read(tx.objectStore('media')), read(tx.objectStore('tracks'))
      ]);
      if (!saved) return false;
      const state = saved.data;
      const branches = new Map(state.branches);
      const selectedStore = state.activeStoreId ?? state.sector;
      if (state.mediaCount !== pictures.length || state.trackCount !== songs.length ||
          !branches.has(selectedStore)) {
        throw new Error('Workspace is incomplete');
      }
      const loadedPictures = await Promise.all(pictures.map(record => loadPicture(record, urls, branches)));
      const loadedTracks = songs.map(record => {
        const src = URL.createObjectURL(record.file);
        urls.push(src);
        return {...record,src};
      });
      media = loadedPictures;
      tracks = loadedTracks;
      state.branches.forEach(([key,value]) => shelf.set(key,value));
      state.stores.forEach(([key,value]) => stores.set(key,value));
      openStoreState(selectedStore, branches.get(selectedStore));
      if (typeof templateFollow !== 'undefined') templateFollow.restore(state.followDrafts);
      if (typeof videoRemix !== 'undefined') videoRemix.restore(state.savedRhythms);
      for(const row of state.archives||[]){
        row.signature=JSON.stringify(row.chat);
        historyMap.set(row.item,row);
        if(trialIdentity&&row.sent===false)uploadEntry(row);
      }
      restoreConversations(state, branches);
      ({page,step,shot,mtTab,nextId,workId} = state);
      savedMedia = pictures.length;
      savedTracks = songs.length;
      revision = saved.revision;
      lastSignature = JSON.stringify(state);
      setStatus('saved');
      return true;
    } catch {
      urls.forEach(url => URL.revokeObjectURL(url));
      db?.close();
      db = null;
      setStatus('unavailable');
      return false;
    }
  }

  function snapshot() {
    remember(homeVideoChat||videoConsultations.get('proposal:'+activeStoreId));
    const branches = new Map(shelf);
    branches.set(activeStoreId,currentStoreState());
    const chats = [];
    for (const [key,session] of videoConsultations) {
      if (session.engine.hasCustomPrompt?.() || session.quick || session.messages.length > 1 || session.input || session.brief || session.materials.length) {
        chats.push([key,saveConversation(session)]);
      }
    }
    return structuredClone({
      activeStoreId,sector,page,step,shot,mtTab,nextId,workId,branches:[...branches],stores:[...stores],
      archives:[...historyMap.values()].map(({signature,...row})=>row),chats,homeChat:saveConversation(homeVideoChat),
      followDrafts:typeof templateFollow === 'undefined' ? [] : templateFollow.snapshot(),
      savedRhythms:typeof videoRemix === 'undefined' ? [] : videoRemix.snapshot(),
      mediaCount:media.length,trackCount:tracks.length
    });
  }

  function commit(data) {
    return new Promise((resolve,reject) => {
      const tx = db.transaction(['state','media','tracks'],'readwrite');
      const states = tx.objectStore('state');
      const request = states.get(stateKey);
      let conflict = false;
      tx.oncomplete = () => resolve();
      tx.onabort = () => reject(conflict ? 'conflict' : tx.error);
      request.onsuccess = () => {
        if ((request.result?.revision || 0) !== revision) {
          conflict = true;
          tx.abort();
          return;
        }
        const mediaStore = tx.objectStore('media');
        const trackStore = tx.objectStore('tracks');
        try {
          for (let i=savedMedia; i<data.mediaCount; i++) {
            const {branch,original,file,video,poster,guideLabel,remoteEdit} = media[i];
            if (original < 0 && !(file instanceof Blob)) throw new Error('Missing workspace attachment');
            mediaStore.put({branch,original,file,video,guideLabel,remoteEdit,poster:video ? poster : undefined},i);
          }
          for (let i=savedTracks; i<data.trackCount; i++) {
            const {file,duration,reel} = tracks[i];
            if (!(file instanceof Blob)) throw new Error('Missing workspace audio');
            trackStore.put({file,duration,reel},i);
          }
          states.put({data,revision:revision+1},stateKey);
        } catch {
          tx.abort();
        }
      };
    });
  }

  async function saveChanges() {
    pending = false;
    try {
      const data = snapshot();
      const signature = JSON.stringify(data);
      if (signature !== lastSignature) {
        await commit(data);
        revision++;
        savedMedia = data.mediaCount;
        savedTracks = data.trackCount;
        lastSignature = signature;
      }
      setStatus(pending ? 'pending' : 'saved');
    } catch (error) {
      if (error === 'conflict') {
        db.close();
        db = null;
        setStatus('conflict');
      } else {
        setStatus('unavailable');
      }
    }
  }

  async function flush() {
    clearTimeout(timer);
    while (db && (saving || pending)) {
      if (!saving) saving = saveChanges().finally(() => { saving = null; });
      await saving;
    }
    return status === 'saved' || status === 'ready';
  }

  function schedule() {
    if (!db || sector < 0) return;
    pending = true;
    setStatus('pending');
    clearTimeout(timer);
    timer = setTimeout(flush, 250);
  }

  for (const event of ['input','change','click','submit']) {
    document.addEventListener(event,e => {
      if (!e.target.closest?.('[data-workspace-status]')) schedule();
    },true);
  }
  document.addEventListener('click', event => {
    if (!trialIdentity || !event.composedPath().some(node => node.dataset?.act === 'trialHome')) return;
    modal.close();
    if(page==='account')return;
    const previous=page,wasChat=conversationFlow.active(),store=activeStoreId,top=homeFind('#view').scrollTop;
    window.returnFromAccount=()=>{
      if(store!==activeStoreId)return go('home');
      if(wasChat)conversationFlow.resume();else go(previous);
      homeFind('#view').scrollTop=top;
    };
    go('account');
  });
  window.addEventListener('online',()=>{if(trialIdentity)for(const row of historyMap.values())if(!row.sent)uploadEntry(row)});
  // Merchant explicitly chooses when to upload or replace a local workspace.
  // Cloud state has a separate independent version, never a blind overwrite.
  let cloudBusy=false;
  const cloudLimit=80*1024*1024;
  async function cloudRequest(action,body) {
    const h={'X-Trial-User':trialIdentity};
    const options={headers:h,cache:'no-store',signal:AbortSignal.timeout(120000)};
    if(body!==undefined){h['Content-Type']='application/json';options.method='POST';options.body=JSON.stringify(body);
      if(new Blob([options.body]).size>cloudLimit)throw Error('备份超过80 MiB，请导出工程或减少素材。');}
    if(action==='save-chat'&&new Blob([options.body]).size<55000)options.keepalive=true;
    const response=await fetch('/api/trial/'+action,options);
    const data=await response.json().catch(()=>null);
    if(!response.ok||!data)throw Error(data?.error||'云端同步失败，请检查网络。');
    return data;
  }
  function toDataURL(blob){return new Promise((resolve,reject)=>{
    const reader=new FileReader();reader.onload=()=>resolve(reader.result);reader.onerror=()=>reject(Error('素材读取失败'));reader.readAsDataURL(blob);
  })}
  async function pack(value,budget,depth=0) {
    if(depth>80)throw Error('工程结构复杂，请导出单条工程。');
    if(value instanceof Blob){
      budget.bytes+=Math.ceil(value.size*4/3);
      if(budget.bytes>cloudLimit-1048576)throw Error('备份超过80 MiB，请精简素材或导出单条工程。');
      return {$merchantBlob:true,data:await toDataURL(value),type:value.type,name:value instanceof File?value.name:null};
    }
    if(Array.isArray(value)){const result=[];for(const item of value)result.push(await pack(item,budget,depth+1));return result;}
    if(value&&typeof value==='object'){const pairs=[];for(const [key,item] of Object.entries(value))pairs.push([key,await pack(item,budget,depth+1)]);return Object.fromEntries(pairs);}
    return value;
  }
  function unpack(value,depth=0){
    if(depth>80)throw Error('备份结构不正确');
    if(value&&typeof value==='object'&&value.$merchantBlob===true){
      if(typeof value.data!=='string'||!/^data:[^,]*;base64,/.test(value.data))throw Error('备份素材格式错误');
      const raw=atob(value.data.slice(value.data.indexOf(',')+1)),bytes=new Uint8Array(raw.length);
      for(let i=0;i<raw.length;i++)bytes[i]=raw.charCodeAt(i);
      return typeof value.name==='string'?new File([bytes],value.name,{type:value.type||'application/octet-stream'}):new Blob([bytes],{type:value.type||'application/octet-stream'});
    }
    if(Array.isArray(value))return value.map(x=>unpack(x,depth+1));
    if(value&&typeof value==='object')return Object.fromEntries(Object.entries(value).map(([k,v])=>[k,unpack(v,depth+1)]));
    return value;
  }
  async function readLocal(){
    if(!db)throw Error('本地工作区不可用，请先导出工程文件。');
    schedule();if(!await flush()||!db)throw Error('本地数据尚未保存，请刷新后重试。');
    const tx=db.transaction(['state','media','tracks'],'readonly'),s=tx.objectStore('state');
    const [saved,known,pictures,songs]=await Promise.all([read(s,stateKey),read(s,'cloudVersion'),read(tx.objectStore('media')),read(tx.objectStore('tracks'))]);
    return {saved,known:known||0,pictures,songs};
  }
  function rememberCloud(version,localRevision){
    return new Promise((resolve,reject)=>{
      const tx=db.transaction('state','readwrite'),store=tx.objectStore('state'),q=store.get(stateKey);
      tx.oncomplete=resolve;tx.onabort=()=>reject(Error('本机在同步期间已变化，请检查云端版本。'));
      q.onsuccess=()=>{if((q.result?.revision||0)!==localRevision){tx.abort();return}store.put(version,'cloudVersion')};
    });
  }
  async function uploadCloud(){
    if(cloudBusy)throw Error('同步正在进行，请稍候。');
    cloudBusy=true;
    try{
      const local=await readLocal(),remote=await cloudRequest('editor-meta');
      if(!local.saved)throw Error('还没有可同步的本机工程。');
      if(remote.version!==local.known&&remote.size>0)throw Error('云端已有更新版本。请先备份本机工程，再恢复云端版本。');
      const packed=await pack({schema:'editor-v1',ownerId:trialIdentity,state:local.saved.data,media:local.pictures,tracks:local.songs},{bytes:0});
      const result=await cloudRequest('editor-workspace',{version:remote.version,data:packed});
      await rememberCloud(result.version,local.saved.revision);
      return result;
    }finally{cloudBusy=false}
  }
  async function downloadCloud(){
    if(cloudBusy)throw Error('同步正在进行，请稍候。');
    cloudBusy=true;
    try{
      const local=await readLocal(),result=await cloudRequest('editor-workspace'),raw=result.data;
      if(!raw)throw Error('云端没有可恢复的工作区。');
      if(raw.ownerId!==trialIdentity||raw.schema!=='editor-v1')throw Error('备份账号或版本不一致。');
      const packed=unpack(raw),state=packed.state;
      if(!state||!Array.isArray(state.branches)||!Array.isArray(state.stores)||!Array.isArray(packed.media)||!Array.isArray(packed.tracks)||
         state.mediaCount!==packed.media.length||state.trackCount!==packed.tracks.length||
         !new Map(state.branches).has(state.activeStoreId??state.sector)||
         packed.media.some(m=>m.original<0&&!(m.file instanceof Blob))||packed.tracks.some(t=>!(t.file instanceof Blob)))throw Error('备份资料不完整，未覆盖本机。');
      const urls=[],branches=new Map(state.branches);
      try{await Promise.all(packed.media.map(record=>loadPicture(record,urls,branches)))}finally{urls.forEach(url=>URL.revokeObjectURL(url))}
      const localRevision=local.saved?.revision||0;
      clearTimeout(timer);
      await new Promise((resolve,reject)=>{
        const tx=db.transaction(['state','media','tracks'],'readwrite'),ss=tx.objectStore('state'),q=ss.get(stateKey);
        tx.oncomplete=resolve;tx.onabort=()=>reject(Error('本机已更新或磁盘空间不足，未覆盖本机。'));
        q.onsuccess=()=>{
          if((q.result?.revision||0)!==localRevision){tx.abort();return;}
          const ms=tx.objectStore('media'),ts=tx.objectStore('tracks');
          ms.clear();ts.clear();packed.media.forEach((m,i)=>ms.put(m,i));packed.tracks.forEach((m,i)=>ts.put(m,i));
          ss.put({data:state,revision:localRevision+1},stateKey);ss.put(result.version,'cloudVersion');
        };
      });
      pending=false;db.close();db=null;location.replace('/');
    }finally{cloudBusy=false}
  }
  async function deleteCloud(){
    const meta=await cloudRequest('editor-meta');
    if(!meta.size)throw Error('没有云端备份。');
    // Do not delete a newer version from a stale account panel.
    return cloudRequest('editor-delete',{version:meta.version});
  }
  if(trialIdentity)window.merchantCloud={meta:()=>cloudRequest('editor-meta'),upload:uploadCloud,restore:downloadCloud,remove:deleteCloud};

  if (trialIdentity) window.flushTrialWorkspace = flush;
  window.addEventListener('pagehide', flush);
  window.addEventListener('pageshow', event => {
    if (event.persisted) verifyAccount();
  });
  document.addEventListener('visibilitychange',() => {
    if (document.hidden) flush();
    else verifyAccount();
  });
  return {openHistory,remember,restore,schedule,flush,markup,trialLink,verifyAccount};
})();
