let workTrash=[];
const workManager=(()=>{
  const week=7*86400000;
  const selected=new Set();
  let list=null, busy=false, rows=[], recycling=false;
  const active=()=>page==='works' && list===worklist;
  function exit(){list=null;selected.clear();rows=[];recycling=false}
  function checkPage(){
    if(!active())exit();
    for(const t of workTrash)if(Date.now()-t.time>=week)delete t.work;
    workTrash=workTrash.filter(t=>t.work||t.jobId);
  }
  const button=(cmd,label,style='')=>'<button type="button" data-wm="'+cmd+'" style="border:0;background:transparent;padding:6px 4px;min-height:36px;font-size:14px;color:#1964cc;white-space:nowrap;'+style+'">'+label+'</button>';
  const actions=create=>'<div class="row" style="gap:10px">'+button('manage','管理','color:#687a92;font-size:13px')+create+'</div>';
  const deleted=()=>workTrash.filter(t=>t.work&&Date.now()-t.time<week);
  const available=()=>generatedWorks.filmRows?generatedWorks.filmRows():worklist.map((v,i)=>({v,i}));
  const fileInput='<input hidden style="display:none" type="file" multiple accept="video/*" data-wm-files>';
  const queueUpload=()=>'<button type="button" class="btn wide" data-wm="upload"><svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 16V3m-5 5 5-5 5 5M4 15v5h16v-5"/></svg>上传本地视频</button>'+fileInput;
  function draw(){
    const tools=recycling?button('back','返回管理'):button('upload',busy?'上传中…':'＋ 上传作品')+button('done','完成','font-weight:600');
    const head=title(recycling?'最近删除':'我的作品','<div class="row" style="gap:10px">'+tools+'</div>');
    if(recycling)return head+'<p class="muted">删除后 7 天内可恢复作品，恢复时不会自动加入播单。</p>'+
      deleted().map((t,i)=>bar('<span style="overflow-wrap:anywhere">'+nameOf(t.work.d)+'</span>',button('restore:'+i,'恢复'))).join('');
    rows=available();
    const count=deleted().length;
    const bin=count?button('bin','最近删除 ('+count+')','color:#687a92;font-size:13px'):'';
    const controls='<div class="bar" style="position:sticky;top:0;z-index:3;background:#fff;border-radius:12px;margin:8px 0 14px;padding:6px 12px;flex-wrap:wrap">'+
      '<label style="display:flex;align-items:center;gap:7px;cursor:pointer"><input type="checkbox" data-wm-all style="width:18px;height:18px;accent-color:#176bea">全选</label>'+
      '<span class="muted" data-wm-count aria-live="polite">已选 0 个</span><span data-wm-delete></span></div>';
    const cards=rows.map(({v},i)=>{
      const src=v.remote?.poster||media[v.d.cuts?.[v.d.cover||0]?.m??v.d.m]?.poster;
      return '<label class="card" style="position:relative;cursor:pointer;display:block;min-width:0">'+
        '<img class="thumb" alt="" src="'+esc(src)+'"><input type="checkbox" data-wm-item="'+i+'" aria-label="选择'+nameOf(v.d)+'" style="position:absolute;top:14px;left:14px;width:22px;height:22px;accent-color:#176bea;box-shadow:0 0 0 2px white;border-radius:4px">'+
        '<h3 style="overflow-wrap:anywhere">'+nameOf(v.d)+'</h3><span class="muted">'+Number(v.d.sec.toFixed(1))+' 秒</span></label>';
    }).join('');
    queueMicrotask(update);
    return head+(rows.length?controls+'<div class="library">'+cards+'</div>':'<div class="empty">暂无作品，可上传本地视频。</div>')+bin+
      fileInput;
  }
  function update(){
    const all=main.querySelector('[data-wm-all]');
    if(!all)return;
    let n=0;
    main.querySelectorAll('[data-wm-item]').forEach((el,i)=>{
      el.checked=selected.has(rows[i].v);
      el.closest('label').style.outline=el.checked?'2px solid #176bea':'';
      if(el.checked)n++;
    });
    all.checked=n===rows.length;
    all.indeterminate=n>0&&!all.checked;
    main.querySelector('[data-wm-count]').textContent='已选 '+n+' 个';
    main.querySelector('[data-wm-delete]').innerHTML=n?button('remove','删除','color:#c83232;font-weight:600'):'';
  }
  async function persist(message){
    localWorkspace.schedule();
    try{await window.merchantCloud.upload();toast(message)}
    catch{toast('本机已更改，尚未同步。请检查网络或存储空间。')}
  }
  async function upload(files){
    const toQueue=page==='queue';
    if(!files.length||busy||(!toQueue&&!active()))return;
    const store=activeStoreId, target=worklist;
    busy=true;
    let added=0;const errors=[];
    pop(toQueue?'上传到门店轮播':'上传作品','<p data-wm-progress style="overflow-wrap:anywhere" role="status">正在读取视频…</p>',true);
    try{
      for(const [index,file] of files.entries()){
        if((toQueue?page!=='queue':!active())||worklist!==target||store!==activeStoreId)break;
        const status=modal.querySelector('[data-wm-progress]');
        const label=(index+1)+' / '+files.length+' · '+file.name;
        status.textContent='准备上传 '+label;
        try{
          if(!file.type.startsWith('video/')||file.size>128*1048576)throw Error('请选择 128 MB 以内的视频');
          const name=file.name.replace(/\.[^.]+$/,'').trim().slice(0,80)||'上传视频';
          const m=await window.merchantCloud.importWork(file,name,store,percent=>{
            status.textContent=(percent===100?'正在处理 ':('上传 '+percent+'% · '))+label;
          });
          const el=media[m].el,sec=+el.duration.toFixed(3),uid=nextId++;
          const d={id:uid,uid,m,base:-1,name,unit:profile.unit,price:'',text:name,tag:0,store:shop,route,sec,end:'',enabled:true,making:'shoot',clean:true,cover:0,cuts:[{kind:0,m,start:0,sec,caption:'',fit:'fit'}]};
          const key='upload:'+Array.from(crypto.getRandomValues(new Uint32Array(4))).join('-');
          target.unshift({id:workId++,key,jobId:key,d,mode:'mt',target:'local',res:el.videoWidth>el.videoHeight?'1280x720':'720x1280',state:'已导入',memo:'本地上传'});
          if(toQueue){
            if(!queues.length&&!device)res=el.videoHeight>el.videoWidth?'720x1280':'1280x720';
            addToQueue({...d,generatedPlayback:true});
          }
        }catch(e){errors.push(file.name+'：'+e.message);continue}
        status.textContent='正在同步 '+label;
        try{
          await window.merchantCloud.upload();
          added++;
        }catch(e){
          errors.push(file.name+'：'+e.message);
          if(index+1<files.length)errors.push('还有 '+(files.length-index-1)+' 个视频未开始上传');
          break;
        }
      }
    }finally{busy=false;modal.close();render(false)}
    const msg=(toQueue?'已加入播单并保存至我的作品 · '+added+' 个':'已同步 '+added+' 个作品');
    if(errors.length)pop(msg,errors.map(text=>'<p style="overflow-wrap:anywhere">'+esc(text)+'</p>').join('')+B('close','知道了','','btn wide'));
    else toast(msg);
  }
  window.addEventListener('change',e=>{
    const el=e.composedPath()[0];
    if((!active()&&page!=='queue')||busy)return;
    if(el.matches?.('[data-wm-files]')){upload(Array.from(el.files));el.value='';return}
    if(el.matches?.('[data-wm-all]')){selected.clear();if(el.checked)rows.forEach(({v})=>selected.add(v))}
    else if(el.matches?.('[data-wm-item]')){
      const v=rows[+el.dataset.wmItem].v;
      if(el.checked)selected.add(v);else selected.delete(v);
    }else return;
    update();
  },true);
  window.addEventListener('click',e=>{
    const el=e.composedPath().find(n=>n.dataset?.wm);
    if(!el)return;
    e.preventDefault();e.stopImmediatePropagation();
    const [cmd,i]=el.dataset.wm.split(':');
    if(busy)return;
    if(cmd==='manage'){list=worklist;render(false);return}
    if(!active()&&!(cmd==='upload'&&page==='queue'))return;
    if(cmd==='upload'){(page==='queue'?modal:main).querySelector('[data-wm-files]').click();return}
    if(cmd==='done')exit();
    if(cmd==='bin'||cmd==='back'){recycling=cmd==='bin';selected.clear()}
    if(cmd==='restore'){
      const t=deleted()[+i];
      if(!t)return;
      if(!t.work.remote)worklist.unshift(t.work);
      workTrash.splice(workTrash.indexOf(t),1);
      recycling=!!deleted().length;
      persist('作品已恢复');
    }
    if(cmd==='remove'||cmd==='confirm'){
      const picked=rows.filter(({v})=>selected.has(v));
      if(!picked.length)return;
      const ids=new Set(picked.map(({v})=>v.d.uid).filter(id=>id!=null));
      const linked=queues.filter(q=>ids.has(q.uid)).length;
      if(cmd==='remove')return pop('删除 '+picked.length+' 个作品？','<p>'+(linked?'将同时移除播单中的 '+linked+' 条视频。':'')+'原素材保留，作品可在 7 天内恢复。'+(window.TRIAL_USER.shared?'此操作会同步到共享工作区。':'')+'</p>'+bar(B('close','取消','','btn'),button('confirm','确认删除','color:#c83232;font-weight:600')));
      modal.close();
      for(const {v} of picked){
        workTrash.unshift({time:Date.now(),jobId:v.jobId,work:v});
        const index=worklist.indexOf(v);
        if(index>=0)worklist.splice(index,1);
      }
      for(let j=queues.length-1;j>=0;j--)if(ids.has(queues[j].uid))queues.splice(j,1);
      if(linked){dirty=true;resetPlayer(false)}
      selected.clear();
      persist('已移至最近删除');
    }
    render(false);
  },true);
  return {active,actions,draw,checkPage,queueUpload};
})();
