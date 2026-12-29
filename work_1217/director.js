// One conversation, one editable brief and one video order.
const director=(()=>{
 const channels={'美团':'16:9','门店屏幕':'16:9','抖音':'9:16','朋友圈':'9:16','其他':'16:9'};
 const options={
   subject:[],direction:['突出制作过程','成品特写','你帮我决定'],
   style:['猛火爆炒，突出锅气','完整制作过程','你帮我决定'],
   channel:Object.keys(channels),orientation:['横屏','竖屏','不太清楚'],
   finish:['纯画面','不拍正脸','没有了']
 };
 const active=s=>s?.quick&&s.guide?.director&&(!s.materials.some(i=>media[i]?.video)||onlineConsultation.codex);
 function init(s,o){
   if(o.ad||s.materials.some(i=>media[i]?.video)&&(!onlineConsultation.codex||!s.materials.some(i=>!media[i]?.video)))return;
   s.advice=false;
   s.guide.director={channel:o.explicit?(o.channel==='tv'?'门店屏幕':'美团'):'',size:'',seconds:10,notes:[],ask:'subject',prompt:'',roles:[]};
 }
 const petProduct=/(?:宠物|猫咪|狗狗|犬用|猫用|犬猫|猫狗|猫粮|狗粮|犬粮|猫砂|猫碗|狗碗|猫窝|狗窝|猫爬架|逗猫棒|牵引绳|胸背带|猫条|猫罐头|狗罐头)/;
 function petContext(q){
   return q.director.pet===true||petProduct.test(q.subject||'')||(!q.director.nonPet&&(sector===5||/宠物/.test(shop)));
 }
 function local(s,text){
   const q=s.guide,d=q.director,t=text.trim(),ask=d.ask;
   const auto=/你.*决定|看着办|按你.*建议|不太清楚|直接出方案/.test(t);
   const end=/^(没有了?|不用了?|可以了?|就这样|生成提示词|确认|出方案|好的?|满意)[。！!]*$/.test(t);
   const ch=Object.keys(channels).find(k=>t.includes(k))||(/门店.*屏|电视|店内屏|大屏/.test(t)?'门店屏幕':'');
   if(ch&&ch!==d.channel){d.channel=ch;if(!d.explicitSize)d.size=''}
   const size=t.match(/(?:16:9|9:16|1:1|3:4)/)?.[0]||(/横屏|横版|1920[x×]1080/.test(t)?'16:9':/竖屏|竖版|1080[x×]1920/.test(t)?'9:16':'');
   if(size){d.size=size;d.explicitSize=true}
   const seconds=t.match(/(\d+)\s*秒/);
   if(seconds)d.seconds=Number(seconds[1]);
   const correction=/(?:不是|并非|不属于)宠物(?:用品|食品|产品)?/.test(t);
   const item=t.match(/(?:宠物|猫用|犬用|猫咪|狗狗|犬猫|猫狗)(?:专用)?(?:沐浴露|洗护液|香波|清洁剂|湿巾|零食|罐头|玩具|用品|食品|产品)|高脚猫碗|猫粮|狗粮|犬粮|猫砂|猫碗|狗碗|猫窝|狗窝|猫爬架|逗猫棒|牵引绳|胸背带|猫条|猫罐头|狗罐头/)?.[0];
   const categoryOnly=/^(?:这|这个|这些|它|我说的|我卖的|商品|产品)?(?:明明)?(?:就是|是|属于)?宠物(?:用品|食品|产品)(?:啊|呀|呢|哦|的|嘛|[，,。！!？? ])*(?:你.*|看不出来.*|能看出来.*)?$/.test(t);
   if(correction){d.pet=false;d.nonPet=true;if(petProduct.test(q.subject||''))q.subject=''}
   else if(item||categoryOnly){
     d.pet=true;d.nonPet=false;
     if(!categoryOnly||!q.subject||!petProduct.test(q.subject))q.subject=item||'宠物用品';
   }
   if(categoryOnly&&!correction){
     d.notes=d.notes.filter(n=>!/看不出|厨房|锅气|炒菜/.test(n));
     d.direction=true;
     if(!d.prompt&&!auto){
       d.ask='direction';
       return '明白了，按宠物用品来拍。可以先展示商品正面，再拍包装细节。'+
         (q.subject==='宠物用品'?'这款商品具体叫什么？':'你更想突出包装细节，还是实际使用场景？');
     }
   }
   const dish=t.match(/小炒黄牛肉|小炒牛肉|黄牛肉|炒饭|火锅|烤鸭|咖啡|蛋糕|奶茶/)?.[0];
   const named=t.match(/(?:商品名是|主题是|菜名是|商品换成|主角是|想宣传|介绍一下|想拍|拍一条|做一个|给)([^，。！、, ]{1,24}?)(?:的制作|的宣传|做一|拍一|视频|短片|，|。|$)/)?.[1];
   const simple=!ch&&!size&&!seconds&&!end&&!auto&&!/流程|过程|炒菜|特写|画面|烟火|锅气|食欲|视频|推荐|图\d|帮我|制作|广告|拍摄/.test(t)&&t.length<=20;
   if((!q.subject||q.subject==='现炒菜品'||/商品换成|菜名是|主角是|主题是|改拍|换成/.test(t))&&(dish||named&&!/秒|横屏|竖屏|视频|参考图|这两张|这张/.test(named)))q.subject=dish||named;
   else if(!q.subject&&simple)q.subject=t;
   if(!q.subject&&/炒菜|爆炒|翻炒/.test(t))q.subject='现炒菜品';
   if(!q.subject&&s.materials.length&&(ch||size||seconds||auto))q.subject='参考图中的主体';
   const detail=/过程|流程|锅气|爆炒|烟火|食欲|特写|展示|突出|风格|纪录片|运镜|开场|开头|片尾|制作|氛围|探店|介绍|宣传|促销|新品|质感|纯画面/.test(t);
   if(detail||auto||end||ch&&seconds&&q.subject||ask==='direction'&&!ch&&!size)d.direction=true;
   if(!categoryOnly&&!end&&!auto&&t!==ch&&!/^(横屏|竖屏|\d+秒)$/.test(t)&&t!==q.subject){
     const note=t.replace(/\d+\s*秒|横屏|竖屏|16:9|9:16|门店屏幕|门店电视|美团|抖音|朋友圈/g,'').replace(/^[，。、 ]+|[，。、 ]+$/g,'');
     if(note&&!/^(改成|改为|换成|调整为|改到)$/.test(note))d.notes.push(note);
   }
   const all=d.notes.join('，'),pet=petContext(q),cook=!pet&&/炒菜|爆炒|锅气|黄牛肉|翻炒/.test(q.subject+all);
   if(auto||end){d.channel||='美团';d.size||=channels[d.channel];d.delegated=true}
   if(d.channel&&d.channel!=='门店屏幕')d.size||=channels[d.channel];
   if(d.channel==='门店屏幕'&&/不太清楚/.test(t))d.size='16:9';
   const askFor=(key,msg)=>{d.ask=key;return msg};
   if(!q.subject)return askFor('subject','这条视频的主角是什么？告诉我商品名，或说说参考图里有什么。');
   if(!d.direction&&pet)return askFor('direction','想突出商品外观、包装细节，还是宠物使用场景？');
   if(!d.direction)return askFor('direction','想让顾客记住「'+q.subject+'」的哪一点？'+(cook?'可以拍后厨的锅气，也可以给成品一个近景。':'可以展示制作过程，或聚焦一处细节。'));
   if(!(ch&&size&&seconds)&&cook&&/流程|过程/.test(all)&&!/锅气|烟火|猛火|食欲|完整|特写/.test(all)&&!d.delegated&&!d.prompt)return askFor('style','想从备菜一直拍到出锅，还是把镜头集中在大火翻炒的几秒？');
   if(!d.channel)return askFor('channel',(cook?'建议先拍翻炒动作，再用成品近景收尾。':'我会围绕「'+q.subject+'」安排画面。')+'准备发到哪里？我可以据此推荐画幅和时长。');
   if(!d.size)return askFor('orientation','店里的屏幕是横放还是竖放？不确定的话，可以先按横屏预览。');
   if(d.seconds<4||d.seconds>15)return askFor('duration','单次生成支持 4–15 秒，不会自动拆单。想调整为几秒？');
   const suggestion=d.channel+'建议用 '+d.size+'，时长 '+d.seconds+' 秒。';
   if(!d.prompt&&!end&&!auto&&ask!=='finish'&&!/纯画面|无字幕|不要字幕|不要文字|直接生成|不拍正脸/.test(t)&&!(seconds&&detail&&ch))
     return askFor('finish',suggestion+'还有什么要求吗？比如只拍手部，或保留纯画面。');
   const refs=s.materials.map((_,i)=>'图'+(i+1)+(d.roles[i]?'参考'+d.roles[i]:'作为视觉参考')).join('，');
   const process=/过程|流程|炒菜|爆炒|锅气|翻炒/.test(all);
   const scene=pet?'先展示宠物用品完整外观，缓慢推近商品细节，再回到商品全貌。保留包装原有文字、颜色与标识，不虚构功能和使用方法。':cook&&process?
     (/完整|备菜/.test(all)?'从食材准备、下锅切入，':'从锅内近景切入，')+'跟随锅铲和翻炒动作，捕捉食材翻动、热气升起的瞬间。出锅后停留在成品近景，突出食材色泽和纹理。':
     process?'从准备动作切入，跟随关键操作，最后展示完成效果。':'先交代主体全貌，缓慢推近突出可见细节，最后回到完整画面。';
   if(categoryOnly&&pet&&d.prompt&&d.edited){
     d.prompt='商品类别为宠物用品。保留包装原貌，忽略与该商品无关的餐饮场景要求。\n'+d.prompt;
     d.ask='';return '已将商品类别改为宠物用品，并保留你编辑过的提示词。';
   }
   if(d.prompt&&d.edited)d.prompt=d.prompt.replace(/^.* · .* · .* · \d+ 秒/m,q.subject+' · '+d.channel+' · '+d.size+' · '+d.seconds+' 秒')+'\n修改要求：'+t;
   else d.prompt=[q.subject+' · '+d.channel+' · '+d.size+' · '+d.seconds+' 秒',refs,scene,'保持主体外观一致，光线自然，镜头衔接流畅。',all&&'创作要求（以最新说明为准）：'+all].filter(Boolean).join('\n');
   d.ask='';return (pet?'已按宠物用品整理镜头。':'')+suggestion+'方案已整理好，可以直接修改提示词，或继续告诉我想改哪里。';
 }
 function sync(s){
   const q=s.guide,d=q.director;
   q.channel=d.channel==='美团'?'mt':'tv';q.seconds=d.seconds;q.format=d.size||'16:9';
   s.brief=s.engine.sync({subject:q.subject,channel:q.channel,seconds:Math.min(15,Math.max(4,d.seconds)),visual:q.format});
   localWorkspace.schedule();
 }
 const live=()=>document.querySelector('meta[name="live-director"]');
 const analyzeText='看看这些参考图，你看到了什么？它们适合怎么拍？';
 function previewImage(id){
   const el=media[id].el;
   if(media[id].video)return media[id].poster;
   if(!el.naturalWidth||!el.naturalHeight)throw Error('图片尚未读取完成，请稍后重试。');
   const k=Math.min(1,1024/Math.max(el.naturalWidth,el.naturalHeight));
   const canvas=document.createElement('canvas');
   canvas.width=Math.max(1,Math.round(el.naturalWidth*k));
   canvas.height=Math.max(1,Math.round(el.naturalHeight*k));
   const ctx=canvas.getContext('2d');
   ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);
   ctx.drawImage(el,0,0,canvas.width,canvas.height);
   return canvas.toDataURL('image/jpeg',.83);
 }
 const approvedText=text=>/^(?:我很|很|我)?(?:满意|就这样|可以了|没问题|确认生成|生成视频|直接生成视频|按这个生成|用这个方案|开始生成)(?:[，, ]*(?:就这样|直接生成视频|生成视频|直接生成|开始生成|吧|可以了))*[。！!]*$/.test(text.trim());
 async function liveSend(s,text){
   const q=s.guide,d=q.director,meta=live();
   const lan=!meta&&onlineConsultation.codex;
   if((!meta&&!lan)||d.busy||!text.trim())return;
   const previous=d.prompt;
   let proceed=false;
   const past=s.messages.slice(1).filter(m=>!m.failed).slice(-16).map(({role,text})=>({role,text}));
   const sent={role:'user',text};
   s.input='';s.messages.push(sent);
   d.busy=true;d.retry='';d.choices=[];
   if(lan){localWorkspace.remember(s);localWorkspace.schedule();localWorkspace.flush()}
   conversationFlow.draw();
   try{
     const refs=s.materials.map(previewImage);
     const industry=/宠物/.test(shop)?'宠物店':sector===4?'':types[sector]?.label||'';
     // Running personal servers predating the industry field read only message and settings.
     const prefix=meta&&!meta.dataset.industryContext&&industry?'【当前门店行业：'+industry+'。请结合行业推荐拍法，用户明确指定的主题优先。】\\n':'';
     const message=prefix.length+text.length<=1200?prefix+text:text;
     const response=await fetch('/api/consultation',{
       method:'POST',cache:'no-store',signal:AbortSignal.timeout(120000),
       headers:{'Content-Type':'application/json','Accept':'application/x-ndjson',...(lan?{'X-Trial-User':document.querySelector('meta[name=merchant-workspace]').content}:{'X-Chat-Token':meta.content})},
       body:JSON.stringify({creative:true,director:lan,message,history:past,subject:q.subject,channel:d.channel,industry,
         size:d.size,seconds:d.liveSeconds||0,refs,roles:refs.map((_,i)=>((media[s.materials[i]].video?'实拍视频首帧，仅供理解，原片本地剪入。':'')+(d.roles[i]||'')).slice(0,60)),draft:d.prompt})
     });
     let result;
     if(response.ok && response.headers.get('content-type')?.includes('application/x-ndjson')){
       const reader=response.body.pipeThrough(new TextDecoderStream()).getReader();
       let buffer='';
       for(;;){
         const {value,done}=await reader.read();
         if(done)break;
         buffer+=value;
         const lines=buffer.split('\n');buffer=lines.pop();
         for(const line of lines){
           if(!line)continue;
           const packet=JSON.parse(line);
           if(packet.error)throw Error(packet.error);
           if(packet.preview&&homeVideoChat===s){
             const wait=main.querySelector('[data-quick-guide] .cr-wait');
             if(wait){wait.textContent=packet.preview;wait.style.color='inherit'}
           }
           if(packet.result)result=packet.result;
         }
       }
       if(!result)throw Error('回复中断，请重试。');
     }else result=await response.json();
     if(!response.ok)throw Error(result.error||'模型暂时不可用。');
     if((!lan&&result.model!==meta.dataset.model)||!result.reply||result.images!==refs.length)throw Error('回复异常，请重试。');
     proceed=lan&&result.generate&&!!previous;
     if(lan)d.readPhotos=refs.length>0;
     if(proceed){
       d.ask='';d.choices=[];d.prompt=previous;
     }else{
     q.subject=result.subject||q.subject;
     d.channel=result.channel||d.channel;d.size=result.size||d.size;
     d.liveSeconds=result.seconds;d.seconds=result.seconds||10;
     d.direction=true;d.choices=result.options;d.seen=result.roles;
     if(result.prompt){d.prompt=result.prompt;d.refsChanged=false}
     d.ask=result.prompt?'':'follow';
     }
     s.messages.push({role:'assistant',text:result.reply});
   }catch(e){
     sent.failed=true;d.retry=text;
     const reason=e.name==='TimeoutError'?'等待回复超时。':e instanceof TypeError?'连接中断，请检查本机对话服务。':e.message;
     s.messages.push({role:'assistant',failed:true,text:'本轮未收到模型回复。'+reason});
   }finally{
     d.busy=false;
     if(homeVideoChat===s){
       sync(s);conversationFlow.draw();
       if(proceed)main.querySelector('[data-quick-guide] [data-do=make]')?.click();
     }
     if(lan){localWorkspace.remember(s);localWorkspace.schedule();localWorkspace.flush()}
     else localWorkspace.schedule();
   }
 }
 async function send(s,text,online=false){
   const d=s.guide.director;
   if(!text.trim()||d.busy)return;
   const previous=d.prompt,history=s.messages.slice(1).filter(m=>!m.failed).slice(-12).map(m=>(m.role==='user'?'商家：':'助手：')+m.text).join('\n').slice(-3000);
   s.input='';s.messages.push({role:'user',text});
   const lastAsk=d.ask,selectedReply=d.choices?.includes(text.trim()),hadPhotos=d.readPhotos;
   const approved=approvedText(text);d.retry='';
   const proceed=()=>{
     if(homeVideoChat!==s)return;
     if(!s.materials.length){s.messages.push({role:'assistant',text:'方案已保留，请添加参考图，再确认生成视频。'});conversationFlow.draw();localWorkspace.schedule();return}
     main.querySelector('[data-quick-guide] [data-do=make]')?.click();
   };
   if(previous&&approved&&!lastAsk){
     s.messages.push({role:'assistant',text:'沿用当前方案，请核对视频参数和费用。'});
     sync(s);conversationFlow.draw();proceed();return;
   }
   d.choices=[];
   let reply=local(s,text),generate=false;
   if(d.seconds<4||d.seconds>15)online=false;
   d.readPhotos=false;
   // A short answer to a specific question can advance without a model round trip.
   if(online&&!previous&&selectedReply&&['direction','style'].includes(lastAsk)&&!d.channel&&!d.delegated){
     d.ask='channel';d.direction=true;d.readPhotos=hadPhotos;d.prompt='';
     reply='好，突出「'+text.trim()+'」。这条视频准备在哪里播放？我会根据渠道推荐画幅和时长。';
     online=false;
   }else if(online&&!previous&&lastAsk==='channel'&&d.channel==='门店屏幕'&&!d.explicitSize&&!d.delegated){
     d.ask='orientation';d.readPhotos=hadPhotos;d.size='';d.prompt='';
     reply='店里的屏幕是横着装还是竖着装的？';
     online=false;
   }
   if(online){
     d.busy=true;localWorkspace.remember(s);localWorkspace.schedule();localWorkspace.flush();conversationFlow.draw();
     try{
       const canvas=document.createElement('canvas'),ctx=canvas.getContext('2d');
       const refs=s.materials.map(id=>{
         const el=media[id].el,k=Math.min(1,480/Math.max(el.naturalWidth,el.naturalHeight));
         canvas.width=el.naturalWidth*k;canvas.height=el.naturalHeight*k;
         ctx.drawImage(el,0,0,canvas.width,canvas.height);return canvas.toDataURL('image/jpeg',.72);
       });
       const result=await aiVideoFlow.api('/api/consultation',{creative:true,refs,message:text,subject:s.guide.subject,
        industry:petContext(s.guide)?'宠物用品':'',roles:refs.map((_,i)=>d.roles[i]||''),
        history,previousQuestion:lastAsk||'',draft:previous.slice(-4096),channel:d.channel,size:d.size,seconds:d.seconds});
       if(onlineConsultation.codex&&onlineConsultation.enabled())onlineConsultation.enable(true);
       d.readPhotos=refs.length>0;
       if(result.subject)s.guide.subject=result.subject;
       d.seen=result.roles||[];
       if(result.channel&&Object.hasOwn(channels,result.channel))d.channel=result.channel;
       if(result.size&&!d.explicitSize)d.size=result.size;
       const next=result.next;
       reply=result.reply;
       generate=!!previous&&next==='generate';
       if(generate){d.prompt=previous;d.ask=''}
       else if(result.prompt){
         d.channel||='其他';d.size||=channels[d.channel]||'16:9';
         s.guide.subject||='商品展示';
         d.prompt=result.prompt;d.ask='';d.edited=true;d.direction=true;
       }else{
         d.prompt=previous;
         d.ask=['style','direction','channel','orientation'].includes(next)?next:'follow';
         d.choices=['channel','orientation'].includes(d.ask)?options[d.ask]:result.options||[];
         if(!d.choices.length&&['style','direction'].includes(d.ask))d.choices=['展示商品外观','突出细节','使用场景'];
         if(d.ask==='orientation'&&!d.explicitSize)d.size='';
       }
     }catch(error){
       const reason=error.status===429?'在线理解受限，请检查额度或稍后重试。':error.status===400?error.message:'在线理解暂不可用。';
       onlineConsultation.fallback();
       reply=reason+(s.materials.length?'这次没能识别图片，已按你的文字继续。':'已按你的文字继续。')+reply;
     }
     finally{d.busy=false}
   }
   s.messages.push({role:'assistant',text:reply});sync(s);localWorkspace.remember(s);localWorkspace.flush();
   if(homeVideoChat===s){conversationFlow.draw();if(generate)proceed()}
 }
 function mount(s){
   const root=main.querySelector('[data-quick-guide]'),q=s.guide,d=q.director,ids=s.materials;
   const btn=(k,label)=>'<button type="button" data-do="'+k+'">'+esc(label)+'</button>';
   const preview=live(),lan=onlineConsultation.codex,smart=preview||lan&&onlineConsultation.enabled();let choices=smart?d.choices||[]:options[d.ask]||[];
   const ready=d.prompt&&!d.ask&&!d.busy;
   if(!preview&&d.choices?.length)choices=d.choices;
   if(!smart&&!d.choices?.length&&petContext(q)&&d.ask==='direction')choices=['展示商品外观','突出包装细节','展示宠物使用场景'];
   const img=i=>'<img src="'+esc(media[i].poster||media[i].src)+'" alt="">';
   root.classList.add('creative');
   const rate=Number(preview?.dataset[ids.length?'photoRate':'textRate']);
   const cost=Number.isFinite(rate)?'预计费用 ¥'+(rate*d.seconds).toFixed(2)+'，以平台结算为准。':'';
   const badge=preview?'<div class="cr-live">发送后，AI 会根据你的描述和所选图片提供建议。</div>':'';
   const intro=s.messages.length<2?'<p>'+esc(q.subject?'想怎么呈现「'+q.subject+'」？':'想拍什么？可以发参考图，也可以先聊聊想法。')+'</p>':'';
   const controls=preview||lan?btn('make','生成视频'):btn('make',ids.length?'生成视频 · 1 个任务':'添加参考图生成视频')+'<small>确认费用后才提交。可继续对话修改。</small>';
   const uploads=ids.map((id,i)=>{
     const seen=(preview||d.readPhotos)&&d.seen?.[i];
     return '<div>'+img(id)+'<label>图'+(i+1)+(seen?' · '+esc(seen):'')+
       '<input data-role="'+i+'" maxlength="36" placeholder="参考用途（选填）" value="'+esc(d.roles[i]||'')+'"></label>'+'<div style="display:grid">'+(media[id].video?'<small>实拍视频</small>':btn('edit'+i,productRetouch.edited(id)?'重新精修':'AI 商品精修'))+btn('del'+i,'移除')+'</div>'+'</div>';
   }).join('');
   root.innerHTML=badge+(d.busy?'<p class="cr-wait" role="status">'+(ids.length?'正在查看 '+ids.length+' 张参考图并整理回复…':'正在思考你的需求…')+'</p>':intro)+
    '<div class="cr-options">'+(d.busy?'':(d.retry?btn('retry','重试'):choices.map((a,i)=>btn('ask'+i,a)).join('')))+'</div>'+
    (ids.length&&!preview?'<small>'+(d.readPhotos?'本轮已分析参考图。':'当前方案按文字整理，未识别图片内容。')+
     (petContext(q)?'可标注「商品正面」「背标细节」「宠物使用场景」。':'可标注「商品外观」「细节特写」「使用场景」。')+'</small>':'')+
    '<section class="cr-refs">'+uploads+'</section>'+
    '<div class="cr-options">'+btn('add',lan?'＋ 添加素材':'＋ 参考图')+btn('lib','本店素材库')+(preview?btn('generate-image','AI 生图'):'')+(lan?btn('settings','生成设置'):'')+(ids.length&&lan&&!smart?btn('codex-read','用 Codex 分析参考图'):'')+(ids.length&&!ids.some(id=>media[id].video)?btn('batch','批量精修与选图'):'')+(ids.length||smart&&d.refsChanged?smart?btn('analyze',d.refsChanged?'按新图调整提示词':'分析参考图'):'<small>共同参考 · 只生成一条视频</small>':'')+'</div><input hidden type="file" multiple accept="image/*'+(lan?',video/*':'')+'" ><div class="cr-library"></div>'+
    (ready?'<article><b>'+esc(q.subject)+' · 视频生成方案</b><p>'+esc(d.channel)+'　'+esc(d.size)+'　'+d.seconds+' 秒　'+ids.length+' 张参考图</p><label>视频生成提示词<textarea rows="7" maxlength="4096">'+esc(d.prompt)+'</textarea></label><div class="cr-options">'+btn('copy','复制提示词')+controls+'</div>'+(preview||lan?'<small>'+(d.refsChanged?'参考图已变动，请核对提示词。':cost)+'确认付费后才提交。</small>':'')+'</article>':'')+
    '<div role="status"></div>';
   if(d.busy)root.querySelectorAll('button,input').forEach(el=>el.disabled=true);
   const status=msg=>root.querySelector('[role=status]').textContent=msg;
   const input=root.querySelector('[type=file]');
   if(ready&&lan&&!d.refsChanged){
     aiVideoFlow.api('/api/capabilities').then(caps=>{
       const box=root.querySelector('article small');
       if(!box||!root.isConnected||d.refsChanged)return;
       const pictures=ids.filter(id=>!media[id].video),spec=caps.cm_i2v;
       if(ids.length&&!pictures.length)return;
       const resolution=pictures.length?spec.resolution:'480p';
       const rate=(pictures.length?spec.price_per_second:null)??caps.reference_rates?.[resolution];
       if(rate==null)return;
       const billable=ids.length===pictures.length?d.seconds:Math.max(4,seedanceProduction.plan(ids,d.seconds).filter(c=>!media[c.m].video).reduce((sum,c)=>sum+c.sec,0));
       box.textContent=resolution+' · 预计费用 ¥'+(rate*billable).toFixed(2)+'，以实际结算为准。确认付费后才提交。';
     }).catch(()=>{});
   }
   const reset=()=>{
     d.readPhotos=false;d.choices=[];
     if(smart||lan){
       d.seen=[];d.retry='';d.choices=[];d.refsChanged=!!d.prompt;
       if(d.prompt)d.ask='';
       sync(s);conversationFlow.draw();return;
     }
     if(d.prompt){d.prompt=d.prompt.replace(/^图\d.*(?:参考|用途).*$/gm,'').trim();if(ids.length)d.prompt+='\n'+ids.map((_,i)=>'图'+(i+1)+'参考'+(d.roles[i]||'外观和场景')).join('，')}sync(s);conversationFlow.draw()};
   root.querySelectorAll('[data-role]').forEach(el=>el.onchange=()=>{d.roles[+el.dataset.role]=el.value.trim();if(smart){d.refsChanged=!!d.prompt;status('下次发送时会带上你填写的用途。');return}if(ready){d.prompt+='\n图'+(+el.dataset.role+1)+'参考用途：'+(el.value||'视觉参考');root.querySelector('textarea').value=d.prompt;d.edited=true}sync(s)});
   if(ready)root.querySelector('textarea').oninput=e=>{d.prompt=e.target.value;d.edited=true;localWorkspace.schedule()};
   function manage(pool,edit=false){
     photoBatch.open(pool,[q.subject,d.prompt].filter(Boolean).join(' '),chosen=>{
       if(homeVideoChat!==s)return;
       const roles=chosen.map(id=>d.roles[ids.indexOf(id)]||'');
       ids.splice(0,ids.length,...chosen);d.roles=roles;reset();
     },{edit,label:'用于视频'});
   }
   input.onchange=async()=>{
     if(d.busy)return;
     const files=Array.from(input.files);input.value='';
     if(files.length>20)return status('一次最多上传 20 张图片。');
     if(files.some(file=>!file.type.startsWith('image/')&&!(lan&&file.type.startsWith('video/'))))return status('请检查素材格式。');
     if((ids.some(id=>media[id].video)||files.some(file=>file.type.startsWith('video/')))&&ids.length+files.length>3)return status('含实拍视频时最多选 3 份素材。');
     d.busy=true;
     const pool=ids.length+files.length<=20?ids.slice():[],errors=[];
     try{
       for(const file of files){
         if(homeVideoChat!==s)return;
         try{pool.push(await readShopAsset(file))}catch(e){errors.push(e.message)}
       }
     }finally{d.busy=false;localWorkspace.schedule()}
     if(homeVideoChat!==s)return;
     if(errors.length)toast(errors[0]);
     if(pool.length>3)return manage(pool);
     if(pool.length){ids.splice(0,ids.length,...pool);reset()}
   };
   root.onclick=e=>{
     const k=e.target.closest('[data-do]')?.dataset.do;if(!k||d.busy)return;
     if(k.startsWith('ask'))return onlineConsultation.submit(s,choices[+k.slice(3)]);
     if(k==='codex-read'){onlineConsultation.enable(true);return onlineConsultation.submit(s,analyzeText)}
     if(k==='analyze')return onlineConsultation.submit(s,document.querySelector('#video-chat-input')?.value.trim()||(d.refsChanged?'根据当前参考图重写提示词，保留其他创作要求。':analyzeText));
     if(k==='retry')return onlineConsultation.submit(s,d.retry);
     if(k==='batch')return manage(ids.slice(),true);
     if(k==='settings'){
       const dlg=document.createElement('dialog');
       dlg.style.cssText='width:min(92vw,390px);box-sizing:border-box;padding:20px;border:0;border-radius:18px;color:#14365e';
       const select=(label,list,value)=>'<label style="display:grid;gap:5px;margin:14px 0">'+label+'<select style="padding:10px;border-radius:9px;border:1px solid #cbdcf4;background:white;color:#14365e;font-size:16px"><option value="">由 AI 推荐</option>'+
         list.map(x=>'<option '+(x===value?'selected':'')+'>'+esc(x)+'</option>').join('')+'</select></label>';
       dlg.innerHTML='<b>生成设置</b>'+select('播放渠道',Object.keys(channels),d.channel)+select('画幅',['16:9','9:16','1:1','3:4'],d.size)+
         select('时长',Array.from({length:12},(_,i)=>(i+4)+' 秒'),d.liveSeconds?d.liveSeconds+' 秒':'')+
         '<small>选填，应用后会加入输入框。发送后更新方案，生成前另行确认费用。</small><div style="display:flex;justify-content:flex-end;gap:10px;margin-top:12px"><button class="btn">取消</button><button class="btn primary">应用</button></div>';
       document.body.append(dlg);dlg.onclose=()=>dlg.remove();
       const [cancel,apply]=dlg.querySelectorAll('button');
       cancel.onclick=()=>dlg.close();
       apply.onclick=()=>{
         const values=Array.from(dlg.querySelectorAll('select'),el=>el.value).filter(Boolean);
         const chat=document.querySelector('#video-chat-input');
         const next=[chat.value.trim(),values.join('，')||'请根据需求推荐播放渠道、画幅和时长'].filter(Boolean).join('，');
         if(chat.maxLength>0&&next.length>chat.maxLength)return toast('请先精简输入内容');
         dlg.close();chat.value=next;chat.dispatchEvent(new Event('input',{bubbles:true}));chat.focus();
       };
       dlg.showModal();return;
     }
     if(k==='add')return input.click();
     if(k==='generate-image'&&preview)return personalImage.open(id=>{
       if(homeVideoChat!==s||d.busy||!root.isConnected)return toast('新图已存入本店素材库，可稍后选用。');
       if(ids.includes(id))return status('已选中这张图片。');
       if(ids.length>=3){
         if(ids.some(i=>media[i].video))return status('图片已保存。请先移除一份素材，再从本店素材库添加。');
         return manage([...ids,id]);
       }
       ids.push(id);reset();
     },d.size);
     if(k==='lib'){
       const lib=root.querySelector('.cr-library');
       lib.innerHTML=lib.innerHTML?'':media.map((m,i)=>m&&m.branch===activeStoreId&&m.original<0&&(!m.video||lan)&&!ids.includes(i)?'<button data-do="pick'+i+'">'+img(i)+'</button>':'').join('')||'暂无其他图片';return;
     }
     if(k.startsWith('pick')){if(ids.length>=3&&(media[+k.slice(4)].video||ids.some(id=>media[id].video)))return status('混合素材最多 3 份');if(ids.length>=3)return manage([...ids,+k.slice(4)]);ids.push(+k.slice(4));return reset()}
     if(k.startsWith('edit'))return productRetouch.open(ids,+k.slice(4),reset);
     if(k.startsWith('del')){ids.splice(+k.slice(3),1);d.roles.splice(+k.slice(3),1);return reset()}
     if(k==='copy')return copyVideoChatPrompt(d.prompt);
     if(k==='make'&&preview){
       if(!d.prompt.trim()||d.prompt.length>4096)return status('请填写 1–4096 字的提示词。');
       return liveVideo.open(s);
     }
     if(k==='make'){
       if(d.refsChanged&&!confirm('参考素材已更换，当前提示词可能仍描述旧素材。继续核对生成设置吗？'))return;
       if(!ids.length&&!lan)return input.click();
       if(!d.prompt.trim()||d.prompt.length>4096)return status('提示词需为 1–4096 字。');
       sync(s);
       const session={...s,guided:true,quick:false,materials:ids.slice(),seedanceRatio:d.size,seedancePrompt:d.prompt,brief:{...s.brief,subject:q.subject,seconds:d.seconds,prompt:d.prompt}};
       if(ids.length&&ids.every(id=>media[id].video))return makeVideoFromChat(session,session.materials);
       seedanceProduction.begin(session,session.materials);
     }
   };
   return {attach(){if(!d.busy)input.click()}};
 }
 return {active,init,mount,send,local,live,liveSend,analyzeText,previewImage};
})();
