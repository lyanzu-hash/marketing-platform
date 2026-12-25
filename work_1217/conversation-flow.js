// An uncommitted conversation is separate from the last edited product.
// Save only serializable proposal data. Bind it to an item on material selection.
const conversationFlow=(()=>{
 const stages=['内容','画面','关注点','尺寸'];
 const methods={photo:'图生视频',shoot:'实拍剪辑',speaker:'数字人 · 正面口播',avatar:'数字人 · 商品旁讲解'};
 const goals=['展示商品或服务','吸引顾客到店','引导顾客下单','邀请顾客咨询'];
 const key=()=>'proposal:'+activeStoreId;
 const active=()=>page==='edit'&&!step&&!!homeVideoChat&&!homeVideoChat.bound&&homeVideoChat.key===videoConsultationKey();
 const topicDraft=()=>active()?homeVideoChat.proposal:null;
 const pending=()=>{
   const s=videoConsultations.get(key());
   return s?.brief?.subject||s?.input||s?.messages.find(m=>m.role==='user')?.text||(s?.quick?'快速制作':s?.materials?.length?'已选 '+s.materials.length+' 份素材':'');
 };
 function pause(){
   localWorkspace.remember(homeVideoChat);
   if(homeVideoChat&&!homeVideoChat.bound&&(homeVideoChat.quick||homeVideoChat.brief||homeVideoChat.input||homeVideoChat.materials.length||homeVideoChat.messages.length>1))
     videoConsultations.set(key(),homeVideoChat);
   homeVideoChat=null;
 }
 function resume(adopt=false){
   if(active())return $('#video-chat-input')?.focus();
   const s=videoConsultations.get(key());
   if(!s)return director.live()?start('','',[],{channel:storeCreativePreferences.channel||'mt'}):startVideoChat();
   if(adopt===true){
     s.advice=true;s.adviceSeen=false;
     if(!s.quick&&!s.brief&&!s.input){s.quick=true;p0Workflow.init(s,{channel:'tv'})}
   }
   videoConsultations.delete(key());
   homeVideoChat=s;s.key=videoConsultationKey();step=shot=0;
   if(s.proposal)creationOutput.restore(s.proposal);
   go('edit');
 }
 function start(text='',method='',ids=[],options={}){
   if(ids.length>3)return photoBatch.open(ids,text,chosen=>start(text,method,chosen,options));
   const {channel,subject}=options;
   step=shot=0;
   const s=homeVideoChat={...newVideoConsultation(false),key:videoConsultationKey(),source:null,
      materials:ids.slice(),preferred:method,stage:0,advice:!!options.advice,quick:Boolean(channel)};
   s.messages[0].text='今天想宣传什么？告诉我商品、服务或活动，我来安排一条短片。';
   if(s.quick)p0Workflow.init(s,options);
   go('edit');
   if(text.trim())onlineConsultation.submit(s,text);
   else if((director.live()||onlineConsultation.enabled())&&director.active(s)&&ids.length)onlineConsultation.submit(s,director.analyzeText);
   else if(!s.quick)$('#video-chat-input')?.focus({preventScroll:true});
 }
 function applySizes(d,b){
   if(b.channel)mode=b.channel;
   const ratios=b.ratios||[];
   if(mode==='tv'&&ratios.length){
     edRes=['9:16','3:4'].includes(ratios[0])?'720x1280':'1280x720';
   }else if(ratios.length){
     const list=releasePackage.allowedRatios().filter(r=>ratios.includes(r));
     if(list.length){d.outputMultiple=list.length>1;d.outputRatios=list;mtRatio=list[0]}
   }
   creationOutput.remember(d);
 }
 function update(s,before,text){
   let b=s.brief;
   if(!b)return;
   const fresh=!s.proposal||s.proposal.name!==b.subject;
   if(fresh)delete s.voice;
   const d=fresh?s.proposal={name:b.subject,unit:profile.unit,price:'',uid:-1,base:-1,tag:0,
      text:b.subject,concerns:[],making:s.preferred||'photo',goal:goals[0]}:s.proposal;
   if(fresh&&s.materials.some(i=>media[i]?.video)&&!s.preferred)d.making='shoot';
   if(fresh||before.price!==b.price||before.priceUnit!==b.priceUnit){
     d.price=b.price||'';
     if(b.priceUnit)d.unit=b.priceUnit;
   }
   if(fresh||before.closing!==b.closing||before.goal!==b.goal){
     if(b.goal==='visit'||/到店|进店|来店/.test(b.closing))d.goal=goals[1];
     else if(b.goal==='buy')d.goal=goals[2];
     else if(b.goal==='ask')d.goal=goals[3];
     else if(/下单|购买|团购/.test(b.closing))d.goal=goals[2];
     else if(/预约|咨询/.test(b.closing))d.goal=goals[3];
   }
   if(b.method)d.making=b.method;
   d.sec=b.seconds||10;
   d.plan=b.openingShot==='detail'?1:b.openingShot==='scene'?2:0;
   if(fresh||before.channel!==b.channel||before.visual!==b.visual){
     const asked=b.ratios||[];
     const changed=JSON.stringify(asked)!==JSON.stringify(s.lastRatios||[]);
     applySizes(d,{channel:fresh?(b.channel||storeCreativePreferences.channel):b.channel,ratios:fresh||changed?asked:[]});
     s.lastRatios=asked;
   }
   if(b.concern&&(fresh||b.concern!==before.concern)){
      const prefix=(before.concern||'')+'，';
      const incoming=b.concern.startsWith(prefix)?b.concern.slice(prefix.length):b.concern;
      const result=mergeChatTopics(d,incoming,before.focus!==b.focus?b.focus:'');
      if(result.full)s.note='一条短片最多选 3 项。可以在「关注点」里换选。';
      if(result.paired)b=s.brief=s.engine.sync({focus:''});
   }
   if(s.preferred&&!b.method)s.brief=s.engine.sync({method:d.making});
   s.stage=0;
 }
 function topicsChanged(d){
   const s=homeVideoChat;
   if(!s||d!==s.proposal)return;
   s.brief=s.engine.sync({concern:chatTopicSummary(d)});
   const target=main.querySelector('.dialogue-topic-preview');
   if(target)target.innerHTML=topicPreview(s);
   localWorkspace.schedule();
 }
 function syncSettings(s,changes={}){
   const d=s.proposal;
   if(!d)return;
   s.brief=s.engine.sync({seconds:d.sec,method:d.making,channel:d.outputMode,...changes});
   localWorkspace.schedule();
 }
 function commit(item,s){
   const d=s.proposal,b=s.brief;
   if(!d)return;
   item.unit=d.unit;item.price=d.price;
   if(d.making==='speaker'&&s.voice){
     item.voiceDraft=s.voice;
     delete s.voice;
   }
   for(const field of Object.keys(d))if(field.startsWith('output'))item[field]=snap(d[field]);
   customerTopics.sync(item,snap(d.concerns));
   assignCaptions(item,s);
   if(d.outputChosen)creationOutput.restore(item);
   s.stage=0;
   videoConsultations.delete(key());
 }
 function topicPreview(s){
   const d=s.proposal;
   if(!customerTopics.rows(d).length)return '';
   const copy={...d,cuts:orders[d.plan||0].map(kind=>({kind,caption:''}))};
   assignCaptions(copy,s);
   return customerTopics.preview(copy);
 }
 function assignCaptions(item,s){
   const b=s.brief;
   const put=(line,preferred)=>{
     if(!line||line.length>36||customerTopics.facts(item).includes(line)||line===item.name)return;
     const free=item.cuts.filter(c=>!c.caption);
     if(free.length<=customerTopics.facts(item).length)return;
     const cut=free.includes(item.cuts[preferred])?item.cuts[preferred]:free[0];
     cut.caption=line;
   };
   if(b.closing&&!/^(?:希望|想让|想要|吸引|提醒|邀请|目标|让顾客|引导|鼓励|先拍|拍摄|拍清|展示|建议|用)/.test(b.closing))put(b.closing,2);
   else put(['','欢迎到店看看','欢迎选购','详情欢迎咨询'][goals.indexOf(s.proposal.goal)],2);
   if(!/(?:\d+(?:\.\d+)?\s*(?:元|块)|(?:改成|做|拍)\d+秒|不要|去掉|别用|希望|想让|吸引顾客|视频|横屏|竖屏)/.test(b.focus))put(b.focus,1);
   if(!customerTopics.facts(item).length&&item.cuts[1].caption)item.text=item.cuts[1].caption;
 }
 const btn=(name,html,cls='',attr='')=>'<button type="button" data-convo="'+name+'" class="'+cls+'" '+attr+'>'+html+'</button>';
 const tag=(t,active)=>'<span class="dialogue-choice-dot">'+(active?I('check'):'')+'</span>'+esc(t);
 const brand=()=>'<div class="dialogue-brand"><span>'+I('spark')+'</span>商家营销助手</div>';
 function intro(s){
   const channel={mt:'美团视频',tv:'门店屏幕'}[s.engine.snapshot().channel];
   return '<div class="dialogue-welcome">'+brand()+'<h1>今天想宣传什么？</h1>'+
     '<p>'+(channel?'为'+channel+'做条短片。':'')+(s.preferred?'创作方式：'+methods[s.preferred]+'。':'')+'说说商品、服务或活动。如果有想重点介绍的内容，也可以一起说。</p>'+
     (getItem()?btn('manual','直接编辑已有商品'+I('next'),'link tiny'):'')+'</div>';
 }
 function attachments(s){
   return s.materials.length?'<div class="dialogue-pics">'+s.materials.map((id,i)=>
    '<div><img src="'+media[id].poster+'" alt="已选素材 '+(i+1)+'">'+btn('remove:'+i,I('close'),'','aria-label="移除素材 '+(i+1)+'"')+'</div>').join('')+
    (s.materials.length<3?btn('attach',I('plus'),'','aria-label="再加素材"'):'')+'</div>':'';
 }
 function explanation(s){
   const d=s.proposal,b=s.brief;
   if(!d||!b)return '';
   const words=[d.price?d.price+' 元 / '+d.unit:'',b.requirements,b.focus].filter(v=>v&&v!==d.name);
   const note=words.join(' · ');
   const size=d.outputMode==='tv'?'门店屏幕 · '+fmt(d.outputRes):'美团视频 · '+d.outputRatios.join('、');
   const labels=customerTopics.rows(d).map(row=>esc(row.custom||asks[sector][row.ask][0])+(row.answer?' · '+esc(row.answer):'（待核实）'));
   let t=0;
   const shots=(b.shots||[b.visual||'先看全貌',b.focus||'展示实物细节',b.closing||'用名称收尾']).map((line,i)=>{
     const start=t;t+=timing(d.sec)[i];
     return '<div class="dialogue-shot"><span>'+start+'–'+t+' 秒</span><p>'+esc(line)+'</p></div>';
   }).join('');
   const hint=d.outputMode==='mt'&&b.ratios?.some(r=>!releasePackage.allowedRatios().includes(r))?
     '<small class="dialogue-note">当前美团入口不支持所提比例，已保留可用尺寸。点尺寸可切换入口。</small>':'';
   return '<section class="dialogue-card" aria-label="制作方案">'+
     '<div class="dialogue-heading"><h2>'+esc(d.name)+'</h2><span>'+d.sec+' 秒短片</span>'+btn('stage:1',I('edit')+'修改','link tiny')+'</div>'+
     '<div class="dialogue-goal">'+esc(d.goal)+(note?' · '+esc(note):'')+'</div>'+
     '<div class="dialogue-shot-list">'+shots+'</div>'+
     (labels.length?btn('stage:3','<b>顾客关心</b><span>'+labels.join('、')+'</span>'+I('next'),'dialogue-row'):'')+
     '<div class="dialogue-settings">'+btn('stage:2',methods[d.making]+I('next'),'','aria-label="修改制作方式和开场"')+
     btn('stage:4',esc(size)+I('next'),'','aria-label="修改播放渠道、尺寸和时长"')+'</div>'+hint+
     btn('voice','<b>数字人配音</b><span>'+(s.voice?(d.making==='speaker'?(reviewVoice(s)?'内容已更新 · 核对配音':'本人配音约 '+Math.ceil(s.voice.duration)+' 秒 · 试听'):'已备好 · 使用我的声音'):'克隆我的声音')+'</span>'+I('next'),'dialogue-row')+
     btn('materials','<b>参考素材</b><span>'+(s.materials.length?'已选 '+s.materials.length+' 份':'选择或上传')+'</span>'+I('next'),'dialogue-row')+
     attachments(s)+(s.note?'<small class="dialogue-note">'+esc(s.note)+'</small>':'')+'</section>';
 }
 function wizard(s){
   const d=s.proposal,b=s.brief;
   const tiles=(items,value,action)=>'<div class="dialogue-tiles">'+items.map(([id,title,hint])=>
       btn(action+':'+id,'<span><strong>'+esc(title)+'</strong>'+(hint?'<small>'+esc(hint)+'</small>':'')+'</span>'+tag('',id===value),
         'dialogue-choice','aria-pressed="'+(id===value)+'"')).join('')+'</div>';
   let body='';
   if(s.stage===1)body='<h2>希望顾客看完做什么？</h2>'+
     '<label class="dialogue-name">这次主推<input id="dialogue-name" maxlength="48" value="'+esc(d.name)+'"></label>'+
     tiles(goals.map((str,i)=>[i,str,['让顾客看清实物或服务过程','用门店场景和到店提示收尾','说清规格和购买方式','邀请顾客了解详情或预约'][i]]),goals.indexOf(d.goal),'goal');
   if(s.stage===2)body='<h2>先给顾客看什么？</h2>'+
     tiles([['wide','整体外观','先看全貌，再讲细节'],['detail','细节特写','把最值得看的地方放在开头'],['scene','真实场景','从使用过程或门店开始']],b.openingShot||'wide','opening')+
     '<h3>制作方式</h3><div class="dialogue-methods">'+['photo','shoot'].map(id=>btn('method:'+id,methods[id],'','aria-pressed="'+(d.making===id)+'"')).join('')+btn('people','数字人','','aria-haspopup="dialog" aria-pressed="'+['speaker','avatar'].includes(d.making)+'"')+'</div>';
   if(s.stage===3)body=customerTopics.edit(d)+'<div class="topic-plan dialogue-topic-preview">'+topicPreview(s)+'</div>';
   if(s.stage===4)body='<h2>准备在哪里播放？</h2>'+creationOutput.markup(d)+
     '<h3>视频时长</h3><div class="dialogue-methods">'+[...new Set([6,10,15,d.sec])].sort((x,y)=>x-y).map(sec=>btn('duration:'+sec,sec+' 秒','','aria-pressed="'+(sec===d.sec)+'"')).join('')+'</div>';
   return '<section class="dialogue-card dialogue-wizard"><nav class="dialogue-progress" aria-label="分步调整">'+
     stages.map((v,i)=>btn('stage:'+(i+1),'<i>'+(i+1)+'</i>'+v,'',s.stage===i+1?'aria-current="step"':'')).join('')+'</nav>'+body+'</section>';
 }
 function adviceCard(s){
   if(!s.advice||s.stage)return '';
   const list=lessons[sector];
   return '<section class="dialogue-card adopted-advice"><strong>已采用拍摄建议 · '+esc(profile.label)+'</strong>'+
     list.map(([title,description],i)=>'<div class="dialogue-shot"><span>第 '+(i+1)+' 镜</span><p><b>'+esc(title)+'</b>　'+esc(description)+'</p></div>').join('')+
     '<small>按顺序拍摄或选用已有素材，实际分镜随素材调整。</small></section>';
 }
 function renderThread(s){
   const history=s.messages.slice(1);
   const waiting=history.at(-1)?.role==='user';
   const lead=s.stage||waiting?'':history.at(-1)?.text;
   let chat=(waiting?history:history.slice(0,-1)).map(({role,text})=>'<div class="dialogue-'+role+'">'+esc(text)+'</div>').join('');
   if(s.stage)chat='';
   const body=!history.length&&!s.brief&&!s.quick?intro(s):chat+(s.stage?'':brand())+
     (lead?'<div role="status" class="dialogue-assistant current">'+esc(lead)+'</div>':'')+
     (!s.quick&&lead&&s.proposal&&s.feedbackAction==='voice'?btn('voice','编辑口播与配音','btn'):'')+
     (!s.quick&&lead&&s.proposal&&s.feedbackAction==='video'?btn('make',s.materials.length?'开始制作':'选素材制作','btn'):'')+
     adviceCard(s)+(s.quick?'<div data-quick-guide></div>':s.brief?(s.stage?wizard(s):explanation(s)):'');
   return '<div class="dialogue"><div class="dialogue-top">'+btn('back',I('back')+'首页','link tiny')+
      '<span>'+esc(s.stage?s.proposal.name:shop)+' · '+(s.stage?'分步调整':'智能创作')+'</span>'+(s.stage>1&&s.stage<4?btn('stage:0',I('check')+'回到方案','link tiny'):btn('new',I('plus')+'新对话','link tiny'))+'</div>'+
     body+(!s.quick&&!s.brief?attachments(s):'')+'</div>';
 }
 function dock(s){
   const actions=s.stage?btn('prev',s.stage===1?'返回方案':'上一步','btn')+btn('next',(s.stage===4?'完成调整':'下一步')+I('next'),'primary'):
     btn('steps','分步调整','btn')+btn('make',(s.materials.length?'开始制作':'选素材制作')+I('next'),'primary');
   return (!s.quick&&s.brief?'<div class="dialogue-actions">'+actions+'</div>':'')+renderVideoConsultation(s);
 }
 function draw(scroll=true){
   const s=homeVideoChat;
   if(!active())return;
   if(!s.quick&&s.brief&&!s.proposal)update(s,{},s.messages.find(m=>m.role==='user')?.text||'');
   videoChatDock.hidden=false;
   videoChatDock.classList.add('dialogue-dock');
   renderedVideoChat=null;
   main.innerHTML=renderThread(s);
   const guide=s.quick?p0Workflow.mount(s):null;
   if(!s.quick&&!s.brief&&s.preferred==='avatar'){
     const note=document.createElement('section');
     note.className='creation-note';
     note.innerHTML='<label for="clerk-brief">商品旁讲解提示词</label><textarea id="clerk-brief" rows="4" maxlength="4096"></textarea><div><button type="button" data-clerk-copy>复制提示词</button><button type="button" data-clerk-reset>恢复推荐</button></div><small>先写下店员的介绍方式，再通过下方对话补充商品。实际展示按店员和字幕设置执行。</small>';
     main.querySelector('.dialogue').append(note);
     const editor=note.querySelector('textarea');
     const starter='让数字店员站在商品旁边，不遮挡商品和价格。先说顾客最关心的特点，用简短的字幕介绍，再引导顾客到店了解。';
     const restore=note.querySelector('[data-clerk-reset]');
     const update=()=>{editor.value=s.engine.saveState().manualPrompt??starter;restore.disabled=!s.engine.hasCustomPrompt()};
     editor.oninput=()=>{s.engine.editPrompt(editor.value);restore.disabled=false;localWorkspace.schedule()};
     restore.onclick=()=>{s.engine.editPrompt(null);update();localWorkspace.schedule()};
     note.querySelector('[data-clerk-copy]').onclick=()=>copyVideoChatPrompt(editor.value);
     update();
   }
   videoChatDock.innerHTML=dock(s);
   if(s.quick)videoChatDock.querySelector('[data-video-chat-action=attach]').onclick=e=>{
     e.stopPropagation();
     guide.attach();
   };
   onlineConsultation.discover();
   const input=$('#video-chat-input');
   input.placeholder=director.active(s)?'描述视频想法，或告诉我想改哪里…':s.brief?'继续说说想怎么改…':'说说今天想宣传什么…';
   if(onlineConsultation.codex&&director.active(s)){
     const busy=!!s.guide.director.busy;
     for(const el of videoChatDock.querySelectorAll('textarea,button'))el.disabled=busy;
     if(busy)input.placeholder='正在整理建议…';
   }
   if(director.live()&&director.active(s)){
     const busy=!!s.guide.director.busy;
     input.placeholder=busy?'正在等待模型回复…':'说说想法，或继续调整方案…';
     for(const el of videoChatDock.querySelectorAll('textarea,button'))el.disabled=busy;
     const attach=videoChatDock.querySelector('[data-video-chat-action=attach]');
     attach.title='添加参考图';attach.setAttribute('aria-label',attach.title);
     videoChatDock.querySelector('.speech-launch')?.remove();
   }
   const details=videoChatDock.querySelector('[data-video-chat-action=details]');
   details.hidden=true;
   if(s.brief&&!s.quick)showCompleteVideoPlan(s,false);
   if(s.stage===4)creationOutput.bind(main,s.proposal);
   if(scroll){
     const view=homeFind('#view');
     view.scrollTop=0;
     const latest=main.querySelector('.dialogue-user:last-of-type')||[...main.querySelectorAll('.dialogue-user')].at(-1);
     if(s.advice&&!s.adviceSeen&&main.querySelector('.adopted-advice'))view.scrollTop=Math.max(0,main.querySelector('.adopted-advice').getBoundingClientRect().top-view.getBoundingClientRect().top-72);
     else if(latest&&(s.quick||s.messages.length>3))view.scrollTop=Math.max(0,latest.getBoundingClientRect().top-view.getBoundingClientRect().top-16);
     const make=main.querySelector('.creative article [data-do=make]');
     if(make)requestAnimationFrame(()=>{
       if(!make.isConnected||homeVideoChat!==s)return;
       const bottom=Math.min(view.getBoundingClientRect().bottom,videoChatDock.getBoundingClientRect().top);
       view.scrollTop+=Math.max(0,make.getBoundingClientRect().bottom-bottom+42);
     });
   }
   localWorkspace.schedule();
 }
 function guidance(s){
   const b=s.brief;
   const name=s.proposal?.name||b?.subject||s.source?.name?.trim();
   if(!name)return '先告诉我这次想宣传什么。商品名、服务名或活动名都可以，我会接着帮你判断要拍什么。';
   const shots=b?.shots||[];
   if(s.bound&&s.source?.cuts?.length)return '「'+name+'」已经有画面了。先播放一遍，看看开头有没有抓住重点。你告诉我哪一段想改，价格或文案也可以直接说。';
   if(s.materials.length){
     const count=s.materials.length;
     const detail=count<3&&shots[1]?'有细节照片的话，再补一份会更好。可以拍这个画面：'+shots[1]+'。':'可以先做一版看效果。';
     return '你已经选了 '+count+' 份素材，够开始做了。'+detail;
   }
   const shot=shots[0]?.replace(/。$/,'');
   return '先准备一张「'+name+'」的照片，或者一小段实拍。'+(shot?'如果还没拍，第一镜可以'+shot+'。':'')+'有现成的就点「选素材制作」。';
 }
 function materialGuidance(s){
   const b=s.brief;
   if(b.materialHint==='still')return '一张成品照就够了。我会先放整张，再放大一个细节，最后回到全图加一句收尾。点「选素材制作」把照片传上来。';
   if(b.materialHint==='video')return '有现成实拍就从那段剪。传上来后先看片头，去掉等待或晃动的部分，再看要不要补一个特写。';
   const shot=b.shots?.[0]?.replace(/。$/,'');
   return '现在先拍一张清楚的照片就可以。'+(shot?'可以'+shot+'，手机拿稳，让主体留在画面中间。':'把主体拍清楚，手机拿稳。')+'拍完回来上传。';
 }
 function alternate(s){
   const b=s.brief;
   const shot=b?.shots?.[0]?.replace(/。$/,'');
   if(!shot)return '说说你更想突出哪一点，我按那个重点重新安排。';
   const next=b.shots?.[1]?.replace(/。$/,'');
   return '试个不同的开头。第一镜可以'+shot+'。'+(next?'下一镜再'+next+'。':'')+'这样开头合适吗？';
 }
 function firstPlan(s){
   const b=s.brief,d=s.proposal;
   const shot=b.shots?.[0]?.replace(/。$/,'');
   let prompt;
   if(s.materials.length)prompt='已经有素材，可以先用它做一版。';
   else if(b.focus||b.concern||d.price)prompt='手上有现成照片或视频吗？有一份就能先做。';
   else {
     prompt='你最想让顾客记住哪一点？说一个真实的卖点，我可以把它放进画面或字幕。';
     s.awaiting='focus';
   }
   return '「'+d.name+'」我建议先做 '+d.sec+' 秒。'+(shot?'开头可以'+shot+'。':'')+prompt;
 }
 function accept(s,text,before,result){
   s.feedbackAction='';
   // Keep typed navigation on the same validation path as the visible buttons.
   const command=result.command||(s.stage&&/^(?:继续|跳过)[。！! ]*$/.test(text)?'下一步':'');
   if(s.quick)return p0Workflow.accept(s,text,before,result);
   if(command&&s.proposal){
     s.input='';$('#video-chat-input').value='';
     if(command==='分步调整')return move(s,1);
     if(command==='下一步'){
       if(!s.stage)return make(s);
       return move(s,s.stage===4?0:s.stage+1);
     }
     if(command.endsWith('上一步'))return s.stage?move(s,s.stage-1):go('home');
     return move(s,0);
   }
   if(result.error){
     s.messages.push({role:'user',text},{role:'assistant',text:result.text});
     s.input=text;
     draw();
     if(s.stage)toast(result.text);
     return;
   }
   s.note='';
   s.brief=result.brief;
   s.input='';
   if(s.brief&&!result.unchanged)update(s,before,text);
   const b=s.brief,d=s.proposal;
   let reply=result.text;
   if(!result.unchanged)s.awaiting=null;
   if(b&&!result.unchanged){
     const changes=[];
     if(before.seconds!==b.seconds)changes.push('时长改为 '+b.seconds+' 秒');
     if(before.openingShot!==b.openingShot&&b.openingShot)changes.push('开头改为'+({wide:'全貌',detail:'特写',scene:'场景'}[b.openingShot]||'新的画面'));
     if(before.method!==b.method&&b.method)changes.push('用'+methods[d.making]+'制作');
     if(before.price!==b.price||before.priceUnit!==b.priceUnit)changes.push(d.price?'店内价改为 '+d.price+' 元 / '+d.unit:'已移除店内价');
     if(before.channel!==b.channel&&b.channel)changes.push('改为'+(b.channel==='tv'?'门店屏幕':'美团视频'));
     if(before.visual!==b.visual&&!changes.some(v=>v.startsWith('开头')))changes.push('已调整画面建议');
     if(before.concern!==b.concern&&b.concern)changes.push('已更新顾客关注点');
     if(before.focus!==b.focus&&b.focus)changes.push('可以把「'+b.focus+'」放在中段，让顾客看见这个卖点');
     if(before.closing!==b.closing&&b.closing)changes.push('已调整片尾');
     reply=!before.subject||before.subject!==b.subject?firstPlan(s):
        changes.length?changes.join('，')+'。':result.text;
   }
   if(result.intent==='ready')reply=s.quick?'核对视频设置，添加本店素材后就可以生成预览。':guidance(s);
   if(result.intent==='alternate'&&b)reply=alternate(s);
   if(result.intent==='materials'&&b)reply=materialGuidance(s);
   if(result.intent==='voice'){
     reply=d?'可以给「'+d.name+'」加口播。点「编辑口播与配音」核对稿子，再试听配音。':'先告诉我想介绍的商品，我再帮你准备口播。';
     s.feedbackAction='voice';
   }
   if(result.intent==='video'){
     reply=s.quick?'选好照片后点「用 Seedance 生成视频」，已有视频可直接剪辑。':d?(s.materials.length?'可以用已选素材制作视频。':'这条视频还没制作。选一张商品照片或一段实拍就能开始。'):'先告诉我想宣传什么，再选实拍素材做成视频。';
     s.feedbackAction='video';
   }
   if(b?.focus&&!before.focus&&!s.materials.length&&!b.materialHint&&result.intent!=='alternate'&&before.subject){
     reply+=' 手上已经有照片或视频吗？有一份就能开始。';
   }
   s.feedback='';
   s.messages.push({role:'user',text},{role:'assistant',text:reply});
   draw();
 }
 function move(s,stage){
   const d=s.proposal;
   if(s.stage===1&&!d.name.trim()){toast('请写下要宣传的商品、服务或活动');return $('#dialogue-name').focus()}
   if(s.stage===3&&customerTopics.issue(d)){
     const issue=customerTopics.issue(d);toast(issue.msg);return $('#'+customerTopics.fieldId(issue.i))?.focus();
   }
   if(s.stage===4)syncSettings(s);
   if(!stage&&s.stage){
     const summary='调整后的方案在这里，接下来可以选素材。';
     if(s.messages.at(-1)?.text!==summary)s.messages.push({role:'assistant',text:summary});
   }
   s.stage=stage;draw();
 }
 function voiceScript(s){
   const d=s.proposal;
   const outro=['','欢迎到店看看','欢迎选购','详情欢迎咨询'][goals.indexOf(d.goal)];
   const price=d.price?'每'+d.unit+d.price+'元':'';
   const parts=['今天给大家介绍一下'+d.name,price,...customerTopics.facts(d),outro].filter(Boolean);
   return [...new Set(parts)].map(t=>/[。！？!?]$/.test(t)?t:t+'。').join('');
 }
 function reviewVoice(s){
   return !!s.voice&&s.voice.basis!==voiceScript(s);
 }
 function chooseVoice(s){
   const d=s.proposal;
   const basis=voiceScript(s);
   const text=s.voice&&s.voice.text!==s.voice.basis?s.voice.text:basis;
   voiceClone.open({text,editable:true,previous:s.voice,review:reviewVoice(s),currentPrice:d.price?d.price+' 元 / '+d.unit:'',
     onUse:(file,text,duration)=>{
       s.voice={file,text,duration,basis};
       d.making='speaker';syncSettings(s);
       s.note='数字主播的成片时长会随配音调整。';
       draw(false);
     },
     onRemove:()=>{delete s.voice;s.note='已移除配音，仍可使用数字主播。';draw(false)}
   });
 }
 function make(s){
   if(s.proposal.making==='speaker'&&reviewVoice(s))return chooseVoice(s);
   s.pickingOnly=false;
   if(s.materials.length)return makeVideoFromChat(s,s.materials);
   pickVideoChatMaterial(s);
 }
 function useMaterial(s,id){
   if(s.materials.length>=3)return toast('已选 3 份，请移除后再添加。');
   if(!s.materials.includes(id)&&media[id]?.branch===activeStoreId)s.materials.push(id);
   modal.close();draw(false);
 }
 async function receive({session:s,makeNow},files){
   const existing=makeNow?[]:s.materials;
   const max=existing.some(id=>media[id].video)||Array.from(files).some(f=>f.type.startsWith('video/'))?3:20;
   if(files.length+existing.length>max){toast(max===3?'含视频时最多 3 份素材':'最多添加 20 张照片');return}
   const ids=[],errors=[];
   pop('添加素材',note('正在读取本店素材…'),true);
   for(const file of files){
     if(homeVideoChat!==s)break;
     try{ids.push(await readShopAsset(file))}
     catch(err){errors.push(err.message)}
   }
   modal.close();
   if(homeVideoChat!==s)return;
   if(existing.length+ids.length>3){
     localWorkspace.schedule();
     return photoBatch.open([...existing,...ids],s.brief?.subject||s.input,chosen=>{
       if(homeVideoChat!==s)return;
       if(makeNow)return makeVideoFromChat(s,chosen);
       s.materials=chosen;draw(false);
     });
   }
   if(makeNow&&ids.length&&!errors.length)return makeVideoFromChat(s,ids);
   s.materials.push(...ids);draw(false);
   if(errors.length)toast(errors[0]);
 }
 document.addEventListener('input',e=>{
   if(e.target.id!=='dialogue-name'||!active())return;
   const s=homeVideoChat;
   s.proposal.name=videoChatDraftText(e.target.value,48);
   if(s.proposal.name)syncSettings(s,{subject:s.proposal.name});
 });
 document.addEventListener('click',e=>{
   const el=e.target.closest('[data-convo]');
   if(!el||!active())return;
   const [action,value]=el.dataset.convo.split(':'),s=homeVideoChat,d=s.proposal;
   switch(action){
     case 'back':go('home');break;
     case 'new':if(s.quick)start('','',[],{channel:s.guide.channel});else startVideoChat();break;
     case 'manual':homeVideoChat=null;selectMaking(s.preferred||'photo');toEditor();break;
     case 'steps':move(s,1);break;
     case 'stage':move(s,Number(value));break;
     case 'next':move(s,s.stage===4?0:s.stage+1);break;
     case 'prev':move(s,s.stage-1);break;
     case 'goal':{
       d.goal=goals[+value];
       const closing=['','欢迎到店看看','欢迎选购','详情欢迎咨询'][+value];
       syncSettings(s,{closing});draw(false);break;
     }
     case 'opening':{
       d.plan=['wide','detail','scene'].indexOf(value);
       syncSettings(s,{openingShot:value,visual:['先拍全貌','先拍特写','先拍门店或使用场景'][d.plan]});draw(false);break;
     }
     case 'people':digitalPeople.open(mode=>{d.making=mode;syncSettings(s);draw(false)});break;
     case 'method':d.making=value;syncSettings(s);draw(false);break;
     case 'duration':d.sec=+value;syncSettings(s);draw(false);break;
     case 'make':make(s);break;
     case 'voice':chooseVoice(s);break;
     case 'materials':s.pickingOnly=true;pickVideoChatMaterial(s);break;
     case 'attach':openVideoChatUpload(s);break;
     case 'remove':s.materials.splice(+value,1);draw(false);break;
   }
 });
 return {active,start,pause,resume,pending,draw,topicDraft,topicsChanged,applySizes,accept,commit,syncSettings,receive,useMaterial,make,guidance,alternate};
})();
