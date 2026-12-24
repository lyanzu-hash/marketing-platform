"""Connect the presenter editor to the same recorded WAV used by the chat plan."""


VOICE_IMPORT = r""" // Both the file picker and generated audio use the normal editor decoder.
 const spokenText=()=>n.rows.map(r=>r.text).join('。');
 let recordedText=recording?spokenText():'';
 function scriptRows(value){
   // Keep sentence boundaries when possible. Never truncate a script to fit the editor.
   const text=value.trim().replace(/[\r\n]+/g,' ');
   if(!text||text.length>240||/[<>\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/.test(text))return null;
   const lines=[];
   let line='';
   for(const char of text){
     if(line.length+char.length>60||(lines.length<12&&/[。！？!?；;]$/.test(line))){
       if(line.trim())lines.push(line.trim());
       line='';
     }
     line+=char;
   }
   if(line.trim())lines.push(line.trim());
   return lines.length&&lines.length<=16?lines.map(s=>hRow(s)):null;
 }
 async function importVoice(file,script=''){
   if(!file||!box.open||decoding)return false;
   stop();
   decoding=true;
   find('[data-v=save]').disabled=true;
   find('.vright').inert=true;
   find('#vmsg').textContent='正在读取配音…';
   try {
     const loaded=await prepareNarration(file);
     if(!box.open)return false;
     // Only a new presenter can inherit text from chat. An edited script and its
     // typography always stay intact, even when a new recording is selected.
     const rows=!source.narration&&script?scriptRows(script):null;
     if(rows)n.rows=rows;
     recording=loaded;
     recordedText=rows?spokenText():script||spokenText();
     focusRow(0);
     if(find('.vphone').offsetWidth)find('.vcols').scrollTop=0;
     return true;
   } catch(error) {
     find('#vmsg').textContent=/[一-龥]/.test(error.message)?error.message:'无法播放这段录音，请换用 MP3 或 WAV 文件。';
     return false;
   } finally {
     decoding=false;
     find('.vright').inert=false;
     find('[data-v=save]').disabled=false;
   }
 }
 picker.onchange=()=>{
   const file=picker.files[0];
   picker.value='';
   return importVoice(file);
 };
"""

CLONE_BUTTON = """ if(k==='voiceClone'){
   stop();
   if(n.rows.some(r=>!r.text.trim())||n.rows.reduce((sum,row)=>sum+row.text.length,0)>240){
     find('#vmsg').textContent='请填好每句口播，整篇不超过 240 字。';
     return;
   }
   const text=spokenText();
   voiceClone.open({text,onUse:async file=>importVoice(file)});
   return;
 }
"""

VOICE_TOOLS = """  '<div class="vbt voice-actions" role="group" aria-label="口播配音">'+
  (typeof voiceClone!=='undefined'?btn('voiceClone','声音克隆','','aria-haspopup="dialog"'):'')+
  btn('voiceImport',recording?'替换配音':'导入配音')+
  (recording?btn('voiceRemove','移除配音'):'')+'</div>'+
  '<small class="vdesc">整段配音 1–90 秒，最大 20 MB。</small>'+
"""

LOAD_PLAN_VOICE = """ if(typeof voiceClone!=='undefined'){
   // Reading the WAV consumes the pending entry, so read its script first.
   const script=voiceClone.script(source);
   const file=voiceClone.take(source);
   if(file)importVoice(file,typeof script==='string'?script:'');
 }
"""

STYLE = """<style id="speaker-clone-style">
#voiceBox .voice-actions {gap:6px;margin:12px 0 4px}
#voiceBox .voice-actions button {min-height:40px;padding:7px 4px;white-space:nowrap}
#voiceBox .voice-actions [data-v=voiceClone] {background:#e6f0ff;color:#0b57bc;font-weight:650}
#voiceBox .voice-actions [data-v=voiceClone]:hover {background:#daeaff}
#voiceBox .voice-actions button:focus-visible {outline:2px solid #145fd0;outline-offset:1px}
</style>"""

def integrate_online_speech(text):
    if "btn('onlineVoice'" in text:
        return text
    button = "  btn('voiceImport',recording?'替换配音':'导入配音')+"
    text = text.replace(button, """  (onlineConsultation.materials()?btn('onlineVoice','生成 AI 配音','','hidden'):'')+
""" + button, 1)
    anchor = " if(k==='voiceClone'||k==='cloneNow'){"
    if anchor not in text:
        anchor = " if(k==='voiceClone'){"
    text = text.replace(anchor, """ if(k==='onlineVoice'){
   const text=spokenText().trim();
   if(!text||text.length>240||n.rows.some(row=>!row.text.trim())){
     find('#vmsg').textContent='请填好每句口播，整篇不超过 240 字。';
     return;
   }
   stop();
   decoding=true;
   find('.vright').inert=true;
   find('[data-v=save]').disabled=true;
   find('#vmsg').textContent='正在生成 AI 配音…';
   (async()=>{
     let file;
     try {
       const audio=await onlineConsultation.requestMaterial('voice',{text});
       file=new File([audio],'AI 配音.wav',{type:'audio/wav'});
     } catch(error) {
       find('#vmsg').textContent=error.message;
     } finally {
       decoding=false;
       find('.vright').inert=false;
       find('[data-v=save]').disabled=false;
     }
     if(file&&await importVoice(file))find('#vmsg').textContent='已加入 AI 配音。试听并核对字幕后再保存。';
   })();
   return;
 }
""" + anchor, 1)
    anchor = ' box.showModal();focusRow(0);'
    return text.replace(anchor, anchor + """
 if(find('[data-v=onlineVoice]')){
   onlineConsultation.requestMaterial('capabilities').then(caps=>{
     if(caps.speech&&box.open)find('[data-v=onlineVoice]').hidden=false;
   }).catch(()=>{});
 }
""", 1)

def integrate(text: str) -> str:
    start = text.index("function openSpeaker(){")
    end = text.index("\n}", start)
    body = text[start:end]
    if 'id="speaker-clone-style"' in text:
        return integrate_online_speech(text)

    def replace(before, after):
        nonlocal body
        if body.count(before) != 1:
            raise ValueError('Unexpected presenter anchor: ' + before[:75])
        body = body.replace(before, after)

    replace("btn('style','改稿与字幕')", "btn('style','改稿与配音')")
    replace('<small id="vmsg">', '<small id="vmsg" role="status" aria-live="polite">')
    replace("  '<div class=\"vbt\">'+btn('voiceImport',recording?'替换配音':'导入配音')+\n"
            "  (recording?btn('voiceRemove','移除配音'):'')+'</div>'+\n"
            "  '<small class=\"vdesc\">整段录音 1–90 秒，最大 20 MB。</small>'+\n", '')
    subtitle = '  \'<div class="vlabel">字幕样式</div>'
    replace(subtitle, VOICE_TOOLS + subtitle)
    replace("recording?'已加入门店配音，字幕按字数分配时长。请播放核对。':",
            """recording?(spokenText()===recordedText
    ?'已加入门店配音，字幕按字数分配时长。请播放核对。'
    :'已保留口播稿，配音和字幕可能不一致。请试听核对或重新配音。'):""")
    replace("本机语音仅供试听。导入配音可有声下载，未导入时导出静音视频。",
            "本机语音仅供试听。导入或克隆配音后可有声下载。")
    body = body[:body.index(" picker.onchange=async()=>{")] + VOICE_IMPORT + body[body.index(" box.oncancel="):]
    replace(" function run(single=false){", " function run(single=false){\n  if(decoding)return;")
    replace("if(k==='cancel')return dismiss();", "if(k==='cancel')return dismiss();if(decoding)return;")
    replace(" if(k==='voiceImport'){", CLONE_BUTTON + " if(k==='voiceImport'){")
    replace(" box.showModal();focusRow(0);Promise.all(",
            " box.showModal();focusRow(0);\n" + LOAD_PLAN_VOICE + " Promise.all(")
    return integrate_online_speech((text[:start] + body + text[end:]).replace('</head>', STYLE + '\n</head>', 1))
