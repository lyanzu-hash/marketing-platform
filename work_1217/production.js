let step=0,shot=0,tracks=[];
const sampleIndex=(s,n)=>n<=2?s*3+n:12+s*2+n-3;
function shotSource(d,kind){
 if(d.base!==0||sector>=4)return d.m;
 const n=(sector===2?[3,0,4]:[0,3,4])[kind];if(!n)return d.m;
 let known=media.findIndex(m=>m.branch===sector&&m.original===n);
 if(known>=0)return known;
 let k=sampleIndex(sector,n);
 return media.push({src:sampleAssets[k],el:pics[k],video:false,poster:sampleAssets[k],original:n,branch:sector})-1
}
const plans=['整体介绍','细节优先','使用场景'],orders=[[0,1,2],[1,0,2],[2,1,0]];
const lessons=[
 [['完整外观','把当批水果放在窗边，去掉遮挡。手机与桌面成 45°，从整盒外沿缓缓推近。','四边留空，商品别出框。'],['品质细节','靠近一颗果实，轻点屏幕锁定对焦，转动半圈拍纹理和颜色。','保持自然色，不开美颜。'],['称重包装','俯拍真实称重或装盒过程，最后对准净含量标签，静止一秒。','确认称量单位、批次与包装一致。']],
 [['整体版型','手机放在腰部高度，退后让衣服完整入镜。真人展示可向前走两步，或平移拍挂装。','背景要干净，露出衣摆。'],['面料做工','靠近领口或缝线，慢慢展开一角，拍清纹理和厚薄。','不用滤镜，避免色差。'],['侧面上身','镜头固定，让试穿者侧身再转回来。挂拍时展示背面和尺码标。','确认试穿授权和可售颜色尺码。']],
 [['服务前','找固定机位，拍待处理部位。用地面标记记下站位和高度。','避开车牌、人脸和客户单据。'],['关键工序','从侧后方拍手部操作，保持安全距离，完整记录其中一个步骤。','拍本套餐实际包含的服务。'],['交付效果','回到原机位，在相同光线下拍处理后的细节，慢慢拉远。','同一对象做前后对比，说明预约条件。']],
 [['整份出餐','放到窗边，从斜上方 45° 拍完整一份，缓慢推近，让顾客看清分量。','用真实餐具，擦净盘边。'],['制作细节','在安全位置固定手机，拍翻炒、切面或夹起食材的动作，不跟着手晃。','让镜头避开油烟和蒸汽。'],['打包交付','俯拍装入外卖盒或摆上餐桌，停一秒展示实际搭配。','配菜、包装和分量与在售规格相符。']],
 [['整体场景','从入口或柜台平稳靠近，拍清商品全貌或服务空间。','清理杂物，主体居中。'],['特点证明','锁定对焦，拍材质、工艺或一个服务动作，配合一句真实卖点。','避开未经授权的人脸和单据。'],['实际使用','切换到顾客视角，拍实际效果、交付内容或使用方法。','说明规格或适用范围，避免夸大。']]
];
function steps(){return '<nav class="steps" aria-label="制作步骤">'+['确认商品','分镜跟拍','剪辑成片','发布与上屏'].map((s,i)=>B('phase:'+i,'<i>'+(i<step?I('check'):i+1)+'</i>'+s,'',i===step?'active':i<step?'done':'',i===step?'aria-current="step"':'')).join('')+'</nav>'}
const timing=s=>[Math.floor(s/3),Math.ceil(s/3),s-Math.floor(s/3)-Math.ceil(s/3)];
function retime(d,s){d.sec=s;d.cuts?.forEach((f,i)=>f.sec=timing(s)[i])}
function planOf(d){return d.cuts||orders[d.plan||0].map((kind,i)=>({kind,m:shotSource(d,kind),sec:timing(d.sec)[i],start:media[d.m].video&&media[d.m].el.duration>=d.sec?timing(d.sec).slice(0,i).reduce((x,y)=>x+y,0):0,fit:kind===1?'near':'fill',caption:''}))}
function readyCuts(d){if(!d.cuts){d.cuts=planOf(d);d.cover=0;d.plan=d.plan||0}return d.cuts}
function atTime(d,t){if(!d?.cuts)return null;let local=t;for(let [index,cut] of d.cuts.entries()){if(local<cut.sec||index===d.cuts.length-1)return {cut,index,local};local-=cut.sec}}
function caption(d,f){
 if(f.caption?.trim())return f.caption.trim();
 const labels=[['这一份有多少？','靠近看看果实的颜色和纹理','再看看包装'],['这件穿起来怎么样？','靠近看看面料和做工','侧面也看一眼'],['先看看服务前的样子','看看这一步怎么做','同一位置，再看一遍'],['一份端上来，有多少？','近看这份菜的用料','看看打包的分量'],['先看看全貌','靠近看细节','看看实际用起来的样子']][sector].slice();
 const target=easyIndex(d)===0?[2,2,1,2,2][sector]:easyIndex(d)===1?1:2;
 if(sector===0&&easyIndex(d)!==0)labels[0]='先看整份水果';
 if(sector===3&&easyIndex(d)!==0)labels[0]='今天这道菜，来看看';
 if(timed(d)&&target!==2)labels[2]='活动条件请查看详情';
 const raw=d.text.trim();labels[target]=raw.startsWith(d.name+'，')?raw.slice(d.name.length+1):raw;
 return labels[f.kind]
}
const shotStart=(d,i)=>d.cuts.slice(0,i).reduce((s,f)=>s+f.sec,0);
const picture=(d,f)=>'<img alt="" src="'+media[f.m].poster+'" style="object-position:'+(f.kind===1?'60% 45%':'50% 50%')+';transform:scale('+(f.fit==='near'?1.24:1)+')">';
function intro(d){
 const cuts=planOf(d);
 return '<section class="card intro flow">'+bar(H('选择拍摄脚本'),B('shoot','拍摄准备','photo','tiny link'))+
 '<div class="hero">'+picture(d,cuts[0])+'<div><span class="minibadge">'+(isSample(d)?'AI 示例图':'自备素材')+'</span><div><b id="heroN">'+nameOf(d)+'</b><p>'+tags[d.tag]+'　/　3 个镜头　/　'+d.sec+' 秒</p></div></div></div>'+
 '<div class="options">'+plans.map((v,i)=>option('plan',v,i,(d.plan||0)===i)).join('')+'</div>'+
 '<div class="scriptlist">'+cuts.map((f,i)=>'<div><span>0'+(i+1)+'</span><b>'+lessons[sector][f.kind][0]+'</b><small>'+f.sec+' 秒</small></div>').join('')+'</div>'+
 '<p class="muted tiny">'+['先交代全貌，再用细节证明卖点，最后拍清顾客拿到什么。','先拍顾客最关心的细节，适合展示用料、品质或工序。','先呈现交付效果，回看关键步骤，再看完整商品或服务。'][d.plan||0]+'</p>'+
 '<div class="bar biz"><h3>美团业务</h3>'+switcher()+B('rules','查看要求','book','link tiny')+'</div>'+
 '<div class="cta">'+B('phase:1',d.cuts?'继续分镜跟拍':'生成脚本，开始跟拍','photo','primary wide')+'</div></section>'
}
function studio(){
 const d=getItem();if(!step||!d)return editor();
 readyCuts(d);let head=title(['','分镜跟拍','剪辑成片','发布与上屏'][step],B('phase:0',nameOf(d)+' · '+profile.label,'edit','link tiny'))+steps();
 return head+(step===1?shootBoard(d):step===2?cutBoard(d):releaseBoard(d))
}
function phase(i){const d=getItem();if(!d){toast('请先添加商品或服务实拍');return}if(i>0&&!checkData(d)){if(step){step=0;go('edit')}return}
 if(i>0)readyCuts(d);if(!i)shot=0;modal.close();step=i;go('edit');if(i===2&&shot)jumpClip()}
function checks(f){
 const m=media[f.m],el=m.el,r=[];
 if(m.original>=0)return ['示例图，正式使用前请换成本店实拍'];
 const width=el.videoWidth||el.naturalWidth,height=el.videoHeight||el.naturalHeight;
 if(Math.min(width,height)<480)r.push('短边小于 480 像素，建议补拍高清画面');
 if(m.video&&el.duration+.05<f.start+f.sec)r.push('可用时长不足，尾帧会停留，请补拍或缩短');
 if(m.light==null){try{let c=document.createElement('canvas');c.width=48;c.height=32;let ctx=c.getContext('2d');ctx.drawImage(el,0,0,48,32);let px=ctx.getImageData(0,0,48,32).data,v=0;for(let i=0;i<px.length;i+=4)v+=.299*px[i]+.587*px[i+1]+.114*px[i+2];m.light=v/1536}catch{}}
 if(m.light<38||m.light>222)r.push('抽检帧'+(m.light<38?'偏暗，请靠近光源':'偏亮，请避开强光'));
 if(mode==='mt'&&!m.video&&route==='flash')r.push('闪购商品视频请换成动态实拍');
 return r
}
function mediaLabel(m){let e=m.el;return m.original>=0?'AI 示例':(m.video?e.duration.toFixed(1)+' 秒':'照片')+' · '+(e.videoWidth||e.naturalWidth)+'×'+(e.videoHeight||e.naturalHeight)}
function strip(d,compact=false){return '<div class="strip '+(compact?'compact':'')+'">'+d.cuts.map((f,i)=>B('shot:'+i,'<div>'+picture(d,f)+(i===d.cover?'<em>封面</em>':'')+'</div><b>'+(i+1)+' '+lessons[sector][f.kind][0]+'</b><small>'+(compact?seconds(shotStart(d,i))+'　':'')+f.sec+' 秒'+(compact?'':media[f.m].original>=0?' · 示例':checks(f).length?' · 待查':' · 实拍')+'</small>','',i===shot?'selected':'','data-clip="'+i+'"')).join('')+'</div>'}
function shootBoard(d){
 const f=d.cuts[shot],m=media[f.m],lesson=lessons[sector][f.kind],tips=checks(f),n=new Set(d.cuts.filter(o=>media[o.m].original<0).map(x=>x.m)).size;
 return '<div class="grid"><section class="card flow">'+bar(H('跟拍清单'),'<span class="pill">已选实拍 '+n+' 份</span>')+strip(d)+
 '<div class="guidebox">'+bar('<strong>镜头 0'+(shot+1)+'　'+lesson[0]+'</strong>','<b>录 '+Math.max(4,f.sec+2)+' 秒</b>')+'<p>'+lesson[1]+'</p><div>'+I('check')+lesson[2]+'</div></div>'+
 '<div>'+bar('<h3>本镜字幕</h3>',B('script','完整脚本','book','link tiny'))+'<p class="quote">'+esc(caption(d,f))+'</p></div>'+
 note('擦净镜头，双手握稳。'+(mtRatio==='16:9'?'横拿手机':'竖拿手机，保持主体居中')+'，尽量用后置 1×，前后各留一秒。成片取 '+f.sec+' 秒。')+
 '<div class="bar">'+B('phase:0','上一步','back','link tiny')+B('project','转到另一端继续','swap','link tiny')+'</div></section>'+
 '<section class="card flow">'+bar(H('本镜素材'),B('stock','从素材库选','folder','link tiny'))+
 '<div class="viewfinder">'+(m.video?'<video controls muted playsinline preload="auto" src="'+m.src+'"></video>':picture(d,f))+'</div>'+
 bar('<small>'+mediaLabel(m)+'</small>',B('redo','标记补拍','swap','link tiny'))+
 '<div class="row wrap">'+B('shootNow',m.original<0?'重新拍摄':'打开相机','photo','primary grow')+B('albumNow','相册 / 文件','plus','btn grow')+'</div>'+
 '<div class="inspect '+(tips.length||f.redo?'amber':'')+'"><b>'+(f.redo?'已标记补拍':tips.length?'检查提示':'基础检查通过')+'</b>　'+(tips.join('。')||'请回看对焦、抖动、色差和主体遮挡。')+'</div>'+
 '<div class="action">'+(shot<2?B('shot:'+(shot+1),'下一镜','next','btn grow'):'')+B('phase:2','进入剪辑','edit','primary grow')+'</div></section></div>'
}
function getScript(d){return d.name+'　'+d.sec+' 秒　'+shop+'\n'+d.cuts.map((f,i)=>{const l=lessons[sector][f.kind];return '\n镜头 '+(i+1)+'　'+l[0]+'　取 '+f.sec+' 秒\n'+l[1]+l[2]+'\n字幕　'+caption(d,f)+'\n'}).join('')}
function downloadText(s,k){const link=document.createElement('a');link.href=URL.createObjectURL(new Blob(['\ufeff'+s],{type:'text/plain;charset=utf-8'}));link.download=k+'.txt';link.click();setTimeout(()=>URL.revokeObjectURL(link.href),60000)}
function setShot(m,i=shot){const d=getItem(),f=d.cuts[i];Object.assign(f,{m,start:0,fit:'fill'});delete f.redo}
async function bringFiles(files){
 if(!files.length)return;
 const picked=files.slice(0,3-shot),errors=[],start=shot;
 if(playing)togglePlay();pop('检查实拍素材','<p>读取时长、尺寸和抽样帧亮度，文件留在此浏览器。</p>',true);
 for(let [i,file] of picked.entries()){
 const src=URL.createObjectURL(file),video=file.type.startsWith('video/'),el=video?document.createElement('video'):new Image();
 try{
 if(!/^(video|image)\//.test(file.type)||file.size>200*1048576)throw Error('需为 200 MB 以内的照片或视频');
 if(video){el.playsInline=true;el.muted=true;el.preload='auto'}
 await new Promise((ok,fail)=>{const timeout=setTimeout(()=>fail(Error('读取超时')),15000);el[video?'onloadeddata':'onload']=()=>{clearTimeout(timeout);ok()};el.onerror=()=>{clearTimeout(timeout);fail(Error('请换用浏览器能播放的 MP4 或 JPG'))};el.src=src});
 if(video&&(!Number.isFinite(el.duration)||el.duration<1))throw Error('视频时长应至少 1 秒');
 let poster=src;
 if(video){const c=document.createElement('canvas');c.width=320;c.height=Math.max(1,Math.min(640,Math.round(320*el.videoHeight/el.videoWidth)));c.getContext('2d').drawImage(el,0,0,c.width,c.height);poster=c.toDataURL('image/jpeg')}
 const m=media.push({src,el,video,poster,file,original:-1,branch:sector})-1;setShot(m,start+i);checks(getItem().cuts[start+i])
 }catch(e){URL.revokeObjectURL(src);errors.push('镜头 '+(start+i+1)+'　'+e.message)}
 }
 if(files.length>picked.length)errors.push('仅按顺序使用当前镜头至第 3 镜的文件，多余文件未导入。');
 modal.close();render();if(step===2)jumpClip();
 if(errors.length)pop('请检查素材','<p>'+errors.map(esc).join('<br>')+'</p>'+B('close','返回查看','','primary wide'));else toast('已替换 '+picked.length+' 个镜头，原素材仍可从素材库找回')
}
function stockList(){
 pop('为第 '+(shot+1)+' 镜选择素材','<p>可复用本店实拍。批量导入会从本镜起依次替换。</p>'+media.map((m,i)=>m.branch===sector?'<div class="entry"><img class="thumb" alt="" src="'+m.poster+'"><div class="grow"><small>'+mediaLabel(m)+'</small></div>'+B('useMedia:'+i,'选用','','link')+'</div>':'').join('')+B('albumNow','导入新素材','plus','btn wide'))
}


function previewPane(d,end=false){
 const mt=mode==='mt',sound=mt&&tracks[d.track]&&d.volume>0;
 return '<section class="card preview flow">'+bar(H(end?'交付预览':'成片预览'),'<div class="toggle">'+B('mode:mt','美团视频','bag',mt?'on':'')+B('mode:tv','门店屏幕','tv',mt?'':'on')+'</div>')+player()+
 '<div class="summary"><span>'+fmt(getRes())+'</span><span>'+d.sec+' 秒</span><span>'+(sound?'有声':'静音')+'</span><span>'+(isSample(d)?'含 AI 示例':'本地素材')+'</span></div>'+
 (mt?'<div class="bar biz">'+switcher()+'<div class="opt">'+Object.keys(mtSizes).filter(v=>route!=='flash'||v!=='9:16').map(v=>option('ratio',v,v.replace(':','_'),mtRatio==v)).join('')+'</div></div>':bar('<b>屏幕规格</b>','<div>'+sizeSelect('edsize',edRes)+'</div>'))+
 (end?note(mt?routes[route].short:'门店版显示店名、价格和字幕，屏幕静音轮播。')+bar(B('phase:2','返回剪辑','back','link tiny'),B('store','保存当前版本','folder','link tiny')):
 '<div class="rule"></div>'+bar('<h3>镜头时间线</h3>',B('script','查看脚本','book','link tiny'))+strip(d,true)+bar(B('phase:1','回到跟拍','back','link tiny'),B('store','保存版本','folder','link tiny')+''))+'</section>'
}
function cutBoard(d){
 const f=d.cuts[shot],m=media[f.m],song=tracks[d.track],photo=m.original>=0,warning=checks(f);
 return '<div class="grid cutting">'+previewPane(d)+'<section class="card flow">'+
 bar(H('镜头 '+(shot+1)+' · '+lessons[sector][f.kind][0]),'<div class="row">'+ic('nudge:-1','back','镜头前移',shot===0)+ic('nudge:1','next','镜头后移',shot===2)+B('stock','换素材','swap','link tiny')+'</div>')+
 bar('<small>'+mediaLabel(m)+'</small>',B('cover',d.cover===shot?'已设为封面':'设为封面',d.cover===shot?'check':'photo','link tiny'))+
 '<div class="two">'+field('cutStart','截取起点（秒）','type="number" step="0.1" min="0" value="'+f.start+'" '+(m.video?'':'disabled'))+field('cutSec','保留时长（秒）','type="number" min="1" max="30" step="1" value="'+f.sec+'"')+'</div>'+
 (warning.length?'<div class="inspect amber">'+warning.join('。')+'</div>':'')+
 '<div>'+bar('<label class="field" for="cue">本镜字幕</label>',B('defaultCue','恢复脚本','','link tiny'))+'<textarea rows="2" maxlength="36" id="cue" placeholder="'+esc(caption(d,{kind:f.kind}))+'">'+esc(caption(d,f))+'</textarea></div>'+
 bar('<h3>画面</h3>','<div class="opt">'+['fill','fit','near'].map((k,i)=>option('crop',['铺满','留边','特写'][i],k,f.fit===k)).join('')+'</div>')+
 bar('<h3>字色</h3>','<div class="row">'+['#ffda92','#aff7d8','#ffffff'].map((k,i)=>B('color:'+i,'','','color '+((d.accent||'#ffda92')===k?'chosen':''),'aria-label="'+['暖金','薄荷','白色'][i]+'" style="background:'+k+'"')).join('')+(mode==='mt'?B('clean',d.clean?'显示字幕':'隐藏文字','','link tiny'):'')+'</div>')+
 (mode==='mt'?'<div class="rule"></div>'+bar('<h3>配音与音乐</h3>',B('audioLoad',song?'换音轨':'导入音轨','plus','link tiny'))+
 (song?bar('<small class="grow ellipsis">'+esc(song.file.name)+' · '+song.duration.toFixed(1)+' 秒</small>',B('removeSound','移除','','link tiny'))+'<div class="two">'+field('audioStart','音频起点（秒）','type="number" min="0" step="0.1" value="'+d.offset+'"' )+field('audioLevel','音量（%）','type="number" min="0" max="100" value="'+d.volume+'"')+'</div>':'')+
 '<small>去除现场原声。可选用自录讲解或获授权音乐，音轨不足会补静音。'+(d.clean?' 纯画面模式会隐藏美团版字幕。':'')+'</small>':note('门店屏使用静音大字版。可在第一步修改店内价与单位。'))+
 '<div class="action">'+B('export','下载视频','save','btn')+B('phase:3','发布与上屏','next','primary grow')+'</div></section></div>'
}
function highlight(d,t){if(step!==2||page!=='edit'||!d.cuts)return;const s=atTime(d,t).index;document.querySelectorAll('[data-clip]').forEach((el,i)=>el.classList.toggle('viewing',i===s))}
function jumpClip(){const d=getItem();if(!d?.cuts||page!=='edit'||step!==2)return;elapsed=shotStart(d,shot);t0=performance.now()-elapsed*1000;prep(d,elapsed,playing);refreshPlayer(true)}
function rerun(){render();jumpClip()}
async function loadTrack(file){
 if(!file)return;let src=URL.createObjectURL(file),el=new Audio(),d=getItem();
 try{await new Promise((ok,no)=>{let tm=setTimeout(no,10000);el.onloadedmetadata=()=>{clearTimeout(tm);ok()};el.onerror=()=>{clearTimeout(tm);no()};el.src=src});
 if(!Number.isFinite(el.duration)||el.duration<=0)throw Error();
 d.track=tracks.push({file,src,duration:el.duration})-1;d.volume=70;d.offset=0;rerun();toast('音轨已加入，播放可试听')
 }catch{URL.revokeObjectURL(src);toast('无法读取音频，请使用标准 MP3 或 WAV 文件')}
}
document.addEventListener('click',e=>{
 const el=e.target.closest('[data-act]');if(!el)return;
 const [k,p]=el.dataset.act.split(':'),i=+p,d=getItem(),f=d?.cuts?.[shot];
 switch(k){
 case 'phase':phase(i);break;
 case 'plan':if(i===(d.plan||0))break;d.plan=i;if(d.cuts){const cover=d.cuts[d.cover];d.cuts=orders[i].map(kind=>d.cuts.find(o=>o.kind===kind));d.cover=d.cuts.indexOf(cover)}render();break;
 case 'shot':shot=i;rerun();if(step===1&&innerWidth<901)$('.strip')?.scrollIntoView({block:'start'});break;
 case 'script':pop('三镜拍摄脚本','<div class="scripttext">'+esc(getScript(d))+'</div>'+B('downloadScript','下载脚本','save','primary wide'));break;
 case 'downloadScript':downloadText(getScript(d),d.name+'_分镜脚本');break;
 case 'redo':f.redo=!f.redo;render();toast(f.redo?'本镜待补拍，替换素材后自动解除':'已取消补拍标记');break;
 case 'stock':stockList();break;
 case 'useMedia':setShot(i);modal.close();rerun();break;
 case 'shootNow':$('#take').click();break;
 case 'albumNow':$('#album').click();break;
 case 'nudge':{let n=shot+i;if(!d.cuts[n])return;let cover=d.cuts[d.cover];[d.cuts[n],d.cuts[shot]]=[f,d.cuts[n]];d.cover=d.cuts.indexOf(cover);shot=n;rerun();break}
 case 'cover':d.cover=shot;rerun();toast('已选择本镜起始画面');break;
 case 'defaultCue':f.caption='';rerun();break;
 case 'crop':f.fit=p;rerun();break;
 case 'color':d.accent=['#ffda92','#aff7d8','#ffffff'][i];rerun();break;
 case 'clean':d.clean=!d.clean;rerun();break;
 case 'audioLoad':$('#sound').click();break;
 case 'removeSound':delete d.track;delete d.volume;delete d.offset;rerun();break;
 }
});
document.addEventListener('input',e=>{if(e.target.id==='name'&&$('#heroN'))$('#heroN').textContent=e.target.value||'待填写名称';if(e.target.id==='cue'){getItem().cuts[shot].caption=e.target.value;refreshPlayer(true)}});
document.addEventListener('change',e=>{
 let el=e.target,d=getItem(),f=d?.cuts?.[shot],n=Number(el.value);
 switch(el.id){
 case 'album':case 'take':{let a=Array.from(el.files);el.value='';if(a.length){modal.close();bringFiles(a)}break}
 case 'sound':loadTrack(el.files[0]);el.value='';break;
 case 'cutStart':if(n<0||n>=media[f.m].el.duration||!Number.isFinite(n))toast('起点须小于原片时长');else f.start=n;rerun();break;
 case 'cutSec':if(n<1||n>30||!Number.isInteger(n))toast('每镜可保留 1 至 30 整秒');else{f.sec=n;d.sec=d.cuts.reduce((s,x)=>s+x.sec,0)}rerun();break;
 case 'audioStart':if(n<0||n>=tracks[d.track].duration)toast('起点须小于音频时长');else d.offset=n;rerun();break;
 case 'audioLevel':d.volume=Math.min(100,Math.max(0,Math.round(n)));rerun();break;
 case 'edsize':case 'route':jumpClip();break;
 }
});
function help(){pop('商家操作手册',[
 ['01　选商品','首页点“立即制作”，选商品和顾客关心的事，核对或补充几个字。工具会写好介绍，确认后点“内容对了，跟着拍”。'],
['02　跟着拍',profile.shoot+' 可打开手机相机或从电脑和相册选择视频。电脑若无相机可用文件。多选时从当前镜头依次填入。先看质量提示，再回看清晰度，拍坏了只换这一镜。'],
 ['只有照片，或想请数字人介绍','有一到三张照片，选“图片做视频”。先核对工具写好的介绍，再选图片，试着说“先看细节，做 15 秒”。要讲清套餐条款，可以改用“数字人讲解”。门店里的互动问答在“门店轮播”里打开。'],
 ['03　看成片','先从头播放，看画面和文字是否与实物一致。拍得不清楚就点“换一段”。要改字幕、选封面、换顺序或加讲解，点“更多调整”。'],
['04　两端接力','两端都能独立完成全流程。点顶部双箭头，先导出工程包，再在另一设备导入。当前页的作品、登记和播单仅本次有效，关闭或刷新前请另存视频和工程。'],
 ['05　发布到美团','先在“发布与上屏”核实门店、目标和权限。下载视频，进入对应商家后台上传、关联、提交，回到工作台手动登记审核和顾客端实显。模拟发布仅用于培训。'],
 ['06　让门店屏循环播放','选屏幕尺寸，确认价格、活动期限和静音字幕，加入轮播。在“门店轮播”排序、绑定演示屏并投屏。外接显示器可打开播放窗口全屏。调价或缺货后请更新播单并再次投屏。'],
 ['07　请本地运营复盘','记录版本、前后同口径天数、可见的曝光与销量，标记同期价格、库存和活动变化。准备实拍和脱敏截图，请本地运营协助检查。']
 ].map(([h,p],i)=>'<details '+(i?'':'open')+'><summary>'+h+'</summary><p>'+p+'</p></details>').join('')+B('rules','查阅当前业务要求','book','link'))}

