function drawClerk(c,x,y,width,height,t,talk=true){
 const s=Math.min(width/300,height/360);
 c.save();c.translate(x+width/2,y+height-360*s);c.scale(s,s);c.translate(-150,0);c.lineCap='round';c.lineJoin='round';
 function p(a,b,st,l=2){let q=new Path2D(a);if(b){c.fillStyle=b;c.fill(q)}if(st){c.strokeStyle=st;c.lineWidth=l;c.stroke(q)}}
 function o(x,y,a,b,k){c.beginPath();c.ellipse(x,y,a,b,0,0,2*Math.PI);c.fillStyle=k;c.fill()}
 function g(x,y,w,h,a,b){const f=c.createLinearGradient(x,y,w,h);f.addColorStop(0,a);f.addColorStop(1,b);return f}
 const hair=g(80,58,183,206,'#49364b','#201f39'),skin=g(84,105,158,267,'#ffdfc4','#f5ac88'),shirt=g(112,233,194,350,'#ffffff','#c5dff6'),blue=g(100,242,173,350,'#409cff','#144ac0');
 p('M67 360L63 301Q65 258 119 241L188 241Q241 237 258 293L280 360',shirt);
 p('M122 202L122 248Q152 281 182 248L182 204',g(120,220,120,262,'#d57c60','#ffcfac'));
 p('M121 235L149 263L127 280L96 245ZM182 235L152 263L173 280L206 245Z','#fff','#d8e7f4');
 p('M89 249L104 242L122 289L189 289L202 242L216 248L209 300L228 360H75L96 300Z',blue);
 o(110,300,5,5,'#ffe59d');o(199,300,5,5,'#ffe59d');
 p('M134 324L152 313L170 324V345L152 355L134 345Z M152 313V334L170 324M152 334L134 324',null,'#d0f7ff',3.2);
 c.save();c.translate(149,163+2*Math.sin(t*2.2));c.rotate(.024*Math.sin(t*1.7));c.translate(-149,-163);
 o(206,56,51,46,hair);o(209,71,42,24,'#2576e5');o(149,138,100,105,hair);
 for(const n of [57,241]){o(n,164,18,24,'#f6b690');o(n,165,9,12,'#e89176');o(n,185,5,6,'#fff3ba')}
 p('M63 133Q70 62 145 67Q225 62 236 138L231 177Q227 224 164 236Q148 241 133 236Q67 221 64 170Z',skin);
 p('M52 154Q30 36 148 31Q251 31 247 156Q214 146 194 86Q184 127 119 122Q145 112 147 92Q122 128 72 139L67 173Z',hair);
 p('M77 105Q97 56 159 56M87 112Q114 98 126 84',null,'#705265',5);
 for(let i of [-1,1]){
  let x=149+i*41;
  c.save();c.translate(x,159);
  p('M-15 -21Q0 -30 13 -23',null,'#573947',4.3);
  o(11*i,28,16,8,'#f5a18b');
  if((t+1)%3.55<.145)p('M-13 2Q0 10 13 2',null,'#482c3a',4);
  else{o(0,1,13,16,'#fffcf4');o(-1,1,10,14,'#593740');o(-1,-1,8,11,'#221e32');o(-4,-6,3.7,3.7,'#fff');o(3,6,1.8,1.8,'#fff');p('M-13 -6Q-1 -21 13 -8',null,'#302034',4)}
  c.restore()
 }
 p('M145 180Q149 184 154 180',null,'#d68b6a',2.8);
 let a=talk?4+4*Math.sin(t*16)*Math.sin(t*7):0;
 p('M132 197Q149 203 166 197Q151 '+(211+a*2)+' 132 197','#923b48','#a8474e',2.6);
 if(a>1)o(149,204+a*.55,7,2.4,'#f79593');c.restore();
 c.save();c.translate(69,331);c.rotate(.075*Math.sin(2.4*t));
 p('M36 -26Q34 10 11 23Q-16 36 -31 7L-49 -49L-14 -58L3 -26',shirt,'#c7deef',2);
 p('M-43 -49Q-49 -74 -59 -85Q-68 -100 -61 -102Q-56 -104 -48 -94L-52 -113Q-53 -122 -45 -120L-37 -99L-36 -122Q-35 -129 -29 -125L-25 -101L-20 -117Q-16 -123 -12 -117L-15 -89L-7 -96Q6 -102 2 -90L-18 -58L-18 -53Z',skin,'#eea581',1.7);
 p('M-54 -52L-14 -65L-6 -45L-46 -32Z','#fff','#c3def3');c.restore();c.restore()
}
function sayLocal(s){
 if(!window.speechSynthesis)return false;
 const voice=speechSynthesis.getVoices().find(o=>o.localService&&/^(zh|cmn)/i.test(o.lang));if(!voice)return false;
 speechSynthesis.cancel();const u=new SpeechSynthesisUtterance(s);u.voice=voice;u.lang=voice.lang;u.rate=1;speechSynthesis.speak(u);return true
}
if(window.speechSynthesis)speechSynthesis.getVoices();
const talkLine=d=>d.reading?.trim()||('您好，欢迎光临。'+(d.text.includes(d.name)?d.text:'今天介绍'+d.name+'。'+d.text)+'。'+(timed(d)?'活动条件请向店员确认。':'想了解更多，可以问问店员。'));
function clerkIcon(){const c=document.createElement('canvas');c.width=300;c.height=360;drawClerk(c.getContext('2d'),0,0,300,360,0,false);return c.toDataURL()}
const clerkImage=clerkIcon();
let nextMaking='shoot';
const making=d=>d?.making||'shoot';
function selectMaking(name){
 nextMaking=name;const d=getItem();if(!d)return;d.making=name;shot=0
}

function methodHint(d){
 const hasVideo=d.cuts?.some(f=>media[f.m].video)||media[d.m].video;
 if(making(d)==='avatar')return '适合解释套餐、服务范围和使用条件。先让顾客看清商品。';
 if(making(d)==='photo')return '一张照片也能先试做。发闪购商品视频时，请准备动态实拍。';
 if(hasVideo)return '已有实拍就直接用。选“看成片”先看效果，缺哪段再补拍。';
 if(d.base<0)return '已有照片可选“图片做视频”。需要展示过程，再跟着拍。';
 return sector===2?'拍清服务前后最有说服力。套餐内容较多，可加数字人讲解。':'手边有视频就直接选用，没有素材也可以跟着提示拍。'
}
function methods(d){return '<div><div class="methodset">'+[['跟着拍','photo','shoot'],['图片做视频','folder','photo'],['数字人讲解','spark','avatar']].map(([l,b,k])=>B('method:'+k,l,b,k===making(d)?'on':'')).join('')+'</div><small style="display:block;margin:7px 1px 0">'+methodHint(d)+'</small></div>'}
function planIntro(d){
 let custom=making(d)==='avatar';
 return '<section class="card intro flow">'+bar(H(custom?'数字店员来介绍':'用照片做一条短片'),B('showPrompt','查看拍法','book','link tiny'))+
 (custom?'<div class="reader"><img alt="数字店员" src="'+clerkImage+'"><p id="guestTalk">'+esc(d.text?talkLine(d):'请先确认商品和介绍，我来讲给顾客听。')+'</p></div>':'<div class="hero">'+picture(d,planOf(d)[0])+'<div><span class="minibadge">'+(isSample(d)?'AI 示例图':'本店素材')+'</span><b id="heroN">'+nameOf(d)+'</b></div></div>')+
 '<div class="readout"><b>建议这样做</b><br>'+(custom?'把主要画面留给商品。数字店员在旁边解释服务内容、套餐或适用条件。下一步可以改讲解词。':'用一到三张照片，配上刚才确认的介绍。你可以选先看哪个细节，工具会自动安排画面和字幕。')+'</div>'+
 note('适合先在门店屏试播。发到美团前要看本店的要求，闪购商品视频请准备动态实拍。')+
 '<div class="cta">'+B('phase:1',custom?'核对讲解词':'选照片，帮我写提示词','next','primary wide')+'</div></section>'
}
function promptText(d){
 const first=lessons[sector][d.cuts[0].kind][0];
 return '用我的素材为'+d.name+'做一条'+d.sec+'秒视频，先看'+first+'。重点说清“'+d.text+'”。'+['画面慢慢靠近','从细节慢慢拉远','保持画面不动'][d.motion||0]+'，字幕简短。保留商品原色和外观，不虚构价格、效果或赠品。'
}
function otherBoard(d){
 const avatar=making(d)==='avatar';
 return '<div class="grid"><section class="card flow">'+bar(H('画面用这三段'),B('stock','素材库','folder','link tiny'))+
 strip(d)+'<div class="viewfinder">'+picture(d,d.cuts[shot])+'</div>'+
 bar(B('bringPics','选一到三张图片','plus','btn grow'),B('albumNow','换第 '+(shot+1)+' 段','swap','btn grow'))+
 '<small>只选一张也能做。选上面的一段可以单独替换，不会影响其余两段。</small>'+note(isSample(d)?'现在用的是示例图，正式使用前请换成你的素材。':'请核对画面、拍摄授权和实物，保持主体在中间。')+'</section>'+
 '<section class="card flow">'+bar(H(avatar?'让数字人怎么说？':'提示词已经帮你写好'),B('phase:0','改介绍','edit','link tiny'))+
 (avatar?'<div class="reader"><img alt="数字店员" src="'+clerkImage+'"><p>先讲清顾客最关心的事。商品一直看得见，我在旁边帮你介绍。</p></div>'+
 '<div>'+bar('<label class="field" for="reading">店员讲解词</label>',B('listenClerk','试听','play','link tiny'))+'<textarea id="reading" maxlength="80" rows="3">'+esc(talkLine(d))+'</textarea><small id="readCount"></small></div>'+
 '<div class="row">'+B('fitReading','按字数调整时长','clock','btn grow')+B('resetReading','恢复推荐','','link tiny')+'</div>'+
 note('试听使用设备自带的中文语音。下载默认带人物和字幕。要保留声音，请在美团版“更多调整”中导入自己的录音，门店版静音。'):
 '<div class="readout" id="autoPrompt">'+esc(promptText(d))+'</div><div class="options">'+['慢慢靠近','慢慢拉远','保持不动'].map((n,i)=>option('motion',n,i,i===(d.motion||0))).join('')+'</div>'+
 '<div><label class="field" for="morePrompt">还想怎么拍？（可不填）</label><textarea rows="2" maxlength="160" id="morePrompt" placeholder="比如先看细节，慢慢拉远，做 15 秒">'+esc(d.extraPrompt)+'</textarea></div>'+
 '<small>能识别“先看细节”“先看全貌”“慢慢靠近”“拉远”“不动”和 6、10、15 秒，其他要求保留在脚本里。本机用原照片剪辑，未接入生成式视频模型。</small>')+
 '<div class="action">'+B('phase:2',avatar?'生成数字人视频':'用这些图片生成视频','spark','primary grow')+'</div></section></div>'
}
function applyDirection(d){
 const s=d.extraPrompt||'';
 if(/拉远|推远/.test(s))d.motion=1;else if(/不动|固定/.test(s))d.motion=2;else if(/靠近|推近|拉近/.test(s))d.motion=0;
 let n=/(?:^|[^\d])(6|10|15)\s*秒/.exec(s);if(n)retime(d,Number(n[1]));
 const p=/先.{0,3}细节/.test(s)?1:/先.{0,3}(全貌|整体)/.test(s)?0:-1;
 if(p>=0){let old=d.cuts[d.cover];d.cuts=orders[p].map(k=>d.cuts.find(f=>f.kind===k));d.cover=d.cuts.indexOf(old);d.plan=p}
}
function readLength(){
 const d=getItem();if(!$('#readCount'))return;
 let n=Math.max(6,Math.ceil(talkLine(d).length/3.6));
 $('#readCount').textContent='约需 '+n+' 秒，当前视频 '+d.sec+' 秒。'+(n>d.sec?'建议缩短讲解或增加时长。':'');
}
function subLine(d,t){
 const parts=talkLine(d).split(/(?<=[，。！？、])/).filter(Boolean),out=[];
 for(let p of parts){let a=Array.from(p);while(a.length){let line=a.splice(0,17).join('');if(out.length&&out.at(-1).length+line.length<16)out[out.length-1]+=line;else out.push(line)}}
 const pos=Math.min(out.length-1,Math.floor(t/d.sec*out.length));return out[pos]||d.text
}
function overlayClerk(c,d,t,tv){
 const w=c.canvas.width,h=c.canvas.height,base=Math.min(w,h),height=base*(h>w?.56:.62),width=height*.83;
 const x=w-width-0.015*w,y=h-height;
 c.save();let bg=c.createLinearGradient(w,0,x,0);bg.addColorStop(0,'#061d4d6b');bg.addColorStop(1,'#071e4000');c.fillStyle=bg;c.fillRect(x,0,w-x,h);drawClerk(c,x,y,width,height,t);
 c.fillStyle='#0a1d3ab0';c.beginPath();c.roundRect(x+.08*width,y+.86*height,width*.84,height*.104,base*.025);c.fill();c.fillStyle='white';c.font='600 '+base*.033+'px "Microsoft YaHei",sans-serif';c.textAlign='center';c.textBaseline='middle';c.fillText('数字人讲解',x+width*.5,y+height*.912);c.restore()
}
document.addEventListener('click',e=>{
 const el=e.target.closest('[data-act]');if(!el)return;
 const [a,v]=el.dataset.act.split(':'),d=getItem();
 if(a==='method'){selectMaking(v);render()}
 if(a==='bringPics')$('#picsInput').click();
 if(a==='motion'){d.motion=+v;d.extraPrompt=(d.extraPrompt||'').replace(/慢慢靠近|推近|拉近|靠近|慢慢拉远|拉远|推远|不动|固定/g,'');render()}
 if(a==='listenClerk'&&!sayLocal(talkLine(d)))toast('这台设备没有可用的本地中文语音，请看字幕或导入录音。');
 if(a==='resetReading'){delete d.reading;render()}
 if(a==='fitReading'){retime(d,Math.max(6,Math.ceil(talkLine(d).length/3.6)));render()}
 if(a==='phase'||a==='go'||a==='sector')window.speechSynthesis?.cancel()
});
document.addEventListener('input',e=>{let d=getItem();if(e.target.id==='reading'){d.reading=e.target.value;readLength()}if(e.target.id==='morePrompt')d.extraPrompt=e.target.value});
document.addEventListener('change',async e=>{
 if(e.target.id!=='picsInput')return;let files=Array.from(e.target.files);e.target.value='';if(!files.length)return;
 shot=0;const d=getItem(),n=media.length;await bringFiles(files);
 if(media.length>n&&files.length<3){for(let i=files.length;i<3;i++)setShot(d.cuts[i%files.length].m,i);render()}
});

