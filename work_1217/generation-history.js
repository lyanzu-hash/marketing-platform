const generationHistory=(()=>{
 let dispose;
 function leave(){dispose?.();dispose=null}
 function mount(){
   leave();
   const api=aiVideoFlow.api,branch=activeStoreId;
   const groups={all:'全部',active:'进行中',completed:'已完成',issue:'异常与取消'};
   const labels={queued:'排队中',running:'生成中',completed:'已完成',failed:'失败',cancelled:'已取消',cancelling:'取消中'};
   const stores=new Map(storeOptions().map(o=>[String(o.id),o.name]));
   main.innerHTML=title('AI 生成记录','')+`<section class="gh">
     <div class="gh-line"><select aria-label="门店范围"><option value="">账号下全部门店</option><option value="${branch}">当前门店 · ${esc(shop)}</option></select>
     <span class="gh-grow" role="status">正在读取视频任务…</span><button data-refresh>刷新</button></div>
     <div class="gh-line">${Object.entries(groups).map(([k,label])=>`<button data-group="${k}">${label}</button>`).join('')}</div>
     <div data-list></div><div class="gh-line gh-pages"></div></section>`;
   const root=main.querySelector('.gh'),find=s=>root.querySelector(s);
   let timer,version=0,group='all',num=1,dialog,rows=[],busy=false,lastContent='';
   const live=()=>page==='generations'&&root.isConnected&&activeStoreId===branch;
   dispose=()=>{clearTimeout(timer);version++;dialog?.close()};
   function row(j,i){
     const out=j.output||{},ready=j.status==='completed'&&out.video;
     const active=['queued','running','cancelling'].includes(j.status);
     const pct=Math.max(0,Math.min(100,Number(j.progress)||0));
     const meta=[stores.get(String(j.client_store))||'未关联门店',new Date(j.created*1000).toLocaleString('zh-CN'),j.ratio,out.video_duration?Number(out.video_duration).toFixed(1)+' 秒':j.duration&&j.duration+' 秒'].filter(Boolean);
     return `<article data-index="${i}">
       ${out.reference?`<img loading="lazy" src="${esc(out.reference)}" alt="参考图">`:''}
       <div class="gh-grow">
       <div class="gh-line"><strong class="gh-grow">${esc(j.subject||j.shot_title||'AI 视频')}</strong><b class="${ready?'gh-ok':active?'':'gh-issue'}">${esc(labels[j.status]||j.status)}</b></div>
       <div>${esc(meta.join(' · '))}</div>
       ${active?`<progress value="${pct}" max="100"></progress> ${pct}%`:''}
       <div>${esc(j.stage)}</div>${j.error?`<div class="gh-issue">${esc(j.error)}</div>`:''}
       <small>任务 ID　${esc(j.id)}</small>
       </div><div class="gh-line">${ready?`<button data-preview>预览</button><a href="${esc(out.video)}" download="Seedance-${esc(j.id)}.mp4">下载</a>
         ${String(branch)===j.client_store&&branch>=types.length?'<button data-edit>继续编辑</button>':j.client_store?'切换至原门店后可编辑':''}`:
         j.can_resume?'<button data-resume>继续查询进度</button>':''}</div></article>`;
   }
   async function refresh(){
     clearTimeout(timer);
     if(!live())return;
     const v=++version;
     let delay=15000;
     try{
       const params=new URLSearchParams({view:'videos',page:num,group,store:find('select').value});
       const data=await api('/api/jobs?'+params);
       if(!live()||v!==version)return;
       rows=data.jobs;num=data.page;
       for(const b of root.querySelectorAll('[data-group]')){
         const k=b.dataset.group;
         b.textContent=groups[k]+' '+data.counts[k];
         b.setAttribute('aria-pressed',String(group===k));
       }
       if(data.counts.active)delay=5000;
       find('[role=status]').textContent='每 '+delay/1000+' 秒自动刷新 · '+new Date().toLocaleTimeString('zh-CN');
       const content=rows.map(row).join('')||'<article>暂无符合条件的视频任务</article>';
       const list=find('[data-list]');
       if(content!==lastContent){list.innerHTML=content;lastContent=content}
       find('.gh-pages').innerHTML=data.pages>1?`<button data-step="-1" ${num===1?'disabled':''}>上一页</button>${num} / ${data.pages}<button data-step="1" ${num===data.pages?'disabled':''}>下一页</button>`:'';
     }catch(e){
       if(live()&&v===version)find('[role=status]').textContent='读取失败，稍后自动重试。'+e.message;
     }finally{if(live()&&v===version)timer=setTimeout(refresh,delay)}
   }
   function preview(j){
     const o=j.output;
     const box=dialog=document.createElement('dialog');
     box.className='gh gh-preview';
     box.innerHTML=`<div class="gh-line"><strong class="gh-grow">${esc(j.subject||'AI 视频')}</strong><button>关闭</button></div>
       <video controls playsinline src="${esc(o.video)}"></video>
       ${o.reference?`<p>生成参考图</p><img src="${esc(o.reference)}" alt="生成参考图">`:''}
       ${j.camera_note?`<details><summary>生成提示词</summary>${esc(j.camera_note)}</details>`:''}
       ${(o.review_flags||[]).map(x=>'<p class="gh-issue">'+esc(x)+'</p>').join('')}`;
     box.querySelector('button').onclick=()=>box.close();
     box.onclose=()=>{box.querySelector('video').pause();box.remove()};
     document.body.append(box);box.showModal();
   }
   find('select').onchange=()=>{num=1;refresh()};
   root.onclick=async e=>{
     const b=e.target.closest('button');
     if(!b||busy)return;
     const d=b.dataset;
     if('refresh'in d)return refresh();
     if(d.group){group=d.group;num=1;return refresh()}
     if(d.step){num+=Number(d.step);root.scrollIntoView({block:'start'});return refresh()}
     const j=rows[b.closest('article').dataset.index];
     if('preview'in d)return preview(j);
     busy=true;b.disabled=true;find('select').disabled=true;
     clearTimeout(timer);version++;
     try{
       if('resume'in d&&j.can_resume){
         await api('/api/jobs/'+j.id+'/retry',{});
         if(live())toast('已继续查询原任务');
       }else if('edit'in d){
         const name='Seedance-'+j.id+'.mp4';
         let id=ownClips().find(({m})=>m.file?.name===name)?.i;
         if(id==null){
           const blob=await api(j.output.video,undefined,true);
           if(!live())return;
           if(!blob.type.startsWith('video/mp4'))throw Error('视频格式异常');
           id=await readShopAsset(new File([blob],name,{type:'video/mp4'}),'AI生成片段 · '+j.subject);
         }
         if(!live())return;
         localWorkspace.schedule();
         p0Workflow.open('tv',j.subject,[id],Math.min(90,Math.floor(media[id].el.duration+.05)),'intro');
       }
     }catch(error){if(live())toast(error.message)}
     finally{busy=false;b.disabled=false;find('select').disabled=false;if(live())refresh()}
   };
   refresh();
 }
 return {mount,leave};
})();
