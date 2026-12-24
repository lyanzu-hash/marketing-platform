"""Reuse the narration decoder for voice references, keeping only generated audio in drafts."""
from pathlib import Path

R = Path(__file__).resolve().parent

def integrate(text):
    def embed(start,end,file,anchor):
        nonlocal text
        contents = start+'\n'+(R/file).read_text(encoding='utf-8').strip()+'\n'+end
        if start in text:
            i=text.index(start)
            text=text[:i]+contents+text[text.index(end,i)+len(end):]
        else:
            assert text.count(anchor)==1
            text=text.replace(anchor,contents+'\n'+anchor)
    embed('<style id="vc-css">','</style>','voice-clone.css','</head>')
    embed('/* BEGIN VOICE CLONE */','/* END VOICE CLONE */','voice-clone.js','/* BEGIN DIALOGUE */')
    embed('/* BEGIN SPEECH INPUT */','/* END SPEECH INPUT */','speech-input.js','/* BEGIN VOICE CLONE */')
    embed('<style id="speech-input-css">','</style>','speech-input.css','</head>')
    if '${speechInput.button()}' not in text:
        anchor='<button type="submit" class="primary video-chat-send"'
        assert text.count(anchor)==1
        text=text.replace(anchor,'${speechInput.button()}'+anchor)
    text=text.replace("   if(d?.savedHost?.name===d?.name&&d?.savedHost)selectMaking('speaker');",
                      "   if(!d?.name?.trim())return startVideoChat('','speaker');\n   if(d?.savedHost?.name===d?.name&&d?.savedHost)selectMaking('speaker');",1) if "return startVideoChat('','speaker');" not in text else text
    text=text.replace("if (action === 'continue' && session.brief){session.pickingOnly=false;pickVideoChatMaterial(session)}",
                      """if (action === 'continue' && session.brief){
   if(conversationFlow.active())return conversationFlow.make(session);
   session.pickingOnly=false;pickVideoChatMaterial(session);
 }""")
    if 'async function prepareNarration(file)' in text:
        text=text.replace('async function prepareNarration(file) {','async function prepareNarration(file,rate=22050,reference=false) {')
        text=text.replace('  const rate = 22050;\n  const context = new OfflineAudioContext(1, 1, rate);',
                          '  const context = new OfflineAudioContext(1, 1, rate);')
        text=text.replace('  if (buffer.duration < 1 || buffer.duration > 90)',
                          """  if (reference && (buffer.duration < 3 || buffer.duration > 15)) throw Error('请录制或选择 3–15 秒的样音。');
  if (buffer.duration < 1 || buffer.duration > 90)""")
        text=text.replace("   // Reading the WAV consumes the pending entry, so read its script first.",
                          "   // Keep the draft with the chat item when the editor is cancelled.")
        text=text.replace("   if(file)importVoice(file,typeof script==='string'?script:'');",
                          "   if(file){delete d.voiceDraft;importVoice(file,typeof script==='string'?script:'')}")
        text=text.replace(" const spokenText=()=>n.rows.map(r=>r.text).join('。');",
                          r" const spokenText=()=>n.rows.map(r=>r.text.trim()).join('。').replace(/([，。；！？!?])。/g,'$1');")
    if "btn('cloneNow'" not in text:
        text=text.replace("""<h2>数字主播</h2><span class="pill">口播试做</span>""",
                          """<h2>数字主播</h2><span class="pill">口播试做</span>'+btn('cloneNow','声音克隆','link','aria-haspopup="dialog"')+'""")
        text=text.replace(" if(k==='voiceClone'){", " if(k==='voiceClone'||k==='cloneNow'){")
    text=text.replace("if (reference && (buffer.duration < 3", """if (reference==='speech' && (buffer.duration < .55 || buffer.duration > 25)) throw Error('请说 1 到 25 秒，再点「说完了」。');
  if (reference===true && (buffer.duration < 3""")
    text=text.replace("if (buffer.duration < 1 || buffer.duration > 90) throw Error('请导入", "if (!reference && (buffer.duration < 1 || buffer.duration > 90)) throw Error('请导入")
    return text
