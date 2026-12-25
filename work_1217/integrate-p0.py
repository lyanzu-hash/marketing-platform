"""Final P0 integration: one short merchant flow, honest template previews and export checks."""
from pathlib import Path
R=Path(__file__).resolve().parent

def integrate(text):
    def once(a,b):
        nonlocal text
        if text.count(a)!=1: raise ValueError(f'P0 anchor: {a[:90]} ({text.count(a)})')
        text=text.replace(a,b)
    def embed(start,end,content,anchor):
        nonlocal text
        value=start+'\n'+content+'\n'+end
        if start in text:
            i=text.index(start);j=text.index(end,i)+len(end)
            text=text[:i]+value+text[j:]
        else: once(anchor,value+'\n'+anchor)
    embed('<style id="p0-style">','</style>',(R/'p0-workflow.css').read_text(),'</head>')
    embed('/* BEGIN P0 TEMPLATES */','/* END P0 TEMPLATES */',(R/'p0-template-data.js').read_text(),'function linkTemplates(home,cards){')
    embed('/* BEGIN CINEMA ENGINE */','/* END CINEMA ENGINE */',(R/'cinema-engine.js').read_text(),'function showPatterns(startWith=-1){')
    embed('/* BEGIN P0 WORKFLOW */','/* END P0 WORKFLOW */',(R/'director.js').read_text()+'\n'+(R/'live-video.js').read_text()+'\n'+(R/'p0-workflow.js').read_text(),'function showPatterns(startWith=-1){')
    embed('<style id="ai-video-style">','</style>',(R/'ai-video-flow.css').read_text(),'</head>')
    embed('/* BEGIN AI VIDEO FLOW */','/* END AI VIDEO FLOW */',(R/'ai-video-flow.js').read_text(),'function showPatterns(startWith=-1){')
    if '/* P0 GALLERY */' not in text:
        once('let s=sector,j=-1,leaveGuide=null;','let s=sector,j=-1,leaveGuide=null,query="",method="",p0Shot=0;')
        once('  const t=storePatterns[s][i],portrait=j===2,limit=reelLengths[s][j];','  if(p0Templates.get(s,i)){storyboard(i);return}\n  const t=storePatterns[s][i],portrait=j===2,limit=reelLengths[s][j];')
        # Replace only the gallery; old 20 sample videos stay intact.
        start=text.index(' function gallery(){',text.index('function showPatterns(startWith=-1){'))
        end=text.index(' function preview(){',start)
        text=text[:start]+''' /* P0 GALLERY */
 function cardList(){
   const cards=storePatterns[s].map((t,i)=>{
    if(!p0Templates.matches(t,s,i,query,method))return '';
    const art=coverSource(s,i)[orders[t[2]][0]],added=p0Templates.get(s,i),asset=t[5],sec=added?t[4]:reelLengths[s][i];
    return bt('show'+i,'<div class="pt-photo">'+pic(art,t[0])+(asset===2?pic(hPhoto.src,'数字主播','pt-anchor'):'')+(asset===3?pic(clerkImage,'数字店员','pt-clerk'):'')+'<i class="pt-playmark">'+(added?I('photo'):arrow)+'</i><span>'+timeLabel(sec)+'</span></div><div class="pt-caption"><b>'+esc(t[0])+'</b><small>'+esc(added?added.scene+' · '+added.channel:t[1])+'</small><div><em>'+patternMethods[asset]+'</em><strong>'+(added?'看分镜':'看样片')+I('next')+'</strong></div></div>','pt-card','aria-label="'+esc(t[0])+'，'+patternMethods[asset]+'，'+sec+' 秒"');
   }).filter(Boolean);
   $pt('.pt-cards').innerHTML=cards.join('')||'<div class="empty">没有匹配的模板，试试其他关键词。</div>';
   $pt('.pt-count').textContent=cards.length+' / '+storePatterns[s].length+' 个模板';
 }
 function gallery(){
  releaseReel();j=-1;
  box.innerHTML=cap()+'<div class="pt-scroll"><div class="pt-tabs">'+patternNames.map((v,i)=>bt('sector'+i,v,s===i?'chosen':'','aria-pressed="'+(s===i)+'"')).join('')+'</div>'+
   '<div class="pt-intro"><b>共 '+p0Templates.count()+' 个行业场景模板</b><small class="pt-count"></small></div>'+
   '<div class="pt-searchbar"><input type="search" aria-label="搜索当前行业模板" placeholder="搜索场景，如：套餐、上新" value="'+esc(query)+'"><select aria-label="筛选制作方式"><option value="">全部制作方式</option>'+patternMethods.map((v,i)=>'<option value="'+i+'" '+(method===String(i)?'selected':'')+'>'+v+'</option>').join('')+'</select></div>'+
   '<div class="pt-cards"></div><p class="pt-notice">按营销场景整理，不代表平台真实热榜。样片或分镜只作参考，生成同款须换成本店素材。</p></div>';
  const input=$pt('.pt-searchbar input'),select=$pt('.pt-searchbar select');
  input.oninput=()=>{query=input.value;cardList()};
  select.onchange=()=>{method=select.value;cardList()};
  cardList();box.querySelector('.pt-scroll').scrollTop=offsetY;
 }
 function storyboard(i,selected=0){
  releaseReel();j=i;p0Shot=selected;
  const t=p0Templates.get(s,i),stages=p0Templates.stages(s,i,coverSource(s,i)),dur=timing(t.sec);
  box.innerHTML=cap()+'<div class="pt-scroll"><div class="pt-watch-title"><h2 class="pt-title">'+esc(t.title)+'</h2><span>'+t.sec+' 秒</span></div><p class="pt-sub">分镜参考 · '+esc(t.scene)+' · '+esc(t.channel)+'。示例图仅演示拍摄顺序，不是实际成片。</p>'+
   '<div class="pt-p0-frame">'+pic(stages[selected][2],stages[selected][0])+'<div class="pt-p0-overlay">第 '+(selected+1)+' 镜 · '+esc(stages[selected][0])+' · '+dur[selected]+' 秒</div></div>'+
   '<div class="pt-p0-stages">'+stages.map(([title,tip],k)=>bt('p0shot'+k,'<b>'+esc(title)+' · '+dur[k]+' 秒</b><small>'+esc(tip)+'</small>','','aria-pressed="'+(k===selected)+'"')).join('')+'</div>'+
   '<p class="pt-notice">使用模板后，按提示添加本店照片或视频，填写真实信息，然后生成、试听和下载自己的作品。</p></div>'+
   '<div class="pt-footer">'+bt('back','返回模板','btn')+bt('match','使用这个模板'+I('next'),'primary pt-match')+'</div>';
 }
'''+text[end:]
        once('  const stages=order.map((k,i)=>{','  const stages=p0Templates.stages(s,j,photos)||order.map((k,i)=>{')
        once("  if(q.startsWith('sector')){offsetY=0;s=+q.slice(6);gallery();return}","  if(q.startsWith('sector')){offsetY=0;s=+q.slice(6);query='';gallery();return}\n  if(q.startsWith('p0shot')){storyboard(j,+q.slice(6));return}")
        once("  if(q==='next'){watch((j+1)%storePatterns[s].length);return}","  if(q==='next'){const ids=storePatterns[s].map((t,i)=>p0Templates.matches(t,s,i,query,method)?i:-1).filter(i=>i>=0);if(ids.length)watch(ids[(ids.indexOf(j)+1)%ids.length]);return}")
        once(" if(session.proposal)conversationFlow.commit(item,session);\n else conversationFlow.applySizes(item,brief);"," if(session.proposal)conversationFlow.commit(item,session);\n else conversationFlow.applySizes(item,brief);\n p0Workflow.prepare(item,session,brief);")
        once(" step = item.speakerPending ? 0 : 1;"," step = item.speakerPending ? 0 : session.guided?2:1;\n if(session.guided)addRecord(item,mode,getRes(),'已保存');")
        once(" (d.videoPrompt?videoChatBriefMarkup(d):'')+\n (mt?", " (d.videoPrompt?videoChatBriefMarkup(d):'')+p0Workflow.panel(d,mode)+\n (mt?")
        once(" const d=getItem();if(!checkData(d))return;if(playing)togglePlay();pop('生成前核对'"," const d=getItem();if(!checkData(d)||!p0Workflow.valid(d,'tv'))return;if(playing)togglePlay();pop('生成前核对'")
    if 'if(cinemaEngine.paint(c,d,t,channel,cache))return;' not in text:
        once('if(tryReel(c,d,t,channel,cache))return;', 'if(cinemaEngine.paint(c,d,t,channel,cache))return;if(tryReel(c,d,t,channel,cache))return;')
    # Existing integrations refresh their own modular blocks on every build.
    return text
