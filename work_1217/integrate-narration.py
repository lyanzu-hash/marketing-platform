"""Add local recorded narration to both self-contained editors."""
from pathlib import Path


ROOT = Path(__file__).resolve().parent
OUTPUT = ROOT.parent / "outputs" / "商家营销助手_简版方案与原型"

def integrate(text):
    if 'async function prepareNarration(' in text:
        return text

    def replace(old, new):
        nonlocal text
        if text.count(old) != 1:
            raise ValueError(f"Expected one narration anchor: {old}")
        text = text.replace(old, new)

    source = (ROOT / "merchant-narration.js").read_text(encoding="utf-8")
    replace('function openSpeaker(){', source + '\nfunction openSpeaker(){')
    replace("need(shape(n,['rows','hidden','insert','preset','env','speed','music']) &&",
            """const keys = ['rows','hidden','insert','preset','env','speed','music'];
    if (n.imported === true) keys.push('imported');
    need(shape(n,keys) &&""")
    replace("const k=hLookup(r.text),instant=", "const k=n.imported?-1:hLookup(r.text),instant=")
    replace("const v=n.preset?n.env", "const v=(n.preset||n.imported)?n.env")
    replace("d.narration?.preset?'含口播声音'", "d.narration?.imported?'含门店配音':d.narration?.preset?'含口播声音'")
    replace("内置样片可听到声音。自由改稿后可看字幕和排版。", "自写口播稿可导入整段录音，核对字幕和声音后下载。")
    replace("note(d.narration.preset?'内置口播样片", "note(d.narration.imported?'已加入门店配音，视频可有声下载。门店轮播默认静音。':d.narration.preset?'内置口播样片")
    replace("d.narration=n;const box=", """let recording = n.imported ? {
   file:tracks[d.track].file,duration:hTotal(n),envelope:n.env
 } : null;
 let decoding = false;
 d.narration=n;const box=""")
    replace("  clip=hAudio(n);find('#vtotal')", """  if (recording) {
    setNarrationTiming(n,recording);
    clip=recording.file;
  } else {
    delete n.imported;
    clip=hAudio(n);
  }
  find('#vtotal')""")
    replace("find('#vmsg').textContent=n.preset?", "find('#vmsg').textContent=recording?'已加入门店配音，字幕按字数分配时长。请播放核对。':n.preset?")
    replace("自写稿仅演示字幕和排版。可用本机中文语音试听，下载为静音预览。", "本机语音仅供试听。导入配音可有声下载，未导入时导出静音视频。")
    replace("  '<div class=\"vvoice\"><div class=\"vtop\"><b>声音</b>", """  '<div class="vbt">'+btn('voiceImport',recording?'替换配音':'导入配音')+
  (recording?btn('voiceRemove','移除配音'):'')+'</div>'+
  '<small class="vdesc">整段录音 1–90 秒，最大 20 MB。</small>'+
  (recording?'':'<div class="vvoice"><div class="vtop"><b>声音</b>""")
    replace("opts('vmusic',['不用音乐','轻柔','轻快'],n.music)+'</div><div style=",
            "opts('vmusic',['不用音乐','轻柔','轻快'],n.music)+'</div></div>')+'<div><div style=")
    replace(" box.oncancel=e=>{e.preventDefault();dismiss()};", """ const picker=document.createElement('input');
 picker.type='file';
 picker.accept='audio/*';
 picker.hidden=true;
 picker.id='voiceRecording';
 box.appendChild(picker);
 picker.onchange=async()=>{
   const file=picker.files[0];
   picker.value='';
   if(!file||decoding)return;
   decoding=true;
   find('[data-v=save]').disabled=true;
   find('#vmsg').textContent='正在读取配音…';
   try {
     const loaded=await prepareNarration(file);
     if(!box.open)return;
     recording=loaded;
     focusRow(0);
   } catch (error) {
     find('#vmsg').textContent=/[一-龥]/.test(error.message)?error.message:'无法播放这段录音，请换用 MP3 或 WAV 文件。';
   } finally {
     decoding=false;
     find('[data-v=save]').disabled=false;
   }
 };
 box.oncancel=e=>{e.preventDefault();dismiss()};""")
    replace("if(k==='script'||k==='style')return tab", """if(k==='voiceImport'){stop();picker.click();return}
 if(k==='voiceRemove'){recording=null;focusRow(0);return}
 if(k==='script'||k==='style')return tab""")
    replace("if(k==='reset'){n=d.narration=defaultHost(d)", "if(k==='reset'){recording=null;n=d.narration=defaultHost(d)")
    replace("if(n.rows.some(r=>!r.text.trim())||", "if(decoding)return;\n  if(n.rows.some(r=>!r.text.trim())||")
    replace("hTotal(n)>90){find", "hTotal(n)>90.000001){find")
    replace("retime(d,Math.max(3,Math.ceil(hTotal(n))))", "retime(d,Math.min(90,Math.max(3,Math.ceil(hTotal(n)-1e-8))))")
    replace("可以选稿、预览有声样片和修改字幕。", "可以逐句改稿、修改字幕。在改稿与字幕里导入整段录音，试听核对后可导出有声视频。")
    return text


def prepare_first_recording(text):
    """Keep a new shop in the speaker flow while it adds its first real item."""
    if 'function prepareSpeakerItem(' in text:
        return text

    def replace(old, new):
        nonlocal text
        if text.count(old) != 1:
            raise ValueError(f"Expected one speaker entry anchor: {old}")
        text = text.replace(old, new)

    replace("if(p!=='edit')homeVideoChat=null;", """if(p!=='edit'){
    homeVideoChat=null;
    if(nextMaking==='speaker')nextMaking='shoot';
  }""")
    replace("H('制作自己的商品或服务视频')",
            "H(nextMaking==='speaker'?'先上传数字人口播要介绍的商品或服务':'制作自己的商品或服务视频')")
    replace("making(d)==='speaker'?speakerPlan(d)", "(making(d)==='speaker'||nextMaking==='speaker')?speakerPlan(d)")
    replace("function openSpeaker(){\n const source=getItem();if(!source){toEditor();toast('先选一件商品或一张实拍，再来写口播稿。');return}",
            """function prepareSpeakerItem(source){
  nextMaking='speaker';
  if(!source || page!=='edit' || step!==0)toEditor();
  else render();
  if(!source)return;
  const field=source.name.trim()?$('#answer'):$('#name');
  field?.focus();
  toast(source.name.trim()?'写下顾客关心的细节，再点「编辑口播稿」。':'填写名称和顾客关心的细节，再点「编辑口播稿」。');
}
function openSpeaker(){
 const source=getItem();
 if(!source||(!source.narration&&(!source.name.trim()||!source.text.trim())))return prepareSpeakerItem(source);""")
    replace("stop();refresh();d.making='speaker';", "stop();refresh();nextMaking='shoot';d.making='speaker';")
    replace("""<div class="grow">'+esc(d.narration?.rows?.map(r=>r.text).join('')||d.text)""",
            """<div class="grow" id="speakerSummary">'+esc(d.narration?.rows?.map(r=>r.text).join('')||d.text||'填写名称和顾客关心的细节后，点下方按钮逐句改稿。')""")
    replace("if(!$('#sentence'))return;$('#sentence').textContent=easyProblem(d)||d.text;",
            """if(!$('#sentence'))return;$('#sentence').textContent=easyProblem(d)||d.text;
 if($('#speakerSummary')&&!d.narration)$('#speakerSummary').textContent=d.text||'填写名称和顾客关心的细节后，点下方按钮逐句改稿。';""")
    return text


if __name__ == "__main__":
    result = {file:prepare_first_recording(integrate(file.read_text(encoding="utf-8"))) for file in OUTPUT.glob("*端_商家营销助手.html")}
    for file, text in result.items():
        file.write_bytes(text.encode("utf-8"))
