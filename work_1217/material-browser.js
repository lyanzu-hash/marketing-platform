// Personal image orders use the same server-managed account as LAN image creation.
// Keep only the pending receipt on disk. Recovery must never submit a new order.
const personalImage=(()=>{
  const meta=()=>document.querySelector('meta[name="live-director"]');
  const enabled=()=>meta()?.dataset.imageGeneration==='yes';
  const prefix='merchant-pending-image:';
  const jobs=new Map();
  const sizes={'1:1':'1024x1024','16:9':'2048x1152','9:16':'1152x2048','3:4':'1200x1600','4:3':'1600x1200'};
  const asset=job=>media.findIndex(m=>m.branch===job.branch&&m.file?.name?.startsWith('AI-'+job.request+'.'));
  function pending(branch){
    try{return localStorage.getItem(prefix+branch)}catch{return null}
  }
  function clear(job){
    if(pending(job.branch)===job.request)localStorage.removeItem(prefix+job.branch);
  }
  function get(branch){
    if(!jobs.has(branch))jobs.set(branch,{branch,request:pending(branch),prompt:'',ratio:'',index:-1});
    return jobs.get(branch);
  }
  async function load(job,submit=false){
    if(job.busy||!job.request)return;
    const {branch,request}=job;
    job.busy=true;job.error='';job.refresh?.();
    try{
      let index=asset(job);
      if(index<0){
        const body={store:String(branch),request_id:request};
        if(submit)Object.assign(body,{confirmed:true,prompt:job.prompt,size:sizes[job.ratio]});
        else body.download=true;
        const send=()=>fetch('/api/generate-image',{method:'POST',cache:'no-store',
          headers:{'Content-Type':'application/json','X-Chat-Token':meta().content},
          body:JSON.stringify(body),signal:AbortSignal.timeout(submit?330000:30000)});
        let res=await send();
        // A page reload may race the original POST. Poll the local receipt only.
        for(let i=0;body.download&&res.status===409&&i<60;i++){
          await new Promise(resolve=>setTimeout(resolve,5000));
          if(pending(branch)!==request)break;
          res=await send();
        }
        if(!res.ok){
          const result=await res.json().catch(()=>({}));
          if([400,404,410,413,422,429].includes(res.status)||result.rejected){
            clear(job);job.request=null;
          }
          throw Error(result.error||'暂时无法获取图片。');
        }
        const blob=await res.blob();
        const ext={'image/png':'png','image/jpeg':'jpg','image/webp':'webp'}[blob.type];
        if(!ext||!blob.size)throw Error('返回的图片格式不正确。');
        const name='AI-'+request+'.'+ext;
        const label='AI 生图'+(job.prompt?' · '+job.prompt.slice(0,36):'');
        index=await readShopAsset(new File([blob],name,{type:blob.type}),label,branch);
      }
      job.index=index;
      localWorkspace.schedule();
      if(await localWorkspace.flush())clear(job);
      else job.error='仅本次打开可用，请先下载图片，再刷新重试保存。';
      if(page==='materials'&&activeStoreId===branch)render(false);
      if(!job.refresh&&activeStoreId===branch)toast(job.error||'图片已存入本店素材库');
    }catch(e){
      job.error=e.name==='TimeoutError'||e.name==='TypeError'?'连接中断，请查询原任务。':e.message;
      if(!job.refresh&&activeStoreId===branch)toast('请打开「AI 生图」查看任务状态');
    }finally{
      job.busy=false;job.refresh?.();
    }
  }
  function resume(){
    if(!meta())return;
    for(const {id} of storeOptions()){
      if(pending(id))load(get(id));
    }
  }
  function use(selection){
    const ids=[].concat(selection);
    if(ids.some(id=>!media[id]||media[id].branch!==activeStoreId||media[id].original>=0))return toast('请切换回原门店');
    localWorkspace.remember(videoConsultations.get('proposal:'+activeStoreId));
    p0Workflow.open(storeCreativePreferences.channel||'mt','',ids);
  }
  function open(onUse=use,ratio='1:1'){
    if(!meta()||document.getElementById('personal-image'))return;
    const branch=activeStoreId,job=get(branch);
    if(!job.ratio)job.ratio=Object.hasOwn(sizes,ratio)?ratio:'1:1';
    const box=document.createElement('dialog');
    box.id='personal-image';box.setAttribute('aria-labelledby','pi-title');
    box.innerHTML=`<header><span>${I('spark')}</span><h2 id="pi-title">AI 生图</h2><button type="button" aria-label="关闭" data-close>${I('close')}</button></header>
      <div class="pi-body">
        <div data-fields>
          <label for="pi-words">画面描述</label>
          <textarea id="pi-words" rows="5" maxlength="1200" placeholder="描述商品、场景和光线。例如，一盒新鲜草莓摆在浅色木桌上，晨光从左侧照进来，果实上带着水珠。"></textarea>
          <fieldset><legend>图片比例</legend><div class="pi-sizes">${Object.keys(sizes).map(r=>`<label><input type="radio" name="pi-ratio" value="${r}"><span style="width:${r==='9:16'?13.5:r==='3:4'?18:24}px;aspect-ratio:${r.replace(':','/')}"></span>${r}</label>`).join('')}</div></fieldset>
          <p data-dim></p>
        </div>
        <div class="pi-preview" hidden><img alt="AI 生成的图片"></div>
        <p role="status" aria-live="polite"></p>
        <div class="pi-actions">
          <button class="btn" data-new>重新描述</button>
          <a class="btn" download>下载图片</a>
          <button class="primary" data-use>用于视频</button>
          <button class="primary" data-query>查询原任务</button>
          <button class="primary" data-submit>确认付费生成 1 张</button>
        </div>
      </div>`;
    const find=q=>box.querySelector(q),words=find('textarea'),submit=find('[data-submit]'),status=find('[role=status]');
    const refresh=()=>{
      const done=job.index>=0&&!job.busy,waiting=!done&&!!job.request,form=!waiting&&!done;
      find('[data-fields]').hidden=!form;
      find('.pi-preview').hidden=!done;
      find('[data-query]').hidden=!waiting||job.busy;
      find('[data-new]').hidden=form||job.busy;
      find('a').hidden=find('[data-use]').hidden=!done;
      submit.hidden=!form;
      submit.disabled=!enabled()||!words.value.trim();
      status.classList.toggle('pi-busy',!!job.busy);
      status.classList.toggle('pi-error',!!job.error);
      if(done){
        const m=media[job.index];
        find('img').src=find('a').href=m.src;
        find('a').download=m.file.name;
        status.textContent=job.error||'已保存到「'+shop+'」素材库。用于视频时会分析这张图，生成视频前另行确认。';
      }else if(job.busy)status.textContent='正在获取图片，关闭窗口不会取消任务。';
      else if(waiting)status.textContent=job.error+' 查询不会再次扣费。';
      else status.textContent=job.error||(!enabled()?'图片工作台账号尚未就绪，请检查配置。':'使用图片工作台额度，费用以平台结算为准。生成后自动保存到本店素材库。');
    };
    job.refresh=refresh;
    words.value=job.prompt;
    words.oninput=()=>{job.prompt=words.value;job.error='';refresh()};
    const dimensions=()=>{find('[data-dim]').textContent=sizes[job.ratio].replace('x',' × ')+' 像素'};
    for(const input of box.querySelectorAll('[name=pi-ratio]')){
      input.checked=input.value===job.ratio;
      input.onchange=()=>{job.ratio=input.value;dimensions()};
    }
    find('[data-close]').onclick=()=>box.close();
    box.onclose=()=>{if(job.refresh===refresh)delete job.refresh;box.remove()};
    find('[data-use]').onclick=()=>{
      if(branch!==activeStoreId)return box.close();
      box.close();onUse(job.index);
    };
    find('[data-new]').onclick=()=>{
      if(pending(branch)&&!confirm('上次图片尚未保存。放弃查询不会撤销已提交的任务，新生成的图片将单独计费。继续吗？'))return;
      clear(job);job.index=-1;job.request=null;job.error='';refresh();words.focus();
    };
    find('[data-query]').onclick=()=>load(job);
    submit.onclick=()=>{
      if(job.busy||!enabled()||branch!==activeStoreId||!words.value.trim()||job.request)return;
      job.prompt=words.value.trim();
      try{
        const prior=pending(branch);
        if(prior){job.request=prior;return load(job)}
        const id=crypto.randomUUID();
        localStorage.setItem(prefix+branch,id);
        job.request=id;
      }catch{status.textContent='无法保存任务编号，请允许浏览器本地存储后重试。';return}
      load(job,true);
    };
    dimensions();refresh();document.body.append(box);box.showModal();
  }
  return {open,use,resume,available:()=>!!meta(),isGenerated:m=>!!meta()&&!m.video&&m.guideLabel?.startsWith('AI 生图')&&m.file?.name?.startsWith('AI-')};
})();
const materialBrowser=(()=>{
  const byStore=new Map();
  const current=()=>{
    if(!byStore.has(activeStoreId))byStore.set(activeStoreId,{kind:'all',order:'new',query:'',choosing:false,picks:[]});
    return byStore.get(activeStoreId);
  };
  function rows(){
    const state=current();
    const clips=ownClips().filter(({m})=>(state.kind==='all'||m.video===(state.kind==='video'))&&
      (!state.query||[clipName(m),m.file?.name].join(' ').toLocaleLowerCase().includes(state.query.trim().toLocaleLowerCase())));
    if(state.order==='old')clips.reverse();
    if(state.order==='name')clips.sort((a,b)=>clipName(a.m).localeCompare(clipName(b.m),'zh'));
    if(!clips.length)return '<div class="material-empty"><strong>'+
      (state.query?'没有找到匹配的素材':'暂无此类素材')+'</strong><p>'+
      (state.query?'可以换个关键词，或清空搜索。':'上传照片或视频后，可以在制作短片时反复选用。')+'</p></div>';
    return clips.map(({m,i})=>{
      const selected=state.picks.includes(i),generated=personalImage.isGenerated(m);
      return '<div class="entry library-clip">'+
        '<button type="button" class="clip-preview" data-act="viewOriginal:'+i+'" aria-label="查看原片 '+esc(clipName(m))+'">'+
        '<img class="thumb" src="'+m.poster+'" alt="">'+(m.video?I('play'):'')+'</button>'+
        '<div class="grow"><small>'+(generated?'AI 生图 · ':'')+mediaLabel(m)+'</small></div>'+
        B('libraryPick:'+i,state.choosing?(selected?'已选 '+(state.picks.indexOf(i)+1):'选这份'):generated?'用于视频':'用来制作',selected?'check':'','btn tiny',
          state.choosing?'aria-pressed="'+selected+'"':'')+'</div>';
    }).join('');
  }
  function draw(){
    const state=current(),all=ownClips(),videos=all.filter(({m})=>m.video).length;
    const filters=[['all','全部'],['photo','照片'],['video','视频']];
    return '<div class="material-page"><h1>门店素材库</h1><p class="material-subtitle">'+esc(shop)+' · '+(all.length-videos)+' 张照片 / '+videos+' 段视频</p>'+
      '<section class="material-actions"><h2>本店创作素材</h2><p>留存商品照片、服务过程和门店场景，创作时直接选用。</p>'+
      B('originAlbum','上传照片或视频','plus','primary wide')+
      (personalImage.available()?B('libraryImage','AI 生图','spark','btn wide'):'')+
      (state.choosing?B('libraryCreate','用已选素材开始'+(state.picks.length?' · '+state.picks.length+' 份':''),'next','btn wide',state.picks.length?'':'disabled')+
      B('libraryChoose','取消选择','','link'):B('libraryChoose','选择素材制作','','btn wide',all.length?'':'disabled'))+'</section>'+
      '<div class="material-filters" role="group" aria-label="素材类型">'+filters.map(([value,label])=>
        B('libraryType:'+value,label,'','btn','aria-pressed="'+(state.kind===value)+'"')).join('')+'</div>'+
      '<div class="library-tools"><select id="libraryOrder" aria-label="素材排序">'+
      [['new','最新添加'],['old','最早添加'],['name','按名称']].map(([key,label])=>'<option value="'+key+'" '+(key===state.order?'selected':'')+'>'+label+'</option>').join('')+'</select>'+
      '<input id="librarySearch"  type="search" aria-label="搜索素材名称" placeholder="搜索素材名称" value="'+esc(state.query)+'"></div>'+
      '<section id="materialResults" aria-label="素材搜索结果">'+rows()+'</section></div>';
  }
  function create(ids){
    const method=ids.some(i=>media[i]?.video)?'shoot':'photo';
    current().choosing=false;
    current().picks=[];
    modal.close();
    if(ids.some(id=>personalImage.isGenerated(media[id]))&&!ids.some(id=>media[id].video))return personalImage.use(ids);
    startVideoChat('',method,ids);
  }
  document.addEventListener('change',event=>{
    if(event.target.id!=='libraryOrder')return;
    current().order=event.target.value;
    $('#materialResults').innerHTML=rows();
  });
  document.addEventListener('input',event=>{
    if(event.target.id!=='librarySearch')return;
    current().query=event.target.value;
    $('#materialResults').innerHTML=rows();
  });
  document.addEventListener('click',event=>{
    const button=event.target.closest('[data-act]');
    const [action,value]=(button?.dataset.act||'').split(':');
    if(page!=='materials'||!action.startsWith('library')||button.disabled)return;
    const state=current();
    if(action==='libraryImage')return personalImage.open();
    if(action==='libraryType'){state.kind=value;render();return}
    if(action==='libraryChoose'){state.choosing=!state.choosing;state.picks=[];render();return}
    if(action==='libraryCreate'){if(state.picks.length)create(state.picks);return}
    if(action==='libraryPick'){
      const id=Number(value);
      if(!state.choosing){create([id]);return}
      if(state.picks.includes(id))state.picks=state.picks.filter(i=>i!==id);
      else if(state.picks.length<3)state.picks.push(id);
      else {toast('一条短片最多选 3 份素材');return}
      render();
    }
  });
  return {draw};
})();
