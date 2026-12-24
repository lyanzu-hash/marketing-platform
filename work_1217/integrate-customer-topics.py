"""Share the live production plan, editor and shot logic between both clients."""
from pathlib import Path

R=Path(__file__).resolve().parent


def integrate(text):
    def once(old,new):
        nonlocal text
        if text.count(old)!=1:
            raise ValueError((old[:100],text.count(old)))
        text=text.replace(old,new)

    def section(start,end,new,after=''):
        nonlocal text
        a=text.index(start,text.index(after))
        b=text.index(end,a+len(start))
        text=text[:a]+new+'\n'+text[b:]

    def load(*files):
        return '\n'.join((R/file).read_text(encoding='utf-8').rstrip() for file in files)

    tag='<style id="customer-topics-css">'
    css=tag+'\n'+load('customer-topics.css','creation-plan.css')
    start='/* BEGIN CUSTOMER TOPICS */'
    script=start+'\n'+load('customer-topics.js','creation-plan.js')
    events='/* BEGIN TOPIC EVENTS */'
    handlers=events+'\n'+load('topic-events.js')
    if 'customerTopics.hostSummary(d)' not in text:
        once("d.narration?.rows?.map(r=>r.text).join('')||d.text||'填写名称和顾客关心的细节后，点下方按钮逐句改稿。'",
             "customerTopics.hostSummary(d)")
        once("['智能成片｜已有视频',",
             """['确认制作方案','点商品旁的“修改”核对名称、店内价和单位。可以直接编辑，也可以点“分步调整”，依次确认商品、方式、关注点和尺寸。每条短片有三个镜头，最多选三个关注点，也可以不选。选“自定义问题”可添加顾客的原话。只填能确认的回答，留空不写入字幕。手改字幕优先保留。美团视频可直接勾选一个或多个尺寸。'],['智能成片｜已有视频',""")
        once("选 1 至 3 张照片，系统自动安排画面和字幕。", "下一步可换成本店照片，预览前还可以调整镜头。")
        once("if(!draft)return;if(d.cuts&&draft.sec!==d.sec)retime(d,draft.sec);",
             "if(!draft)return;")
        once("Object.assign(d,draft);", "if(d.cuts&&draft.sec!==d.sec)retime(d,draft.sec);Object.assign(d,draft);")
    if tag in text:
        section(tag,'</style>',css)
        section(start,'function easyInit(d){',script)
        section(events," case 'catalogSelect':",handlers)
        return text

    once('</head>',css+'\n</style>\n</head>')
    section('function answerPreview(d){','function easyInit(d){',script)
    section('function talk(d){','function easyHint(d,k){',"function talk(d){return esc(customerTopics.talkPlan(d))}")
    section('function updateEasy(d){'," case 'catalogSelect':",handlers, 'function easyHint(d,k){')
    once("const customerConcernOf=d=>d?.customerConcern?.trim()|| (d?presetQuestion(d)[1]:'');",
         "const customerConcernOf=d=>d?customerTopics.questions(d):'';")
    once("if(page==='edit')creationOutput.bind(main,getItem());",
         "if(page==='edit'){creationOutput.bind(main,getItem());creationPlan.mount()}else creationPlan.reset();")
    once("if(p!=='edit'){\n    homeVideoChat=null;", "if(p!=='edit'){\n    creationPlan.reset();homeVideoChat=null;")
    once("if(!step){updateEasy(d);(!d.name.trim()?$('#name'):$('#answer')||$('#copy'))?.focus()}",
         "if(!step){updateEasy(d);creationPlan.reveal(topicField(d))}")
    once("$('#'+f)?.focus();return false}return true",
         "if($('.plan-sheet'))creationPlan.reveal(f);else $('#'+f)?.focus();return false}return true")
    # The old one-line input remains a shortcut. Place its copy in a free
    # shot instead of assigning it to a previously answered question.
    once("Object.assign(d,draft);modal.close();render();toast('已填入信息，请核对两版预览');",
         """const free=customerTopics.plan(d).filter(x=>x.answer).map(x=>x.kind);
  const cut=readyCuts(d).find(f=>!f.caption?.trim()&&!free.includes(f.kind));
  if(!cut){$('#parsed').textContent='三个镜头已有字幕。请先调整关注点，或在成片中修改相应字幕。';return}
  Object.assign(d,draft);cut.caption=draft.text;
  if(d.name!==d.factName)customerTopics.rename(d);
  modal.close();render();toast('已填入资料和字幕，请核对方案');""")
    once(" case 'applyDraft':if(d){d.factName=d.name;d.answer=d.text;updateEasy(d)}break;\n",'')
    # Legacy items retain their single answer. Newly uploaded media starts
    # with no question. Blank answers must never turn the name into an answer.
    once('function easyInit(d){',"""function easyInit(d){
 if(Array.isArray(d.concerns))return;
 if(!d.videoPrompt&&d.ask==null&&!d.customerConcern&&!d.answer&&!d.text&&d.base<0){
   customerTopics.sync(d,[]);return;
 }""")
    once("if(d.name.trim()&&answerIssue(d))return answerIssue(d);",
         "const issue=customerTopics.issue(d);if(d.name.trim()&&issue)return issue.msg;")
    once("if(d.videoPrompt)return !d.name.trim()?'请填写视频内容':!d.text.trim()?'请填写视频字幕':'';",
         "if(d.videoPrompt&&!d.name.trim())return '请填写视频内容';")
    once("if(!d.text.trim())return '请填写视频字幕';",
         "if(!d.text.trim())d.text=d.name.trim();")
    once("const target=concernShot(d);\n if(k===target)return question(d)[3];",
         "const tip=customerTopics.hint(d,k);\n if(tip)return tip;")
    once("f.kind===concernShot(d)?easyHint(d,f.kind):lesson[1]",
         "esc(customerTopics.hint(d,f.kind)||lesson[1])")
    # Text manually entered on a shot is always checked first.
    once("if(f.caption?.trim())return f.caption.trim();",
         """if(f.caption?.trim())return f.caption.trim();
 if(Array.isArray(d.concerns))return customerTopics.captionFor(d,f.kind);
 if(!d.videoPrompt&&d.factName!=null&&(!d.answer?.trim()||answerIssue(d))&&f.kind===concernShot(d))return '';""")
    section(" return '用我的素材为'+d.name+", "function otherBoard(d){",
         """ const facts=customerTopics.facts(d);
 return '用我的素材为'+d.name+'做一条'+d.sec+'秒视频，先看'+first+'。'+
  (customerConcernOf(d)?'回应顾客关心的「'+customerConcernOf(d)+'」。':'')+
  (facts.length?'已确认的回答为「'+facts.join('；')+'」。':'先展示实物。')+
  '未核实的内容不写入字幕。'+['画面慢慢靠近','从细节慢慢拉远','保持画面不动'][d.motion||0]+'，保留商品原色和外观。'
}""",'function promptText(d){')
    once("function defaultHost(d){", """function defaultHost(d){
 if(Array.isArray(d.concerns)){
   const texts=['今天想给大家介绍'+d.name+'。',...customerTopics.facts(d)];
   for(const cut of d.cuts||[]){
     const line=cut.caption?.trim();
     if(line&&line!==d.name&&!texts.includes(line)&&line.length<=60)texts.push(line);
   }
   return {rows:texts.map(s=>hRow(s)),speed:1,music:0,insert:false,hidden:false,preset:true,env:[]};
 }""")
    once("const field=source.name.trim()?$('#answer'):$('#name');\n  field?.focus();",
         "creationPlan.reveal(topicField(source));")
    once("toast(source.name.trim()?'写下顾客关心的细节，再点「编辑口播稿」。':'填写名称和顾客关心的细节，再点「编辑口播稿」。');",
         "toast(customerTopics.issue(source)?.msg||'请先填写名称，再点「编辑口播稿」。');")
    once("if(!source||(!source.narration&&(!source.name.trim()||!source.text.trim()||answerIssue(source))))return prepareSpeakerItem(source);",
         """if(source)easyInit(source);
 if(!source||!source.name.trim()||customerTopics.issue(source))return prepareSpeakerItem(source);""")
    once('id="reading" maxlength="80"', 'id="reading" maxlength="240"')
    once('id="ckWords" rows="3" maxlength="80"', 'id="ckWords" rows="3" maxlength="240"')
    once('product.reading=e.target.value.trim().slice(0,80)','product.reading=e.target.value.trim().slice(0,240)')
    once("textOK(d.reading,80)", "textOK(d.reading,240)")
    once("d.text=m.spec;d.answer=m.spec;d.factName=m.name;d.userText=true;render()",
         "customerTopics.sync(d,m.spec?[{ask:0,custom:'',answer:m.spec}]:[]);render()")
    return text
