"""Keep unconfirmed or incomplete merchant answers out of video captions."""


def integrate(text: str) -> str:
    if 'function answerIssue(d,' in text:
        return text

    def replace(old, new, count=1):
        nonlocal text
        if text.count(old) != count:
            raise ValueError("Unexpected answer editor anchor: " + old)
        text = text.replace(old, new)

    replace("d.answer?.trim()?'已填写回答：'+d.answer.trim():'可以先安排画面，核实后再补答案。'",
            'answerPreview(d)', 2)
    replace('function concernPlanMarkup(d){', r"""function answerIssue(d,value=d.answer){
 const raw=String(value||'').normalize('NFKC').trim();
 if(!raw||!/^[-+\d\s.,、，。！？!?]+$/.test(raw))return '';
 const topic=question(d)[0];
 if(/尺码|鞋码|码数/.test(topic)&&/\d/.test(raw))return '';
 if(topic==='分量')return '请给数字加上单位，例如 250 克。';
 if(topic==='保存方式')return '请按包装写明保存方式，暂未核实可留空。';
 if(/时间|多久|时长/.test(topic))return '请写清时间和单位，例如 30 分钟。';
 return '请补充数字的含义或单位，暂未核实可留空。';
}
function answerPreview(d){
 if(answerIssue(d))return '回答还需补充，暂不写进字幕。';
 return d.answer?.trim()?'已填写回答：'+d.answer.trim():'可以先安排画面，核实后再补答案。';
}
function concernPlanMarkup(d){""")
    replace("if(!a){d.text=d.customerConcern?d.name.trim().slice(0,36):'';return}",
            "if(!a||answerIssue(d)){d.text=d.name.trim().slice(0,36);return}")
    replace('function easyInit(d){', """function easyInit(d){
 if(answerIssue(d)||(!d.videoPrompt&&!d.answer?.trim()&&!d.text.trim()&&d.factName!=null))writeFact(d);""")
    replace("function easyProblem(d){", """function easyProblem(d){
 if(d.name.trim()&&answerIssue(d))return answerIssue(d);""")
    replace("if(!d.customerConcern&&(!d.text.trim()||!d.answer?.trim()))return question(d)[1]+' 照实物填几个字就行。';",
            "if(!d.text.trim())return '请填写视频字幕';")
    replace(" if(!d.customerConcern&&easyIndex(d)===0&&[0,3].includes(sector)&&/^[0-9.]+$/.test(d.answer.trim()))return '数字后面补上单位，例如克、斤、个。';\n","")
    replace("const cue=d.customerConcern?", "const cue=answerIssue(d)?'':d.customerConcern?")
    replace("const focus = d.customerConcern?.trim() ?", "const focus = answerIssue(d) ? '' : d.customerConcern?.trim() ?")
    replace("function concernNote(d){", """function concernNote(d){
 if(answerIssue(d))return answerIssue(d);
 if(!d.answer?.trim())return '暂未核实可以留空，先用名称安排画面。';""")
    replace("""<input id="answer" maxlength="36" """,
            """<input id="answer" aria-describedby="askNote" aria-invalid="'+Boolean(answerIssue(d))+'" maxlength="36" """)
    replace('<small id="askNote">', '<small id="askNote" aria-live="polite">')
    replace('</head>', """<style>
#answer[aria-invalid="true"]{border-color:#af500a!important}
#answer[aria-invalid="true"]+#askNote{color:#9a4409}
</style>
</head>""")
    replace("$('#askNote').textContent=concernNote(d);", """$('#askNote').textContent=concernNote(d);
 $('#answer').setAttribute('aria-invalid',String(Boolean(answerIssue(d))));""")
    replace("if(d.customerConcern)writeFact(d);else d.text=d.answer.trim();",
            "if(d.customerConcern||!d.answer.trim()||answerIssue(d))writeFact(d);else d.text=d.answer.trim();")
    replace("($('#answer')||$('#copy')||$('#name'))?.focus()",
            "(!d.name.trim()?$('#name'):$('#answer')||$('#copy'))?.focus()")
    replace("if(!source||(!source.narration&&(!source.name.trim()||!source.text.trim())))return prepareSpeakerItem(source);",
            "if(!source||(!source.narration&&(!source.name.trim()||!source.text.trim()||answerIssue(source))))return prepareSpeakerItem(source);")
    replace("if(!s)return $('#myLine').focus();d.text=s;d.answer=d.videoPrompt||d.customerConcern?s:d.answer||s;",
            """if(!s)return $('#myLine').focus();
  if(answerIssue(d,s)){const line=$('#myLine');line.setCustomValidity(answerIssue(d,s));line.oninput=()=>line.setCustomValidity('');line.reportValidity();return}
  d.text=s;d.answer=d.videoPrompt||d.customerConcern||answerIssue(d)?s:d.answer||s;""")
    return text
