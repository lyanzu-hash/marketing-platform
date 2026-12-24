// A short, deterministic route for a merchant's first real video. No external model is required.
const p0Workflow=(()=>{
 const clean=(v,n)=>String(v??'').replace(/[<>\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/g,' ').trim().slice(0,n);
 const forbidden=/全网第一|全国第一|百分百保证|绝对有效|包治|100%有效|全网最低|效果永久|最好的|永久有效|一定见效|根治|最好吃/;
 const working=new WeakSet();
 const analyses=new WeakMap();
 const flash=q=>q.channel==='mt'&&route==='flash';
 function open(channel,subject='',ids=[],seconds=10,goal='intro',approved=[],ad=null){
   conversationFlow.start('','',ids,{channel,subject,seconds,goal,approved,ad,photoAd:!!ad&&ids.every(i=>!media[i].video)});
 }
 function init(s,options={}){
   if(s.guide)return s.guide;
   const d=s.engine.snapshot();
   const first=media[s.materials[0]]?.el;
   const portrait=first&&(first.videoHeight||first.naturalHeight)>(first.videoWidth||first.naturalWidth);
   s.guide={step:0,manualPrompt:options.ad?.customAdBrief??null,lastRecommended:options.ad?.lastAdBrief||null,photoAd:!!options.photoAd,ad:!!options.ad||!!options.photoAd,script:options.ad?.script||'',price:options.ad?.price||'',unit:options.ad?.unit||profile.unit,closing:options.ad?.closing||'',subject:options.subject||d.subject||'',focus:options.ad?.focus||d.focus||'',
     channel:options.channel||d.channel||'mt',seconds:options.seconds||d.seconds||10,
     goal:options.goal||(d.goal==='visit'?'visit':'intro'),
     format:s.brief?.ratios?.[0]||(portrait?'9:16':'16:9'),approved:options.approved||[],
     industry:sector,store:'',verified:false,query:'',filter:'all',sort:'new'};
   save(s);
   return s.guide;
 }
 function suggestedScript(q){
   return [q.subject.trim()?'今天给大家介绍'+q.subject.trim():'',q.focus.trim(),
     q.price?'店内价每'+q.unit+q.price+'元':'',q.closing.trim()||'欢迎到店了解'].filter(Boolean).join('，')+'。';
 }
 function save(s){
   const q=s.guide;
   if(q.ad){
     const next=suggestedScript(q);
     if(q.script&&q.lastScript&&q.script===q.lastScript)q.script=next;
     q.lastScript=next;
   }
   if(flash(q))q.format='16:9';
   s.brief=s.engine.sync({subject:q.subject.trim(),focus:q.focus.trim(),channel:q.channel,
     seconds:q.seconds,visual:q.format,goal:q.goal,price:q.price||'',priceUnit:q.unit||'',closing:q.closing||''});
   s.awaiting=q.subject.trim()&&!q.focus.trim()?'focus':null;
   localWorkspace.schedule();
 }
 function accept(s,text,before,result){
   const q=init(s),d=s.engine.snapshot();
   // A chat reply may redraw the card before the browser dispatches the details toggle event.
   const settings=main.querySelector('[data-quick-guide] .q-settings');
   if(settings)q.settingsOpen=settings.open;
   if(result.command){
     s.input='';
     if(result.command==='下一步'){
       if(s.materials.length)return main.querySelector('#quickNext')?.click();
       main.querySelector('[data-q=add]')?.focus();return;
     }
     q.step=result.command.endsWith('上一步')?Math.max(0,q.step-1):0;
     conversationFlow.draw();return;
   }
   const adBefore=JSON.stringify([q.subject,q.focus,q.price,q.unit]);
   const previous=JSON.stringify([q.subject,q.focus,q.channel,q.format,q.seconds,q.goal]);
   let reply=result.error?result.text:'';
   if(!result.error){
     for(const field of ['subject','focus','channel','seconds']){
       if(d[field]!==before[field]&&d[field]!=null)q[field]=d[field];
     }
     if(/竖屏|竖版|9\s*[:：]\s*16/.test(text))q.format='9:16';
     else if(/横屏|横版|16\s*[:：]\s*9/.test(text))q.format='16:9';
     if(/突出卖点|细节优先|先拍特写/.test(text))q.goal='detail';
     else if(/商品介绍|介绍商品/.test(text))q.goal='intro';
     else if(d.goal==='visit'||/门店引流/.test(text))q.goal='visit';
     if(result.intent==='alternate')q.goal=q.goal==='detail'?'intro':'detail';
     if(flash(q)&&q.format==='9:16')reply='闪购只支持横屏实拍，已保留横屏。';
   }
   if(q.ad){
     if(before.price!==d.price)q.price=d.price||'';
     if(units.includes(d.priceUnit))q.unit=d.priceUnit;
     if(q.photoAd&&flash(q)){q.channel='tv';reply='闪购需要实拍视频，原图广告已保留门店屏幕。'}
   }
   if(q.ad&&q.script&&q.script!==q.lastScript&&adBefore!==JSON.stringify([q.subject,q.focus,q.price,q.unit]))reply='已更新商品资料。原讲解稿已保留，请核对价格和卖点。';
   save(s);
   const changed=previous!==JSON.stringify([q.subject,q.focus,q.channel,q.format,q.seconds,q.goal]);
   if(changed||adBefore!==JSON.stringify([q.subject,q.focus,q.price,q.unit]))q.verified=false;
   if(result.intent==='voice')reply='先生成预览，再在成片页发送“配音”打开口播编辑。';
   if(result.intent==='video'||result.intent==='materials'||result.intent==='ready'){
     reply=!q.subject?'想介绍什么商品？':!s.materials.length?'请先选一份本店素材。':'核对素材顺序和授权后，可以生成预览。';
   }
   if(!reply)reply=changed?'已更新为'+summary(q)+'。'+(q.subject?'还可以继续改。':'想宣传什么商品或服务？'):
     '可以直接改商品、卖点、渠道和时长，例如“改成 20 秒竖屏”。镜头字幕可在预览后逐条调整。';
   s.messages.push({role:'user',text},{role:'assistant',text:reply});
   s.input='';
   conversationFlow.draw();
 }
 function summary(q){
   return [q.subject,q.channel==='mt'?'美团视频':'门店屏幕',q.format,q.seconds+' 秒',cinemaEngine.goals[q.goal].label].filter(Boolean).join(' · ');
 }
 function adLines(q){
   const price=q.price?q.price+' 元 / '+q.unit:'';
   return [q.subject,q.focus||price||q.subject,[price,q.closing||'欢迎到店了解'].filter(Boolean).join(' · ')];
 }
 function plan(s){
   const q=s.guide,ids=s.materials;
   const story=cinemaEngine.plan(sector,q.goal,q.seconds);
   if(!ids.length)return [];
   const samples=Object.fromEntries(ids.map(id=>[id,analyses.get(media[id])||{}]));
   const sequence=q.photoAd?[ids[0],ids[1]??ids[0],ids[2]??ids.at(-1)]:q.ad&&ids.length===1&&media[ids[0]].video?Array(3).fill(ids[0]):ids;
   const cuts=cinemaEngine.arrange(sequence,media,story,samples);
   if(s.advice)cuts.forEach((c,i)=>{c.cinemaTitle=lessons[sector][i][0];c.camera=lessons[sector][i][1]});
   if(q.ad){
     const lines=adLines(q);
     cuts.forEach((c,i)=>{c.cinemaTitle=['商品亮相','卖点讲解','行动引导'][i];c.camera=lines[i];c.caption=lines[i]});
   }
   for(const cut of cuts){
     const record=q.approved.find(x=>x.id===cut.m);
     if(record)Object.assign(cut,{cinemaTitle:record.title,camera:record.prompt,aiOrigin:true});
   }
   return cuts;
 }
 async function existingClip(file){
   for(const row of ownClips()){
     const saved=row.m.file;
     if(!saved||saved.name!==file.name||saved.size!==file.size||saved.type!==file.type)continue;
     if(saved===file)return row;
     const chunk=1024*1024;
     let equal=true;
     for(let offset=0;offset<file.size;offset+=chunk){
       const [a,b]=await Promise.all([file,saved].map(f=>f.slice(offset,offset+chunk).arrayBuffer()));
       const bytes=new Uint8Array(b);
       if(new Uint8Array(a).some((value,i)=>value!==bytes[i])){equal=false;break}
     }
     if(equal)return row;
   }
 }
 function mount(s){
   const q=init(s),root=main.querySelector('[data-quick-guide]');
   const real=activeStoreId>=types.length;
   const button=(action,label,css='')=>'<button type="button" class="'+css+'" data-q="'+action+'">'+label+'</button>';
   const field=(name,label,limit,hint)=>'<label>'+label+'<input name="'+name+'" maxlength="'+limit+'" value="'+esc(q[name])+'" placeholder="'+esc(hint)+'"></label>';
   const select=(name,label,options)=>'<label>'+label+'<select name="'+name+'">'+options.map(([v,t])=>'<option value="'+v+'" '+(String(q[name])===String(v)?'selected':'')+'>'+esc(t)+'</option>').join('')+'</select></label>';
   q.step=2;
   function guidanceText(){
     if(!q.subject.trim())return '想宣传什么？可以先发照片，也可以直接告诉我商品和卖点。';
     if(!s.materials.length)return '给我一份「'+q.subject+'」的'+(q.photoAd?'照片':flash(q)?'实拍视频':'照片或视频')+'，就可以看看效果。';
     return '素材已选好。看看下面的画面和讲解，想调整哪里直接告诉我。';
   }
   const redraw=()=>conversationFlow.draw(false);
   const ids=s.materials;
   const flashHint=flash(q)?'<small class="q-hint">当前美团闪购只支持横屏实拍视频。</small>':'';
   let body='';
   {
     if(q.ad)body+='<b>'+(q.photoAd?'原图广告短片':'合成商品广告')+'</b>';
     if(!real)body+='<div class="q-pair">'+field('store','先创建本店',12,'门店名称')+select('industry','所属行业',types.map((t,i)=>[i,t.label]))+'</div>';
     body+='<div class="q-pair q-basic">'+field('subject','商品或服务',28,'想介绍什么？')+field('focus','卖点（选填）',26,'例如 每盒净重 250 克')+'</div>';
     if(q.ad)body+='<details class="q-extra" '+(q.price||q.script?'open':'')+'><summary>价格和讲解稿</summary><div class="q-pair">'+field('price','店内价（选填）',8,'如 99.90')+select('unit','计价单位',units.map(u=>[u,u]))+'</div>'+field('closing','收尾引导（选填）',18,'欢迎到店了解')+field('script','讲解稿（选填）',108,'留空按商品、卖点、价格编排')+'</details>';
   }
   {
     body+='<details class="q-extra q-settings" '+(q.settingsOpen?'open':'')+'><summary>'+esc(summary(q).split(' · ').slice(q.subject?1:0).join(' · '))+'　修改</summary>'+'<div class="q-pair">'+select('channel','播放渠道',q.photoAd&&route==='flash'?[['tv','门店屏幕']]:[['mt','美团视频'],['tv','门店屏幕']])+
       select('format','视频规格',flash(q)?[['16:9','横屏 16:9']]:[['16:9','横屏 16:9'],['9:16','竖屏 9:16']])+
       '<label>时长（秒）<input name="seconds" type="number" min="3" max="90" step="1" value="'+q.seconds+'"></label>'+
       select('goal','营销目的',Object.entries(cinemaEngine.goals).map(([k,g])=>[k,g.label]))+'</div>'+flashHint+
       (q.photoAd&&route==='flash'?'<small>当前闪购入口要求实拍视频，原图广告默认用于门店屏幕。</small>':'')+
       '<div class="q-options">'+[6,10,15,20,30].map(n=>button('seconds:'+n,n+' 秒',q.seconds===n?'chosen':'')).join('')+'</div>';
     body+='</details>';
   }
   {
     body='<div class="q-composition"><div class="q-data">'+body+'</div>';
     body+='<section class="creation-note"><label for="quick-prompt">最终提示词</label>'+
       '<textarea id="quick-prompt" rows="4" maxlength="4096" aria-describedby="quick-note-help" placeholder="填写商品后会自动整理，也可以直接写"></textarea>'+
       '<div class="q-options"><button type="button" data-quick-copy>复制提示词</button><button type="button" data-quick-restore>恢复推荐词</button></div>'+
       '<small id="quick-note-help">提示词随资料更新，可直接修改。本地制作按商品信息、素材和视频设置执行。</small></section></div>';
     body+=flashHint+
       '<div class="q-options">'+button('add',I('plus')+(q.photoAd?'添加商品照片':flash(q)?'添加实拍视频':'添加照片或视频'),'chosen')+button('library','本店素材库')+'</div>'+
       '<div class="q-library" hidden><div class="q-search">'+field('query','搜索素材',80,'文件名或标签')+
       select('filter','类型',q.photoAd?[['all','照片']]:[['all','全部'],['photo','照片'],['video','视频']])+select('sort','排序',[['new','最新'],['old','最早'],['name','名称']])+'</div><div class="q-list"></div></div>'+
       '<div class="q-selected"></div><div class="q-plan"></div>'+
       '<label class="q-agree"><input name="verified" type="checkbox" '+(q.verified?'checked':'')+'>我已核实卖点，并有权使用这些素材</label>';
   }
   root.innerHTML='<p class="dialogue-assistant current q-guide">'+esc(guidanceText())+'</p><section class="dialogue-card quick-card">'+
     body+'<input type="file" name="files" multiple hidden accept="'+(q.photoAd?'image/*':flash(q)?'video/*':'image/*,video/*')+'">'+
     '<div role="status" class="q-status"></div><div class="q-footer"><button id="quickNext" type="button" class="primary">生成视频预览</button></div></section>';
   const find=sel=>root.querySelector(sel);
   const status=msg=>{find('.q-status').textContent=msg};
   const fileInput=find('[name=files]');
   find('.q-settings').ontoggle=e=>{if(e.target.isConnected)q.settingsOpen=e.target.open};
   const editor=find('#quick-prompt'),restore=find('[data-quick-restore]'),copy=find('[data-quick-copy]');
   function recommended(){
     const storeName=real?shop:q.store.trim();
     const title=q.subject.trim();
     const format=[q.channel==='mt'?'美团视频':'门店屏幕',q.format,q.seconds+' 秒',cinemaEngine.goals[q.goal].label].join(' · ');
     if(q.ad)return [format,merchantAdBrief({title,focus:q.focus.trim(),price:q.price,unit:q.unit,closing:q.closing.trim(),script:q.script,goal:q.goal,storeName}),ids.length?'按选择顺序使用 '+ids.length+' 份素材。':'请选用真实素材。'].join('\n');
     return [format,
       (storeName?'为「'+storeName+'」':'')+'制作一条'+(title?'介绍「'+title+'」的':'')+'宣传短片。',
       q.focus.trim()?'重点展示'+q.focus.trim()+'。':'',
       q.ad&&q.price?'店内价 '+q.price+' 元 / '+q.unit:'',
       q.ad&&q.script?'讲解稿 '+q.script:'',
       q.ad?'结尾 '+(q.closing||'欢迎到店了解'):'',
       ids.length?'按选择顺序使用 '+ids.length+' 份素材，保留真实外观，字幕简洁。':'用真实素材展示商品或服务，字幕简洁。'
     ].filter(Boolean).join('\n');
   }
   function refreshNote(){
     const next=recommended();
     if(q.lastRecommended!=null&&next!==q.lastRecommended&&q.manualPrompt!=null){
       const merged=mergeMerchantPrompt(q.lastRecommended,q.manualPrompt,next);
       q.manualPrompt=merged===next?null:merged;
     }
     q.lastRecommended=next;
     const note=q.manualPrompt??next;
     const script=find('[name=script]');
     if(script&&script.value!==q.script)script.value=q.script;
     if(editor.value!==note)editor.value=note;
     if(s.brief)s.brief.prompt=editor.value;
     restore.disabled=q.manualPrompt==null;
     copy.disabled=!note.trim();
     editor.style.height='auto';
     editor.style.height=Math.max(100,editor.scrollHeight+4)+'px';
   }
   editor.oninput=()=>{
     q.manualPrompt=editor.value===q.lastRecommended?null:editor.value;
     refreshNote();
     localWorkspace.schedule();
   };
   copy.onclick=()=>copyVideoChatPrompt(editor.value);
   restore.onclick=()=>{
     q.manualPrompt=null;
     refreshNote();
     localWorkspace.schedule();
     editor.focus({preventScroll:true});
   };
   function refreshSummary(){
     refreshNote();
     find('.q-guide').textContent=guidanceText();
     find('.q-settings summary').textContent=[q.channel==='mt'?'美团视频':'门店屏幕',q.format,q.seconds+' 秒',cinemaEngine.goals[q.goal].label].join(' · ')+'　修改';
   }
   function library(){
     const list=find('.q-list');
     if(!list)return;
     const rows=ownClips().filter(({m})=>(!q.photoAd||!m.video)&&(!flash(q)||m.video)&&
       (q.filter==='all'||q.filter===(m.video?'video':'photo'))&&
       [clipName(m),m.file?.name].join(' ').toLowerCase().includes(q.query.trim().toLowerCase()));
     if(q.sort==='old')rows.reverse();
     if(q.sort==='name')rows.sort((a,b)=>clipName(a.m).localeCompare(clipName(b.m),'zh'));
     list.innerHTML=rows.map(({i,m})=>{
       const position=ids.indexOf(i);
       const label=position<0?'选择':'已选 '+(position+1);
       return button('pick:'+i,'<img loading="lazy" alt="'+(m.video?'视频':'照片')+'" src="'+esc(m.poster)+'">'+
         '<span>'+label+(m.video?' · '+m.el.duration.toFixed(1)+' 秒':'')+'</span>',position<0?'':'chosen');
     }).join('')||'<small>没有匹配素材，可直接从本机添加。</small>';
   }
   function selected(){
     if(!find('.q-selected'))return;
     find('.q-selected').innerHTML=ids.map((id,i)=>{
       const m=media[id];
       const badge=m.video?'<small>▶ '+m.el.duration.toFixed(1)+' 秒</small>':'';
       const poster='<img alt="查看第 '+(i+1)+' 份'+(m.video?'视频':'照片')+'" src="'+esc(m.poster)+'">';
       return '<div class="q-media">'+button('view:'+i,poster+'<b>'+(i+1)+'</b>'+badge,'q-thumb')+
         '<div class="q-move">'+(i?button('up:'+i,'前移'):'')+(i+1<ids.length?button('down:'+i,'后移'):'')+
         button('remove:'+i,'移除')+'</div></div>';
     }).join('');
     refreshSummary();
     const area=find('.q-plan');
     area.hidden=!ids.length;
     find('.q-agree').hidden=!ids.length;
     find('.q-footer').hidden=!ids.length;
     try{
       const cuts=plan(s);
       let t=0;
       area.innerHTML=cuts.length?'<b>预计分镜</b>'+cuts.map(c=>{
         const begin=t;t+=c.sec;
         return '<div class="dialogue-shot"><span>'+begin+'–'+t+' 秒</span><p>'+esc(c.cinemaTitle)+'<small>'+esc(c.camera)+'</small></p></div>';
       }).join(''):'<b>拍摄建议</b><p>'+esc(cinemaEngine.plan(sector,q.goal,q.seconds)[0].prompt)+'。一份素材也可以开始。</p>';
     }catch(err){area.textContent=err.message}
     find('#quickNext').disabled=flash(q)&&ids.some(id=>!media[id].video);
     if(flash(q)&&ids.some(id=>!media[id].video))area.textContent='请移除照片，换用实拍视频，或点击视频规格切换渠道。';
   }
   function changeSelection(){
     q.verified=false;
     if(find('[name=verified]'))find('[name=verified]').checked=false;
     status('');selected();library();localWorkspace.schedule();
   }
   function update(field){
     const name=field.name;
     if(!name||name==='files')return;
     if(name==='verified'){q.verified=field.checked;localWorkspace.schedule();return}
     if(name==='seconds'&&(!field.value||!field.validity.valid))return;
     if(q.ad&&['subject','price','unit','focus','closing'].includes(name)&&field.value!==q[name]&&q.script&&q.script!==q.lastScript){
       status('商品信息已变更。原讲解稿已保留，请核对价格和卖点。');
     }
     q[name]=['seconds','industry'].includes(name)?Number(field.value):field.value;
     if(['query','filter','sort'].includes(name)){library();return}
     q.verified=false;save(s);
     find('[name=verified]').checked=false;
     refreshSummary();
     if(name==='channel'){q.settingsOpen=true;return redraw()}
     if(['goal','seconds','price','subject','unit','closing','focus','script'].includes(name))selected();
     if(name==='seconds')root.querySelectorAll('[data-q^="seconds:"]').forEach(b=>b.classList.toggle('chosen',b.dataset.q==='seconds:'+q.seconds));
   }
   root.oninput=e=>{if(e.target.tagName==='INPUT'&&e.target.type!=='checkbox')update(e.target)};
   root.onchange=e=>{if(e.target.tagName==='SELECT'||e.target.type==='checkbox')update(e.target)};
   function check(){
     if(!editor.value.trim()){status('请填写提示词，或点“恢复推荐词”使用当前商品方案。');editor.focus();return false}
     if(editor.value.length>4096){status('提示词超过 4096 字，请精简后再制作。');editor.focus();return false}
     if(q.ad&&q.price&&!/^\d{1,5}(?:\.\d{1,2})?$/.test(q.price)){status('请填写最多两位小数的店内价。');return false}
     if(q.ad&&forbidden.test(q.closing+q.script)){status('请核对收尾宣传用语。');return false}
     if(!clean(q.subject,28)||q.subject.length>28||q.focus.length>26||forbidden.test(q.subject+' '+q.focus)){
       status('请填写真实商品或服务，名称最多 28 字，卖点最多 26 字，避免绝对化宣传。');return false;
     }
     const seconds=find('[name=seconds]');
     if(seconds&&(!seconds.value||!seconds.checkValidity())){status('请输入 3–90 的整数秒数。');return false}
     return true;
   }
   function create(){
     const name=clean(q.store,12);
     if(!name||storeByName(q.industry,name)){status('请填写新的门店名称，已有门店可从首页切换。');return false}
     const old=activeStoreId;
     const uploads=ids.map(id=>media[id]).filter(m=>m?.branch===old&&m.original<0&&m.file);
     changeSector(newStoreId(),q.industry,name);
     videoConsultations.delete('proposal:'+old);
     s.materials=uploads.map(m=>media.push({...m,branch:activeStoreId})-1);
     s.engine=newVideoConsultation(false).engine;
     s.key=videoConsultationKey();homeVideoChat=s;page='edit';step=shot=0;
     q.verified=false;save(s);return true;
   }
   function move(next){
     if(next>q.step&&!check())return;
     if(next===2&&q.step===0)next=1;
     if(next>0&&!real&&!create())return;
     q.step=next;s.adviceSeen=true;
     save(s);conversationFlow.draw();
   }
   async function run(task){
     if(working.has(s))return;
     working.add(s);
     root.closest('.dialogue').inert=true;
     videoChatDock.inert=true;
     try{await task()}catch(err){status(err.message)}
     finally{
       working.delete(s);
       root.closest('.dialogue')?.removeAttribute('inert');
       videoChatDock.inert=false;
       localWorkspace.schedule();
     }
   }
   async function analyze(){
     for(const id of ids){
       if(analyses.has(media[id]))continue;
       const result=await cinemaEngine.analyze([id],media,status);
       analyses.set(media[id],result[id]||{});
     }
   }
   fileInput.onchange=()=>{
     const files=Array.from(fileInput.files);
     fileInput.value='';
     if(!files.length)return;
     run(async()=>{
       const errors=[];
       for(const file of files){
         if(homeVideoChat!==s)return;
         if(q.photoAd&&!file.type.startsWith('image/')){errors.push('请添加商品照片');continue}
         if(flash(q)&&!file.type.startsWith('video/')){errors.push('闪购仅支持视频');continue}
         const existing=await existingClip(file);
         if(homeVideoChat!==s)return;
         if(existing&&ids.includes(existing.i))continue;
         if(ids.length>=3){errors.push('最多选 3 份，请先移除一份');break}
         try{
           status('正在读取素材…');
           ids.push(existing?existing.i:await readShopAsset(file));
           q.verified=false;localWorkspace.schedule();
         }catch(err){errors.push(file.name+' · '+err.message)}
       }
       await analyze();changeSelection();
       status(errors.join('。'));
     });
   };
   root.onclick=e=>{
     const control=e.target.closest('[data-q]');
     if(!control||working.has(s))return;
     const [action,value]=control.dataset.q.split(':'),i=Number(value);
     if(action==='view'){
       const item=media[ids[i]],row=control.closest('.q-media');
       const expanded=row.classList.toggle('expanded');
       control.setAttribute('aria-expanded',String(expanded));
       row.querySelector('video')?.remove();
       if(item.video&&expanded){
         const player=document.createElement('video');
         player.src=item.src;player.controls=true;player.playsInline=true;
         row.append(player);
       }
       return;
     }
     if(action==='step')return move(i);
     if(action==='prev')return move(q.step-1);
     if(action==='seconds'){q.seconds=i;q.verified=false;save(s);return redraw()}
     if(action==='add')return fileInput.click();
     if(action==='library'){const panel=find('.q-library');panel.hidden=!panel.hidden;library();return}
     if(action==='pick'){
       if(ids.includes(i))ids.splice(ids.indexOf(i),1);
       else if(ids.length<3&&media[i]?.branch===activeStoreId&&media[i].original<0)ids.push(i);
       else return status('最多选 3 份，请先移除一份。');
     }
     if(action==='remove')ids.splice(i,1);
     if(action==='up'||action==='down'){
       const dest=i+(action==='up'?-1:1);
       [ids[dest],ids[i]]=[ids[i],ids[dest]];
     }
     changeSelection();
     if(action==='pick')run(async()=>{await analyze();selected();status('')});
   };
   find('#quickNext').onclick=()=>{
     if(!check())return;
     if(!real){
       if(!q.verified)return status('请先核实卖点和素材使用权。');
       if(!create())return;
       q.verified=true;save(s);conversationFlow.draw();
       const retry=()=>{if(homeVideoChat!==s)return;if(main.querySelector('.dialogue')?.inert)return setTimeout(retry,80);main.querySelector('#quickNext')?.click()};
       retry();return;
     }
     if(!ids.length||ids.length>3||ids.some(id=>media[id]?.branch!==activeStoreId||media[id].original>=0))return status('请选 1–3 份本店素材。');
     if(flash(q)&&ids.some(id=>!media[id].video))return status('当前闪购仅支持横屏实拍视频。');
     if(!q.verified)return status('请先核实卖点和素材使用权。');
     run(async()=>{
       await analyze();
       if(homeVideoChat!==s)return;
       const cuts=plan(s);
       const session={...newVideoConsultation(false),guided:true,materials:ids.slice(),source:null,
          messages:s.messages.slice(),cinemaCuts:cuts,cinemaGoal:q.goal,photoAd:q.photoAd,ad:q.ad,script:q.script};
       session.brief=session.engine.sync({subject:clean(q.subject,28),focus:clean(q.focus,26),
         seconds:q.seconds,channel:q.channel,visual:q.format,method:ids.some(id=>media[id].video)?'shoot':'photo',
         openingShot:'wide',price:q.price||'',priceUnit:q.unit||'',closing:q.ad?(q.closing||'欢迎到店了解'):q.channel==='mt'?'详情请查看商品':'欢迎到店了解'});
       session.brief=session.engine.editPrompt(editor.value);
       videoConsultations.delete('proposal:'+activeStoreId);
       makeVideoFromChat(session,session.materials);
     });
   };
   selected();
   if(ids.some(id=>!analyses.has(media[id])))run(async()=>{await analyze();selected();status('')});
   return {attach(){fileInput.click()}};
 }

 function revise(session,text){
   const d=getItem();
   if(!session.bound||session.source!==d||!d?.cuts?.length)return false;
   const match=text.match(/第?\s*([一二三123])\s*(?:个)?(?:镜头|镜|段|张)/);
   const captionMatch=text.match(/(?:字幕|文案)(?:改成|改为|换成|写成|是|[:：])\s*(.+)/);
   const speed=text.match(/放慢|慢一点|慢一些|加快|快一点|恢复原速/);
   const duration=text.match(/(?:改为|改成|延长到|缩到|设为)\s*(\d+)\s*秒/);
   if(!match||!(captionMatch||speed||duration))return false;
   const i=Number(match[1])-1;
   const index=Number.isNaN(i)?'一二三'.indexOf(match[1]):i;
   const cut=d.cuts[index];
   function finish(message,changed=false){
     session.feedback=message;session.input='';session.feedbackAction='';
     session.messages.push({role:'user',text},{role:'assistant',text:message});
     if(changed){
       if(playing)togglePlay();
       shot=index;
       session.native=draftVideoPlan(d);
       session.brief=session.engine.sync({seconds:d.sec});
       d.videoPrompt=session.brief.prompt;
       d.videoDirection=session.brief.direction;
       step=2;
       addRecord(d,mode,getRes(),'已保存');
       rerun();
     }
     renderVideoChatDock(true);boundVideoChat.update(session);localWorkspace.schedule();
     return true;
   }
   if(!cut)return finish('当前只有 '+d.cuts.length+' 个镜头，请按实际镜头编号修改。');
   if(controller||d.narration||d.reading?.trim()||['speaker','avatar'].includes(making(d)))return finish('请先结束导出或在口播编辑中核对配音与画面。');
   const next={...cut};
   const video=media[cut.m].video;
   if(captionMatch){
     const line=captionMatch[1].trim();
     if(line.length>36||forbidden.test(line))return finish('字幕最多 36 字，请核对宣传用语。');
     next.caption=line;
   }else if(speed&&video){
     const rate=speed[0]==='恢复原速'?1:/快/.test(speed[0])?1.25:0.8;
     next.rate=rate;
   }else{
     next.sec=duration?Number(duration[1]):speed[0]==='恢复原速'?(cut.baseSeconds||cut.sec):cut.sec+(/快/.test(speed[0])?-1:1);
     if(!video&&speed)next.baseSeconds=cut.baseSeconds||cut.sec;
   }
   const total=d.sec-cut.sec+next.sec;
   if(next.sec<1||total<3||total>90)return finish('每镜至少 1 秒，整条视频须在 3–90 秒之间。');
   if(video&&next.start+next.sec*(next.rate||1)>media[cut.m].el.duration+.05)return finish('这段实拍长度不够，请先缩短镜头时长。');
   Object.assign(cut,next);d.sec=total;
   return finish('已更新第 '+(index+1)+' 镜'+(captionMatch?'字幕':speed&&video?'速度为 '+next.rate+' 倍':'时长为 '+next.sec+' 秒')+'，可直接预览。',true);
 }

 // Spread multiple cuts from the same video through its available duration, rather than replaying its first seconds.
 function spread(cuts,sources){
   const groups=new Map();
   cuts.forEach((cut,i)=>{if(!groups.has(cut.m))groups.set(cut.m,[]);groups.get(cut.m).push(cut)});
   for(const [id,rows] of groups){
     const m=sources[id];if(!m?.video)continue;
     const dur=Number(m.el?.duration);if(!Number.isFinite(dur)||dur<=0)continue;
     const need=rows.reduce((sum,r)=>sum+r.sec,0);
     if(dur>=need){
       let start=(dur-need)/2;
       rows.forEach(r=>{r.start=Math.floor(start*10)/10;start+=r.sec;});
     }else if(rows.length>1){
       rows.forEach((r,i)=>{r.start=Math.floor(Math.max(0,dur-r.sec)*i/(rows.length-1)*10)/10;});
     }else rows[0].start=Math.floor(Math.max(0,Math.min(0.5,(dur-rows[0].sec)/2))*10)/10;
   }
   return cuts;
 }
 const sourcesCount=d=>new Set(d.cuts.map(c=>c.m)).size;
 function prepare(d,s,brief){
   if(s.cinemaCuts){
     d.cuts=s.cinemaCuts;
     d.remixLabels=Object.fromEntries(d.cuts.map(c=>[c.kind,c.cinemaTitle]));
     d.cinemaGoal=s.cinemaGoal||'intro';
     d.m=d.cuts[0].m;d.cover=0;
   }else spread(d.cuts,media);
   if(!s.guided)return;
   const words=[d.name,clean(brief.focus,26),brief.channel==='mt'?'详情请查看商品':'欢迎到店了解'];
   d.cuts.forEach((cut,i)=>{cut.caption=words[i];if(i===1&&!words[i])cut.caption=d.name;if(s.cinemaCuts||media[cut.m].guideLabel?.startsWith('AI'))cut.fit='fit';else if(!media[cut.m].video)cut.fit=i===1&&sourcesCount(d)===1?'near':'fit';});
   if(s.cinemaCuts&&d.cuts.length<3){
    d.cuts[0].caption=clean(brief.focus,26)||d.name;
    if(d.cuts.length===2)d.cuts[1].caption=words[2];
   }
   d.text=clean(brief.focus,26)||d.name;
   if(s.ad){
     const price=d.price?d.price+' 元 / '+d.unit:'';
     const end=clean(brief.closing,18)||'欢迎到店了解';
     const words=adLines({subject:d.name,focus:clean(brief.focus,26),price:d.price,unit:d.unit,closing:end});
     const script=clean(s.script,108);
     d.end=end;
     d.text=script||[d.name,brief.focus,price,end].filter(Boolean).join('，');
     if(s.photoAd)d.cuts.forEach((c,i)=>{c.fit=i===1?'near':'fit'});
     const lines=script?script.split(/[，。！？；\n]+/).filter(Boolean):words;
     const n=d.cuts.length;
     const captions=Array.from({length:n},()=>[]);
     lines.forEach((line,i)=>captions[Math.min(i,n-1)].push(line));
     d.cuts.forEach((c,i)=>{c.caption=captions[i].join('，')||words[i]});
     if(brief.focus&&!d.cuts.some(c=>c.caption.includes(brief.focus)))d.cuts[Math.min(n-1,1)].caption=brief.focus+' · '+d.cuts[Math.min(n-1,1)].caption;
     if(price&&!d.cuts.some(c=>c.caption.includes(d.price+'元')||c.caption.includes(price)))d.cuts.at(-1).caption=price+' · '+d.cuts.at(-1).caption;
   }
   d.guided=true;
 }
 // Hard errors only when media or content is invalid. Visual flags are advisory, not an AI quality score.
 function inspect(d,bank,branch,channel,currentRoute){
   const errors=[],warnings=[];
   const rows=d?.cuts||[];
   if(!String(d?.name||'').trim())errors.push('缺少商品或服务名称');
   if(forbidden.test([d?.name,d?.text,d?.answer,d?.reading,d?.narration?.text,...rows.map(r=>r.caption)].join(' ')))errors.push('文案含绝对化或无法保证的宣传语，请修改');
   if(!rows.length||rows.some(r=>!Number.isFinite(r.sec)||r.sec<=0)||!Number.isFinite(d?.sec)||d.sec<=0||Math.abs(rows.reduce((n,r)=>n+Number(r.sec),0)-d.sec)>.05)errors.push('镜头总时长异常，请重新制作');
   let sample=false;
   rows.forEach((r,i)=>{
     const m=bank[r.m],prefix='第 '+(i+1)+' 镜：';
     if(!m||m.branch!==branch){errors.push(prefix+'本店素材缺失，请替换');return}
     if(m.original>=0)sample=true;
     if((r.aiOrigin||m.guideLabel?.startsWith('AI生成片段')||m.guideLabel?.startsWith('AI优化图')))warnings.push(prefix+'AI 生成画面，请与真实商品对照，核实外观和平台要求');
     const w=m.el?.videoWidth||m.el?.naturalWidth,h=m.el?.videoHeight||m.el?.naturalHeight;
     if(w&&h&&Math.min(w,h)<480)warnings.push(prefix+'分辨率偏低，建议补拍');
     if(m.video&&(!Number.isFinite(m.el?.duration)||!Number.isFinite(r.start)||r.start<0||r.start+r.sec*(r.rate||1)>m.el.duration+.15))errors.push(prefix+'实拍不足以覆盖镜头时长，请补拍或缩短该镜');
     if(typeof cinemaEngine!=='undefined'&&d.cinemaGoal)cinemaEngine.warnings(m).forEach(w=>warnings.push(prefix+w));
     if(d.cinemaGoal&&r.caption&&r.caption!==d.name&&Array.from(r.caption).length>7*r.sec)warnings.push(prefix+'字幕较长，建议缩短文案或延长镜头');
     if(m.light!=null&&(m.light<38||m.light>222))warnings.push(prefix+'画面偏'+(m.light<38?'暗':'亮')+'，请核对');
   });
   if(sample)warnings.unshift('含示例素材，只能作为试用作品，正式发布须替换');
   if(d?.aiVoice)warnings.push('含 AI 配音，请核对声音、字幕和事实一致');
   if(d?.making==='speaker')warnings.push('含合成主播，正式营销前请核实授权与平台规则');
   if(channel==='mt'&&currentRoute==='flash'&&rows.some(r=>!bank[r.m]?.video)){
     (sample?warnings:errors).push('当前闪购制作模式要求动态实拍：请换视频素材，或切换为门店屏幕。');
   }
   for(let i=0;i<rows.length;i++){
    const r=rows[i],m=bank[r.m];if(!m)continue;
    if(m.video&&rows.slice(0,i).some(o=>o.m===r.m&&Math.min(o.start+o.sec*(o.rate||1),r.start+r.sec*(r.rate||1))>Math.max(o.start,r.start)+.001))warnings.push('同一视频的取景区间有重叠，请检查是否重复');
   }
   if(rows.length>1&&new Set(rows.map(r=>r.m)).size===1)warnings.push('多个镜头使用同一素材，建议补一份不同角度或过程素材');
   return {errors:[...new Set(errors)],warnings:[...new Set(warnings)],sample};
 }
 function result(d,ch){return inspect(d,media,activeStoreId,ch,route)}
 function valid(d,ch){
   const report=result(d,ch);
   if(report.errors.length){pop('先修正成片问题',report.errors.map(x=>'<p>'+esc(x)+'</p>').join('')+B('phase:2','返回剪辑修正','back','primary wide'));return false}
   return true;
 }
 function panel(d,ch){
   if(!d?.cuts?.length)return '';
   // Existing check routine performs a small brightness inspection when possible.
   d.cuts.forEach(c=>{try{checks(c)}catch{}});
   const {errors,warnings,sample}=result(d,ch);
   const title=errors.length?'有 '+errors.length+' 项需修正':sample?'示例试用，不可正式发布':'结构检查通过，待确认实际效果';
   return '<section class="p0-quality"><b>'+esc(title)+'</b><small>自动检查素材、时长、曝光、画面细节及文案。不能替代商家看片、核实经营信息或平台审核。</small>'+
    (d.cinemaGoal?d.cuts.map((r,i)=>'<p>'+Number(i+1)+' · '+esc(r.cinemaTitle||'镜头')+' · '+r.sec+' 秒 '+esc(r.camera||'')+'</p>').join(''):'')+
    [...errors,...warnings].map(x=>'<p>'+esc(x)+'</p>').join('')+
    (d.cinemaGoal?'<small>可在下方输入“第一镜字幕改成今日推荐”或“第一镜放慢一点”。</small>':'')+
    '<small>逐镜确认主体、字幕、真实卖点与声音；所有尺寸都要看片。</small>'+(ch==='mt'&&d.making!=='speaker'&&window.TRIAL_USER?.online_materials?'<button type="button" class="btn" data-av-voice>AI 营销配音</button>':'')+'</section>';
 }
 return {open,init,accept,mount,revise,prepare,spread,inspect,valid,panel};
})();
