// Keep the source immutable. Only commit a new asset after the user compares it.
const productRetouch=(()=>{
 const originals=new WeakMap();
 function canvasFor(el,maxSide=2048){
   const c=document.createElement('canvas'),scale=Math.min(1,maxSide/Math.max(el.naturalWidth,el.naturalHeight));
   c.width=Math.max(1,Math.round(el.naturalWidth*scale));c.height=Math.max(1,Math.round(el.naturalHeight*scale));
   const ctx=c.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,c.width,c.height);ctx.drawImage(el,0,0,c.width,c.height);
   return c;
 }
 function enhance(c){
   const w=c.width,h=c.height,ctx=c.getContext('2d'),frame=ctx.getImageData(0,0,w,h),p=frame.data;
   // Correct midtones more strongly on dark photos, with a mild luminance unsharp mask.
   const lum=new Uint8ClampedArray(w*h);
   let sum=0;
   for(let i=0;i<lum.length;i++)sum+=lum[i]=Math.round(.2126*p[4*i]+.7152*p[4*i+1]+.0722*p[4*i+2]);
   const lift=Math.max(-16,Math.min(42,(140-sum/lum.length)*.45));
   for(let i=0;i<lum.length;i++){
     const l=lum[i],edge=i<w||i>=lum.length-w||i%w===0||i%w===w-1;
     const detail=edge?0:l-(lum[i-1]+lum[i+1]+lum[i-w]+lum[i+w])/4;
     const change=(lift+.09*(l-128))*4*l*(255-l)/65025+Math.max(-10,Math.min(10,detail*.32));
     for(let j=i*4;j<i*4+3;j++)p[j]+=change;
   }
   ctx.putImageData(frame,0,0);
 }
 async function renderPhoto(m,mode,fast,requirements){
   if(mode==='basic'){
     const c=canvasFor(m.el);enhance(c);return c.toDataURL('image/jpeg',.96);
   }
   const meta=document.querySelector('meta[name=live-director]'),trial=document.querySelector('meta[name=merchant-workspace]');
   if(trial){
     const c=canvasFor(m.el,fast?1280:2048),ratio=c.width/c.height;
     const visual=mode==='studio'?'商业棚拍，浅色无缝背景、柔和侧光和真实接触阴影。':'根据实拍商品用途搭建自然的生活场景，不遮挡商品。';
     const blob=await aiVideoFlow.api('/api/materials/edit',{confirmed:true,fast,requirements,purpose:'video_reference',
       product:'参考图中的商品',store:shop||'本店',visual,size:ratio>1.2?'1536x1024':ratio<.83?'1024x1536':'1024x1024',
       references:[c.toDataURL('image/jpeg',.94)]},true);
     
     const img=new Image();img.src=URL.createObjectURL(blob);
     try{await img.decode();return canvasFor(img).toDataURL('image/jpeg',.96)}
     finally{URL.revokeObjectURL(img.src)}
   }
   const res=await fetch('/api/retouch',{method:'POST',headers:{'Content-Type':'application/json','X-Chat-Token':meta.content},
     body:JSON.stringify({confirmed:true,mode,fast,requirements,image:canvasFor(m.el,fast?1280:2048).toDataURL('image/jpeg',.94)})});
   const data=await res.json();
   if(!res.ok||!data.image)throw Error(data.error||'未收到精修图。');
   return data.image;
 }
 async function process(id,mode,branch,fast,requirements){
   const source=originals.get(media[id])??id;
   const url=await renderPhoto(media[source],mode,fast,requirements);
   if(activeStoreId!==branch)throw Error('门店已切换');
   const raw=atob(url.split(',')[1]),bytes=new Uint8Array(raw.length);
   for(let i=0;i<raw.length;i++)bytes[i]=raw.charCodeAt(i);
   const file=new File([bytes],'商品精修-'+(id+1)+'.jpg',{type:'image/jpeg'});
   const next=await readShopAsset(file,'批量精修 · '+({basic:'基础优化',studio:'商业棚拍',scene:'场景重塑'})[mode]);
   media[next].remoteEdit=mode!=='basic'&&!!window.TRIAL_USER;originals.set(media[next],source);localWorkspace.schedule();
   return next;
 }
 function requirementsField(batch=false){
   return `<label hidden data-requirements style="display:block;margin:10px 0;font:14px/1.5 system-ui;color:#223d60">
     <span style="float:right;color:#61758e;font-size:12px" data-count>0 / 500</span>
     ${batch?'统一精修要求 · 应用于勾选的每张图':'精修要求'}（选填）
     <textarea maxlength="500" rows="3" aria-label="精修要求" style="display:block;width:100%;box-sizing:border-box;margin-top:5px;border:1px solid #cbd9ec;border-radius:10px;padding:9px 11px;color:#193452;background:#f8fbff;resize:vertical;font:14px/1.5 system-ui" placeholder="例如：去掉拿罐子的手，换成浅木色桌面，自然侧光，保持罐身文字和图案不变。"></textarea>
   </label>`;
 }
 function bindRequirements(dlg,change){
   const box=dlg.querySelector('[data-requirements]'),input=box.querySelector('textarea');
   input.oninput=()=>{box.querySelector('[data-count]').textContent=input.value.length+' / 500';change?.()};
   return input;
 }
 function open(ids,index,refresh){
   const current=ids[index],source=originals.get(media[current])??current,m=media[source],branch=activeStoreId;
   if(!m?.el||m.video||m.branch!==branch)return;
   const meta=document.querySelector('meta[name=live-director]'),trial=document.querySelector('meta[name=merchant-workspace]')?.content;
   let enabled=meta?.dataset.retouch==='yes',reason=trial?'正在检查账号权限…':'尚未配置图片编辑 Key，可先使用免费基础优化。';
   const dlg=document.createElement('dialog');
   dlg.className='product-retouch';
   dlg.innerHTML=`<style>
    dialog.product-retouch{box-sizing:border-box;width:min(680px,94vw);max-height:92dvh;overflow:auto;border:0;border-radius:22px;padding:clamp(14px,3vw,26px);color:#192f49;background:white;margin:auto;font:14px/1.55 system-ui;box-shadow:0 16px 80px #0c24433b}
    .product-retouch::backdrop{background:#0b1c35a6}
    .product-retouch header,.product-retouch footer,.product-retouch nav,.product-retouch section{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
    .product-retouch header{justify-content:space-between;font-size:19px;margin-bottom:12px}
    .product-retouch button,.product-retouch a{font:inherit;cursor:pointer;color:#224264;background:#edf3fa;padding:9px 12px;border:0;border-radius:11px;text-decoration:none}
    .product-retouch button:disabled{opacity:.5;cursor:default}
    .product-retouch nav button{flex:1;white-space:nowrap;padding:9px 3px}
    .product-retouch [aria-pressed=true],.product-retouch .primary{background:#135fce;color:white}
    .product-retouch p{font-size:13px;color:#50647a;margin:12px 0}
    .product-retouch figure{margin:0;flex:1;min-width:0;text-align:center}
    .product-retouch img{width:100%;height:min(34vh,290px);object-fit:contain;border-radius:14px;background:#f2f5f9;display:block;margin-bottom:5px}
    .product-retouch footer{justify-content:flex-end;margin-top:14px}
    .product-retouch [hidden]{display:none!important}
   </style><header><strong>AI 商品精修</strong><button aria-label="关闭">×</button></header>
   <nav><button data-mode="basic">基础优化</button><button data-mode="studio">商业棚拍</button><button data-mode="scene">场景重塑</button></nav>
   <label data-speed hidden style="display:flex;align-items:center;gap:10px;margin-top:14px;font-size:13px">出图模式
    <select style="flex:1;min-width:0;padding:8px;border:1px solid #d0def0;border-radius:9px;background:white;color:#204164;font:inherit" aria-label="出图模式"><option value="fast">快速 · 适合预览和视频</option><option value="hd">高清 · 适合包装和小字</option></select></label>
   ${requirementsField()}
   <p role="status"></p><section><figure><img alt="原图"><figcaption>原图</figcaption></figure><figure hidden><img alt="精修预览"><figcaption>精修图</figcaption></figure></section>
   <footer><a download="商品精修.jpg" hidden>下载图片</a><button data-original>使用原图</button><button class="primary" hidden></button></footer>`;
   document.body.append(dlg);
   const find=q=>dlg.querySelector(q),status=find('p'),apply=find('.primary'),download=find('a'),after=find('figure[hidden]'),before=find('img');
   let mode='',result='',busy=false;
   const requirements=bindRequirements(dlg,()=>{
     if(result&&mode!=='basic'){
       result='';apply.textContent='按新要求重新生成（付费）';
       status.textContent='下方为上次结果。确认重新生成后，新要求才会生效。';
     }
   });
   const speed=find('select');
   speed.onchange=()=>select(mode);
   dlg.oncancel=e=>{if(busy)e.preventDefault()};
   before.src=m.src||m.poster;
   find('header button').onclick=()=>dlg.close();
   dlg.onclose=()=>dlg.remove();
   const valid=()=>dlg.open&&branch===activeStoreId&&ids[index]===current;
   function commit(id){
     if(!valid())return;
     ids[index]=id;dlg.close();localWorkspace.schedule();refresh();
   }
   find('[data-original]').onclick=()=>commit(source);
   function show(url){
     result=url;download.href=url;after.querySelector('img').src=url;
     after.hidden=download.hidden=apply.hidden=false;apply.textContent='用于视频';
   }
   function select(next){
     if(busy)return;
     mode=next;find('[data-requirements]').hidden=mode==='basic';find('[data-speed]').hidden=mode==='basic';result='';download.hidden=after.hidden=true;
     dlg.querySelectorAll('[data-mode]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.mode===mode)));
     if(mode==='basic'){
       status.textContent='免费调整明暗和清晰度。要写精修要求，请选「商业棚拍」或「场景重塑」。';
       try{const c=canvasFor(m.el);enhance(c);show(c.toDataURL('image/jpeg',.96))}
       catch{apply.hidden=true;status.textContent='无法处理这张图片，请重新上传。'}
     }else{
       status.textContent=(mode==='studio'?'替换为干净棚拍背景，补充柔光与自然阴影。':'根据商品用途生成生活场景。')+
         (enabled?'将图片发送至图片模型，可能产生费用。请核对商品细节。':reason);
       apply.hidden=!enabled;apply.textContent=speed.value==='fast'?'确认快速精修':'确认高清精修';
     }
   }
   dlg.querySelectorAll('[data-mode]').forEach(b=>b.onclick=()=>select(b.dataset.mode));
   let savedId;
   apply.onclick=async()=>{
     if(busy||!valid())return;
     busy=true;dlg.querySelectorAll('button,select,textarea').forEach(b=>b.disabled=true);
     try{
       if(result){
         if(savedId!=null&&mode!=='basic')return commit(savedId);
         const bytes=Uint8Array.from(atob(result.split(',')[1]),ch=>ch.charCodeAt(0));
         const blob=new Blob([bytes],{type:'image/jpeg'});
         if(!valid())return;
         const id=await readShopAsset(new File([blob],'商品精修.jpg',{type:blob.type}),'精修图 · '+find('[aria-pressed=true]').textContent);
         originals.set(media[id],source);commit(id);
       }else if(enabled){
         const fast=speed.value==='fast',start=performance.now();
         const tick=()=>{
           const seconds=Math.floor((performance.now()-start)/1000);
           status.textContent=(fast?'快速精修':'高清精修')+'中 · 已等待 '+seconds+' 秒。'+(seconds>=40?'工作台仍未返回，请勿重复提交。':'请保留此窗口，完成后会显示对比图。');
         };
         tick();const timer=setInterval(tick,1000);
         let url;
         try{url=await renderPhoto(m,mode,fast,requirements.value.trim())}finally{clearInterval(timer)}
         if(valid()){
           const bytes=Uint8Array.from(atob(url.split(',')[1]),ch=>ch.charCodeAt(0));
           savedId=await readShopAsset(new File([bytes],'商品精修.jpg',{type:'image/jpeg'}),'精修图 · '+find('[aria-pressed=true]').textContent);
           originals.set(media[savedId],source);media[savedId].remoteEdit=!!trial;
           localWorkspace.schedule();await localWorkspace.flush();
           show(url);status.textContent='已存入精修记录。请核对包装和标识，确认后用于视频。';
         }
       }
     }catch(e){status.textContent=e.message||'处理失败，请重试。'}
     finally{busy=false;dlg.querySelectorAll('button,select,textarea').forEach(b=>b.disabled=false)}
   };
   dlg.showModal();select('basic');
   if(trial)aiVideoFlow.api('/api/capabilities').then(c=>{
     enabled=!!c.models?.image_edit&&c.cm_i2v?.remaining!==0;
     reason=c.models?.image_edit?'今日 AI 次数已用完，可先使用基础优化。':'当前账号未开通 AI 精修，请联系管理员。';
   }).catch(()=>{reason='无法核对账号权限，请刷新后重试。'}).finally(()=>{
     if(valid()&&mode!=='basic')select(mode);
   });
 }
 return {open,process,requirementsField,bindRequirements,edited:id=>originals.has(media[id])||/精修/.test(media[id]?.guideLabel||'')};
})();

