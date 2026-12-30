// Covers are editorial artwork only. Only the merchant's own files enter a request.
const industryGallery=(()=>{
 const sectors=['生鲜果蔬','服饰零售','生活服务','餐饮','通用','宠物用品'];
 // Preserve stored industry IDs, with the generic tab last in the gallery.
 const tabOrder=[0,1,2,3,5,4];
 const plans=[
  ['切开这一口','果肉微距',6,'低角度侧逆光，水珠沿着果皮滑落','顺着刀口切到刚打开的果肉，保留真实纹理','镜头拉开，清爽的切块整齐摆盘'],
  ['今天刚到店','果园到货',10,'从木箱边缘掠过，晨光照亮果皮','一双手挑出一颗果实慢慢转动','拉远展示码放整齐的当日货架'],
  ['一盒装多少','包装实拍',8,'俯拍一颗颗果子落入透明盒','转到侧面，拍清果径、装量和盒子高度','手指扣上盒盖，定格完整包装，不虚构重量'],
  ['摊前挑好菜','鲜蔬选购',9,'沿着菜摊平移，光落在新鲜叶面','手指轻轻拨开叶片，展示菜梗和叶脉','自然光下拿起完整一把，展示实际大小'],
  ['迎风走两步','上身动态',10,'从鞋尖上摇至整身造型，不露脸','跟拍走动和转身，捕捉衣摆的自然垂坠','侧身停步，定格肩线和轮廓'],
  ['靠近看织法','面料细节',7,'柔光掠过针织纹理，浅景深微距','指尖轻拉袖口，拍出回弹和收边','退到平铺全貌，保持真实颜色'],
  ['一只包的搭配','穿搭灵感',12,'俯拍留白桌面，包袋先入画','用动作衔接，相继摆入服饰与搭配单品','慢慢推向配饰和皮面细节，色调统一'],
  ['鞋履细节巡礼','新品展示',8,'低机位环绕鞋头，突出鞋型','微距沿鞋带、缝线移至鞋底','侧光照亮整双鞋，留出干净背景'],
  ['泡沫冲开的瞬间','洗车护理',9,'固定机位拍车头，车牌避开镜头','高压水流横向冲开泡沫，水珠四溅','回到相同位置展示漆面真实反光'],
  ['发丝的光泽','造型设计',10,'侧后方拍梳子分开头发，不露脸','跟随吹风机和滚梳带出弧度','背面缓慢转头，发丝自然回落'],
  ['清洁看得见','家居清洁',12,'侧光下展示布面纹理和实际污渍','吸头沿一个方向平稳推进，拍摄清洁过程','同角度拍清洁后的布面，保留真实纹理'],
  ['指尖的小变化','美甲工艺',8,'微距拍刷头蘸取甲油','笔尖细细勾出纹样，聚焦操作手法','手指在柔光下轻转，展示完成后的图案'],
  ['猛火爆炒出锅','后厨实拍',8,'侧后方贴近灶台，只拍手、锅铲和炒锅','大火颠锅，火光短暂升腾，食材自然翻起','顺着落锅动作切到白盘成品，热气轻拂'],
  ['咖啡的分层','饮品制作',8,'玻璃杯特写，冰块碰撞','浓缩咖啡缓缓流入牛奶，拍摄旋涡和分层','镜头缓缓拉开，杯壁水珠闪光'],
  ['刚出炉的酥脆','烘焙出炉',10,'暖光里将烤盘从烤箱拉出','手指轻掰酥皮，薄片落下，露出内部层次','对焦刚掰开的面包和酥皮纹理'],
  ['一桌人的热闹','聚餐场景',12,'从沸腾的锅底特写开场','筷子夹起食材涮入锅中，蒸汽掠过','镜头升高，俯拍桌上菜品和围坐的手'],
  ['从街角到店门','到店路线',10,'从门店所在街道平稳向前移动','靠近招牌与入口，保留真实街景','推门切到店内视角，展示进店第一眼'],
  ['打开一份惊喜','礼盒开箱',8,'丝带从画面中央缓慢解开','正上方拍摄打开盒盖的动作','拉近展示实际内含物与包装细节'],
  ['手作的一刻','匠心工艺',12,'聚焦手边的原料与工具','跟随手指的动作，展现整理、制作和包装','定格双手递出成品的瞬间'],
  ['逛一圈我的店','空间导览',15,'从入口开始，沿真实动线缓缓前进','在特色陈列或服务区域短暂停留','以店内全景收尾，保持空间格局真实'],
  ['猫碗的高度刚好吗','高脚猫碗',8,'侧面拍清陶瓷猫碗的碗沿和底座','俯拍猫粮落进碗里，展示碗口和深度','侧拍猫咪进食，带上猫碗和身体的相对高度'],
  ['小猫盯上了羽毛','逗猫棒玩具',6,'近拍羽毛，带出猫咪专注的眼神','跟着逗猫棒移动，抓住猫爪伸出的瞬间','拉远拍下猫咪在地毯上和主人玩耍'],
  ['带狗狗出门散步','胸背带与牵引绳',10,'俯拍展开的胸背带和配套牵引绳','特写牵引扣与胸背带的连接处','低机位跟拍狗狗散步，展示胸背带穿戴效果'],
  ['钻进猫窝打个盹','毛绒宠物窝',9,'侧光近拍手掌轻压窝沿，展示绒面纹理','拍猫咪踩过窝沿、走进猫窝','拉远拍猫咪蜷卧的全景，看清窝内空间']
 ];
 const previews=/*PREVIEW_DATA*/[];
 function artURL(src,mime='image/png'){
   const raw=atob(src.split(',')[1]);
   const pixels=new Uint8Array(raw.length);
   for(let i=0;i<raw.length;i++)pixels[i]=raw.charCodeAt(i);
   return URL.createObjectURL(new Blob([pixels],{type:mime}));
 }
 const sheet=artURL('/*INDUSTRY_ART*/');
 const petSheet=artURL('/*PET_ART*/');
 const story=artURL('/*HOME_STORY*/');
 const icons='/*HOME_ICONS*/';
 const features=[
   ['西瓜切开的一刻，拍出清甜多汁','先拍整瓜上的水珠，再拍切开的果肉，最后用一盘鲜切西瓜收尾。'],
   ['风衣好不好穿，走两步就知道','先展示全身搭配，跟拍走动时的衣摆，最后拍清肩线和版型。'],
   ['洗车前后，同一个角度看变化','从车灯上的泡沫开始，跟随水流冲洗，回到原位拍清车身光泽。'],
   ['一道小炒，拍出刚出锅的锅气','从锅铲翻炒切到大火颠锅，最后用刚出锅的牛肉特写留住食欲。'],
   ['从街角出发，带顾客走进你的店','先交代沿街门面，跟着推门的动作走进店里，停在最有特色的一角。']
 ];
 function applyPlan(i){
   const [title,tag,sec,...steps]=plans[i];
   select?.('按「'+title+'」的思路制作一条'+sec+'秒视频。'+steps.join('，')+'。以我的商品和素材为准。');
 }
 function tools(root){
   const panel=root.querySelector('.home-tools');
   panel.style.setProperty('--tool-art','url("'+icons+'")');
   const names=['智能成片','图生视频','数字人','门店轮播'];
   const notes=['自动剪辑，快速成片','让商品图片动起来','用数字人讲解商品','制作店内大屏轮播内容'];
   const icon=i=>'<span class="ig-icon" aria-hidden="true" style="background-position:'+i*25+'% 50%"></span>';
   ['remix','video','speak','queue'].forEach((k,i)=>{
     const b=panel.querySelector('[data-start="'+k+'"]');
     if(!b)return;
     b.setAttribute('aria-label',names[i]);
     b.innerHTML=icon(i)+'<span class="ig-tool-label"><strong>'+names[i]+'</strong><small>'+notes[i]+'</small></span>'+I('next');
   });
   const lib=panel.querySelector('.v3-hometemplate');
   lib.querySelector('.te-icon')?.remove();
   lib.insertAdjacentHTML('afterbegin',icon(4));
   lib.querySelector('div').classList.add('ig-tool-label');
 }
 function cover(i){
   const row=i%4,category=Math.floor(i/4);
   const position=category===5
     ?'background-image:var(--pet-art);background-size:312% 436%;background-position:'+([98,50,98,98][row])+'% '+(1.35+row*32.44)+'%'
     :'background-position:'+(row*100/3)+'% '+(category*25)+'%';
   return '<span class="ig-cover" style="'+position+'"><small>'+plans[i][2]+' 秒</small></span>';
 }
 function card(i){
   const [title,tag]=plans[i];
   return '<button type="button" class="ig-card" data-plan="'+i+'">'+cover(i)+'<b>'+title+'</b><span>'+tag+' <i>播放预览 ›</i></span></button>';
 }
 let select=null;
 function mount(root,advice,use){
   select=use;
   const style=document.createElement('style');style.textContent='/*GALLERY_STYLE*/';root.append(style);
   const el=document.createElement('section');el.className='ig-home';
   const category=sector===4&&shop==='我的工作区'?0:sector;
   const id=category*4;
   el.style.setProperty('--story','url("'+story+'")');
   const pictures=[0,1,2].map(i=>'<span aria-hidden="true" style="background-position:'+(i*50)+'% '+(category*25)+'%"></span>').join('');
   el.innerHTML='<header><b>✧　推荐拍法</b><button type="button" class="ig-all"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z"/></svg>选行业模板 ›</button></header>'+
     '<button type="button" class="ig-scenes" aria-label="查看'+plans[id][0]+'的分镜">'+pictures+'</button>'+
     '<h2>'+features[category][0]+'</h2><p>'+features[category][1]+'</p>'+
     '<div class="ig-tags"><span><i>美</i> 美团视频</span><span><i>屏</i> 门店轮播</span></div>'+
     '<div class="ig-actions"><button type="button" class="ig-view"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 4h18v16H3zM5 6v12h14V6zM8 6h1v12H8zM15 6h1v12h-1z" fill-rule="evenodd"/></svg>预览分镜 · '+plans[id][2]+' 秒</button><button type="button" class="ig-apply">用这个模板创作</button></div>';
   advice.replaceWith(el);
   el.querySelector('.ig-all').onclick=()=>open(-1,category);
   el.querySelector('.ig-scenes').onclick=el.querySelector('.ig-view').onclick=()=>open(id);
   el.querySelector('.ig-apply').onclick=()=>applyPlan(id);
   tools(root);
   if(director.live()||onlineConsultation.codex){
     const ask=document.createElement('button');
     ask.type='button';ask.className='ig-ask';ask.textContent='✧  本店 AI 建议 ›';
     ask.onclick=()=>{
       if(window.TRIAL_USER?.hosted_deepseek&&!onlineConsultation.enabled()&&!confirm('获取一次本店建议？'+onlineConsultation.notice))return;
       open(-1,category,use);
     };
     el.querySelector('header b').replaceWith(ask);
   }
 }
 function open(initial=-1,category=sector,advice=null){
   if(document.querySelector('#industry-gallery'))return;
   const dlg=document.createElement('dialog');
   dlg.id='industry-gallery';dlg.setAttribute('aria-labelledby','ig-heading');
   let tab=initial>=0?Math.floor(initial/4):category,query='';
   dlg.style.setProperty('--pet-art','url("'+petSheet+'")');
   dlg.style.setProperty('--art','url("'+sheet+'")');
   dlg.innerHTML='<style>'+'/*GALLERY_STYLE*/'+'</style><header><button type="button" data-back hidden>‹ 返回</button><b id="ig-heading">行业模板</b><button type="button" aria-label="关闭" data-close>×</button></header><section></section>';
   const body=dlg.querySelector('section'),back=dlg.querySelector('[data-back]');
   let player,clip;
   function unload(){
     if(!player)return;
     player.pause();
     player.removeAttribute('src');
     player.load();
     URL.revokeObjectURL(clip);
     player=clip=null;
   }
   function list(){
     unload();
     body.scrollTop=0;
     back.hidden=true;
     body.innerHTML='<div class="ig-tabs">'+tabOrder.map(i=>'<button type="button" data-tab="'+i+'" aria-pressed="'+(tab===i)+'">'+sectors[i]+'</button>').join('')+'</div><input type="search" placeholder="搜索全部行业、场景或拍摄手法" aria-label="搜索模板"><div class="ig-grid"></div>';
     const search=body.querySelector('input');
     search.value=query;
     function draw(){
       const grid=body.querySelector('.ig-grid');
       grid.innerHTML=plans.map((row,i)=>(query?(sectors[Math.floor(i/4)]+row.join('')).includes(query):Math.floor(i/4)===tab)?card(i):'').join('')||'<p>没有匹配的模板，换个词试试。</p>';
       body.querySelectorAll('[data-tab]').forEach(b=>b.setAttribute('aria-pressed',String(!query&&+b.dataset.tab===tab)));
     }
     search.oninput=()=>{query=search.value.trim();draw()};draw();
     body.querySelectorAll('[data-tab]').forEach(b=>b.onclick=()=>{tab=+b.dataset.tab;search.value=query='';draw()});
   }
   function detail(i){
     const [title,,sec,...steps]=plans[i];
     back.hidden=false;
     unload();
     const cuts=previews[i].cuts;
     const times=[0,...cuts,sec];
     body.innerHTML='<div class="ig-detail ig-template">'+
       '<div class="ig-player">'+cover(i)+'<video playsinline muted controls preload="auto" aria-label="'+title+'，分镜预览"></video></div>'+
       '<div class="ig-meta"><h3>'+title+'</h3><small>分镜预览 · '+sec+' 秒</small></div>'+
       '<div class="ig-steps" aria-label="跳转到对应镜头">'+steps.map((s,k)=>
         '<button type="button" data-scene="'+k+'"><b>0'+(k+1)+'</b><span>'+s+'</span><small>'+times[k]+'–'+times[k+1]+' 秒</small></button>').join('')+'</div>'+
       '<button type="button" class="ig-use">用这个模板创作</button></div>';
     const video=player=body.querySelector('video');
     const chapters=body.querySelectorAll('[data-scene]');
     const sync=()=>{
       const index=video.currentTime>=times[2]?2:video.currentTime>=times[1]?1:0;
       chapters.forEach((b,k)=>b.setAttribute('aria-current',String(k===index)));
     };
     video.ontimeupdate=video.onseeking=video.onended=sync;
     video.onerror=()=>{
       if(player!==video||!video.hasAttribute('src'))return;
       video.hidden=true;
       body.querySelector('.ig-meta small').textContent='暂时无法播放';
       chapters.forEach(b=>{b.disabled=true;b.removeAttribute('aria-current')});
     };
     video.src=clip=artURL(previews[i].src,'video/mp4');
     const play=()=>video.play().catch(()=>{}); // Native controls remain available if autoplay is blocked.
     chapters.forEach((b,k)=>b.onclick=()=>{video.currentTime=times[k];sync();play()});
     sync();
     if(!matchMedia('(prefers-reduced-motion: reduce)').matches)play();
     body.querySelector('.ig-use').onclick=()=>{
       dlg.close();
       if(page!=='home')go('home');
       applyPlan(i);
     };
     body.scrollTop=0;
   }
   dlg.onclose=()=>{unload();dlg.remove()};
   dlg.onclick=e=>{
     const b=e.target.closest('button');if(!b)return;
     if(b.hasAttribute('data-close'))dlg.close();
     if(b===back)list();
     if(b.dataset.plan!==undefined)detail(+b.dataset.plan);
   };
   document.body.append(dlg);
   if(advice){
     dlg.querySelector('#ig-heading').textContent='AI 拍摄建议';
     storeAdvice.show(body,()=>dlg.close(),advice);
   }else if(initial>=0)detail(initial);else list();
   dlg.showModal();
 }
 function openFromLink(){
   const id=['produce','apparel','services','food','general','pets'].indexOf(new URLSearchParams(location.search).get('templates'));
   if(id>=0)open(-1,id);
 }
 return {mount,open,openFromLink};
})();
