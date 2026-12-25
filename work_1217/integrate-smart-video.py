"""Rebuild smart creation on both clients using the same offline code."""
from pathlib import Path
from runpy import run_path
from tempfile import NamedTemporaryFile

R=Path(__file__).resolve().parent
base=run_path(str(R/'integrate-template-follow.py'))
load=base['load']

def merge_entries(text):
    """One primary creation entry. Direct sample links keep the same path back."""
    if "if(q==='hub'){close();videoRemix.open();return}" in text:
        return text
    def change(old,new):
        nonlocal text
        if text.count(old)!=1:
            raise ValueError((old[:84],text.count(old)))
        text=text.replace(old,new)

    change(r'data-start=\"guide\"',r'data-start=\"remix\"')
    change('>模板跟拍</button>', '>智能成片</button>')
    change("a('[data-start=guide]').onclick=()=>showPatterns();","")
    change("['模板跟拍','photo','shoot']", "['智能成片','spark','shoot']")
    change("k==='shoot'?'pickTemplate':k==='speaker'", "k==='shoot'?'smartVideo':k==='speaker'")
    change("需要展示过程，可选“模板跟拍”。","要跟着样片拍，可在“智能成片”中选模板。")
    change("else if (/模板跟拍|跟着拍|直接实拍","else if (/智能成片|模板跟拍|跟着拍|直接实拍")
    change("j<0?'<h2>行业热门模板</h2>':bt('back'", """j<0?bt('hub',I('back')+'智能成片','link pt-hub','aria-label="返回智能成片"')+'<h2 class="pt-heading">行业热门模板</h2>':bt('back'""")
    change("if(q==='close'){close();return}if(q==='back'){leaveGuide?.();",
           "if(q==='close'){close();return}if(q==='hub'){close();videoRemix.open();return}if(q==='back'){leaveGuide?.();")
    change('首页点“智能成片”，上传一条视频或从本店素材库选择。','首页点“智能成片”，在“用已有视频”下上传视频或从本店素材库选择。')
    change("['模板跟拍｜四步成片','① 在首页点“模板跟拍”或“选行业模板”，", "['智能成片｜模板跟拍','① 首页点“智能成片”，在“模板跟拍”下点“选行业模板”，")
    return text

def integrate(text):
    text=base['integrate'](text)
    def once(old,new):
        nonlocal text
        if text.count(old)!=1:
            raise ValueError((old[:90],text.count(old)))
        text=text.replace(old,new)
    def embed(tag, end, files, before):
        nonlocal text
        content=tag+'\n'+'\n\n'.join(load(f) for f in files)+'\n'+end
        if tag in text:
            a=text.index(tag)
            b=text.index(end,a+len(tag))
            text=text[:a]+content+text[b+len(end):]
        else:
            once(before,content+'\n'+before)
    embed('<style id="smart-creation-style">','</style>',['video-remix.css','video-restyle.css'],'</head>')
    embed('/* BEGIN SMART CREATION */','/* END SMART CREATION */',['video-scenes.js','video-restyle.js','video-remix.js'],'function showPatterns(startWith=-1){')
    text=text.replace("making(d)==='shoot'?'回到跟拍':", "making(d)==='shoot'?(d.remixTitle?'调整素材':'回到跟拍'):")
    text=text.replace('选模板跟拍、用照片，或请主播来口播，','用照片、视频或模板做一条短片，')
    text=text.replace('做好就能去发美团、放到店里播。','做好后可下载或放到店里播。')
    if 'videoRemix.entry(portalHome,a);' in text:
        return merge_entries(text)
    text=text.replace('照片成片','图生视频')
    once('|图生视频|(?:照片|图片)做视频/', '|照片成片|图生视频|(?:照片|图片)做视频/')
    once('linkTemplates(a,cards);if(defaultItem','linkTemplates(a,cards);videoRemix.entry(portalHome,a);if(defaultItem')
    once("['模板跟拍｜四步成片',", """['智能成片｜已有视频','首页点“智能成片”，上传一条视频或从本店素材库选择。用“一条视频做多个版本”单选或多选，分别预览、下载。想照着拍就选“我想模仿这条视频”，修改分镜内容和时长后，逐镜添加本店素材。可把镜头安排保存为本店模板。'],['图生视频｜有照片','选一至三张照片，系统用原图编排画面，加上字幕，生成可下载的短片。'],['模板跟拍｜四步成片',""")
    once("return '<div class=\"grid cutting\">'+previewPane(d)+'<section class=\"card flow\">'+bar(H('看看这三段')", """return '<div class="grid cutting">'+previewPane(d)+'<section class="card flow">'+videoRemix.versionTabs(d)+bar(H('看看这三段')""")
    once("'<h3>'+nameOf(v.d)+'</h3>'","'<h3>'+nameOf(v.d)+(v.d.remixTitle?' · '+esc(v.d.remixTitle):'')+'</h3>'")
    once('JSON.stringify([data.reelStyle,data.narration','JSON.stringify([data.remixGroup,data.remixTitle,data.reelStyle,data.narration')
    once('items.findIndex(x=>JSON.stringify(x.cuts)===JSON.stringify(v.d.cuts)', 'items.findIndex(x=>x.remixGroup===v.d.remixGroup&&x.remixTitle===v.d.remixTitle&&JSON.stringify(x.cuts)===JSON.stringify(v.d.cuts)')
    once("""<div class="grow"><b>'+lessons[sector][f.kind][0]+'</b><p class="tiny muted" """.rstrip(),"""<div class="grow"><b>'+esc(d.remixLabels?.[f.kind]||lessons[sector][f.kind][0])+'</b><p class="tiny muted" """.rstrip())
    text=text.replace("d.videoPrompt?['开头','中段','片尾'][i]:lessons[sector][f.kind][0]", "esc(d.remixLabels?.[f.kind]||(d.videoPrompt?['开头','中段','片尾'][i]:lessons[sector][f.kind][0]))")
    once('function getScript(d){',r"""function getScript(d){
 if(d.remixTitle)return d.name+' · '+d.remixTitle+' · '+d.sec+' 秒\n'+d.cuts.map((f,i)=>
  '镜头 '+(i+1)+' · '+d.remixLabels[f.kind]+' · 从 '+Number(f.start.toFixed(1))+' 秒起取 '+f.sec+' 秒\n字幕 '+caption(d,f)).join('\n');""")
    once("'用照片做一条短片'", "'图生视频'")
    return merge_entries(text)

def build(text):
    text=integrate(text)
    for module in ('integrate-creation-methods.py','integrate-concern-storage.py',
                   'integrate-customer-topics.py','integrate-topic-chat.py',
                   'integrate-conversation-engine.py','integrate-conversation-flow.py',
                   'integrate-speaker-clone.py','integrate-voice-clone.py',
                   'integrate-store-management.py','integrate-clerk-character.py',
                   'integrate-bound-video-chat.py','integrate-material-browser.py',
                   'integrate-online-consultation.py','integrate-queue-playback.py'):
        text=run_path(str(R/module))['integrate'](text)
    # Offline photos are assembled, not generated by a video model. Retain
    # the old utterance as a parser synonym for existing conversations.
    text=text.replace("照片成片|图生视频|","__PHOTO_PARSE__|")

    text=text.replace("__PHOTO_PARSE__|","照片成片|图生视频|")
    text=run_path(str(R/"integrate-p0.py"))["integrate"](text)
    text=run_path(str(R/'integrate-v14.py'))['integrate'](text)
    text=run_path(str(R/'integrate-seedance.py'))['integrate'](text)
    return run_path(str(R/'integrate-people.py'))['integrate'](text)

if __name__=='__main__':
    paths=[base['OUT']/f'{kind}端_商家营销助手.html' for kind in ('PC','手机')]
    results=[(p,build(p.read_text(encoding='utf-8'))) for p in paths]
    for path,result in results:
        with NamedTemporaryFile(dir=path.parent, suffix='.tmp', delete=False) as output:
            pending = Path(output.name)
        try:
            pending.write_bytes(result.encode('utf-8'))
            pending.replace(path)
        finally:
            pending.unlink(missing_ok=True)
        print(path.name,len(result))
