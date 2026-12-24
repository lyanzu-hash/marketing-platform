// V1.3: bounded, merchant-confirmed three-shot planner, not a simulated video model.
const cinemaEngine=(()=>{
 const roles=[
  [['整体陈列','平稳从整份商品推近，保留真实数量和包装'],['新鲜细节','固定主体，缓慢横移展示原图可见色泽和纹理'],['购买交付','展示真实包装或整份商品，禁止虚构称重和数量']],
  [['整体款式','平稳展示真实服装轮廓，不改变版型颜色'],['面料细节','轻微推近展示原图可见缝线和面料，不凭空更换材质'],['侧面展示','有真实侧面或上身素材才展示，否则回到完整服装']],
  [['服务场景','展示真实门店或工具场景，避免未经授权的人脸'],['关键步骤','仅展示已提供的实际操作素材，不生成虚假的服务过程'],['实际交付','仅展示真实交付素材，不合成虚假前后对比']],
  [['成品特写','缓慢推近真实菜品，保持分量、餐具、色泽'],['菜品细节','小幅横移展示真实质感，不新增食材或制作动作'],['完整呈现','平稳拉远展示整份菜品；没有场景素材时保持原背景']],
  [['整体介绍','稳定呈现商品或真实服务空间'],['特点展示','轻微推近展示真实可见细节，不新增功能'],['完整呈现','回到真实整体画面，保留商品包装与比例']]
 ];
 const goals={
  intro:{label:'商品介绍',order:[0,1,2],weights:[.26,.46,.28]},
  detail:{label:'突出卖点',order:[1,0,2],weights:[.38,.37,.25]},
  visit:{label:'门店引流',order:[0,2,1],weights:[.30,.45,.25]}
 };
 const clean=(v,n)=>String(v??'').replace(/[<>\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/g,' ').trim().slice(0,n);
 function durations(seconds,weights,limits=[90,90,90]){
  if(!Number.isInteger(seconds)||seconds<3||seconds>90||limits.some(v=>!Number.isFinite(v)||v<1)||limits.reduce((a,b)=>a+b,0)<seconds)throw Error('视频素材时长不足，请增加实拍素材或缩短成片。');
  const result=[1,1,1];
  for(let left=seconds-3;left>0;left--){
   const best=[0,1,2].filter(i=>result[i]<limits[i]).sort((a,b)=>(weights[b]*seconds-result[b])-(weights[a]*seconds-result[a]))[0];
   if(best===undefined)throw Error('镜头素材时长不足');
   result[best]++;
  }
  return result;
 }
 function plan(industry,goal,seconds){
  const r=roles[industry]||roles[4],g=goals[goal]||goals.intro,secs=durations(seconds,g.weights);
  return g.order.map((kind,i)=>({kind,title:r[kind][0],prompt:r[kind][1],sec:secs[i]}));
 }
 // Bounded image diagnostics; edge strength is a heuristic, not a recognition model.
 function photoQuality(pixels,w,h){
  let mean=0,edges=0,clipped=0;const luminance=new Float32Array(w*h);
  for(let i=0;i<luminance.length;i++){
   const y=(.299*pixels[i*4]+.587*pixels[i*4+1]+.114*pixels[i*4+2])/255;
   luminance[i]=y;mean+=y;if(y<.025||y>.975)clipped++;
   if(i%w)edges+=Math.abs(y-luminance[i-1]);if(i>=w)edges+=Math.abs(y-luminance[i-w]);
  }
  const count=luminance.length||1;
  return {light:mean/count,edges:edges/count,clipped:clipped/count};
 }
 function warnings(m){
  const el=m?.el,w=el?.videoWidth||el?.naturalWidth,h=el?.videoHeight||el?.naturalHeight,q=m?.cinemaQuality;
  const list=[];if(w&&h&&Math.min(w,h)<720)list.push('短边低于720px，建议补拍高清素材');
  if(q){if(q.light<.16||q.light>.86)list.push('画面曝光可能异常');if(q.clipped>.35)list.push('大面积纯黑或过曝');if(q.edges<.012)list.push('画面细节较少，检查是否虚焦（仅提示）');}
  return list;
 }
 function frameQuality(m){
  try{const canvas=document.createElement('canvas');canvas.width=64;canvas.height=64;const c=canvas.getContext('2d',{willReadFrequently:true});c.drawImage(m.el,0,0,64,64);return photoQuality(c.getImageData(0,0,64,64).data,64,64)}catch{return null}
 }
 function bestWindow(samples,lo,hi,sec){
  if(hi<lo-1e-6)throw Error('可用视频时长不足');
  hi=Math.max(lo,hi);
  const candidates=[lo,hi,(lo+hi)/2,...(samples||[]).map(x=>Math.max(lo,Math.min(hi,x.time-sec/2)))];
  const score=t=>{const inside=(samples||[]).filter(x=>x.time>=t&&x.time<t+sec);return (inside.length?inside.reduce((s,x)=>s+x.quality,0)/inside.length:0)-.06*Math.abs(t+sec/2-(lo+hi+sec)/2)/Math.max(sec,hi-lo);};
  let best=candidates[0];for(const t of candidates)if(score(t)>score(best))best=t;
  return Math.min(hi,Math.max(lo,Math.round(best*1000)/1000));
 }
 function arrange(ids,bank,story,analyses={}){
  if(!ids.length||ids.length>3||story.length!==3||ids.some(i=>!bank[i]))throw Error('请添加1–3份本店素材');
  const total=story.reduce((a,s)=>a+s.sec,0);
  const assigned=ids.slice();
  // A continuous take stays continuous unless actual scene boundaries are found.
  if(ids.length===1&&bank[ids[0]].video){
   const count=Math.min(3,1+(analyses[ids[0]]?.cutCount||0),Math.floor(total/2)||1);
   while(assigned.length<count)assigned.push(ids[0]);
  }
  const groups=new Map();assigned.forEach((id,i)=>{if(!groups.has(id))groups.set(id,[]);groups.get(id).push(i)});
  const seconds=assigned.map(()=>1),capacity=id=>bank[id].video?Math.floor(bank[id].el.duration+1e-5):90;
  if([...groups].some(([id,ix])=>capacity(id)<ix.length))throw Error('视频时长不足，请补充素材');
  for(let left=total-seconds.length;left>0;left--){
   const best=assigned.map((_,i)=>i).filter(i=>groups.get(assigned[i]).reduce((n,j)=>n+seconds[j],0)<capacity(assigned[i]))
    .sort((a,b)=> (total>=2*assigned.length?Number(seconds[a]>=2)-Number(seconds[b]>=2):0)||(story[b].sec-seconds[b])-(story[a].sec-seconds[a]))[0];
   if(best===undefined)throw Error('实拍素材总时长不足，请补拍或缩短成片。');
   seconds[best]++;
  }
  const cuts=assigned.map((m,i)=>({kind:story[i].kind,m,sec:seconds[i],start:0,fit:'fit',caption:'',cinemaTitle:story[i].title,camera:story[i].prompt||''}));
  for(const [id,indices] of groups){
   if(!bank[id].video)continue;
   let cursor=0,remaining=indices.reduce((sum,i)=>sum+seconds[i],0);
   const duration=bank[id].el.duration,samples=analyses[id]?.samples||[];
   for(const i of indices){
    const scene=analyses[id]?.scenes?.[i],hi=duration-remaining;
    const lo=scene&&indices.length===3?Math.max(scene.start,cursor):cursor;
    const end=scene&&indices.length===3?Math.min(scene.end-seconds[i],hi):hi;
    const start=lo<=end?bestWindow(samples,lo,end,seconds[i]):bestWindow(samples,cursor,hi,seconds[i]);
    cuts[i].start=start;cursor=start+seconds[i];remaining-=seconds[i];
   }
  }
  return cuts;
 }
 async function analyze(ids,bank,status){
  const analyses={};
  for(let i=0;i<ids.length;i++){
   const id=ids[i],m=bank[id];m.cinemaQuality=frameQuality(m);
   if(m.video&&m.file){status?.('正在分析第 '+(i+1)+' 份素材的画面和节奏…');
    try{analyses[id]=await videoScenes.analyze(m.file)}catch(err){status?.('素材分析受限，将按实际可用时长安排镜头。');}
   }
  }
  return analyses;
 }
 function prompt(shot,subject,features=[]){
  return clean('只以本次参考图中的'+subject+'为主体。'+shot.prompt+'。'+(features.length?'已确认外观：'+features.join('、')+'。':'')+'保持商品形状、颜色、比例、数量、包装和标识；自然摄影光线，镜头平稳，不增加手、人、食材、价格、字幕、商标或虚构使用场景。',400);
 }
 // Keep the merchandise dominant. This same renderer drives preview,
 // cover and export; avoid the old oversized, repeated marketing overlay.
 // V1.4.1. The foreground always stays within the viewport in contain mode.
 const backgrounds=new WeakMap();
 function backdrop(c,img,w,h,sw,sh,movie){
  function draw(ctx,W,H){
   const z=Math.max(W/sw,H/sh)*1.24;
   ctx.save();ctx.filter='blur('+Math.max(4,Math.round(Math.min(W,H)*.042))+'px)';
   ctx.drawImage(img,(W-sw*z)/2,(H-sh*z)/2,sw*z,sh*z);
   ctx.restore();ctx.fillStyle='rgba(10,16,24,.34)';ctx.fillRect(0,0,W,H);
  }
  if(movie||typeof document==='undefined'){draw(c,w,h);return}
  let cached=backgrounds.get(img);
  const key=w+'x'+h+'-'+(img.currentSrc||img.src||'').slice(-64);
  if(!cached||cached.key!==key){
   const bg=document.createElement('canvas'),k=Math.min(1,480/Math.max(w,h));
   bg.width=Math.round(w*k);bg.height=Math.round(h*k);
   draw(bg.getContext('2d'),bg.width,bg.height);cached={key,bg};backgrounds.set(img,cached);
  }
  c.drawImage(cached.bg,0,0,w,h);
 }
 function photoFrame(c,img,w,h,sw,sh,local,sec,index,motion,fit){
  const r=Math.min(1,Math.max(0,local/Math.max(.01,sec)));
  const ease=.45*r+.55*r*r*(3-2*r);
  const reverse=motion===1||(motion==null&&index%2===1);
  const k=reverse?1-ease:ease;
  const contain=fit==='fit',travel=Math.min(.115,.045+.012*sec);
  const z=contain?Math.min(w/sw,h/sh)*(1-travel*(1-k)):Math.max(w/sw,h/sh)*(fit==='near'?1.08:1)*(1+travel*k);
  if(contain)backdrop(c,img,w,h,sw,sh,false);
  const dx=(k-.5)*.23*(index%3===2?-1:1);
  c.drawImage(img,(w-sw*z)*(.5+dx),(h-sh*z)*(.5-.4*dx),sw*z,sh*z);
 }
 const layers=new WeakMap();
 function transitionLayer(c,w,h){
  let layer=layers.get(c);
  if(!layer||layer.width!==w||layer.height!==h){
   layer=document.createElement('canvas');layer.width=w;layer.height=h;layers.set(c,layer);
  }
  return layer;
 }
 function paint(c,d,t,channel,cache){
  if(!d.cinemaGoal||d.making==='speaker'||d.making==='avatar')return false;
  const seg=atTime(d,t);if(!seg)return false;
  const m=media[seg.cut.m],img=cache?.get(seg.index)||m?.el;
  const sw=img?.videoWidth||img?.naturalWidth,sh=img?.videoHeight||img?.naturalHeight;
  if(!sw||!sh)return false;
  const w=c.canvas.width,h=c.canvas.height,b=Math.min(w,h),tv=channel==='tv';
  c.save();c.fillStyle='#181b20';c.fillRect(0,0,w,h);
  const fit=seg.cut.fit||'fit';
  let captionCut=seg.cut;
  if(!m.video&&d.motion!==2){
    if(!cache?.coverOnly&&seg.index>0&&seg.local<.32&&!media[d.cuts[seg.index-1].m]?.video){
      const prior=d.cuts[seg.index-1],el=media[prior.m].el;
      if(el?.naturalWidth){
        photoFrame(c,el,w,h,el.naturalWidth,el.naturalHeight,prior.sec,prior.sec,seg.index-1,d.motion,prior.fit);
        const q=seg.local/.32;
        if(q<.5)captionCut=prior;
        // Blend the whole incoming composition once, including its blurred background.
        const layer=transitionLayer(c,w,h);
        photoFrame(layer.getContext('2d'),img,w,h,sw,sh,seg.local,seg.cut.sec,seg.index,d.motion,fit);
        c.save();c.globalAlpha=q*q*(3-2*q);c.drawImage(layer,0,0,w,h);c.restore();
      }else photoFrame(c,img,w,h,sw,sh,seg.local,seg.cut.sec,seg.index,d.motion,fit);
    }else photoFrame(c,img,w,h,sw,sh,seg.local,seg.cut.sec,seg.index,d.motion,fit);
  }else{
    const z=fit==='fit'?Math.min(w/sw,h/sh):Math.max(w/sw,h/sh)*(fit==='near'?1.08:1);
    if(fit==='fit'&&Math.abs(Math.log(sw*h/sh/w))>.001)backdrop(c,img,w,h,sw,sh,m.video);
    c.drawImage(img,(w-sw*z)/2,(h-sh*z)/2,sw*z,sh*z);
  }
  const sample=isSample(d);
  if(d.clean&&!tv&&!sample){c.restore();return true}
  const X=b*.047,baseH=b*.036;
  c.textBaseline='middle';c.textAlign='left';
  function txt(value,x,y,size,weight,max,color='#fff'){
    const text=String(value||'').trim();if(!text)return;
    c.font=weight+' '+size+'px "Microsoft YaHei","PingFang SC",sans-serif';
    c.fillStyle=color;c.fillText(text,x,y,max);
  }
  if(sample){c.fillStyle='#131820ce';c.fillRect(X,X,b*.27,b*.065);txt('示例素材',X+b*.014,X+b*.033,baseH*.85,'600',b*.24)}
  const subtitle=caption(d,captionCut),price=tv&&d.price?'¥'+d.price+' / '+unitText(d):'';
  const name=(tv&&d.store?d.store+' · ':'')+d.name;
  const max=w-2*X,portrait=h>w,margin=portrait?Math.max(b*.07,h*.09):b*.066;
  function wrap(text,size,weight){
   c.font=weight+' '+size+'px "Microsoft YaHei","PingFang SC",sans-serif';
   let rows=[],line='';
   for(const ch of String(text||'').trim()){
    if(ch==='\n'||(line&&c.measureText(line+ch).width>max-2)){
      if(line)rows.push(line);line='';
    }
    if(ch!=='\n')line+=ch;
   }
   if(line)rows.push(line);
   return rows;
  }
  const lines=[];
  function add(text,size,weight,color){
   for(const s of wrap(text,size,weight))lines.push({s,size,weight,color});
  }
  const titleSize=b*(portrait?.046:.047);
  const splitStore=tv&&d.store&&wrap(name,titleSize,'700').length>1;
  if(splitStore)add(d.store,b*.037,'600','#fff');
  add(splitStore?d.name:name,titleSize,'700','#fff');
  if(price)add(price,b*.047,'700',d.accent||'#ffe4ab');
  if(subtitle!==d.name)add(subtitle,b*(portrait?.042:.04),'500','#fff');
  let y=h-margin;
  for(const line of lines.slice().reverse()){line.y=y-line.size*.5;y-=line.size*1.34}
  const top=Math.max(0,y-b*.11),gradient=c.createLinearGradient(0,top,0,h);
  gradient.addColorStop(0,'rgba(0,0,0,0)');gradient.addColorStop(.42,'rgba(0,0,0,.63)');gradient.addColorStop(1,'rgba(0,0,0,.9)');
  c.fillStyle=gradient;c.fillRect(0,top,w,h-top);
  c.shadowColor='rgba(0,0,0,.85)';c.shadowBlur=b*.009;
  for(const line of lines)txt(line.s,X,line.y,line.size,line.weight,max,line.color);
  if(tv&&timed(d)&&d.end)txt('展示至 '+tm(d),X,sample?b*.16:b*.07,baseH*.9,'500',max);
  c.restore();return true;
 }
 // Restrict changes to feasible one-second boundaries accepted by project files.
 function align(cuts,bank,energy){
  const out=cuts.map(c=>({...c}));let cursor=0;
  for(let i=0;i<out.length-1;i++){
   const a=out[i],b=out[i+1],edge=cursor+a.sec;
   let best=0,high=energy[edge]||0;
   for(const delta of [-1,1]){
    const x=a.sec+delta,y=b.sec-delta;
    if(Math.min(x,y)<1||Math.max(x,y)>30)continue;
    const valid=out.every((c,k)=>!bank[c.m].video||c.start+(k===i?x:k===i+1?y:c.sec)*(c.rate||1)<=bank[c.m].el.duration+.001);
    if(!valid||out.some((c,k)=>bank[c.m].video&&out.some((v,j)=>j!==k&&c.m===v.m)))continue;
    if(energy[edge+delta]>high+.025){best=delta;high=energy[edge+delta]}
   }
   a.sec+=best;b.sec-=best;cursor+=a.sec;
  }
  return out;
 }
 async function syncMusic(d){
  const music=tracks[d.track],ctx=new AudioContext();
  try{
   const before=JSON.stringify(d),buf=await ctx.decodeAudioData(await music.file.arrayBuffer()),samples=buf.getChannelData(0),sr=buf.sampleRate;
   if(buf.duration<(d.offset||0)+d.sec-.05)throw Error('音轨长度不足，请换用更长的音乐');
   const energy=[0];
   for(let sec=1;sec<d.sec;sec++){
    const pos=Math.floor((sec+(d.offset||0))*sr),n=Math.floor(sr*.12);let a=0,b=0;
    for(let j=0;j<n;j+=4){a+=Math.abs(samples[pos+j]);b+=Math.abs(samples[pos-1-j])}
    energy.push(Math.max(0,(a-b)*4/n));
   }
   if(getItem()!==d||JSON.stringify(d)!==before)return;
   const next=align(d.cuts,media,energy);
   if(next.every((c,i)=>c.sec===d.cuts[i].sec))return toast('未找到更适合的整秒切点，已保留原节奏');
   d.cuts=next;localWorkspace.schedule();rerun();toast('已按音乐重音微调切点，请试听');
  }finally{await ctx.close()}
 }
 return {photoFrame,align,syncMusic,plan,durations,goals,photoQuality,warnings,bestWindow,arrange,analyze,prompt,clean,paint};
})();
