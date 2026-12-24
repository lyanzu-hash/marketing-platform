const asks=[
 [['分量','每盒或每份有多少？','照包装填，比如 250 克','对准包装上的净含量，停稳一秒。'],['外观','顾客能看到什么特点？','照实物选或填，比如颗粒饱满','把一颗果实放到镜头前，慢慢转一圈。'],['怎么装','怎么卖、怎么装？','比如按斤称重、整盒装','拍下称重或把水果装进盒里的过程。']],
 [['尺码','店里现在有哪些尺码？','看吊牌和库存，比如 M、L','拍清吊牌尺码，别遮住字。'],['面料','摸起来什么样？','比如袖口有弹性，材质要看标签','手指轻轻展开布料，拍清纹理。'],['版型','穿起来是什么样？','比如圆领、直筒','请试穿者慢慢侧身，拍清衣服轮廓。']],
 [['服务范围','一次包含哪些服务？','比如车身外洗、冲水','完整拍下套餐里的一步，别拍车牌。'],['怎么做','哪个操作最值得一看？','比如用吸头清理座椅缝隙','从侧面拍清手上的操作。'],['适用条件','哪些人或车型适用？','比如小型轿车，需提前预约','拍适用对象和交付效果，不带顾客信息。']],
 [['分量','一份有多少？','比如一份 200 克，照实际出餐填','拍一整份装进外卖盒的样子。'],['用料','这份用到了什么？','比如螺丝椒、薄切猪肉','拍下真实用料入锅的过程。'],['口味','吃起来是什么味道？','比如微辣、酸甜','拍一个夹起食材或展示切面的动作。']],
 [['包含什么','顾客实际拿到什么？','填数量、规格或服务内容','把实物或交付内容完整拍清楚。'],['看细节','哪一点值得近看？','比如手工收边','把手机靠近，停稳拍清这个特点。'],['怎么用','在什么情况下用？','比如到店前要预约','从顾客的位置拍实际使用或服务过程。']]
];
const examples=[
 [['250 克','红润饱满','整盒装'],['','果皮橙黄','按斤称重'],['125 克','整盒蓝莓','小盒装']],
 [['M','针织纹理，袖口罗纹收边','圆领'],['L','衣身剪裁','翻领'],['M','牛仔面料与车线','经典蓝']],
 [['车身外洗，含泡沫清洗和冲水','先打泡沫，再用清水冲洗','适用小型轿车'],['座椅和脚垫吸尘','清洁座椅缝隙及脚垫','需提前预约'],['车漆表面打蜡','清洁漆面后打蜡抛光','适用小型轿车']],
 [['','螺丝椒、蒜瓣与薄切猪肉','鲜辣'],['','带皮五花肉','酱香浓郁，入口软糯'],['','番茄和鸡蛋','酸甜']]
];
const easyIndex=d=>d.ask??(sector===3?1:0);
const question=d=>asks[sector][easyIndex(d)]||asks[sector][0];
function easyInit(d){
 if(d.factName!=null)return;
 d.factName=d.name;d.ask=easyIndex(d);d.answer=d.text||'';
 if(d.base>=0&&d.name===seed[d.base]?.[0]&&!d.userText){d.answer=examples[sector]?.[d.base]?.[d.ask]||d.text;writeFact(d)}
}
function writeFact(d){
 let a=(d.answer||'').trim().replace(/[。！]+$/,'').replace(/[\n\r]/g,' '),k=easyIndex(d);
 if(!a){d.text='';return}
 const title=d.name.trim();
 let line=a;
 if(k===0&&sector===0&&/^\d+(\.\d+)?\s*(克|千克|公斤|g|kg)$/i.test(a))line='每'+d.unit+'净含量 '+a;
 if(k===0&&sector===3&&/^\d+(\.\d+)?\s*(克|千克|公斤|g|kg)$/i.test(a))line='每'+d.unit+' '+a;
 if(k===0&&sector===1&&/^[a-zA-Z\d、,，/ +\-]+$/.test(a))line='可选尺码 '+a;
 const s=title&&!line.includes(title)?title+'，'+line:line;
 d.text=s.length<=36?s:line.slice(0,36);d.userText=true
}
function easyProblem(d){
 if(!d.name.trim())return '先填上商品或服务的名称';
 if(!d.text.trim()||!d.answer?.trim())return question(d)[1]+' 照实物填几个字就行。';
 if(/全网第一|全国第一|百分百保证|绝对有效|包治|100%有效|全网最低|效果永久|最好的|永久有效|一定见效|根治|最好吃/.test([d.text,d.name,d.answer,making(d)==='avatar'?d.reading:'',...(d.cuts||[]).map(x=>x.caption)].join(' ')))return '换成顾客看得见的事实，比如分量、用料或服务步骤。';
 if(easyIndex(d)===0&&[0,3].includes(sector)&&/^[0-9.]+$/.test(d.answer.trim()))return '数字后面补上单位，例如克、斤、个。';
 return ''
}
function talk(d){
 const label=question(d),name=d.name.trim()||'这件商品';
 const cue=d.text.trim(),why=label[0];
 return '为「'+esc(shop)+'」拍一条 '+d.sec+' 秒的'+esc(name)+'介绍，重点讲'+why+'。'+(cue?'只写已确认的内容“'+esc(cue)+'”。':'先等店主确认细节。')+'用本店真实画面，'+label[3]+'不编价格、功效或优惠。'
}
function easyPick(d){
 const ex=d.base>=0&&seed[d.base]?.[0]===d.name?examples[sector]?.[d.base]?.[easyIndex(d)]||'':'';
 const x=mtRef(d),known=x&&!x.sample&&x.name===d.name?x.spec:'';
 return [ex,known].filter(Boolean).map((v,i)=>B('answer:'+i,esc(v),'check','pill tiny','data-value="'+esc(v)+'"')).join('')
}
function easyAsk(d){
 const list=asks[sector],q=question(d);
 return bar(H('顾客最关心什么？'),B('helpWrite','帮我想想','spark','link tiny'))+
 '<div class="options">'+list.map(([s],i)=>option('ask',s,i,easyIndex(d)===i)).join('')+'</div>'+
 '<div>'+bar('<label id="easyLabel" for="answer">'+q[1]+'</label>','<div id="replies" class="row">'+easyPick(d)+'</div>')+
 '<input id="answer" maxlength="36" value="'+esc(d.answer)+'" placeholder="'+esc(q[2])+'"><small id="askNote">'+(d.base>=0&&d.name===seed[d.base]?.[0]?'先用示例试一遍，换成自家商品时请重新核对。':'按实物填几个字，也可用手机输入法语音说。')+'</small></div>'
}
function editor(){
 const d=getItem();if(!d)return classicEditor();easyInit(d);
 const c=planOf(d),m=media[c[0].m],brief=easyProblem(d);
 return title('做一条店里的视频',sectorBar())+steps()+'<div class="grid editgrid startgrid"><section class="card form flow">'+bar(H('今天想介绍什么？'),B('catalogSelect','从美团资料选','bag','link tiny'))+
 '<div class="photos">'+items.map((o,i)=>B('pick:'+i,'<img src="'+media[o.m].poster+'" alt=""><span>'+nameOf(o)+'</span>'+(sel===i?'<i>'+I('check')+'</i>':''),'','photo '+(sel===i?'on':''))).join('')+B('upload','用自己的','plus','photo add')+'</div>'+
 '<div class="fields">'+field('name',itemLabel()+'名称','maxlength="14" placeholder="填写名称" value="'+esc(d.name)+'"')+field('price','店内价（元）','inputmode="decimal" maxlength="8" placeholder="选填" value="'+esc(d.price)+'"')+'<div><label class="field" for="unit">单位</label><select id="unit">'+units.map(u=>'<option '+(d.unit===u?'selected':'')+'>'+u+'</option>').join('')+'</select></div></div>'+
 '<div class="rule"></div>'+easyAsk(d)+
 '<div class="written">'+bar('<strong>'+I('spark')+(brief?' 还差一点':' 帮你写好了')+'</strong>',B('correct','自己改一句','edit','link tiny'))+'<p id="sentence">'+esc(brief||d.text)+'</p></div>'+
 '<details id="extraSettings" '+(timed(d)?'open':'')+'><summary>想做活动或换时长？</summary><div class="stack">'+
 '<div class="tags">'+tags.map((v,i)=>option('tag',v,i,d.tag===i)).join('')+'</div>'+
 (timed(d)?field('end','活动结束时间','type="datetime-local" value="'+esc(d.end)+'"'):'')+
 bar('<b>视频时长</b>','<div class="opt">'+[6,10,15].map(t=>option('duration',t+' 秒',t,t===d.sec)).join('')+'</div>')+B('smart','我已经想好怎么说了','edit','link tiny')+'</div></details>'+
 '<span id="count" hidden></span></section>'+
 '<section class="card flow intro">'+bar(H('照着这三步拍'),B('readyHelp','拍前准备','photo','link tiny'))+
 '<div class="hero">'+picture(d,c[0])+'<div><span class="minibadge">'+(m.original>=0?'AI 示例图':'本店素材')+'</span><div><b id="heroN">'+nameOf(d)+'</b><p>'+d.sec+' 秒 · '+question(d)[0]+'</p></div></div></div>'+
 '<div class="easylist">'+c.map((f,i)=>'<div><i>'+(i+1)+'</i><b>'+lessons[sector][f.kind][0]+'</b><span>'+easyHint(d,f.kind)+'</span></div>').join('')+'</div>'+
 '<div class="bar wrap">'+B('showPrompt','看看帮我写的拍法','book','tiny link')+B('changePlan','换个开头','swap','link tiny')+'</div>'+
 '<div class="tipsfoot">'+I('spark')+'<span>每段拍几秒，手放在哪儿，下一步都会告诉你。拍错了，只换那一段。</span></div><div class="cta">'+B('phase:1','内容对了，跟着拍','photo','primary wide')+'</div></section></div>'
}
function easyHint(d,k){
 const target=easyIndex(d)===0?[2,2,1,2,2][sector]:easyIndex(d)===1?1:2;
 if(k===target)return question(d)[3];
 return [['整盒放中间，慢慢推近。','拍清果实的颜色和纹理。','拍一下包装或称重。'],['退两步，拍全衣服。','靠近一点，拍清做工。','侧过身看衣服的轮廓。'],['先拍需要处理的地方。','拍一个完整的操作。','回到原位，拍处理后的样子。'],['从斜上方拍完整一份。','拍清下锅或夹起的动作。','拍清出餐或装盒。'],['拍实物或服务的全貌。','拍清有特点的地方。','拍一下交付给顾客的样子。']][sector][k]
}
function updateEasy(d){
 if(!$('#sentence'))return;$('#sentence').textContent=easyProblem(d)||d.text;
 if($('#heroN'))$('#heroN').textContent=d.name||'待填名称';if($('#guestTalk'))$('#guestTalk').textContent=d.text?talkLine(d):'请先确认左边的问题，我来讲给顾客听。';$('#answer').value=d.answer||'';$('#replies').innerHTML=easyPick(d);
 $('#askNote').textContent=d.base>=0&&seed[d.base]?.[0]===d.name?'试用的是示例资料，正式拍前请按实物确认。':'只填确定的内容，工具会帮你整理。';
 const p=$('.written strong');p.innerHTML=I('spark')+(easyProblem(d)?' 还差一点':' 帮你写好了')
}
function resetFact(d){
 if(d.name!==d.factName){delete d.reading;if(d.cuts)d.cuts.forEach(f=>f.caption='')}const preserve=d.base<0&&d.typedFromHome;d.factName=d.name;if(preserve){writeFact(d);return}
 d.answer=d.base>=0&&seed[d.base]?.[0]===d.name?examples[sector]?.[d.base]?.[easyIndex(d)]||'':'';
 writeFact(d)
}
document.addEventListener('input',e=>{
 const d=getItem();if(!d||step!==0)return;
 if(e.target.id==='answer'){d.answer=e.target.value;d.factName=d.name;writeFact(d);updateEasy(d)}
 if(e.target.id==='name'&&d.name!==d.factName){resetFact(d);updateEasy(d)}
});
document.addEventListener('change',e=>{if(e.target.id==='unit'&&!step){writeFact(getItem());updateEasy(getItem())}});
document.addEventListener('click',e=>{
 const z=e.target.closest('[data-act]');if(!z)return;
 const [k,p]=z.dataset.act.split(':'),d=getItem(),i=+p;
 switch(k){
 case 'ask':if(i!==easyIndex(d)){d.ask=i;resetFact(d);render();updateEasy(d);if(!d.answer)$('#answer').focus()}break;
 case 'answer':d.answer=z.dataset.value;writeFact(d);updateEasy(d);break;
 case 'correct':pop('用你自己的话说一遍','<p>只写店里能做到的事。价格在上面的店内价里填。</p><textarea rows="3" maxlength="36" id="myLine">'+esc(d.text)+'</textarea>'+B('lineOK','用这句话','check','primary wide'));break;
 case 'lineOK':{let s=$('#myLine').value.trim();if(!s)return $('#myLine').focus();d.text=s;d.answer=d.answer||s;d.factName=d.name;d.userText=true;modal.close();updateEasy(d);break}
 case 'helpWrite':pop('从顾客常问的事里挑一个','<p>不用自己写提示词。挑一个你最有把握回答的问题，核对后填几个字。</p>'+asks[sector].map(([v,t,h],n)=>B('idea:'+n,'<div><b>'+v+'　'+t+'</b><p>'+h+'</p></div>','','idea')).join(''));break;
 case 'idea':modal.close();if(easyIndex(d)!==i){d.ask=i;resetFact(d);render();updateEasy(d)}$('#answer').focus();break;
 case 'catalogSelect':mtTab=0;go('mt');break;
 case 'readyHelp':pop('开始前，花半分钟准备',note('擦镜头，找窗边亮一点的地方，关掉美颜和滤镜。')+'<p>'+profile.shoot+'</p><p>想同时做横版和竖版，就让主体保持在画面中间。每段开始和结束都多拍一秒。</p>'+B('close','准备好了','','primary wide'));break;
 case 'showPrompt':pop('工具会照这段话帮你做','<p>'+talk(d)+'</p><small>你只用确认事实。这里按选择自动整理，剪辑用的是你提供的素材。</small>'+B('close','知道了','','primary wide'));break;
 case 'changePlan':pop('先让顾客看到什么？',plans.map((s,n)=>B('usePlan:'+n,lessons[sector][orders[n][0]][0]+' · '+s,'','btn wide')).join(''));break;
 case 'usePlan':modal.close();d.plan=i;if(d.cuts){const v=d.cuts[d.cover];d.cuts=orders[i].map(q=>d.cuts.find(o=>o.kind===q));d.cover=d.cuts.indexOf(v)}render();break;
 case 'simplePlay':if(playing)togglePlay();elapsed=0;prep(d,0,false);togglePlay();$('.stage').scrollIntoView({block:'center'});break;
 case 'reviewAdvanced':editOpen=!editOpen;rerun();if(editOpen)$('#moreCut')?.scrollIntoView({block:'nearest'});break;
 case 'fixShot':shot=i;phase(1);break;
 case 'applyDraft':if(d){d.factName=d.name;d.answer=d.text;updateEasy(d)}break;
 }
});
let editOpen=false;
function easyMovie(d){
 const more=fullCutBoard(d),lines=d.cuts.map((f,i)=>{const bad=f.redo||checks(f).length;
 return '<div class="row statusline"><span class="pill">'+(i+1)+'</span><div class="grow"><b>'+lessons[sector][f.kind][0]+'</b><p class="tiny muted">'+esc(making(d)==='avatar'?(f.caption||subLine(d,shotStart(d,i))):caption(d,f))+'</p>'+(bad?'<small class="yellow">'+(f.redo?'需要补拍':checks(f).join('。'))+'</small>':'')+'</div>'+B('fixShot:'+i,'换一段','swap','link tiny')+'</div>'
 }).join('');
 if(editOpen)return more.replace('<section class="card flow">','<section class="card flow" id="moreCut">'+bar('<h3>更多调整</h3>',B('reviewAdvanced','收起','up','link tiny')));
 return '<div class="grid cutting">'+previewPane(d)+'<section class="card flow">'+bar(H('看看这三段'),B('reviewAdvanced','更多调整','edit','link tiny'))+
 '<p class="muted">已经帮你排好顺序、配好字幕。从头看一遍，重点看实物清不清楚、说得对不对。</p>'+lines+
 B('simplePlay','从头播放','play','btn wide')+note(''+(making(d)==='avatar'?'字幕跟着讲解词变化。点“修改讲解”可改整段内容。':'想改某一句、换封面或加讲解，点上面的“更多调整”。')+'')+
 '<div class="action">'+B('export','下载视频','save','btn')+B('phase:3','去发视频','next','primary grow')+'</div></section></div>'
}

