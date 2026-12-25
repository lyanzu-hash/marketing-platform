// Home recommendations use text facts only. Photos stay local until the merchant sends a message.
const storeAdvice=(()=>{
 const cache=new Map();
 function context(){
   const own=id=>media[id]?.branch===activeStoreId&&media[id].original<0;
   const photos=ids=>[...new Set(ids.filter(id=>own(id)&&!media[id].video))].slice(0,3);
   const catalog=mtStore().list.filter(x=>!x.sample&&x.name?.trim()&&!['下架中','已下架'].includes(x.status)&&!(x.stock!=null&&x.stock!==''&&Number(x.stock)<=0));
   const missing=x=>['暂无视频','未关联'].includes(x.video);
   const item=catalog.find(missing)||catalog[0];
   const recent=videoConsultations.get('proposal:'+activeStoreId);
   const guide=recent?.guide,previous=guide?.director;
   const subject=previous?.seen?.length||previous?.prompt?guide.subject?.trim():'';
   const draft=items.find(x=>x.name?.trim()&&own(x.m)&&(!x.cuts||x.cuts.every(c=>own(c.m)))&&(!item||item.name.trim()===x.name.trim()));
   const product=item?.name.trim()||subject||draft?.name.trim()||'';
   const clips=ownClips().filter(({m})=>!m.video);
   const ids=product&&product===subject?photos(recent.materials||[]):
     draft&&draft.name.trim()===product?photos([draft.m,...(draft.cuts||[]).map(c=>c.m)]):[];
   const industry=sector===4?(/宠物|猫粮|狗粮|猫狗/.test(shop)?'宠物用品':''):types[sector].label;
   const channel=(product&&product===subject&&previous?.channel)||(storeCreativePreferences.channel==='tv'?'门店屏幕':'美团视频');
   const duration=Number((product&&product===subject&&previous?.liveSeconds)||storeCreativePreferences.duration);
   const seconds=Number.isInteger(duration)&&duration>=4&&duration<=15?duration:10;
   return {ids,clips,brief:{industry,product:product.slice(0,48),photos:Math.min(9999,clips.length),channel,seconds,needsVideo:!!item&&missing(item)}};
 }
 async function suggest(brief,meta){
   if(!meta&&onlineConsultation.codex)return aiVideoFlow.api('/api/consultation',{...brief,homeAdvice:true});
   const response=await fetch('/api/home-advice',{method:'POST',cache:'no-store',signal:AbortSignal.timeout(45000),
     headers:{'Content-Type':'application/json','X-Chat-Token':meta.content},body:JSON.stringify(brief)});
   if(!response.ok)throw Error('建议暂不可用');
   return response.json();
 }
 async function show(body,close,use){
   const branch=activeStoreId,{brief,ids,clips}=context();
   const valid=()=>body.isConnected&&branch===activeStoreId&&body.closest('dialog')?.open;
   function action(content,label,fn){
     body.innerHTML='<div class="ig-detail">'+content+'<button class="ig-use" type="button">'+label+'</button></div>';
     body.querySelector('.ig-use').onclick=()=>{if(valid()){close();fn()}};
   }
   if(!brief.product&&!brief.industry){
     const recent=clips.slice(0,3).map(({i})=>i);
     if(recent.length){
       action('<h3>从本店照片里找灵感</h3><p>把最近的照片放进对话，核对后发送，AI 会根据画面推荐拍法。</p>',
         '选用最近的 '+recent.length+' 张照片',()=>use('请根据参考图推荐适合本店的拍法。',recent));
     }else{
       action('<h3>你想主推什么？</h3><p>告诉我店里主打的商品或服务，也可以发张照片，我来推荐拍法。</p>',
         '说说我的店',()=>use('请帮我推荐拍法，我想主推的是'));
     }
     return;
   }
   const key=JSON.stringify(brief),{seconds,channel,product,industry}=brief;
   const description=esc([product||industry,channel,seconds+' 秒'].join(' · '));
   body.innerHTML='<div class="ig-detail"><h3>'+description+'</h3><p role="status">正在为本店安排镜头…</p></div>';
   let entry=cache.get(branch);
   if(entry?.key!==key||entry.until<Date.now()){
     entry={key,until:Date.now()+3600000,request:suggest(brief,director.live())};
     cache.set(branch,entry);
   }
   let result;
   try{result=await entry.request}
   catch{
     if(cache.get(branch)===entry)cache.delete(branch);
     if(valid()){
       body.innerHTML='<div class="ig-detail"><p>暂时没能获取建议，仍可使用首页的拍法。</p><button class="ig-use" type="button">重试</button></div>';
       body.querySelector('.ig-use').onclick=()=>show(body,close,use);
     }
     return;
   }
   if(!valid())return;
   const {title,reply,opening,detail:middle,ending}=result,steps=[opening,middle,ending];
   const content='<small>'+description+'</small><h3>'+esc(title)+'</h3><p>'+esc(reply)+'</p>'+
     steps.map((step,i)=>'<p><b>0'+(i+1)+'</b>'+esc(step)+'</p>').join('');
   action(content,'采纳建议',()=>use('请为'+(product?'「'+product+'」':'本店')+'制作一条用于'+channel+'的'+seconds+'秒视频。'+steps.join('，')+'。请整理成视频提示词。',ids));
 }
 return {show};
})();
