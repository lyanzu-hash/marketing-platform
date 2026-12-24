

const hostAssets=/*HOST_MEDIA*/;
const [hPhoto,hShapes,hMotion]=hostAssets.slice(0,3).map(s=>{const p=new Image();if(s)p.src=s;return p}), hTakes=hostAssets[3].map(([text,b])=>{const raw=atob(b),p=new Uint8Array(raw.length);for(let i=0;i<raw.length;i++)p[i]=raw.charCodeAt(i);return {text,pcm:new Int16Array(p.buffer)}}),hColors=['#ffffff','#ffda70','#83f4ec','#ff99b8','#b9a6ff','#b7f395','#ffc699','#fff2a4','#85cfff','#acfff4','#eee2ff','#ffd4cd'];
const hCue=(n,t)=>{let start=0;for(let [i,r] of n.rows.entries()){if(t<start+r.duration||i===n.rows.length-1)return {i,r,start};start+=r.duration}};
const hTotal=n=>n.rows.reduce((s,r)=>s+r.duration,0);
const hLookup=s=>hTakes.findIndex(k=>k.text===s.trim());
const hRate=n=>[.9,1,1.12][n.speed];
const hStyle=()=>({font:0,size:18,align:'center',color:0});
const hRow=(text,style=hStyle())=>({text,style,duration:2.3});
function defaultHost(d){
 let texts=sector<4&&d.base===0&&seed[0][0]===d.name&&(!d.userText||d.text===['鲜摘草莓，每盒净含量 250 克','米白针织衫，可选尺码 M','车身清洗，车身外洗，含泡沫清洗和冲水','辣椒炒肉，螺丝椒、蒜瓣与薄切猪肉'][sector])?hTakes.slice([0,8,12,16][sector],[4,12,16,20][sector]).map(x=>x.text):['今天想给大家介绍'+d.name+'。',d.text,'详情可以问店员。'];
 return {rows:texts.map(s=>hRow(s)),speed:1,music:0,insert:false,hidden:false,preset:true,env:[]}
}
function hAudio(n){
 const rate=22050,tempo=hRate(n),idx=n.rows.map(r=>hLookup(r.text));
 n.preset=idx.every(i=>i>=0&&hTakes[i].pcm.length);
 let length=0;
 for(const [i,r] of n.rows.entries()){const k=idx[i],sec=k<0?Math.max(1,(r.text.length+1)*.215):hTakes[k].pcm.length/rate;
  r.duration=Math.round(rate*sec/tempo)/rate;length+=Math.round(r.duration*rate)}
 n.env=[];if(!n.preset)return null;
 const buf=new ArrayBuffer(length*2+44),view=new DataView(buf),dst=new Int16Array(buf,44);
 const asc=(i,str)=>[...str].forEach((k,j)=>view.setUint8(i+j,k.charCodeAt(0)));
 asc(0,'RIFF');view.setUint32(4,36+length*2,true);asc(8,'WAVEfmt ');view.setUint32(16,16,true);view.setUint16(20,1,true);view.setUint16(22,1,true);view.setUint32(24,rate,true);view.setUint32(28,rate*2,true);view.setUint16(32,2,true);view.setUint16(34,16,true);asc(36,'data');view.setUint32(40,2*length,true);
 let pos=0;for(let [i,r] of n.rows.entries()){
  const pcm=hTakes[idx[i]].pcm;for(let j=0;j<Math.round(r.duration*rate);j++)dst[pos++]=pcm[Math.min(pcm.length-1,Math.floor(j*tempo))]
 }
 for(let i=0;i<length;i+=490){let v=0;for(let k=i;k<Math.min(length,i+490);k++)v+=dst[k]**2;n.env.push(Math.min(255,Math.round(Math.sqrt(v/490)*.15)))}
 if(n.music){const scale=n.music===1?[262,329.6,392,523.25,440,392,330,294]:[294,370,440,494,440,370,330,247],sp=n.music===1?.43:.31;
 for(let i=0;i<length;i++){let t=i/rate,v=t%sp,f=scale[Math.floor(t/sp)%8];let a=Math.min(1,v*110)*Math.exp(-7*v)*Math.min(1,(length-i)/15000);dst[i]=Math.max(-32767,Math.min(32767,dst[i]+a*(Math.sin(6.283*t*f)+.27*Math.sin(12.566*t*f))*1150))}}
 return new File([buf],'数字人口播.wav',{type:'audio/wav'})
}
const hMask=document.createElement('canvas');hMask.width=510;hMask.height=560;
function hostFrame(c,d,t){
 const n=d.narration,{i,r,start}=hCue(n,t),w=c.canvas.width,h=c.canvas.height,total=hTotal(n),s=Math.min(w/941,h/1672),wide=w/h>0.86;
 c.save();c.fillStyle='#181421';c.fillRect(0,0,w,h);
 if(!hPhoto.naturalWidth){c.restore();return}
 const heroW=wide?h*.70:w,scale=wide?heroW/941:Math.max(w/941,h/1672),left=wide?w-heroW:(w-941*scale)*.5,top=wide?-h*.05:0;
 const tile=d.cuts?.[(i+2)%3]||{m:d.m},pic=media[tile.m],img=pic.el;
 if(wide){const sw=img.naturalWidth||img.videoWidth,sh=img.naturalHeight||img.videoHeight,ss=Math.max(left/sw,h/sh);if(sw&&sh)c.drawImage(img,(left-ss*sw)*.5,(h-ss*sh)*.5,ss*sw,ss*sh)}
 c.save();c.translate(left,top);c.scale(scale,scale);c.drawImage(hPhoto,0,0,941,1672);
 const k=hLookup(r.text),instant=(t-start)*hRate(n);
 if(t<total&&k>=0&&k<=3&&hMotion.naturalWidth){
  const offset=hTakes.slice(0,k).reduce((a,b)=>a+b.pcm.length/22050,0);
  const f=Math.min(109,Math.floor((offset+instant)*12)),b=hMask.getContext('2d');b.clearRect(0,0,510,560);
  b.save();b.drawImage(hMotion,(f%10)*256,Math.floor(f/10)*256,256,256,-41,-16,592,592);b.globalCompositeOperation='destination-in';
  const m=b.createRadialGradient(257,408,52,257,408,156);m.addColorStop(0,'#fff');m.addColorStop(.3,'#fffffff5');m.addColorStop(1,'#fff0');b.fillStyle=m;b.fillRect(0,0,510,560);b.restore();c.drawImage(hMask,219,178)
 }else if(t<total&&hShapes.naturalWidth){
  const v=n.preset?n.env[Math.min(n.env.length-1,Math.floor(t*45))]||0:140*Math.abs(Math.sin(instant*15)),cycle=Math.floor(instant*7.7)%7,num=v<18?0:v<52?1:v>181?3:[2,1,4,2,3,5,1][cycle];if(num)hSprite(c,num,false)
 }
 const blink=t%3.61;if(blink>1.81&&blink<2.015&&hShapes.naturalWidth)hSprite(c,blink<1.865||blink>1.965?8:7,true);
 c.restore();
 if(!wide&&(n.insert&&i>0&&i<n.rows.length-1)){const iw=w*.37,ih=iw*.72,x=w-iw-w*.046,y=h*.52,sw=img.naturalWidth||img.videoWidth,sh=img.naturalHeight||img.videoHeight,ss=Math.max(iw/sw,ih/sh);
 if(sw&&sh){c.save();c.beginPath();c.roundRect(x,y,iw,ih,w*.021);c.strokeStyle='white';c.lineWidth=w*.008;c.stroke();c.clip();c.drawImage(img,x+(iw-ss*sw)/2,y+(ih-ss*sh)/2,ss*sw,ss*sh);c.restore()}}
 const unit=Math.min(w,h),f=unit*.031;c.font='500 '+f+'px "Microsoft YaHei",sans-serif';c.textAlign='right';c.fillStyle='#0006';c.beginPath();c.roundRect(w-unit*.304,unit*.043,unit*.26,unit*.056,unit*.012);c.fill();c.fillStyle='white';c.fillText('AI 生成示例',w-unit*.067,unit*.082);
 if(!n.hidden){
 let style=r.style,z=unit*style.size/298;c.font=(style.font===2?'600 ':'750 ')+z+'px '+['"Microsoft YaHei","PingFang SC",sans-serif','"SimSun","Songti SC",serif','"KaiTi","STKaiti",serif'][style.font];
 let lines=[],row='';for(let a of [...r.text]){if(c.measureText(row+a).width>w*.87&&row){lines.push(row);row=''}row+=a}if(row)lines.push(row);
 const align=style.align,x=align==='left'?w*.07:align==='right'?w*.93:w/2;
 c.lineJoin='round';c.textAlign=align;c.textBaseline='middle';c.strokeStyle='#18141ad9';c.lineWidth=z*.16;c.fillStyle=hColors[style.color];let y=h*(wide?.75:.732)-z*.55*(lines.length-1);
 if(lines.length>3)y=Math.max(h*.53,y);
 for(let [j,l] of lines.entries()){let yy=y+z*1.25*j;c.strokeText(l,x,yy);c.fillText(l,x,yy)}
 }
 c.restore()
}
function hSprite(c,num,eyes){
 const b=hMask.getContext('2d');b.clearRect(0,0,510,560);b.save();
 b.drawImage(hShapes,(num%3)*418,Math.floor(num/3)*418,418,418,74,6,352,352);
 b.globalCompositeOperation='destination-in';let g=b.createRadialGradient(255,eyes?100:274,eyes?50:57,255,eyes?100:274,eyes?134:94);g.addColorStop(0,'white');g.addColorStop(1,'#fff0');b.fillStyle=g;
 if(eyes){b.beginPath();b.ellipse(255,100,129,33,0,0,Math.PI*2);b.fill()}else b.fillRect(0,218,510,169);
 b.restore();c.drawImage(hMask,220,340)
}
function speakerPlan(d){return '<section class="card flow">'+H('数字人口播')+'<div class="row"><img src="'+hostAssets[0]+'" alt="主播" style="width:32%;border-radius:14px"><div class="grow">'+esc(d.narration?.rows?.map(r=>r.text).join('')||d.text)+'</div></div>'+B('hostEdit','编辑口播稿','edit','primary wide')+note('内置样片可听到声音。自由改稿后可看字幕和排版。')+'</section>'}
function hostPage(d){return title('数字人口播',B('hostEdit','修改口播','edit','link'))+steps()+'<div class="grid">'+previewPane(d,true).replace('data-act="phase:2"','data-act="hostEdit"').replace('返回剪辑','修改口播')+'<section class="card flow">'+H('看看主播怎么讲')+d.narration.rows.map((r,i)=>'<div class="entry"><span class="pill">'+(i+1)+'</span>'+esc(r.text)+'</div>').join('')+note(d.narration.preset?'内置口播样片可以有声下载。门店轮播默认静音，请检查字幕。':'改稿后演示字幕和版式，下载为静音预览。')+B('hostEdit','逐句修改','edit','btn wide')+'<div class="action">'+B('export','下载视频','save','btn')+B('phase:3','去发视频','next','primary grow')+'</div></section></div>'}


function openSpeaker(){
 const source=getItem();if(!source){toEditor();toast('先选一件商品或一张实拍，再来写口播稿。');return}
 if(playing)togglePlay();modal.close();const d=snap(source);easyInit(d);readyCuts(d);
 let n=d.narration||defaultHost(d),selected=0,link=true,at=0,audio=null,running=false,stamp=0,raf,clip=null;
 d.narration=n;const box=document.createElement('dialog');box.id='voiceBox';box.dataset.tab='0';document.body.appendChild(box);
 const find=s=>box.querySelector(s),btn=(a,t,cl='',props='')=>'<button type="button" data-v="'+a+'" class="'+cl+'" '+props+'>'+t+'</button>',toggle=(id,txt,state)=>'<label><input type="checkbox" id="'+id+'" '+(state?'checked':'')+'> '+txt+'</label>';
 box.innerHTML='<div class="vh"><div class="vr"><span class="logo">'+I('play')+'</span><h2>数字人口播</h2><span class="pill">口播试做</span></div>'+btn('cancel',I('close'),'icon','aria-label="关闭"')+'</div>'+
 '<div class="vcols"><div class="vcol vleft"><div class="vtop"><h3>口播稿</h3>'+btn('reset',I('swap')+' 恢复推荐稿','link tiny')+'</div><div class="vproduct">'+thumb(d)+'<div><b>'+nameOf(d)+'</b><small>'+esc(shop)+' · '+profile.label+'</small></div></div><div class="vlist"></div><div class="vbt">'+btn('add','＋ 加一句')+btn('remove','删除本句')+btn('up','上移')+'</div><div class="vvoice">'+btn('alternate','换个说法','link tiny')+'<p class="vdesc" style="margin:6px 0 0">点选一句就能改。分量、价格和活动时间要跟店里一致。</p></div></div>'+
 '<div class="vcenter"><div class="vfilm"><canvas width="540" height="960" aria-label="口播视频预览"></canvas></div><div class="vplay">'+btn('play',I('play'),'','aria-label="播放口播"')+'<span id="vnow">00:00</span><input aria-label="口播进度" id="vseek" type="range" min="0" max="1000" value="0"><span id="vtotal"></span></div><div class="vmute"><span>竖屏 9∶16</span>'+toggle('vcap','显示字幕',!n.hidden)+'</div></div>'+
 '<div class="vphone">'+btn('script','口播稿','sel')+btn('style','改稿与字幕')+'</div><div class="vcol vright"></div></div>'+
 '<div class="vb"><small id="vmsg"></small><div class="vr">'+btn('cancel','取消','btn')+btn('save','保存口播','primary')+'</div></div>';
 const cv=find('canvas'),ctx=cv.getContext('2d'),time=t=>'00:'+String(Math.floor(t)).padStart(2,'0');

 // This brief belongs to the working copy. Voice playback uses only n.rows.
 const briefPanel=document.createElement('section');
 briefPanel.className='creation-note';
 briefPanel.innerHTML='<label for="vh-prompt">数字主播提示词</label>'+
   '<textarea id="vh-prompt" rows="5" maxlength="4096" placeholder="写下主播的语气、画面与讲解重点"></textarea>'+
   '<div><button type="button" data-vh-copy>复制提示词</button> <button type="button" data-vh-reset>恢复推荐词</button></div>'+
   '<small>随口播保存为创作备忘。实际朗读和字幕使用下方口播稿。</small>'+
   '<small role="status" aria-live="polite"></small>';
 find('.vlist').before(briefPanel);
 const briefText=find('#vh-prompt'),briefStatus=briefPanel.querySelector('[role=status]');
 const recommendBrief=()=>[
   '为「'+shop+'」的「'+d.name+'」制作竖屏口播短片。主播面向镜头，用自然、清楚的语气介绍商品或服务。',
   n.insert?'讲到商品时展示本店素材。':'保持主播正面画面。',
   n.hidden?'画面不加字幕。':'逐句配上易读的字幕。',
   '讲解内容以商家核实的口播稿为准。\n'+n.rows.map(r=>r.text.trim()).filter(Boolean).join(' ')
 ].join('');
 // The recommendation and manual changes are scoped to this editor's own working copy.
 let previousBrief=recommendBrief();
 briefText.value=d.videoPrompt?.trim()?d.videoPrompt:previousBrief;
 function syncBrief(){
    const next=recommendBrief();
    if(next===previousBrief)return;
    const manual=briefText.value;
    const merged=manual===previousBrief?next:mergeMerchantPrompt(previousBrief,manual,next);
    previousBrief=next;
    if(merged!==manual){
       briefText.value=merged;
       briefStatus.textContent='已同步口播内容。';
    }
 }
 briefText.oninput=()=>{briefStatus.textContent=''};
 find('[data-vh-reset]').onclick=()=>{
    previousBrief=recommendBrief();briefText.value=previousBrief;briefStatus.textContent='已按当前口播稿恢复推荐词。';
 };
 find('[data-vh-copy]').onclick=async()=>{
    if(!briefText.value.trim()){briefText.focus();briefStatus.textContent='请填写提示词。';return}
    try{await navigator.clipboard.writeText(briefText.value);briefStatus.textContent='已复制提示词。'}
    catch{briefText.focus();briefText.select();briefStatus.textContent='已选中提示词，请手动复制。'}
 };
 function saveBrief(){
   d.videoPrompt=briefText.value.trim()||recommendBrief();
   if(!d.videoDirection?.trim())d.videoDirection='画面与风格｜数字主播正面讲解，竖屏 9∶16';
 }
 function refresh(){
  syncBrief();
  clip=hAudio(n);find('#vtotal').textContent=time(Math.ceil(hTotal(n)));
  find('#vmsg').textContent=n.preset?'内置普通话样音 · 点击播放，核对声音和字幕。':'自写稿仅演示字幕和排版。可用本机中文语音试听，下载为静音预览。';
 }
 function mark(){find('.vlist').innerHTML=n.rows.map((r,i)=>btn('row'+i,'<i>'+(i+1)+'</i><span>'+esc(r.text||'请填一句介绍')+'<small>'+r.duration.toFixed(1)+' 秒</small></span>',i===selected?'cur':'')).join('')}
 function before(i){return n.rows.slice(0,i).reduce((s,r)=>s+r.duration,0)}
 function paintNow(){
  hostFrame(ctx,d,at);find('#vnow').textContent=time(at);find('#vseek').value=Math.round(1000*at/hTotal(n));
  if(running){let ix=hCue(n,at).i;box.querySelectorAll('.vlist button').forEach((b,j)=>b.classList.toggle('cur',ix===j))}
 }
 function setting(){const r=n.rows[selected],s=r.style;
  const opts=(id,arr,now)=>'<select aria-label="'+id+'" id="'+id+'">'+arr.map((v,i)=>'<option value="'+i+'" '+(now===i?'selected':'')+'>'+v+'</option>').join('')+'</select>';
  find('.vright').innerHTML='<div class="vtop"><h3>第 '+(selected+1)+' 句</h3>'+btn('listen',I('play')+' 听这一句','link tiny')+'</div><textarea id="vtext" rows="2" aria-label="口播稿文字" maxlength="60">'+esc(r.text)+'</textarea>'+
  '<div class="vtop"><span class="vdesc" id="vcount">'+r.text.length+' / 60</span>'+toggle('vlink','样式应用到全部',link)+'</div>'+
  '<div class="vlabel">字幕样式</div><div class="vtop">'+opts('vfont',['清晰黑体','典雅宋体','手写楷体'],s.font)+'<div class="vr">'+btn('minus','−','icon','aria-label="缩小字号"')+'<b style="min-width:29px;text-align:center">'+s.size+'</b>'+btn('plus','＋','icon','aria-label="放大字号"')+'</div></div>'+
  '<div class="vbt">'+['left','center','right'].map((p,i)=>btn(p,['靠左','居中','靠右'][i],p===s.align?'sel':'')).join('')+'</div><div class="vcolor">'+hColors.map((v,i)=>btn('c'+i,'字',i===s.color?'sel':'','style="color:'+v+'" aria-label="字幕颜色 '+(i+1)+'"')).join('')+'</div>'+
  '<div class="vvoice"><div class="vtop"><b>声音</b><small>普通话 · 女声</small></div><div class="vbt">'+['慢一点','正常语速','快一点'].map((v,i)=>btn('rate'+i,v,n.speed===i?'sel':'')).join('')+'</div></div>'+
  '<div class="vvoice"><div class="vtop"><b>背景音乐</b>'+opts('vmusic',['不用音乐','轻柔','轻快'],n.music)+'</div><div style="margin-top:12px">'+toggle('vimg','中间两句配商品图',n.insert)+'</div></div>'
 }
 function stop(){
  cancelAnimationFrame(raf);if(audio){audio.pause();URL.revokeObjectURL(audio.src);audio=null}if(running)window.speechSynthesis?.cancel();running=false;find('[data-v=play]').innerHTML=I('play')
 }
 function run(single=false){
  if(running&&!single){stop();selected=hCue(n,at).i;mark();setting();return}stop();if(single)at=before(selected);else if(at>=hTotal(n)-.06)at=0;
  let begin=at,end=single?at+n.rows[selected].duration:hTotal(n);
  if(clip){audio=new Audio(URL.createObjectURL(clip));audio.currentTime=at;audio.play().catch(()=>{if(running)find('#vmsg').textContent='声音未能播放，请再点一次。'})}
  else if(!sayLocal(single?n.rows[selected].text:n.rows.slice(hCue(n,at).i).map(r=>r.text).join('。')))find('#vmsg').textContent='这台设备没有本地中文语音。可预览字幕，恢复推荐稿后能听样音。';
  running=true;find('[data-v=play]').innerHTML=I('pause');stamp=performance.now();
  function next(now){if(!running)return;at=audio&&!audio.ended?audio.currentTime:begin+(now-stamp)/1000;if(at>=end-.025||audio?.ended){stop();at=single?before(selected):0;selected=hCue(n,at).i;mark();setting();paintNow();return}paintNow();raf=requestAnimationFrame(next)}raf=requestAnimationFrame(next)
 }
 function focusRow(i){stop();selected=i;refresh();at=before(i);mark();setting();paintNow()}
 function style(key,value){stop();for(let [i,r] of n.rows.entries())if(link||i===selected)r.style[key]=value;setting();paintNow()}
 function tab(v){box.dataset.tab=v;find('[data-v=script]').classList.toggle('sel',v===0);find('[data-v=style]').classList.toggle('sel',v===1);find('.vcols').scrollTop=0}
 function dismiss(){stop();box.close();box.remove()}
 box.oncancel=e=>{e.preventDefault();dismiss()};
 box.oninput=e=>{const v=e.target;if(v.id==='vtext'){stop();n.rows[selected].text=v.value;refresh();at=before(selected);find('#vcount').textContent=v.value.length+' / 60';mark();paintNow()}
 if(v.id==='vseek'){stop();at=hTotal(n)*v.value/1000;selected=hCue(n,at).i;mark();setting();paintNow()}};
 box.onchange=e=>{const v=e.target;if(v.id==='vlink'){link=v.checked;if(link){for(const r of n.rows)r.style={...n.rows[selected].style}}}
 if(v.id==='vcap')n.hidden=!v.checked;if(v.id==='vimg')n.insert=v.checked;syncBrief();
 if(v.id==='vfont')style('font',+v.value);if(v.id==='vmusic'){n.music=+v.value;focusRow(selected)}paintNow()};
 box.onclick=e=>{
 const k=e.target.closest('[data-v]')?.dataset.v;if(!k){if(e.target===cv)run();return}
 const r=n.rows[selected];if(k==='cancel')return dismiss();if(k==='play')return run();if(k==='listen')return run(true);
 if(k==='script'||k==='style')return tab(k==='script'?0:1);
 if(k.startsWith('row')){focusRow(+k.slice(3));if(find('.vphone').offsetWidth)tab(1);return}
 if(k==='reset'){n=d.narration=defaultHost(d);find('#vcap').checked=true;return focusRow(0)}
 if(k==='alternate'){const j=hLookup(r.text);if(j>=0&&j<8)r.text=hTakes[(j+4)%8].text;else r.text=r.text.replace(/[。！？]$/,'')+'。';focusRow(selected);if(find('.vphone').offsetWidth)tab(1);return}
 if(k==='up'&&selected>0){n.rows.splice(selected,1);n.rows.splice(selected-1,0,r);return focusRow(selected-1)}
 if(k==='remove'&&n.rows.length>1){n.rows.splice(selected,1);return focusRow(Math.min(selected,n.rows.length-1))}
 if(k==='add'&&n.rows.length<16){n.rows.splice(selected+1,0,hRow('',{...r.style}));focusRow(selected+1);tab(1);find('#vtext').focus();return}
 if(k==='plus'||k==='minus')return style('size',Math.min(32,Math.max(12,r.style.size+(k==='plus'?1:-1))));
 if(['left','center','right'].includes(k))return style('align',k);
 if(/^c\d+$/.test(k))return style('color',+k.slice(1));if(k.startsWith('rate')){n.speed=+k.slice(4);return focusRow(selected)}
 if(k==='save'){
  if(n.rows.some(r=>!r.text.trim())||n.rows.reduce((a,r)=>a+r.text.length,0)>240||hTotal(n)>90){find('#vmsg').textContent='每句都要有文字，整篇不超过 240 字、90 秒。';return}
  stop();refresh();saveBrief();d.making='speaker';d.narration=snap(n);retime(d,Math.max(3,Math.ceil(hTotal(n))));d.clean=false;d.volume=100;d.offset=0;
  if(!clip){let a=new Uint8Array(44+Math.round(hTotal(n)*44100));const v=new DataView(a.buffer);for(const [i,s] of [[0,'RIFF'],[8,'WAVEfmt '],[36,'data']])for(let j=0;j<s.length;j++)a[i+j]=s.charCodeAt(j);v.setUint32(4,a.length-8,true);v.setUint32(16,16,true);v.setUint16(20,1,true);v.setUint16(22,1,true);v.setUint32(24,22050,true);v.setUint32(28,44100,true);v.setUint16(32,2,true);v.setUint16(34,16,true);v.setUint32(40,a.length-44,true);clip=new File([a],'字幕试排.wav',{type:'audio/wav'});d.volume=0}
  d.track=tracks.push({src:URL.createObjectURL(clip),file:clip,duration:hTotal(n)})-1;d.id=nextId++;d.uid=d.id;sel=items.push(d)-1;step=2;shot=0;mode='tv';edRes='720x1280';dismiss();addRecord(d,mode,edRes);go('edit');toast('已在我的作品里另存口播版本')
 }
 };
 box.showModal();focusRow(0);Promise.all([hPhoto.decode(),hShapes.decode(),hMotion.decode()]).then(paintNow).catch(()=>paintNow())
}
document.addEventListener('click',e=>{if(e.target.closest('[data-act="hostEdit"]'))openSpeaker()});

