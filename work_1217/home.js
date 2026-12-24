const homeHTML=/*HOMECODE*/,phoneBuild=document.title.includes('手机版');
const homeHost=document.createElement('div'),portalHome=homeHost.attachShadow({mode:'open'}),homeFind=s=>portalHome.querySelector(s);
document.body.insertBefore(homeHost,document.body.firstChild);
const storeCards=()=>types.map((v,i)=>B('enterStore:'+i,(i!==4?'<img class="thumb" src="'+sampleAssets[i*3]+'">':I('shop'))+'<div class="grow"><b>'+esc(i===sector?shop:shelf.get(i)?.shop||v.name)+'</b><p>'+v.label+(i===sector?' · 当前门店':'')+'</p></div>'+I('next'),'','entry storepick')).join('');
function homeMenu(){pop('商家营销助手',B('selectStore','切换示例门店','shop','btn wide')+B('project','两端接力','swap','btn wide')+B('help','操作手册','book','btn wide')+B('go:mt','美团工作台','bag','btn wide')+B('go:queue','门店轮播','tv','btn wide')+note('互动演示只在当前页面保留资料。请在刷新或关闭前保存草稿和视频。'))}
function chooseStore(){pop('切换门店',storeCards()+B('ownShop','创建我的门店','plus','primary wide'))}
function newShop(){pop('创建我的门店',field('ownName','店名','maxlength="12" placeholder="填你店里的招牌名"')+choice('chooseType','门店做什么生意',types.map(v=>v.label),profile.label)+note('创建本地试用门店，保留同类示例方便跟拍。已有资料请先保存草稿。')+B('ownSave','开始用我的店名','check','primary wide'))}
function toEditor(s=0){if(!getItem())s=0;step=0;shot=0;go('edit');if(s)phase(s)}
function toMaterial(){
 const list=media.map((m,i)=>({m,i})).filter(({m})=>m.branch===sector&&m.original<0);
 pop('门店素材库',B('originAlbum','添加照片或视频','plus','primary wide')+note('用一份素材开始做视频，也可以在跟拍时选多段。关闭网页前记得保存草稿。')+
 (list.length?list.map(({m,i})=>'<div class="entry"><img class="thumb" src="'+m.poster+'" alt=""><div class="grow"><small>'+mediaLabel(m)+'</small></div>'+B('material:'+i,'做视频','','link tiny')+'</div>').join(''):'<p>还没有上传实拍，可先用本店示例练习。</p>')+B('go:edit','去做视频','edit','btn wide'))
}
function homeReview(){pop('作品与复盘',B('go:works','我的视频','folder','btn wide')+B('mtHistory','美团发布记录','bag','btn wide')+B('goStats','看看发布前后有什么变化','book','btn wide')+B('go:queue','门店播放列表','tv','btn wide'))}
function myShop(){pop('我的门店',bar(H(esc(shop)),B('selectStore','切换门店','swap','link tiny'))+B('go:mt','美团资料与商品','bag','btn wide')+B('go:queue','门店轮播','tv','btn wide')+B('shop','修改店名','edit','btn wide')+B('ownShop','创建我的门店','plus','btn wide'))}
function homeWords(){
 const text=homeFind('#message').value.trim();
 if(!text)return toEditor();
 const known=items.findIndex(d=>d.name&&(text.includes(d.name)||d.name.length>2&&text.includes(d.name.slice(-2))));
 const tv=/屏|轮播|店里放/.test(text),mt=/美团|外卖|团购/.test(text);
 if(tv||mt)mode=tv?'tv':'mt';
 if(known>=0)sel=known;
 const d=getItem();if(!d){toEditor();return}
 easyInit(d);const seen=text.match(/\d+(?:\.\d+)?\s*(?:公斤|千克|克|kg|g|斤|毫升|升)/i);
 const ask=seen?0:/面料|手感|用料|口感细节|外观|品质|工序|操作/.test(text)?1:/包装|装盒|版型|车型|口味|味道/.test(text)?2:-1;
 const suggestion=seen?seen[0]:text.match(/(?:突出|介绍一下|主打|重点是|特点是)([^，。；,]{1,30})/)?.[1]||'';
 pop('看看我理解得对不对',note('你说的是“'+esc(text)+'”。请核对我找到的内容，没提到的地方可以点选。')+
 '<div><label class="field" for="homeObject">想介绍什么？</label><select id="homeObject"><option value="-1">添加自己的商品或服务</option>'+items.map((o,i)=>'<option value="'+i+'" '+(known===i?'selected':'')+'>'+nameOf(o)+'</option>').join('')+'</select></div>'+
 choice('homePoint','重点讲什么？',asks[sector].map(x=>x[0]),asks[sector][ask<0?easyIndex(d):ask][0])+mField('homeFact','你刚才提到的细节（可补充）',suggestion,36)+
 B('useWords','帮我写好介绍','spark','primary wide'))
}
function homeScreen(){
 const active=page==='home';homeHost.hidden=!active;main.hidden=active;$('.head').hidden=active;
 if(!active)return;
 portalHome.innerHTML=homeHTML;
 const a=homeFind,all=k=>Array.from(portalHome.querySelectorAll(k)),d=getItem();
 if(!phoneBuild)a('.layout').classList.add('wide');
 a('#switch b').textContent=shop;a('.store-sample').textContent=shop===profile.name?'示例':'本店';a('.statusbar>span').textContent=new Date().toLocaleTimeString('zh-CN',{hour:'2-digit',minute:'2-digit',hour12:false});
 const tips=[['一盒草莓有多重？拍给顾客看','先拍整盒，再靠近拍果肉，最后拍清包装上的净含量。跟着提示拍，字幕我来写。'],['这件针织衫穿起来怎么样？','先拍整件，再靠近拍领口和袖口，最后从侧面拍上身效果。'],['洗车前后，站在同一个位置拍','记好拍车头的位置，拍下清洗过程，再回到原位拍清洗后的样子。注意避开车牌。'],['一份辣椒炒肉，怎么拍出分量？','先拍完整一份，再拍食材下锅，最后拍装进外卖盒的样子。'],['从顾客常问的一句话开始','挑一样商品或服务。先拍全貌，再拍细节，最后拍顾客实际拿到的东西。']];
 const defaultItem=d&&d.base===0&&d.name===seed[0]?.[0];
 a('.v3-advice h2').textContent=defaultItem?tips[sector][0]:(d?.name?'今天，给顾客看看'+d.name:tips[4][0]);
 a('.v3-advice p').textContent=defaultItem?tips[sector][1]:profile.shoot;
 const cards=all('.v3-hometemplate');
 cards[0].querySelector('small').textContent=media.filter(m=>m.branch===sector&&m.original<0).length+' 项实拍 · 上传和复用';
 cards[1].querySelector('small').textContent=lessons[sector].map(q=>q[0]).join(' · ');
 const pictures=d?planOf(d).map(f=>media[f.m].poster):[];
 if(pictures.length){a('.v4-template-img img').src=pictures[1];a('.v3-advice-top').insertAdjacentHTML('afterend','<div class="widepic">'+pictures.map(src=>'<img src="'+src+'" alt="">').join('')+'</div>')}else a('.v4-template-img').innerHTML=I('photo');
 a('.appname').innerHTML='商家营销助手<small>互动演示 · 刷新后重置</small>';
 a('#menu').insertAdjacentHTML('beforebegin','<div class="pcnav">'+a('.nav').innerHTML+'</div><div class="pctools">'+B('project','两端接力','swap')+B('help','操作手册','book')+'</div>');
 for(const b of all('[data-route]'))b.onclick=()=>({home:()=>go('home'),materials:toMaterial,history:homeReview,profile:myShop})[b.dataset.route]();
 a('#menu').onclick=homeMenu;a('#switch').onclick=chooseStore;a('#storeAction').onclick=newShop;
 a('#suggest').onclick=()=>pop('照着这三段拍',lessons[sector].map((r,i)=>'<div class="entry">'+(pictures.length?'<img class="thumb" src="'+pictures[i]+'" alt="">':'')+'<div class="grow"><h3>'+r[0]+'</h3><p>'+r[1]+'</p></div></div>').join('')+'<small>示例画面仅用于教学，正式发布请使用本店实拍。</small>'+B('begin','我也来试试','photo','primary wide'));
 a('#startAdvice').onclick=()=>toEditor();cards[0].onclick=toMaterial;cards[1].onclick=a('#suggest').onclick;
 a('[data-start=guide]').onclick=()=>{selectMaking('shoot');toEditor(1)};a('[data-start=video]').onclick=()=>{selectMaking('photo');toEditor()};
 a('[data-start=avatar]').onclick=()=>{selectMaking('avatar');toEditor()};a('[data-start=queue]').onclick=()=>go('queue');
 a('#message').onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing)homeWords()};a('#send').onclick=homeWords;
 a('#add').onclick=()=>$('#upload').click();a('.pctools [data-act=project]').onclick=()=>document.querySelector('.tools [data-act=project]').click();a('.pctools [data-act=help]').onclick=help;
}
document.addEventListener('click',e=>{
 const z=e.target.closest('[data-act]');if(!z)return;
 const [k,p]=z.dataset.act.split(':'),i=+p;
 switch(k){
 case 'homeMenu':homeMenu();break;
 case 'selectStore':chooseStore();break;
 case 'enterStore':if(live&&i!==sector){pop('切换门店',note('将停止当前演示屏，已保存的作品和播单仍留在本页。')+B('homeConfirm:'+i,'停止投屏并切换','','primary wide'));break}
 case 'homeConfirm':modal.close();changeSector(i);go('home');break;
 case 'begin':modal.close();toEditor();break;
 case 'ownShop':newShop();break;
 case 'ownSave':{const s=val('ownName');if(!s)return $('#ownName').focus();let v=$('#chooseType').selectedIndex;modal.close();changeSector(v);shop=s;items.forEach(x=>x.store=s);queues.forEach(x=>x.store=s);dirty=true;go('home');toast('试用店名已设置，请用自己的实拍开始制作');break}
 case 'originAlbum':modal.close();$('#upload').click();break;
 case 'goStats':mtTab=2;modal.close();go('mt');break;
 case 'material':{let n=items.findIndex(d=>d.m===i);if(n<0){const q=media[i];let x=putMedia(q.src,q.el,q.video,q.poster);media[x.m].file=q.file;n=items.length-1}modal.close();sel=n;toEditor();break}
 case 'useWords':{let n=+val('homeObject'),a=$('#homePoint').selectedIndex,t=val('homeFact');modal.close();if(n<0){prefillOwn={a,t};$('#upload').click();return}sel=n;let d=getItem();easyInit(d);if(a!==easyIndex(d)){d.ask=a;resetFact(d)}if(t){d.answer=t;writeFact(d)}toEditor();break}
 }
});
let prefillOwn=null;

