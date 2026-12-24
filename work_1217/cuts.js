// 预览借用本页素材。录制和投屏为每个分镜分配独立播放器，同一文件可从不同位置开始。
let trackPlayer=null;
const cutEngine=(()=>{
 const banks=new WeakMap(),screens=new WeakMap(),movieStates=new WeakMap();
 const beat=(d,t)=>atTime(d,t)||{index:undefined,cut:{m:d.m,start:0,sec:d.sec},local:t};
 const timeline=d=>d.cuts?.length?d.cuts:[{m:d.m,start:0,sec:d.sec}];
 const pos=f=>Math.max(0,Number(f.start)||0);
 const limit=v=>Number.isFinite(v.duration)?Math.max(0,v.duration-.018):Infinity;
 const level=d=>Math.max(0,Math.min(100,Number(d.volume??70)))/100;
 const track=d=>Number.isInteger(d.track)&&d.track>=0&&level(d)>0?tracks[d.track]:null;
 const pause=v=>{if(v&&!v.paused)v.pause()};
 function steer(v,f,local,run,force,redraw,audible=false){
  const rate=f.rate||1;
  if(v.playbackRate!==rate)v.playbackRate=rate;
  const target=pos(f)+Math.max(0,local)*rate,end=limit(v),time=Math.min(target,end);
  const state=movieStates.get(v)||{playing:false,seek:-1};
  if(v.loop)v.loop=false;
  if(v.muted===audible)v.muted=!audible;
  const go=run&&target<end;
  if(!go)pause(v);
  const jump=force||state.cut!==f.m||state.start!==pos(f)||target+.10<state.target;
  const drift=Math.abs(v.currentTime-time);
  // 不为末尾的一帧误差发起异步 seek，保留最后一帧直至分镜切换。
  const held=target>=end&&v.currentTime>=end-.075;
  const tolerance=jump||!go ? .012 : .28;
  if(v.readyState>=1&&!held&&drift>tolerance&&(jump||!v.seeking)){
   if(redraw&&!go)v.addEventListener('seeked',redraw,{once:true});
   v.currentTime=time;
  }
  if(go&&v.paused&&(!state.playing||jump||performance.now()-state.seek>500)){
   state.seek=performance.now();
   v.play()?.catch(()=>{});
  }
  Object.assign(state,{cut:f.m,start:pos(f),target,playing:go});movieStates.set(v,state);
 }
 function motion(d,t,run,force){
  const {cut,local}=beat(d,t),m=media[cut.m],video=m?.video?m.el:null;
  if(activeMovie!==video){pause(activeMovie);activeMovie=video;force=true}
  if(video)steer(video,cut,local,run,force,()=>{
   if(!playing&&!controller&&activeMovie===video&&current===d)refreshPlayer(true)
  },queueAudioActive()&&queueOriginalAudible(d));
 }
 function sound(d,t,run){
  const music=queueAudioActive()?queueNarration(d):
    page==='edit'&&mode==='mt'&&fullKind!=='live'?track(d):null;
  const at=Math.max(0,Number(d.offset)||0)+t;
  if(!run||!music?.src||at>=music.duration){
   pause(trackPlayer);trackPlayer=null;return
  }
  if(!trackPlayer||trackPlayer.getAttribute('src')!==music.src){
   pause(trackPlayer);trackPlayer=new Audio(music.src)
  }
  const player=trackPlayer;
  player.volume=music.level??level(d);player.loop=false;
  player.currentTime=at;
  player.play()?.catch(e=>{
   if(trackPlayer===player&&e.name!=='AbortError')toast('未能播放音频，请检查文件或重新点播放。')
  })
 }
 function prime(v,start){
  return new Promise(resolve=>{
   let requested=false,done=false;
   const events=['loadedmetadata','loadeddata','canplay','seeked','error','emptied'];
   const finish=ok=>{
    if(done)return;done=true;clearTimeout(timer);
    for(const e of events)v.removeEventListener(e,check);
    resolve(ok)
   };
   function check(e){
    if(v.error||e?.type==='error'||!v.hasAttribute('src'))return finish(false);
    if(!v.readyState)return;
    if(!requested){
     requested=true;
     if(start>0){try{v.currentTime=Math.min(start,limit(v))}catch(_){return finish(false)}}
    }
    if(v.readyState>=2&&!v.seeking&&v.videoWidth)finish(true)
   }
   const timer=setTimeout(()=>finish(false),15000);
   for(const e of events)v.addEventListener(e,check);
   check()
  })
 }
 function bankFor(d,doc=document,coverIndex=null){
  const bank=new Map(),state={videos:[],wait:[],last:null,time:-1,closed:false,short:false};
  bank.coverOnly=coverIndex!==null;
  banks.set(bank,state);
  if(doc!==document){
   const scene=doc.querySelector('canvas');
   let group=screens.get(doc);
   if(!group||group.scene!==scene){
    if(group)for(const item of group.all)release(item);
    else doc.defaultView?.addEventListener('pagehide',()=>{
     for(const item of screens.get(doc)?.all||[])release(item);screens.delete(doc)
    },{once:true});
    group={scene,all:[]};screens.set(doc,group)
   }
   group.all.push(bank)
  }
  timeline(d).forEach((f,i)=>{
   if(coverIndex!==null&&i!==coverIndex)return;
   const m=media[f.m];if(!m?.video)return;
   const v=doc.createElement('video');
   v.defaultMuted=true;v.muted=true;v.playsInline=true;v.loop=false;v.preload='auto';
   v.src=m.src;
   state.videos.push({v,f});
   // 未就绪的远端视频暂用本地已解码的源帧，不把黑色未加载帧绘入画布。
   state.wait.push(prime(v,pos(f)).then(ok=>{
    if(!ok||state.closed)return false;
    if(v.duration+.05<pos(f)+Number(f.sec)*(f.rate||1))state.short=true;
    bank.set(d.cuts?.length?i:undefined,v);return true
   }))
  });
  return bank
 }
 async function ready(bank,signal){
  const state=banks.get(bank);
  const cancel=()=>new DOMException('已取消生成','AbortError');
  if(signal?.aborted)throw cancel();
  if(!state.wait.length)return;
  let onabort;
  try{
   const ok=await Promise.race([Promise.all(state.wait),new Promise((_,reject)=>{
    onabort=()=>reject(cancel());signal?.addEventListener('abort',onabort,{once:true})
   })]);
   if(ok.some(r=>!r))throw new Error('分镜中的视频无法读取，请换用可播放的本地 MP4。');
  }finally{signal?.removeEventListener('abort',onabort)}
 }
 function rewind(v,f){
  pause(v);
  if(v.readyState>=1&&!v.error&&Math.abs(v.currentTime-Math.min(pos(f),limit(v)))>.012)
   v.currentTime=Math.min(pos(f),limit(v))
 }
 function sync(bank,d,t,audible=false){
  const state=banks.get(bank);if(!state||state.closed)return;
  const {index,cut,local}=beat(d,t),v=bank.get(index);
  const change=v!==state.last||t+.1<state.time;
  if(change&&state.last&&state.last!==v)rewind(state.last,state.cut);
  if(v)steer(v,cut,change&&local<.12?0:local,true,change,undefined,audible);
  state.last=v;state.cut=cut;state.time=t;
 }
 function stop(bank){
  const state=banks.get(bank);if(!state||state.closed)return;
  if(state.last)rewind(state.last,state.cut);
  state.last=null;state.time=-1
 }
 function release(bank){
  const state=banks.get(bank);if(!state||state.closed)return;
  state.closed=true;
  for(const {v} of state.videos){pause(v);v.removeAttribute('src');v.load()}
  bank.clear();banks.delete(bank)
 }
 function filename(d,ch,r){
  const title=(d.name||'商品视频').replace(/[\x00-\x1f\\/:*?"<>|]/g,'').trim()||'商品视频';
  return title+'_'+(ch==='mt'?routes[route].label:'门店屏幕')+'_'+r+(isSample(d)?'_AI示例':'')
 }
 function pending(title,detail){
  controller=new AbortController();pauseMovie();playing=false;
  pop(title,'<p>'+detail+'</p><progress max="1" value="0"></progress><strong id="pct">正在读取分镜</strong>'+B('abort','取消生成','','btn wide'),true);
  return controller.signal
 }
 function progress(f){
  if($('progress')){$('progress').value=f;$('#pct').textContent=Math.floor(f*100)+'%'}
 }
 function failure(e){
  if(e.name==='AbortError'){modal.close();toast('已取消生成')}
  else pop('本次没有导出','<p>'+esc(e.message)+'</p>'+B('close','返回调整','','btn wide'))
 }
 function finish(bank){
  release(bank);controller=null;resetPlayer();refreshPlayer(true)
 }
 async function asMP4(blob,signal,report){
  if(blob.type.startsWith('video/mp4'))return blob;
  const uid=document.querySelector('meta[name="merchant-workspace"]')?.content;
  if(!uid)return blob; // offline HTML retains native browser format.
  if(!blob.type.startsWith('video/webm'))throw Error('浏览器返回的视频格式不受支持，请切换新版 Chrome 或 Edge。');
  if(blob.size>40*1024*1024)throw Error('转码视频超过40 MiB，请降低分辨率后重试。');
  if(!window.confirm('当前浏览器输出 WebM，需要将本次成片上传服务器转为 MP4。是否继续？'))throw new DOMException('已取消生成','AbortError');
  if(signal?.aborted)throw new DOMException('已取消生成','AbortError');
  report?.(.95);
  const encoded=await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(String(reader.result).split(',')[1]);reader.onerror=()=>reject(Error('视频读取失败'));reader.readAsDataURL(blob)});
  const response=await fetch('/api/editor-transcode',{method:'POST',headers:{'Content-Type':'application/json','X-Trial-User':uid},signal,body:JSON.stringify({video:encoded})});
  if(!response.ok){const data=await response.json().catch(()=>({}));throw Error(data.error||'MP4 转码失败，请稍后重试。');}
  const result=await response.blob();
  if(!result.size||!result.type.startsWith('video/mp4'))throw Error('MP4 转码未获得有效成片。');
  report?.(1);return result;
 }
 async function movieBlob(d,ch,r,signal,report=progress){
  const [width,height]=r.split('x').map(Number),bank=bankFor(d);
  try{
   await ready(bank,signal);
   const music=ch==='mt'?track(d):null;
   const fromVideo=bank.size>0,short=banks.get(bank).short;
   const options={width,height,seconds:d.sec,signal,realtime:fromVideo,progress:report,
    draw(ctx,t){if(fromVideo)sync(bank,d,t);paint(ctx,d,t,ch,bank)}};
   if(music&&!music.file)throw Error('原音频已不可用，请重新选择文件。');
   const raw=music?await window.encodeWithSound({...options,audioFile:music.file,offset:+d.offset||0,volume:level(d)}):await window.encodeMovie(options);
   const blob=await asMP4(raw,signal,report);
   if(signal?.aborted)throw new DOMException('已取消生成','AbortError');
   return {blob,short};
  }finally{release(bank)}
 }
 async function coverBlob(d,ch,r,signal){
  const rows=timeline(d),k=rows[d.cover]?Number(d.cover):0,t=rows.slice(0,k).reduce((n,f)=>n+Number(f.sec),0);
  const bank=bankFor(d,document,k);
  try{
   await ready(bank,signal);
   const can=document.createElement('canvas');[can.width,can.height]=r.split('x').map(Number);
   const ctx=can.getContext('2d',{alpha:false});if(!ctx)throw Error('无法生成封面。');
   paint(ctx,d,t+.00001,ch,bank);
   const blob=await new Promise(resolve=>can.toBlob(resolve,'image/jpeg',.95));
   if(signal?.aborted)throw new DOMException('已取消生成','AbortError');
   if(!blob)throw Error('无法生成 JPG 封面。');
   return blob;
  }finally{release(bank)}
 }
 async function encodeFile(requestedResolution){
  if(!$('#confirm')?.checked||controller)return;
  if(typeof p0Workflow!=='undefined'&&!p0Workflow.valid(getItem(),mode))return;
  const d=snap(getItem()),r=requestedResolution||getRes(),ch=mode,signal=pending('正在生成视频','请保持页面在前台；必要时可选择服务端 MP4 转码。');
  try{
   const {blob,short}=await movieBlob(d,ch,r,signal);
   if(!blob.type.startsWith('video/mp4')&&!isSample(d))throw Error('正式营销需要 MP4。请在试用服务器中允许 MP4 转码，或使用支持 MP4 的新版浏览器。');
   if(savedURL)URL.revokeObjectURL(savedURL);savedURL=URL.createObjectURL(blob);
   const ext=blob.type.startsWith('video/mp4')?'mp4':'webm',file=filename(d,ch,r)+'.'+ext;
   addRecord(d,ch,r,'已导出');
   pop('视频已生成','<div class="status">'+esc(file)+'<br>'+(blob.size/1048576).toFixed(2)+' MB　'+d.sec+' 秒</div>'+
    '<video class="p0-encoded" controls playsinline preload="metadata" src="'+savedURL+'"></video><p>请播放实际导出文件，确认字幕、声音和画面。已请求浏览器下载；若未保存，请再次点击下载。'+(ch==='mt'?'尚未提交美团，上传前请核对入口要求。':'')+'</p>'+
    (short?note('部分视频短于所分配的镜头，剩余时长已停在尾帧。'):'')+
    (ext==='webm'?note('离线版当前浏览器仅支持 WebM，请在试用服务器上导出 MP4。'):'')+
    '<a id="again" class="btn" download="'+esc(file)+'" href="'+savedURL+'">重新下载视频</a>'+
    B('phase:3','去发布与上屏','','primary wide')+B('go:works','查看我的作品','folder','btn wide'));
   $('#again').click()
  }catch(e){failure(e)}finally{finish()}
 }
 async function coverFile(original){
  if(controller||!original)return;
  const d=snap(original),r=getRes(),ch=mode,rows=timeline(d);
  const k=rows[d.cover]?Number(d.cover):0,t=rows.slice(0,k).reduce((n,f)=>n+Number(f.sec),0);
  const signal=pending('正在生成封面','按所选分镜的起点提取当前画幅。');
  let bank;
  try{
   bank=bankFor(d,document,k);await ready(bank,signal);
   const can=document.createElement('canvas');
   [can.width,can.height]=r.split('x').map(Number);
   const ctx=can.getContext('2d',{alpha:false});
   if(!ctx)throw new Error('无法生成封面，请降低分辨率后重试。');
   paint(ctx,d,t+.00001,ch,bank);
   const blob=await new Promise(resolve=>can.toBlob(resolve,'image/jpeg',.95));
   if(signal.aborted)throw new DOMException('已取消生成','AbortError');
   if(!blob)throw new Error('无法生成 JPG，请降低分辨率后重试。');
   const file=filename(d,ch,r)+'_封面.jpg',url=URL.createObjectURL(blob);
   const a=document.createElement('a');a.href=url;a.download=file;
   document.body.append(a);a.click();a.remove();
   setTimeout(()=>URL.revokeObjectURL(url),60000);
   modal.close();toast('已请求下载 JPG 封面')
  }catch(e){failure(e)}finally{finish(bank)}
 }
 return {motion,sound,bankFor,sync,stop,encodeFile,coverFile,movieBlob,coverBlob,pending,progress,failure,finish,filename}
})();
function syncMotion(d,time,run,force){cutEngine.motion(d,time,run,force)}
function syncSound(d,time,run){cutEngine.sound(d,time,run)}
function playerBank(d,doc){return cutEngine.bankFor(d,doc)}
function syncBank(bank,d,t,audible=false){cutEngine.sync(bank,d,t,audible)}
function pauseBank(bank){cutEngine.stop(bank)}
async function encode(){return cutEngine.encodeFile()}
async function saveCover(d){return cutEngine.coverFile(d)}
