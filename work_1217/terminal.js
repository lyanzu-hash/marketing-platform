// 本机独立试播。只借用当前播单的资料，不改变正在投屏的内容。
(()=>{
 const glyph={
  money:'M6 4l6 7 6-7M12 11v9M5 11h14M5 15h14',
  star:'M10 4l2.8 6.2L19 13l-6.2 2.8L10 22l-2.8-6.2L1 13l6.2-2.8L10 4ZM19 2v6m-3-3h6',
  talk:'M21 11a9 9 0 0 1-9 9 10 10 0 0 1-4-.9L3 21l1.1-5A9 9 0 1 1 21 11ZM8 9h8m-8 4h5',
  voice:'M4 9h4l5-5v16l-5-5H4ZM17 9q3 3 0 6M20 5q6 7 0 14'
 };
 const icon=k=>glyph[k]?'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="'+glyph[k]+'"/></svg>':I(k);
 const btn=(cmd,text,k,cl='')=>'<button type="button" class="'+cl+'" data-ck="'+cmd+'" '+(cmd==='start'?'data-act="clerkStart" ':'')+'aria-label="'+text+'" title="'+text+'">'+(k?icon(k):'')+'<span>'+text+'</span></button>';
 const intro=d=>d.reading?.trim()||talkLine(d)||'欢迎光临！需要了解详情，请咨询现场店员。';
 const poster=d=>media[d.cuts?.[d.cover||0]?.m??d.m]?.poster||'';
 const price=d=>d.price?'¥'+d.price+' / '+unitText(d):'价格请问店员';
 const number=n=>String(n).padStart(2,'0');
 function openTerminal(){
  if(document.getElementById('clerkTerminal'))return;
  if(!playable().length){toast('请先在轮播列表中启用一个商品或服务');return}
  const wasPlaying=playing;
  if(wasPlaying)togglePlay();
  const el=document.createElement('dialog');
  el.id='clerkTerminal';el.setAttribute('aria-label','数字人讲解');
  document.body.append(el);
  const q=s=>el.querySelector(s);
  let product=playable()[0],show=false,paused=false,voice=false,speaking=false;
  let animation,painted=0,checked=0,last=performance.now(),seconds=0,period=12,clock=0;
  const canvas='<canvas width="504" height="600" aria-label="数字店员"></canvas>';
  const closeButton=btn('close','关闭','close','ck-square');
  function stopVoice(){if(speaking)window.speechSynthesis?.cancel();speaking=false}
  function done(){
   cancelAnimationFrame(animation);stopVoice();
   if(document.fullscreenElement===el||document.fullscreenElement===q('.ck-screen'))document.exitFullscreen?.().catch(()=>{});
   el.remove();window.removeEventListener('pagehide',done);
   if(wasPlaying&&page==='queue'&&current&&!playing)togglePlay()
  }
  el.addEventListener('close',done,{once:true});
  window.addEventListener('pagehide',done,{once:true});
  function setup(){
   stopVoice();show=false;paused=false;voice=false;
   const list=playable();
   if(!list.includes(product))product=list[0];
   if(!product){el.close();toast('当前没有可试播的商品');return}
   el.classList.remove('ck-live');
   el.innerHTML='<div class="ck-config"><div class="ck-row"><h2>数字人讲解</h2>'+closeButton+'</div>'+
    '<div class="ck-mini"><img alt="" src="'+esc(poster(product))+'">'+canvas+'<div><small>'+esc(shop)+'</small><strong>'+nameOf(product)+'</strong><b>'+esc(price(product))+'</b></div></div>'+
    '<div><label class="field" for="ckProduct">选择要讲解的商品或服务</label><select id="ckProduct">'+list.map((d,i)=>'<option value="'+i+'" '+(d===product?'selected':'')+'>'+nameOf(d)+'</option>').join('')+'</select></div>'+
    '<div><div class="ck-row"><label class="field" for="ckWords">店员讲解词</label>'+btn('copy','复制',null,'ck-link')+btn('reset','恢复原文',null,'ck-link')+'</div>'+
    '<textarea id="ckWords" rows="3" maxlength="80" required>'+esc(intro(product))+'</textarea></div>'+
    '<small>请核对价格和介绍，可直接改写。试播会轮流介绍已启用的 '+list.length+' 项内容，只在当前网页展示。</small>'+
    btn('start','试播数字人','play','ck-go')+'</div>';
   q('#ckProduct').onchange=e=>{product=list[+e.target.value];setup()};
   q('#ckWords').oninput=e=>{e.target.setCustomValidity('');product.reading=e.target.value.trim().slice(0,80)};
   el.scrollTop=0
  }
  function readLine(){
   stopVoice();
   if(!voice||paused)return;
   try{speaking=!!sayLocal(q('.ck-caption').textContent)}catch(_){speaking=false}
   if(!speaking){
    voice=false;q('.ck-hint').textContent='设备没有可用的中文语音，已改用字幕。';
    q('[data-ck="voice"] span').textContent='字幕模式';
    q('[data-ck="voice"]').setAttribute('aria-label','字幕模式，重新检查中文语音')
   }
  }
  function answer(cmd='intro'){
   const d=product;
   let text=intro(d).trim()||talkLine(d);
   if(cmd==='money')text=d.price?'店内价是每'+unitText(d)+d.price+'元。具体优惠请问现场店员。':'这项还没标价，请向现场店员询价。';
   if(cmd==='star')text=d.text?.trim()||'想了解具体特点，请问现场店员。';
   if(cmd==='talk')text='请向身边的店员出示“'+d.name+'”，请他们为您介绍。';
   q('.ck-caption').textContent=text;
   q('.ck-hint').textContent=cmd==='talk'?'请直接咨询现场店员，网页不会呼叫工作人员。':'选择下方问题，了解更多';
   el.querySelectorAll('.ck-actions button').forEach(b=>b.classList.toggle('selected',b.dataset.ck===cmd));
   seconds=0;period=Math.min(32,Math.max(11,text.length/3.8+2));last=performance.now();
   readLine()
  }
  function refreshItem(){
   const list=playable();
   if(!list.length){el.close();toast('所有项目都已停止展示');return}
   if(!list.includes(product))product=list[0];
   const i=list.indexOf(product);
   q('.ck-product').src=poster(product);q('.ck-product').alt=product.name;
   q('.ck-item').textContent=product.name;q('.ck-price').textContent=price(product);
   q('.ck-index').textContent=number(i+1)+' / '+number(list.length);
   q('.ck-sample').hidden=!isSample(product);
   q('[data-ck="next"] span').textContent=list.length===1?'再听一遍':'下一件';
   answer()
  }
  function next(){
   const list=playable();product=list[(list.indexOf(product)+1)%list.length];refreshItem()
  }
  function start(){
   if(!q('#ckWords').value.trim()){q('#ckWords').setCustomValidity('请先填写讲解词');q('#ckWords').reportValidity();return}
   show=true;el.classList.add('ck-live');
   el.innerHTML='<div class="ck-screen">'+
    '<div class="ck-row ck-head"><div class="ck-shop">'+icon('shop')+'<strong>'+esc(shop)+'</strong></div>'+
     '<div class="ck-controls">'+btn('voice','开启语音','voice')+btn('pause','暂停','pause','ck-square')+btn('full','全屏','expand','ck-square')+closeButton+'</div></div>'+
    '<div class="ck-showcase"><div class="ck-photo"><img class="ck-product" alt=""><div class="ck-index"></div><small class="ck-sample">AI 示意图</small><div class="ck-label"><h2 class="ck-item"></h2><strong class="ck-price"></strong></div><div class="ck-progress"></div></div>'+
     '<div class="ck-speaker"><div class="ck-actor">'+canvas+'</div><div class="ck-bubble"><div class="ck-caption" aria-live="polite"></div><div class="ck-hint"></div></div></div></div>'+
    '<div class="ck-actions">'+btn('money','多少钱','money')+btn('star','有什么特点','star')+btn('talk','问店员','talk')+btn('next','下一件','next','ck-go')+'</div>'+
    '<div class="ck-row ck-foot"><small>数字店员 · 本机试播</small>'+btn('back','修改讲解词','edit','ck-link')+'</div></div>';
   el.scrollTop=0;refreshItem()
  }
  async function fullscreen(){
   try{
    // 对话框本身不能 requestFullscreen，改用内部容器。
    if(document.fullscreenElement)await document.exitFullscreen();
    else await q('.ck-screen').requestFullscreen()
   }catch(_){el.classList.toggle('ck-fill')}
  }
  el.onclick=async e=>{
   const b=e.target.closest('[data-ck]');if(!b)return;
   const cmd=b.dataset.ck;
   if(cmd==='close'){el.close();return}
   if(cmd==='copy'){
     const field=q('#ckWords');const text=field.value;
     const manual=()=>{field.focus();field.select();b.querySelector('span').textContent='已选中'};
     if(!navigator.clipboard){manual();return}
     navigator.clipboard.writeText(text).then(()=>{b.querySelector('span').textContent='已复制'},manual);return
   }
   if(cmd==='reset'){delete product.reading;q('#ckWords').setCustomValidity('');q('#ckWords').value=intro(product);return}
   if(cmd==='start'){start();return}
   if(cmd==='back'){if(document.fullscreenElement)await fullscreen();el.classList.remove('ck-fill');setup();return}
   if(cmd==='full'){await fullscreen();return}
   if(cmd==='pause'){
    paused=!paused;
    b.outerHTML=btn('pause',paused?'继续':'暂停',paused?'play':'pause','ck-square');
    if(paused)stopVoice();else if(voice){seconds=0;readLine()}return
   }
   if(cmd==='voice'){
    voice=!voice;b.querySelector('span').textContent=voice?'关闭语音':'开启语音';
    b.title=b.querySelector('span').textContent;b.setAttribute('aria-label',b.title);
    if(voice&&paused)q('[data-ck="pause"]').click();
    else{seconds=0;readLine()}
    return
   }
   if(cmd==='next')next();else answer(cmd)
  };
  function frame(now){
   if(!el.open)return;
   const dt=Math.max(0,Math.min(1,(now-last)/1000));last=now;
   if(!paused)clock+=dt;
   if(show){
    if(!paused)seconds+=dt;
    if(now-checked>500){checked=now;if(!playable().includes(product))refreshItem()}
    if(seconds>=period)next();
    q('.ck-progress').style.transform='scaleX('+Math.min(1,seconds/period)+')'
   }
   if(now-painted>40){
    painted=now;const c=q('canvas'),ctx=c.getContext('2d');
    ctx.clearRect(0,0,c.width,c.height);ctx.save();
    drawClerk(ctx,0,0,c.width,c.height,clock,show&&!paused&&seconds<period-1.5);ctx.restore()
   }
   animation=requestAnimationFrame(frame)
  }
  setup();el.showModal();animation=requestAnimationFrame(frame)
 }
 document.addEventListener('click',e=>{if(e.target.closest('[data-act="clerkKiosk"]'))openTerminal()})
})();
