const storePatterns=[
 [['一盒有多重','整盒、果肉、净含量',0,0,10,0],['当季鲜果上新','近看果实，再看整盒',1,1,6,1],['主播介绍鲜果','用一句话讲清分量',0,0,10,2],['水果怎么卖','解释称重和包装方式',2,2,15,3]],
 [['新款试穿','看整件、看细节、看上身',0,2,10,0],['面料细节','从袖口拉远到整件衣服',1,1,6,1],['主播说尺码','说明款式和在售尺码',0,0,10,2],['版型怎么选','用侧面和正面说明轮廓',2,2,15,3]],
 [['清洗过程','同一机位拍前后变化',0,1,10,0],['交付效果','先看完工效果，再看细节',2,1,6,1],['主播讲套餐','讲清包含哪些项目',0,0,10,2],['到店前须知','说明适用对象和预约要求',0,2,15,3]],
 [['招牌菜出餐','成品、下锅、外卖装盒',0,1,10,0],['新品看用料','先看食材，再看成菜',1,1,6,1],['主播讲招牌菜','介绍食材和做法',0,1,10,2],['这道菜什么味道','菜品特写配一句口味介绍',1,2,15,3]],
 [['门店上新','先看实物，再看使用效果',0,0,10,0],['工艺特写','放大一个真实细节',1,1,6,1],['主播介绍服务','把顾客常问的问题讲清楚',0,0,10,2],['选购小提示','说明适用场景和购买条件',2,2,15,3]]
];
const patternNames=['生鲜果蔬','服饰零售','生活服务','餐饮','通用'],patternMethods=['跟着拍','图片做视频','数字人口播','数字店员'],patternDrafts=new WeakMap();
function linkTemplates(home,cards){
 const chip=home('.v3-advice-top .v3-chip');
 const style=document.createElement('style');
 style.textContent='.layout .v3-advice-top .pick-template{display:inline-flex;align-items:center;justify-content:center;gap:3px;cursor:pointer;font-weight:650;font-size:13px;background:#e8f2ff;color:#095cd5;border:0;border-radius:8px;line-height:1.4;padding:5px 8px;margin-block:-4px;white-space:nowrap}.layout .pick-template svg{width:15px;height:15px;stroke:currentColor;fill:none;stroke-linejoin:round;stroke-linecap:round;stroke-width:1.9}.layout .v3-advice-top .pick-template:hover{background:#d4e9ff}.layout .v3-advice-top .pick-template:focus-visible{outline:2px solid #1666ed}.layout .pick-template:after{content:"›";font-size:16px;line-height:.8;margin-left:2px}';
 portalHome.appendChild(style);
 const entry=document.createElement('button');entry.type='button';entry.className='pick-template';entry.dataset.template='open';
 entry.innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="3" width="7" height="7" rx="1.3"/><rect x="14" y="3" width="7" height="7" rx="1.3"/><rect x="3" y="14" width="7" height="7" rx="1.3"/><rect x="14" y="14" width="7" height="7" rx="1.3"/></svg>选行业模板';
 entry.onclick=()=>showPatterns();chip.replaceWith(entry);
 const card=cards[1];card.querySelector('strong').textContent='行业模板库';
 card.querySelector('small').textContent=storePatterns[sector].slice(0,2).map(t=>t[0]).join(' · ')+' 等';
 card.onclick=()=>showPatterns();
}
function patternEntry(d){
 const t=patternDrafts.get(d);
 return '<div class="pt-entry">'+(t?'<div><small>已选模板</small><b>'+esc(t[0])+'</b></div>':'<b>从同行的例子开始</b>')+B('pickTemplate',t?'换个模板':'选行业模板','folder','link tiny')+'</div>';
}
function patternPics(s){
 return s<4?(s===2?[3,0,4]:[0,3,4]).map(k=>sampleAssets[sampleIndex(s,k)]):[];
}
function setupPattern(t,idx,ownMedia){
 const [title,subtitle,order,focus,duration,asset]=t;
 let d=items[idx];if(!d)return;
 if(!ownMedia){
  d=snap(d);d.id=d.uid=nextId++;d.enabled=true;
  sel=items.push(d)-1;
 }else sel=idx;
 easyInit(d);
 delete d.narration;delete d.reading;delete d.extraPrompt;
 d.track=-1;d.offset=0;d.volume=70;
 d.plan=order;d.cover=0;d.motion=order===1?1:0;
 const method=['shoot','photo','shoot','avatar'][asset];
 selectMaking(method);
 if(d.base>=0&&d.name===seed[d.base]?.[0]&&examples[sector]?.[d.base]?.[focus]){
  if(d.ask!==focus){d.ask=focus;resetFact(d)}
 }else if(!d.answer){d.ask=focus;d.answer='';d.text='';d.factName=d.name}
 if(!d.cuts)d.cuts=planOf(d);
 else d.cuts=orders[order].map(k=>d.cuts.find(f=>f.kind===k));
 retime(d,duration);
 if(ownMedia)d.cuts.forEach((f,i)=>{f.m=ownMedia[i%ownMedia.length];f.start=0;f.caption='';f.fit=f.kind===1?'near':'fill'});
 if(asset===1)d.extraPrompt=order===1?'先拍细节，再慢慢拉远看整体。':order===2?'先看使用效果，再看细节。':'从整体开始，慢慢推近。';
 mode=asset===0&&route!=='unknown'?'mt':'tv';
 if(mode==='tv'&&asset===2)edRes='720x1280';
 else if(mode==='tv')edRes=res;
 patternDrafts.set(d,t);editOpen=false;toEditor();dirty=true;
 if(asset===2&&!easyProblem(d))openSpeaker();
 else if(ownMedia){$('#name')?.focus();toast('已套用「'+title+'」，请填写本店信息')}
 else toast('已套用「'+title+'」，请核对商品和卖点');
}
function showPatterns(){
 if(document.getElementById('patternBox'))return;
 if(playing)togglePlay();
 const box=document.createElement('dialog');
 box.id='patternBox';box.className=document.title.includes('手机版')?'pt-phone':'';box.setAttribute('aria-label','选行业模板');
 let s=sector,j=-1,selected=sel;
 const pic=(url,title,k='')=>url?'<img alt="'+esc(title)+'" class="'+k+'" src="'+url+'">':'<div class="pt-blank">'+I('photo')+'<span>'+esc(title)+'</span></div>';
 const bt=(id,l,cls='',props='')=>'<button type="button" class="'+cls+'" data-pt="'+id+'" '+props+'>'+l+'</button>';
 function close(){box.close();box.remove()}
 const cap=()=>'<div class="pt-bar">'+(j<0?'<h2>选行业模板</h2>':bt('back',I('back')+'返回模板','link pt-back')+'<b>'+patternNames[s]+'</b>')+bt('close',I('close'),'icon','aria-label="关闭模板"')+'</div>';
 function gallery(){
  j=-1;
  const frames=patternPics(s);
  box.innerHTML=cap()+'<div class="pt-scroll"><div class="pt-tabs">'+patternNames.map((v,i)=>bt('sector'+i,v,s===i?'chosen':'','aria-pressed="'+(s===i)+'"')).join('')+'</div>'+
   '<div class="pt-intro"><b>'+patternNames[s]+'</b><small>'+(s===sector?'本店行业':'浏览不会切换门店')+'</small></div>'+
   '<div class="pt-cards">'+storePatterns[s].map((t,i)=>{
    let art=i===2?(frames[0]||frames[1]):i===3&&s<4?sampleAssets[s*3+1]:frames[orders[t[2]][0]];
    return bt('show'+i,'<div class="pt-photo">'+pic(art,t[0])+(i===2?pic(hPhoto.src,'数字主播','pt-anchor'):'')+(i===3?pic(clerkImage,'数字店员','pt-clerk'):'')+'<span>'+(i===2?'逐句试听':t[4]+' 秒')+'</span></div><div class="pt-caption"><b>'+t[0]+'</b><small>'+t[1]+'</small><div><em>'+patternMethods[i]+'</em>'+I('next')+'</div></div>','pt-card');
   }).join('')+'</div><p class="pt-notice">先看拍法，再选本店商品或上传实拍。示例图只供参考。</p></div>';
  box.querySelector('.pt-scroll').scrollTop=0;
 }
 function preview(){
  let t=storePatterns[s][j],asset=t[5],order=orders[t[2]],dur=timing(t[4]),photos=patternPics(s);
  const stages=order.map((k,i)=>{
   const lesson=lessons[s][k];
   let tip=lesson[1];
   if(asset===1)tip=['选择能看到全貌的照片，主体留在画面中央。','选一张细节图，慢慢拉远，保留真实颜色。','用一张包装或实际使用的照片，显示已核实的信息。'][k];
   if(asset===2)tip=['主播先介绍商品或服务的名字。','用一句话说明'+asks[s][t[3]][0]+'，可穿插商品实拍。','最后提醒顾客留意规格、条件或当日供应情况。'][i];
   if(asset===3)tip=['让数字店员在画面旁边做简短介绍。','保留商品和服务的关键细节，别让人物遮挡。','说清购买条件，确认静音也能读懂字幕。'][i];
   return [asset===2?['开场介绍','讲清卖点','补充提醒'][i]:lesson[0],tip,asset===2&&i!==1?hPhoto.src:photos[k]];
  });
  const other=s!==sector&&s!==4, choose=items.length?'<label class="pt-label" for="ptProduct">套用到「'+esc(shop)+'」</label><select id="ptProduct">'+items.map((it,i)=>'<option value="'+i+'" '+(selected===i?'selected':'')+'>'+esc(it.name||'待命名素材')+(it.base>=0?'（示例）':'')+'</option>').join('')+'</select>':'';
  const sampleShop=other?shelf.get(s)?.shop||types[s].name:'';
  box.innerHTML=cap()+'<div class="pt-scroll"><h2 class="pt-title">'+t[0]+'</h2><p class="pt-sub">'+patternMethods[asset]+' · '+(asset===2?'按稿件时长':t[4]+' 秒')+' · '+(asset===0?'美团或门店屏':'门店展示')+'</p>'+
   '<div class="pt-steps">'+stages.map(([name,hint,photo],i)=>'<div class="pt-line"><div class="pt-mini">'+pic(photo,name,photo===hPhoto.src?'pt-portrait':'')+(asset===3?pic(clerkImage,'数字店员','pt-clerk'):'')+'</div><div><b>'+(i+1)+'　'+name+'</b>'+(asset!==2?'<small>'+dur[i]+' 秒</small>':'')+'<p>'+hint+'</p></div></div>').join('')+'</div>'+
   '<div class="pt-ask"><b>先想好一个问题</b><p>'+asks[s][t[3]][1]+'</p></div>'+choose+
   '<p class="pt-notice">'+(other?'套用到本店只借用镜头顺序和做法，拍摄提示按本店行业调整。':'用本店资料另做一条，保留原来的作品。')+'</p>'+
   (other?bt('demo','切换到「'+esc(sampleShop)+'」试用此模板','link pt-demo'):'')+
   (other&&live?'<p class="pt-notice">切换示例店会停止当前演示屏。</p>':'')+'</div>'+
   '<div class="pt-footer">'+bt('upload',I('plus')+'上传实拍',items.length?'btn':'primary')+(items.length?bt('apply','用这个模板','primary'):'')+'</div>';
  box.querySelector('.pt-scroll').scrollTop=0;
  const dd=box.querySelector('#ptProduct');if(dd)dd.onchange=()=>selected=Number(dd.value);
 }
 function upload(t){
  const f=document.createElement('input');f.type='file';f.accept=t[5]===1?'image/*':'image/*,video/*';f.multiple=true;
  f.onchange=async()=>{
   const list=Array.from(f.files||[]);if(!list.length)return;
   if(list.length>3){const area=box.querySelector('.pt-notice');area.textContent='一次可选 1 至 3 份素材，请重新选择。';area.style.color='#bb4c20';return}
   close();const first=items.length,branch=sector;prefillOwn=null;
   await uploadFiles(list);
   if(sector!==branch||items.length<=first)return;
   const ids=items.slice(first).map(item=>item.m);
   items.splice(first+1);setupPattern(t,first,ids);
  };
  f.click();
 }
 box.addEventListener('click',e=>{
  const q=e.target.closest('[data-pt]')?.dataset.pt;if(!q)return;
  if(q==='close'){close();return}if(q==='back'){gallery();return}
  if(q.startsWith('sector')){s=+q.slice(6);gallery();return}
  if(q.startsWith('show')){j=+q.slice(4);preview();return}
  const t=storePatterns[s][j];
  if(q==='upload'){upload(t);return}
  if(q==='apply'){close();setupPattern(t,selected);return}
  if(q==='demo'){close();changeSector(s);if(!getItem())return toEditor();setupPattern(t,0)}
 });
 box.addEventListener('close',()=>box.remove(),{once:true});
 document.body.append(box);gallery();box.showModal()
}
document.addEventListener('click',e=>{if(e.target.closest('[data-act="pickTemplate"]'))showPatterns()});

