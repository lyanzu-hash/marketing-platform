"""Keep the chat plan in sync with the editor's ordered, optional questions."""


def integrate(text: str) -> str:
    if "function chatTopicSummary(d)" in text:
        return text

    def replace(old, new):
        nonlocal text
        if text.count(old) != 1:
            raise ValueError("Unexpected video consultation anchor: " + old[:70])
        text = text.replace(old, new)

    def section(start, stop, body):
        a = text.index(start)
        b = text.index(stop, a)
        replace(text[a:b], body)

    replace("你最想让顾客记住哪一点？", "你想让顾客记住哪些信息？")
    replace("以及最想让顾客记住的一点。", "以及想让顾客记住的内容。")
    replace("你想突出它的哪一点，", "你想突出哪些特点，")
    # A new subject is a separate project, not a change to the old product.
    replace("      const details = {...draft};", """      const details = {...draft};
      if (additions.subject && additions.subject.join('，') !== draft.subject) {
        details.concern = details.focus = details.closing = '';
      }""")
    replace("const append = draft[key] && (key === 'requirements'", "const append = details[key] && (key === 'requirements'")

    # Derive each question and its own answer together. An unqualified selling
    # point from chat is not the answer to the first selected question.
    replace("function draftVideoPlan(d) {", r"""function chatTopicSummary(d) {
 return customerTopics.plan(d).map(({row,answer})=>{
  const prompt=row.custom||asks[sector][row.ask][1];
  return prompt+' '+(answer||'（待核实，不写入字幕）');
 }).join('；');
}

function mergeChatTopics(d,concern,focus) {
 const parts=concern.split('，').map(s=>videoChatDraftText(s,80)).filter(Boolean);
 const norm=s=>s.normalize('NFKC').replace(/[\s?？。]+/g,'');
 const list=customerTopics.rows(d).slice();
 let full=false,paired=false;
 for(const name of parts){
  const matches=s=>norm(s)===norm(name);
  const ask=asks[sector].findIndex(p=>matches(p[0])||matches(p[1]));
  let i=list.findIndex(row=>row.custom?matches(row.custom):row.ask===ask);
  if(i<0){
   if(list.length>=3){full=true;continue}
   i=list.push({ask:Math.max(ask,0),custom:ask<0?name:'',answer:''})-1;
  }
  if(parts.length===1 && focus && focus.length<=36 && !list[i].answer?.trim()){
   list[i]={...list[i],answer:focus};
   paired=true;
  }
 }
 customerTopics.sync(d,list);
 return {full,paired};
}

function draftVideoPlan(d) {""")
    replace("const focus = answerIssue(d) ? '' : d.customerConcern?.trim() ?", "const focus = d.concerns || answerIssue(d) ? '' : d.customerConcern?.trim() ?")
    replace("focus:focus||'', concern:customerConcernOf(d),", "focus:focus||'', concern:d.concerns?chatTopicSummary(d):customerConcernOf(d),")
    replace("closing:d.cuts?.at(-1)?.caption || '', seconds:d.sec, method:making(d),",
            "closing:d.cuts?.at(-1)?.caption || '', seconds:d.sec, method:editorMethod(d),")
    replace("concern:value('顾客关心的问题') ?? source.customerConcern ?? '',",
            "concern:source.concerns?native.concern:(value('顾客关心的问题') ?? source.customerConcern ?? ''),")

    # Before the first typed character, a freshly uploaded item has no name.
    # Bind its untouched conversation as soon as the merchant supplies one.
    section("function syncVideoChatDraft(session) {", "function videoChatSuggestions()", """function syncVideoChatDraft(session) {
 const d=getItem();
 if(!d||session.source!==d)return;
 if(!session.bound && session!==homeVideoChat && session.messages.length===1 && d.name.trim()){
  session.bound=true;
  session.native=draftVideoPlan(d);
  session.engine.recommend(session.native);
 }
 if(!session.bound || (session.brief && session.brief.subject!==session.native.subject))return;
 const native=draftVideoPlan(d);
 const changes=Object.fromEntries(Object.entries(native).filter(([key,value])=>value!==session.native[key]));
 if(!Object.keys(changes).length)return;
 const brief=session.engine.sync(changes);
 if(session.brief)session.brief=brief;
 session.native=native;
 if(brief && d.videoPrompt && brief.subject===d.name.trim()){
  d.videoDirection=brief.direction;
  d.videoPrompt=brief.prompt;
  const preview=main.querySelector('.video-plan-overview');
  if(preview)preview.outerHTML=videoChatBriefMarkup(d);
 }
 const panel=$('#video-full-plan');
 if(panel?.open)panel.innerHTML=videoChatDetailsMarkup(session);
}

""")

    section(" if(changed('concern')&&brief.concern){", " if(changed('closing')&&!d.narration){", """ const focus=changed('focus')?videoChatDraftText(brief.focus,400):'';
 let paired=false;
 if(changed('concern')&&brief.concern){
  const prefix=before.concern+'，';
  const incoming=brief.concern.startsWith(prefix)?brief.concern.slice(prefix.length):brief.concern;
  const result=mergeChatTopics(d,incoming,focus);
  paired=result.paired;
  if(result.full)notes.push('已选满 3 项，请先取消一项再添加问题');
  else updates.push('顾客关注点');
  // Both the dialog and the saved project must keep all the previous pairs.
  brief=session.brief=session.engine.sync({concern:chatTopicSummary(d),...(paired?{focus:before.focus}:{})});
 }
 if(focus&&!paired){
  if(focus.length<=36 && !d.narration && !d.reading?.trim() && !customerTopics.facts(d).length && !planOf(d)[1].caption?.trim()){
   readyCuts(d)[1].caption=focus;
   fields.add('focus-copy');
   updates.push('中段字幕');
  }else notes.push('卖点要求（保留原回答和字幕）');
 }
""")
    replace("if(closing.length<=36&&!/^(?:先拍", """const available=planOf(d).filter(c=>!c.caption?.trim()).length;
  if(!planOf(d).at(-1).caption?.trim() && available>customerTopics.facts(d).length && closing.length<=36&&!/^(?:先拍""")
    replace("notes.push('片尾安排');", "notes.push('片尾安排（保留原字幕）');")
    # Use the same transition as the editor. This restores any saved host
    # script and clears pending narration on a change to a different format.
    section(" if(changed('method')&&['shoot','photo','avatar'].includes(brief.method)",
            " if(changed('channel')&&brief.channel){", """ if(changed('method')&&['shoot','photo','avatar','speaker'].includes(brief.method)){
  if(selectMaking(brief.method))fields.add('method');
  if(brief.method==='speaker')step=0;
  updates.push('制作方式');
 }else if(changed('method'))notes.push('制作方式要求');
""")

    # A standalone chat focus without a corresponding question belongs to
    # the middle shot, never to a default industry question such as weight.
    section("  enabled:true, store:shop, making:method, plan, userText:true, answer:text,",
            " if (source?.bindings)", """  enabled:true, store:shop, making:method, plan, userText:true, answer:'', concerns:[],factName:name,
  videoDirection:brief.direction, videoPrompt:brief.prompt
 };
""")
    replace(" item.cover = 0;\n const closing = videoChatDraftText(brief.closing, 400);", """ item.cover = 0;
 let paired=false;
 if(brief.concern){
  const result=mergeChatTopics(item,brief.concern,focus);
  paired=result.paired;
  const updated=session.brief=session.engine.sync({concern:chatTopicSummary(item),...(paired?{focus:''}:{})});
  item.videoDirection=updated.direction;
  item.videoPrompt=updated.prompt;
  if(result.full)session.feedback='每条短片最多选 3 项，已带入前三项。';
 }
 if(focus && focus.length<=36 && !paired)item.cuts[1].caption=focus;
 const closing = videoChatDraftText(brief.closing, 400);""")
    replace(" sel = items.push(item) - 1;\n session.source=item;", """ sel = items.push(item) - 1;
 nextMaking=brief.method==='speaker'?'speaker':method;
 if(nextMaking==='speaker')item.speakerPending=true;
 session.source=item;""")
    replace(" step = 1;\n modal.close();\n go('edit');\n if (brief.method === 'speaker') openSpeaker();",
            " step = item.speakerPending ? 0 : 1;\n modal.close();\n go('edit');\n if (item.speakerPending) openSpeaker();")
    # The editor already renders a live preview of the selected concerns.
    replace(" }).filter(([, ,value])=>value);", " }).filter(([field,,value])=>value && !(step===0 && d.concerns && field==='concern'));")
    section(" if(page==='edit'&&['customerConcern','answer'].includes(event.target.id)){",
            " if (event.target.id !== 'videoChatUpload') return;", "")
    return text
