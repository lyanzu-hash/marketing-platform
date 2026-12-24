let url='',reel=null,quiet=false,offsetY=0;
 const $pt=selector=>box.querySelector(selector);
 const timeLabel=value=>'0:'+String(Math.floor(value||0)).padStart(2,'0');
 const coverSource=(s,j)=>patternPics(s===4?[3,1,0,1][j]:s);
 const nameFor=j=>storePatterns[s][j][0];
 const arrow='<svg aria-hidden="true" viewBox="0 0 24 24"><path fill="currentColor" stroke="none" d="M7 4 Q7 2.8 8.4 3.6L21 11Q22.6 12 21 13L8.4 20.4Q7 21.2 7 20Z"/></svg>';
 const pauseSign='<svg aria-hidden="true" viewBox="0 0 24 24"><path fill="currentColor" stroke="none" d="M5 4h5v16H5zm9 0h5v16h-5z"/></svg>';
 function releaseReel(){
  if(reel){const old=reel;reel=null;old.pause();old.removeAttribute('src');old.load()}
  if(url){URL.revokeObjectURL(url);url=''}
  box.classList.remove('pt-watching');
 }
 function watch(i){
  if(j<0)offsetY=$pt('.pt-scroll').scrollTop;
  releaseReel();j=i;
  const t=storePatterns[s][i],portrait=j===2,limit=reelLengths[s][j];
  const head='<div class="pt-watch-title"><h2 class="pt-title">'+t[0]+'</h2><span>'+patternMethods[j]+'</span></div>';
  const label=' aria-label="播放或暂停'+t[0]+'"';
  const stage='<div class="pt-theater'+(portrait?' tall':'')+'"><video playsinline webkit-playsinline preload="auto" aria-label="'+t[0]+'成片"></video>'+bt('play',arrow,'pt-tap',label)+'</div>';
  const tools='<div class="pt-controls">'+bt('play',arrow,'pt-smallplay',label)+'<span class="pt-now">0:00</span><input aria-label="播放进度" class="pt-time" type="range" value="0" min="0" max="'+limit+'" step="0.01"><span class="pt-end">'+timeLabel(limit)+'</span>'+bt('audio',quiet?'开声音':'静音','pt-audio')+'</div>';
  box.classList.add('pt-watching');
  box.innerHTML=cap()+'<div class="pt-scroll pt-watch">'+head+'<div class="pt-screen">'+stage+tools+'</div><p class="pt-note">'+['喜欢这条？跟着拍 3 个镜头，换成自家商品。','用自己的照片，按同样的顺序做一条。','换成本店的介绍，逐句试听、改字幕。','让数字店员配合本店画面讲解。'][j]+'</p></div>'+
   '<div class="pt-footer">'+bt('next','下一条'+I('next'),'btn')+bt('match','拍同款','primary pt-match')+'</div>';
  const v=reel=$pt('video'),tap=$pt('.pt-tap'),toggle=$pt('.pt-smallplay'),range=$pt('.pt-time'),clock=$pt('.pt-now'),sound=$pt('.pt-audio');
  const control=()=>{
   if(v!==reel)return;
   tap.classList.toggle('playback',!v.paused&&!v.ended);
   tap.innerHTML=v.ended?'<span>再看一遍</span>':arrow;
   toggle.innerHTML=v.paused||v.ended?arrow:pauseSign;
   toggle.setAttribute('aria-label',v.paused?'播放':'暂停');
   sound.textContent=v.muted?'开声音':'静音';
   sound.setAttribute('aria-label',v.muted?'打开声音':'静音');
  };
  const progress=()=>{
   if(v!==reel)return;
   const length=v.duration||limit,now=v.currentTime;
   range.max=length;range.value=now;
   range.style.setProperty('--done',Math.min(100,100*now/length)+'%');
   clock.textContent=timeLabel(v.ended?limit:Math.min(limit,now));range.setAttribute('aria-valuetext',clock.textContent);
  };
  v.onplay=v.onplaying=v.onpause=v.onvolumechange=control;
  v.onended=()=>{progress();control()};
  v.ontimeupdate=v.onloadedmetadata=progress;
  range.oninput=()=>{if(reel===v){v.currentTime=Number(range.value);progress()}};
  const play=async()=>{
   if(v.ended)v.currentTime=0;
   try{await v.play()}catch(e){
    if(v!==reel||e.name==='AbortError')return;
    if(!v.muted){v.muted=true;try{await v.play()}catch{}}
   }
   control();
  };
  toggle.onclick=tap.onclick=()=>{if(v.paused||v.ended)play();else v.pause()};
  sound.onclick=()=>{quiet=v.muted=!v.muted;control()};
  v.onerror=()=>{if(v===reel)$pt('.pt-note').textContent='视频暂时无法播放，请用系统浏览器打开后重试。'};
  v.muted=quiet;url=URL.createObjectURL(new Blob([reelBytes(filmBank[s][i])],{type:'video/mp4'}));
  v.src=url;control();play()
 }

