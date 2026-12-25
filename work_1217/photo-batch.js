const photoBatch=(()=>{
 const rankings=new Map();
 function sheet(ids){
   const c=document.createElement('canvas'),g=c.getContext('2d'),cols=Math.min(5,Math.ceil(Math.sqrt(ids.length))),cell=340;
   c.width=cell*cols;c.height=cell*Math.ceil(ids.length/cols);
   g.fillStyle='#eef1f6';g.fillRect(0,0,c.width,c.height);
   ids.forEach((id,i)=>{
     const el=media[id].el,x=i%cols*cell,y=Math.floor(i/cols)*cell,w=el.naturalWidth,h=el.naturalHeight;
     if(!w||!h)throw Error('第 '+(i+1)+' 张图无法读取，请移除后再试。');
     const k=Math.min((cell-8)/w,(cell-40)/h);
     g.drawImage(el,x+(cell-w*k)/2,y+3+(cell-40-h*k)/2,w*k,h*k);
     g.fillStyle='#172941';g.fillRect(x+3,y+cell-36,cell-6,33);
     g.fillStyle='white';g.font='bold 26px Arial';g.textAlign='center';g.fillText(String(i+1),x+cell/2,y+cell-11);
   });
   return c.toDataURL('image/jpeg',.84);
 }
 // Offline quality ranking uses only local pixels. It cannot identify the product.
 function localPicks(pool){
   const c=document.createElement('canvas');c.width=c.height=96;
   const g=c.getContext('2d',{willReadFrequently:true});
   const ranked=pool.map((id,index)=>{
     const pic=media[id].el;
     g.fillStyle='#fff';g.fillRect(0,0,96,96);g.drawImage(pic,0,0,96,96);
     const rgba=g.getImageData(0,0,96,96).data,lum=new Float32Array(9216);
     let light=0,edge=0,border=0,contrast=0;
     for(let i=0;i<lum.length;i++){
       const v=lum[i]=.299*rgba[4*i]+.587*rgba[4*i+1]+.114*rgba[4*i+2];
       light+=v;
     }
     light/=lum.length;
     for(let i=97;i<9119;i++){
       const x=i%96,y=Math.floor(i/96);
       if(x===0||x===95)continue;
       contrast+=(lum[i]-light)**2;
       const diff=Math.abs(lum[i]*4-lum[i-1]-lum[i+1]-lum[i-96]-lum[i+96]);
       if(x<12||x>83||y<12||y>83)border+=diff;else edge+=diff;
     }
     const focus=Math.min(1,edge/42000),clutter=Math.min(1,border/55000);
     const score=focus*.32+Math.min(1,Math.sqrt(contrast/9216)/42)*.24+
       Math.min(1,Math.min(pic.naturalWidth,pic.naturalHeight)/900)*.22+
       (1-Math.abs(light-146)/146)*.22-clutter*.30+(productRetouch.edited(id) ? .08 : 0);
     return {index,score};
   }).sort((a,b)=>b.score-a.score);
   return [ranked[0].index];
 }
 function guidance(ids){
   return ids.some(id=>media[id]?.guideLabel?.startsWith('多图参考'))?
     '参考图中的拼图仅用于观察多个角度和细节，成片采用连贯全屏画面，不要生成分屏、网格或拼贴。\n':'';
 }
 async function groupPhotos(ids,slots,branch){
   if(ids.length<=slots)return ids;
   const result=slots>1?[ids[0]]:[];
   const rest=ids.slice(result.length);
   while(rest.length){
     if(activeStoreId!==branch)throw Error('门店已切换');
     const group=rest.splice(0,Math.ceil(rest.length/(slots-result.length)));
     if(group.length===1){result.push(group[0]);continue}
     const cols=Math.ceil(Math.sqrt(group.length)),rows=Math.ceil(group.length/cols);
     const cell=Math.floor(2048/cols),c=document.createElement('canvas'),g=c.getContext('2d');
     c.width=cols*cell;c.height=rows*cell;g.fillStyle='#fff';g.fillRect(0,0,c.width,c.height);
     group.forEach((id,i)=>{
       const img=media[id].el,w=img.naturalWidth,h=img.naturalHeight;
       if(!w||!h)throw Error('照片未加载完成，请稍后再试');
       const k=Math.min((cell-6)/w,(cell-6)/h);
       const offset=i>=cols*(rows-1)?(cols*rows-group.length)/2:0;
       g.drawImage(img,(i%cols+offset)*cell+(cell-w*k)/2,Math.floor(i/cols)*cell+(cell-h*k)/2,w*k,h*k);
     });
     const blob=await new Promise(resolve=>c.toBlob(resolve,'image/jpeg',.92));
     if(!blob||activeStoreId!==branch)throw Error('合成参考图失败，原图已保留。');
     result.push(await readShopAsset(new File([blob],'多图参考.jpg',{type:blob.type}),'多图参考 · '+group.length+' 张'));
     localWorkspace.schedule();
   }
   return result;
 }
 function open(pool,goal,done,{edit=false,auto=false,refresh=()=>{},label='用于视频'}={}){
   const branch=activeStoreId,meta=director.live(),trial=document.querySelector('meta[name=merchant-workspace]');
   if(!pool.length||pool.length>20||pool.some(id=>!media[id]||media[id].video))return toast('请选择 1–20 张商品照片');
   const dlg=document.createElement('dialog');
   dlg.className='pb';dlg.setAttribute('aria-label','视频参考图');
   dlg.innerHTML=`<style>
    dialog.pb{margin:auto;width:min(784px,96vw);max-width:96vw;max-height:94dvh;box-sizing:border-box;overflow:auto;border:none;border-radius:21px;padding:clamp(13px,3vw,24px);background:#fff;color:#172d49;font:14px/1.5 system-ui;box-shadow:0 15px 80px #13213242}
    .pb::backdrop{background:#0c1e39a3}.pb [hidden]{display:none!important}
    .pb .pb-row{display:flex;align-items:center;flex-wrap:wrap;gap:8px}.pb strong{font-size:18px;margin-right:auto}
    .pb button,.pb select{font:inherit;cursor:pointer;padding:9px 13px;background:#eff4fb;color:#264768;border:0;border-radius:10px}
    .pb button:disabled{opacity:.5;cursor:default}.pb button.pb-go,.pb button[aria-pressed=true]{background:#145ccc;color:#fff}
    .pb .pb-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(112px,1fr));gap:9px;max-height:42dvh;overflow:auto;margin:12px 0}
    .pb .pb-grid button{padding:0;position:relative;overflow:hidden;aspect-ratio:1;background:#edf2f8;border:3px solid transparent}
    .pb .pb-grid button[aria-pressed=true]{border-color:#166ced}.pb img{width:100%;height:100%;object-fit:contain}
    .pb .pb-grid span,.pb .pb-grid b{position:absolute;top:3px;left:3px;color:white;background:#15263ec9;border-radius:7px;padding:2px 6px;font-size:12px}
    .pb .pb-grid b{left:auto;right:3px;background:#165dd6}.pb p{margin:9px 0;font-size:13px;color:#425876}
    .pb [role=status]{color:#1457aa;overflow-wrap:anywhere}.pb .pb-end{margin-left:auto}
    @media(max-width:530px){.pb .pb-grid{grid-template-columns:repeat(3,minmax(0,1fr));gap:5px}.pb button,.pb select{padding:8px;font-size:13px}}
   </style>
   <div class="pb-row"><strong>商品照片 · ${pool.length} 张</strong><button data-close aria-label="关闭">×</button></div>
   <div class="pb-row"><button data-tab="pick">视频选图</button><button data-tab="edit">批量精修</button><button class="pb-end" data-all></button></div>
   <p data-note></p><div class="pb-grid"></div>
   ${productRetouch.requirementsField(true)}
   <div class="pb-row" data-style><select aria-label="精修模式"><option value="basic">基础优化 · 免费</option><option value="studio">商业棚拍 · 付费</option><option value="scene">场景重塑 · 付费</option></select><select data-speed aria-label="出图模式"><option value="fast">快速</option><option value="hd">高清</option></select><button class="pb-go" data-run></button></div>
   <p role="status" aria-live="polite"></p>
   <div class="pb-row"><button data-ai>AI 自动选图</button><button data-stop hidden>停止后续精修</button><button class="pb-go pb-end" data-use></button></div>`;
   document.body.append(dlg);
   const q=s=>dlg.querySelector(s),msg=q('[role=status]'),grid=q('.pb-grid'),style=q('select');
   const requirements=productRetouch.bindRequirements(dlg);
   let limit=Math.min(pool.length,Number(meta?.dataset.refLimit)||3),picks=[],work=pool.map((_,i)=>i),busy=false,stop=false;
   let ranking=false,manual=false;
   const valid=()=>dlg.open&&activeStoreId===branch;
   function draw(){
     const list=edit?work:picks;
     q('[data-requirements]').hidden=!edit||style.value==='basic';
     q('[data-speed]').hidden=style.value==='basic';q('[data-style]').hidden=!edit;q('[data-use]').hidden=edit;
     q('[data-use]').textContent=label+' · '+picks.length+'/'+pool.length;
     q('[data-all]').textContent=list.length<pool.length?'全选':'清空选择';
     q('[data-run]').textContent=(style.value==='basic'?'开始优化':'确认付费精修')+' '+work.length+' 张';
     q('[data-note]').textContent=edit?(style.value==='basic'?'本机处理，保留原图。点照片可取消勾选。':'每张单独发送至图片模型，最多调用 '+work.length+' 次，按实际使用计费。'):
       '可选 1–20 张，按选择顺序使用。'+(pool.length>limit?
       '超过 '+limit+' 张时，'+(limit>1?'首张保留为主图，其余':'所选照片')+'自动拼成参考图，细节会缩小。只提交一个视频任务。':'')+
       'AI 选图会发送全部缩略图和拍摄需求，可能计费。';
     dlg.querySelectorAll('[data-tab]').forEach(b=>b.setAttribute('aria-pressed',String((b.dataset.tab==='edit')===edit)));
     const scroll=grid.scrollTop;
     grid.innerHTML=pool.map((id,i)=>{
       const n=list.indexOf(i);
       return '<button data-i="'+i+'" aria-pressed="'+(n>=0)+'"><img alt="图 '+(i+1)+'" src="'+esc(media[id].poster)+'"><span>'+(i+1)+(productRetouch.edited(id)?' · 精修':'')+'</span>'+(n>=0?'<b>'+(edit?'✓':n+1)+'</b>':'')+'</button>';
     }).join('');
     grid.scrollTop=scroll;
     dlg.querySelectorAll('button,select,textarea').forEach(b=>b.disabled=busy);
     q('[data-ai]').disabled=busy||ranking;
     q('[data-run]').disabled=busy||!work.length;q('[data-use]').disabled=busy||!picks.length;
     q('[data-stop]').disabled=stop;
   }
   grid.onclick=e=>{
     const b=e.target.closest('[data-i]');if(!b||busy)return;
     manual=true;
     const i=+b.dataset.i,list=edit?work:picks,n=list.indexOf(i);
     if(n>=0)list.splice(n,1);
     else list.push(i);
     msg.textContent='';draw();
   };
   q('[data-all]').onclick=()=>{manual=true;const list=edit?work:picks;if(list.length===pool.length)list.length=0;else for(let i=0;i<pool.length;i++)if(!list.includes(i))list.push(i);msg.textContent='';draw()};
   dlg.querySelectorAll('[data-tab]').forEach(b=>b.onclick=()=>{manual=true;edit=b.dataset.tab==='edit';msg.textContent='';draw()});
   style.onchange=()=>{msg.textContent='';draw()};
   q('[data-close]').onclick=()=>dlg.close();
   dlg.oncancel=e=>{if(busy)e.preventDefault()};
   dlg.onclose=()=>{dlg.remove();refresh()};
   q('[data-stop]').onclick=()=>{stop=true;q('[data-stop]').disabled=true;msg.textContent='完成当前图片后停止。'};
   q('[data-run]').onclick=async()=>{
     if(!valid()||busy||!work.length)return;
     const mode=style.value;
     if(mode!=='basic'&&!confirm('将向图片服务提交 '+work.length+' 张照片，逐张计费。确认继续？'))return;
     busy=true;stop=false;q('[data-stop]').hidden=false;draw();
     let count=0,error='';
     try{
       for(const i of work){
         if(stop||!valid())break;
         msg.textContent='正在精修 '+(count+1)+' / '+work.length+' · 图 '+(i+1);
         await new Promise(r=>setTimeout(r,30));
         if(stop||!valid())break;
         const start=performance.now(),label=msg.textContent;
         const clock=setInterval(()=>{if(!stop)msg.textContent=label+' · 已等待 '+Math.floor((performance.now()-start)/1000)+' 秒'},1000);
         let id;
         try{id=await productRetouch.process(pool[i],mode,branch,q('[data-speed]').value==='fast',requirements.value.trim())}
         finally{clearInterval(clock)}
         if(!valid())break;
         pool[i]=id;count++;localWorkspace.schedule();draw();
       }
     }catch(e){error=e.message}
     finally{
       work=work.slice(count);busy=false;q('[data-stop]').hidden=true;
       msg.textContent='已精修 '+count+' 张，原图保留在素材库。'+(error?'已停止，未处理的图片仍勾选。'+error:stop?'已停止。':'可继续 AI 自动选图。');
       draw();refresh();
     }
   };
   async function rank(){
     if(!valid()||busy||ranking)return;
     ranking=true;manual=false;edit=false;draw();
     msg.textContent='AI 正在比较 '+pool.length+' 张照片，可直接手动选图，无需等待。';
     const key=JSON.stringify([branch,pool,goal,limit]);

     try{
       const data={confirmed:true,image:sheet(pool),goal:String(goal||'').slice(0,500),count:pool.length,limit};
       let result=rankings.get(key);
       if(result)result=await result;
       else{
       const pending=(async()=>{
       let result;
       if(trial)result=await aiVideoFlow.api('/api/materials/select-photos',data);
       else if(meta){
         const res=await fetch('/api/select-photos',{method:'POST',headers:{'Content-Type':'application/json','X-Chat-Token':meta.content},body:JSON.stringify(data)});
         result=await res.json();if(!res.ok)throw Error(result.error);
       }else throw Error('请在已登录的服务中使用 AI 选图。');
       return result;
       })();
       if(rankings.size>=24)rankings.delete(rankings.keys().next().value);
       rankings.set(key,pending);
       result=await pending;
       }
       if(!valid()||manual)return;
       picks=result.indices.map(n=>n-1);msg.textContent='AI 推荐图 '+result.indices.join('、')+'。'+result.reason;
       grid.scrollTop=0;
     }catch(e){
       rankings.delete(key);
       if(!valid()||manual)return;
       if(trial&&[429,502,503,504].includes(e.status)){
         picks=localPicks(pool);
         msg.textContent='在线选图暂不可用，已按本地画质预选图 '+picks.map(i=>i+1).join('、')+'。请核对商品，可手动补选其他角度。';
       }else msg.textContent=(e.message||'分析未完成')+' 可直接点击图片手动选择。';
     }
     finally{ranking=false;if(valid())draw()}
   }
   q('[data-ai]').onclick=rank;
   q('[data-use]').onclick=async()=>{
     if(!valid()||!picks.length||busy)return;
     manual=true;busy=true;draw();
     try{
       if(picks.length>limit)msg.textContent='正在本机整理 '+picks.length+' 张照片…';
       const selected=await groupPhotos(picks.map(i=>pool[i]),limit,branch);
       if(valid()){dlg.close();done(selected)}
     }catch(e){msg.textContent=e.message||'处理未完成，请重试。'}
     finally{busy=false;if(valid())draw()}
   };
   dlg.showModal();busy=true;draw();
   (async()=>{
     try{
       if(trial){
         const caps=await aiVideoFlow.api('/api/capabilities');
         limit=Math.min(limit,caps.cm_i2v?.max_references||3);
       }
     }catch{msg.textContent='暂时无法读取模型配置，请核对网络。'}
     busy=false;draw();if(auto&&valid())rank();
   })();
 }
 return {open,guidance};
})();
