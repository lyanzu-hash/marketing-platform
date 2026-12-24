// Keep legacy single-topic items readable until a merchant actually edits the selection.
const customerTopics=(()=>{
  const max=3,removed=new WeakMap();
  const compact=value=>String(value??'').replace(/[\x00-\x1f\x7f<>\u202a-\u202e\u2066-\u2069]/g,' ');
  const rows=d=>Array.isArray(d.concerns)?d.concerns:
    d.ask==null&&!d.customerConcern&&!d.answer?[]:[{ask:easyIndex(d),custom:d.customerConcern||'',answer:d.answer??''}];
  const preset=r=>asks[sector][r.ask]||asks[sector][0];
  const title=r=>r.custom||preset(r)[0];
  const prompt=r=>r.custom||preset(r)[1];
  const sample=d=>d.base>=0&&d.name===seed[d.base]?.[0];
  const validation=(r,value=r.answer)=>answerIssue({ask:r.ask,customerConcern:r.custom},value);
  function issue(d){
    for(const [i,row] of rows(d).entries()){
      const why=validation(row);
      if(why)return {i,msg:why};
    }
    return null;
  }
  const fieldId=i=>i?'answer'+i:'answer';
  const labels=d=>rows(d).map(title).join('、');
  const questions=d=>rows(d).map(prompt).join('；');
  function answerText(d,r){
    if(!r.answer?.trim()||validation(r))return '';
    const temp={name:'',text:'',unit:d.unit,customerConcern:r.custom,ask:r.ask,answer:r.answer};
    writeFact(temp);
    const raw=r.answer.trim().replace(/[。！]+$/,'');
    return temp.text.includes(raw)?temp.text:raw;
  }
  function facts(d){return rows(d).map(r=>answerText(d,r)).filter(Boolean)}
  function sync(d,list){
    d.concerns=list;
    const first=list[0];
    d.ask=first?.ask??(sector===3?1:0);
    if(first?.custom)d.customerConcern=first.custom;else delete d.customerConcern;
    d.answer=first?.answer||'';
    d.factName=d.name;
    d.userText=true;
    const text=facts(d).join('，'),name=d.name.trim();
    d.text=text?(name&&!text.includes(name)?name+'，'+text:text):name;
  }
  function plan(d){
    const kinds=d.cuts?.map(c=>c.kind)||orders[d.plan||0];
    const available=kinds.filter(k=>!d.cuts?.find(c=>c.kind===k)?.caption?.trim());
    // Reserve handwritten captions first. Keep the same mapping while typing
    // unless a missing shot makes it necessary to prioritize answered rows.
    const result=rows(d).map((row,i)=>({row,i,answer:answerText(d,row),kind:-1}));
    const ranked=available.length<result.length?
      result.filter(v=>v.answer).concat(result.filter(v=>!v.answer)):result.slice();
    const assigned=ranked.slice(0,available.length);
    const preference=item=>concernShot({ask:item.row.ask,customerConcern:item.row.custom});
    // If two details fit the final shot, show the whole serving at the
    // beginning and leave the close-up of the label for storage or packaging.
    const flexible=item=>!item.row.custom&&[0,3].includes(sector)&&item.row.ask===0;
    if(assigned.length>1)assigned.sort((a,b)=>Number(flexible(a))-Number(flexible(b)));
    for(const item of assigned){
      const preferred=preference(item);
      if(!available.includes(preferred))continue;
      item.kind=preferred;
      available.splice(available.indexOf(preferred),1);
    }
    for(const item of assigned){
      const k=item.kind<0?available.shift():item.kind;
      item.kind=k;
      item.index=kinds.indexOf(k);
    }
    return result;
  }
  function captionFor(d,kind){
    const item=plan(d).find(x=>x.kind===kind);
    if(item?.answer)return item.answer;
    if(!d.concerns)return null;
    return timed(d)&&kind===2&&!item?'活动条件请查看详情':'';
  }
  function hint(d,kind){
    const row=plan(d).find(r=>r.kind===kind)?.row;
    return !row?null:row.custom?'拍下能回应「'+row.custom+'」的细节。':preset(row)[3];
  }
  function talkPlan(d){
    const lines=plan(d).map(x=>prompt(x.row)+(x.answer?' '+x.answer:'（待核实，不写入字幕）'));
    return '为「'+shop+'」做一条 '+d.sec+' 秒的'+(d.name.trim()||'商品')+'介绍。'+
      (lines.length?'顾客关心的问题和回答：'+lines.join('；')+'。':'先展示商品本身。')+
      '用本店真实画面展示，只写已确认的情况。';
  }
  function preview(d){
    const spoken=['speaker','avatar'].includes(editorMethod(d));
    const ordered=plan(d);
    if(!spoken)ordered.sort((a,b)=>(a.index??4)-(b.index??4));
    const done=ordered.filter(x=>x.answer);
    const rowMarkup=(tag,label,value,empty)=>'<div class="topic-preview-row"><span class="topic-order">'+tag+'</span>'+
      '<b>'+esc(label)+'</b><span class="topic-text'+(value?'':' muted')+'">'+esc(value||empty)+'</span></div>';
    const missing=r=>validation(r)?'请补充说明':'未填，不写入字幕';
    const body=spoken?ordered.map(({row,i,answer})=>rowMarkup('要点 '+(i+1),title(row),answer,missing(row))).join(''):
      planOf(d).map((cut,i)=>{
        const entry=ordered.find(x=>x.kind===cut.kind);
        const name=cut.caption?.trim()?'原稿':entry?title(entry.row):d.remixLabels?.[cut.kind]||lessons[sector][cut.kind][0];
        return rowMarkup('镜头 '+(i+1),name,caption(d,cut),entry?missing(entry.row):'只展示画面');
      }).join('');
    const manual=editorMethod(d)==='speaker'?d.narration:spoken&&d.reading?.trim();
    const pending=ordered.filter(x=>x.answer&&x.kind<0).map(x=>title(x.row));
    return '<div class="topic-plan-head"><strong>'+(spoken?'讲解要点':'字幕安排')+'</strong><small>'+
      (ordered.length?'已填写 '+done.length+' / '+ordered.length:'可稍后补充')+'</small></div>'+
      '<div id="sentence" data-video-plan-field="focus-copy">'+body+'</div>'+
      (manual?'<small>已保留手动编辑的稿件，请在下一步核对。</small>':
      !spoken&&pending.length?'<small>原稿已保留。「'+esc(pending.join('、'))+'」暂无空余镜头，可在成片中逐镜调整字幕。</small>':'');
  }
  function edit(d){
    const list=rows(d),full=list.length>=max;
    const options=asks[sector].map(([name],i)=>{
      const picked=list.some(row=>!row.custom&&row.ask===i);
      return B('ask:'+i,(picked?I('check'):'')+esc(name),'',picked?'on':'',
        'aria-pressed="'+picked+'"'+(full&&!picked?' aria-disabled="true"':''));
    }).join('');
    return '<section class="concern-editor topic-editor" data-video-plan-field="concern" aria-label="顾客关注点">'+
      '<div class="topic-heading"><h2>顾客关心什么？</h2><small>可多选 · '+list.length+' / '+max+'</small>'+
      B('customConcern','自定义问题','plus','link tiny',full?'aria-disabled="true"':'')+'</div>'+
      '<div role="group" aria-label="关注点，最多三项" class="options concern-options">'+options+'</div>'+
      '<small class="topic-help" role="status">'+
        (full?'已选满 3 项，点已选项可取消。回答可留空。':list.length?'只填能确认的内容，留空的回答不会写入字幕。':'最多选 3 项，也可以直接进行下一步。')+'</small>'+
      list.map((r,i)=>{
        const key=fieldId(i),why=validation(r);
        const presetValue=!r.custom&&sample(d)?examples[sector]?.[d.base]?.[r.ask]||'':'';
        const binding=!r.custom&&r.ask===0?mtRef(d):null;
        const value=(binding&&!binding.sample&&binding.name===d.name?binding.spec:'')||presetValue;
        const fill=value&&value.length<=36?B('topicExample:'+i,presetValue?'用示例':'用商品规格','','link tiny','data-value="'+esc(value)+'"'+(value===r.answer?' hidden':'')):'';
        return '<div class="topic-line"><div class="topic-label">'+
          '<label for="'+key+'">'+esc(prompt(r))+'</label>'+
          (r.custom?B('editTopic:'+i,'修改','edit','link tiny'):fill)+
          B('removeTopic:'+i,'','close','topic-remove','aria-label="移除'+esc(title(r))+'"')+'</div>'+
          '<input id="'+key+'" data-topic-answer="'+i+'" aria-invalid="'+Boolean(why)+'" aria-describedby="'+key+'-issue" autocomplete="off" maxlength="36" placeholder="'+
          esc(r.custom?'填写本店实际情况，选填':preset(r)[2])+'" value="'+esc(r.answer)+'">'+
          '<small id="'+key+'-issue" aria-live="polite" class="topic-warning">'+esc(why)+'</small></div>';
      }).join('')+'</section>';
  }
  function update(d,redraw=false){
    const section=$('.topic-editor');if(!section)return;
    const notice=$('#toast');
    if(notice&&!notice.hidden&&Array.from(section.querySelectorAll('.topic-warning')).some(el=>el.textContent===notice.textContent)&&
       issue(d)?.msg!==notice.textContent)notice.hidden=true;
    if(redraw){
      const active=section.contains(document.activeElement)?document.activeElement.dataset.act:'';
      section.outerHTML=edit(d);
      if(active)document.querySelector('.topic-editor [data-act="'+active+'"]')?.focus({preventScroll:true});
    }
    for(const [i,row] of rows(d).entries()){
      const input=$('#'+fieldId(i));if(!input)continue;
      if(input.value!==row.answer)input.value=row.answer;
      const msg=validation(row);
      const button=$('[data-act="topicExample:'+i+'"]');
      if(button)button.hidden=row.answer===button.dataset.value;
      input.setAttribute('aria-invalid',String(Boolean(msg)));
      $('#'+fieldId(i)+'-issue').textContent=msg;
    }
    if(d===conversationFlow.topicDraft())return conversationFlow.topicsChanged(d);
    const summary=$('.topic-plan');if(summary)summary.innerHTML=preview(d);
    if($('#speakerSummary')&&!d.narration)$('#speakerSummary').textContent=hostSummary(d);
    if($('#heroN'))$('#heroN').textContent=d.name||'待填名称';
    if($('#guestTalk'))$('#guestTalk').textContent=d.text?talkLine(d):'请先填写商品和介绍。';
    const hero=$('[data-concern-hero]');if(hero)hero.textContent=d.sec+' 秒 · '+(labels(d)||'实物展示');
    for(const tip of document.querySelectorAll('[data-concern-shot]'))tip.textContent=easyHint(d,Number(tip.dataset.concernShot));
    creationPlan.refresh();
    syncChat();
    localWorkspace.schedule();
  }
  function limit(){
    const el=$('.topic-help');
    if(el){el.classList.add('reached');el.textContent='每条短片最多选 3 项。点已选项即可取消，再换一个。'}
  }
  function replace(d,list){
    sync(d,list);update(d,true);
    refreshPlayer(true);
  }
  function syncChat(){
    const session=currentVideoConsultation();syncVideoChatDraft(session);
    if(session.brief&&session.bound&&session.brief.subject===getItem()?.name.trim()){
      const d=getItem();d.videoDirection=session.brief.direction;d.videoPrompt=session.brief.prompt;
    }
  }
  function hostSummary(d){
    if(d.narration)return d.narration.rows.map(r=>r.text).join('');
    return d.name.trim()?defaultHost(d).rows.map(r=>r.text).join(' '):'填写名称后，可逐句编辑口播稿。';
  }
  function remove(d,i){
    const list=rows(d).slice(),row=list[i];if(!row)return;
    if(!row.custom){
      if(!removed.has(d))removed.set(d,new Map());
      removed.get(d).set(row.ask,row.answer);
    }
    list.splice(i,1);replace(d,list);
  }
  function toggle(d,ask){
    const list=rows(d).slice(),pos=list.findIndex(r=>!r.custom&&r.ask===ask);
    if(pos>=0)return remove(d,pos);
    if(list.length>=max)return limit();
    list.push({ask,custom:'',answer:removed.get(d)?.get(ask)||''});
    replace(d,list);
  }
  function custom(d,index=-1){
    const r=rows(d)[index];
    if(!r&&rows(d).length>=max)return limit();
    pop(r?'修改顾客问题':'添加顾客问题',
      '<label class="field" for="customerConcern">顾客会怎么问？</label>'+
      '<input id="customerConcern" maxlength="80" placeholder="比如，送到家会不会压坏？" value="'+esc(r?.custom||'')+'">'+
      '<label class="field" for="customReply">本店的回答（选填）</label>'+
      '<input id="customReply" maxlength="36" placeholder="只写可以确认的实际情况" value="'+esc(r?.answer||'')+'">'+
      '<small id="topicError" role="alert"></small>'+
      '<div class="row">'+B('close','取消','','btn grow')+B('saveTopic:'+index,r?'保存修改':'添加问题','check','primary grow')+'</div>');
    $('#customerConcern').focus();
  }
  function save(d,index){
    const list=rows(d).slice(),custom=compact($('#customerConcern').value).trim(),answer=compact($('#customReply').value).trim();
    const normalized=s=>s.normalize('NFKC').replace(/[\s?？。]+/g,'');
    const fail=(field,why)=>{$('#topicError').textContent=why;$(field).focus()};
    if(!normalized(custom))return fail('#customerConcern','请写下顾客的问题。');
    if(list.some((r,i)=>i!==index&&[title(r),prompt(r)].some(s=>normalized(s)===normalized(custom))))
      return fail('#customerConcern','该问题已选中，可以直接修改原回答。');
    const row={ask:0,custom,answer};
    if(validation(row))return fail('#customReply',validation(row));
    if(index>=0&&list[index])list[index]=row;else if(list.length<max)list.push(row);else return;
    modal.close();replace(d,list);
    if(!answer)$('#'+fieldId(index>=0?index:list.length-1))?.focus();
  }
  function setAnswer(d,i,value){
    const list=rows(d).slice();if(!list[i])return;
    list[i]={...list[i],answer:compact(value).slice(0,36)};
    sync(d,list);update(d);
  }
  function rename(d){
    if(d.name===d.factName)return;
    const wasSample=d.base>=0&&d.factName===seed[d.base]?.[0];
    const stale=examples[sector]?.[d.base];
    const list=rows(d).map(r=>wasSample&&!r.custom&&stale?.[r.ask]===r.answer?{...r,answer:''}:r);
    if(wasSample)removed.delete(d);
    if(d.videoPrompt&&!d.concerns){d.factName=d.name;update(d);return}
    sync(d,list);update(d,true);
  }
  return {rows,questions,labels,issue,fieldId,facts,sync,plan,captionFor,hint,talkPlan,preview,edit,update,limit,remove,toggle,custom,save,setAnswer,rename,syncChat,hostSummary};
})();
function easyAsk(d){return customerTopics.edit(d)}
function concernPlanMarkup(d){
  return '<div class="concern-plan topic-plan" data-video-plan-field="concern">'+customerTopics.preview(d)+'</div>';
}
function updateEasy(d){customerTopics.update(d)}
