"""Refresh both standalone clients, including the merchant library and template editor."""
from pathlib import Path
from runpy import run_path

R = Path(__file__).resolve().parent
OUT = R.parent/'outputs'/'商家营销助手_简版方案与原型'

def load(name):
    return (R/name).read_text(encoding='utf-8').rstrip()

def integrate(text):
    for module in ['integrate-answer-ux.py', 'integrate-creation-output.py']:
        text = run_path(str(R/module))['integrate'](text)

    def once(old, new):
        nonlocal text
        n = text.count(old)
        if n != 1:
            raise ValueError(f'{n} matches for {old[:65]}')
        text = text.replace(old, new)

    def section(start, end, value, after=''):
        nonlocal text
        a = text.index(start, text.index(after))
        b = text.index(end, a+len(start))
        text = text[:a]+value+text[b:]

    section('/* BEGIN LOCAL WORKSPACE */','/* END LOCAL WORKSPACE */',
            '/* BEGIN LOCAL WORKSPACE */\n'+load('local-workspace.js')+'\n')
    css = '<style id="merchant-follow-style">'
    block = css+'\n'+load('template-follow.css')+'\n'+load('flow-layout.css')+'\n</style>\n'
    if css in text:
        section(css,'</style>',block.split('</style>')[0])
    else:
        once('</head>',block+'</head>')

    text = text.replace("'照片成片':'跟着拍','看成片'", "'照片成片':'分镜拍摄','看成片'")
    text = text.replace('跟着拍、用照片，或请主播来口播，', '选模板跟拍、用照片，或请主播来口播，')
    text = text.replace("'跟着拍这三段'", "'按提示拍好三段'")
    begin = '/* BEGIN TEMPLATE FOLLOW */'
    end = '/* END TEMPLATE FOLLOW */'
    code = begin+'\n'+load('capture-device.js')+'\n\n'+load('template-follow.js')+'\n'
    if begin in text:
        section(begin,end,code)
        return text

    # Keep direct creation and template selection separate.
    for old, new in [('跟着拍</button>','模板跟拍</button>'),('图片做视频','照片成片'),('数字人口播','数字主播'),
                     ('数字店员','数字店员'),('数字店员','数字店员'),('数字人讲解','数字店员'),
                     ("patternMethods=['跟着拍'", "patternMethods=['模板跟拍'"),
                     ("'行业模板库'", "'行业热门模板'"),('<h2>选行业模板</h2>', '<h2>行业热门模板</h2>'),
                     ('内容对了，跟着拍','下一步，准备素材'), ('02　跟着拍','02　准备素材'),
                     ('让数字人怎么说？','让店员怎么说？'), ('需要展示过程，再跟着拍。','需要展示过程，可选“模板跟拍”。'),
                     ('else if (/数字店员|卡通', 'else if (/数字店员|卡通店员|卡通'),
                     ('|(?:照片|图片)做视频/', '|照片成片|(?:照片|图片)做视频/'),
                     ('else if (/跟着拍|直接实拍','else if (/模板跟拍|跟着拍|直接实拍')]:
        text = text.replace(old,new)
    once("a('[data-start=guide]').onclick=()=>{selectMaking('shoot');toEditor(1)}",
         "a('[data-start=guide]').onclick=()=>showPatterns()")
    section("['选行业模板','在首页", "'],['数字主播与数字店员'", """['模板跟拍｜四步成片','① 在首页点“模板跟拍”或“选行业模板”，看样片后点“拍同款”。② 按每个镜头的取景和时长提示拍摄，也可点“用本店素材”或“上传实拍”。拍错了，选中该镜头单独替换，原片保留在当前浏览器的门店素材库。③ 填写名称、价格和顾客关心的细节，选择视频尺寸。④ 点“生成同款视频”，系统自动剪辑。核对画面和字幕后下载。比如“招牌菜出餐”依次展示整份出餐 3 秒、翻炒 4 秒、装盒 3 秒。""")
    once("const t=patternDrafts.get(d);\n return '<div class=\"pt-entry\">", """const t=patternDrafts.get(d)||storePatterns[d.templateRef?.[0]]?.[d.templateRef?.[1]];
 return '<div class="pt-entry">""")
    section('function setupPattern(', 'function showPatterns(startWith=-1){','')
    once('let s=sector,j=-1,selected=sel;', 'let s=sector,j=-1,leaveGuide=null;')
    once('function close(){releaseReel();box.close();box.remove()}', 'function close(){leaveGuide?.();leaveGuide=null;releaseReel();box.close();box.remove()}')
    section("const other=s!==sector&&s!==4, choose=items.length?", "box.addEventListener('click',e=>{",
            "leaveGuide=templateFollow.begin({box,cap,close,s,j,stages,pic,bt,watch});\n }\n ", "function showPatterns(")
    once("if(q==='back'){gallery();return}", "if(q==='back'){leaveGuide?.();leaveGuide=null;gallery();return}")
    section("const t=storePatterns[s][j];", "});\n box.addEventListener('close'", "", "if(q==='next'){watch((j+1)")
    once("""if(e.target.closest('[data-act="pickTemplate"]'))showPatterns()""", """if(e.target.closest('[data-act="pickTemplate"]')){if(modal.open)modal.close();showPatterns()}""")

    # Store original files once, separate from the cuts and copies of the final video.
    section('function toMaterial(){','function homeReview()', 'function toMaterial(){merchantLibrary()}\n')
    section("case 'material':{let n=items.findIndex",'\n',"""case 'material':startFromSource(i);break;
 case 'viewOriginal':viewOriginal(i);break;
 case 'backToLibrary':merchantLibrary();break;""")
    once("case 'originAlbum':modal.close();$('#upload').click();break;", """case 'originAlbum':{
   const input=document.createElement('input');
   input.type='file';input.accept='image/*,video/*';input.multiple=true;
   input.onchange=()=>{if(input.files?.length)addLibraryFiles(Array.from(input.files))};
   input.click();break
 }""")
    once("case 'shootNow':$('#take').click();break;", """case 'shootNow':captureDevice.open({kind:'video',title:lessons[sector][f.kind][0],tip:lessons[sector][f.kind][1],onFile:file=>bringFiles([file]),onBack:()=>{}});break;""")

    # Output can be set on either preparation step and is remembered per item.
    once('patternDrafts.delete(getItem());delete getItem().reelStyle','patternDrafts.delete(getItem());delete getItem().templateRef;delete getItem().reelStyle')
    section('function methods(d){','function planIntro(d)', """function methods(d){
 const active=(nextMaking==='speaker'||making(d)==='speaker'||patternDrafts.get(d)?.[5]===2)?'speaker':making(d);
 const entries=[['模板跟拍','photo','shoot'],['照片成片','folder','photo'],['数字主播','play','speaker'],['数字店员','spark','avatar']];
 return patternEntry(d)+'<div><div class="methodset">'+entries.map(([l,b,k])=>B(k==='shoot'?'pickTemplate':k==='speaker'?'chooseSpeaker':'method:'+k,l,b,k===active?'on':'','aria-pressed="'+(k===active)+'"'+(k===active?' data-video-plan-field="method"':''))).join('')+'</div><small class="method-help">'+(active==='speaker'?'用数字主播逐句讲解，可导入配音。':methodHint(d))+'</small></div>'
}
""")
    once("if(a==='method'){selectMaking(v);render()}", """if(a==='method'){selectMaking(v);render()}
 if(a==='chooseSpeaker'){nextMaking='speaker';render()}""")
    section("""'<div class="readout"><b>建议这样做""", 'function promptText(d){', """'<p class="setup-hint">'+(custom?'下一步可修改店员讲解词、试听并调整时长。':'选 1 至 3 张照片，系统自动安排画面和字幕。')+'</p>'+
 creationOutput.markup(d)+'<div class="cta">'+B('phase:1',custom?'下一步，核对讲解词':'下一步，选择照片','next','primary wide')+'</div></section>'
}
""", "function planIntro(d)")
    once('只换那一段。</span></div><div class="cta">', """只换那一段。</span></div>'+creationOutput.markup(d)+'<div class="cta">""")
    once("""function speakerPlan(d){return '<section class="card flow">""", """function speakerPlan(d){return '<section class="card intro flow">""")
    once("""+B('hostEdit','编辑口播稿','edit','primary wide')+note('自写口播稿可导入整段录音，核对字幕和声音后下载。')+'</section>'""",
         """+creationOutput.markup(d)+'<div class="cta">'+B('hostEdit','编辑口播稿','edit','primary wide')+'</div></section>'""")
    once("""'<div class="action">'+B('phase:2',avatar?'生成数字人视频':'用这些图片生成视频'""",
         """creationOutput.markup(d)+'<div class="action">'+B('phase:2',avatar?'预览店员讲解':'生成视频并预览'""")
    once("""'<div class="bar">'+B('phase:0','上一步','back','link tiny')+B('project','转到另一端继续'""",
         """creationOutput.markup(d)+'<div class="bar">'+B('phase:0','上一步','back','link tiny')+B('project','转到另一端继续'""")
    once("main.innerHTML=page=='edit'?studio():page=='queue'?screenPage():page=='mt'?mtPage():library();",
         """main.innerHTML=page=='edit'?studio():page=='queue'?screenPage():page=='mt'?mtPage():library();
 if(page==='edit')creationOutput.bind(main,getItem());""")
    once("case 'pick':sel=i;shot=0;render();break;", "case 'pick':sel=i;shot=0;creationOutput.restore(getItem());render();break;")
    once("mode='tv';edRes='720x1280';dismiss();addRecord(d,mode,edRes);",
         "if(d.outputChosen)creationOutput.restore(d);else{mode='tv';edRes='720x1280'}dismiss();addRecord(d,mode,getRes());")
    once('function showPatterns(startWith=-1){',code+end+'\nfunction showPatterns(startWith=-1){')
    return text.replace("'照片成片':'跟着拍','看成片'", "'照片成片':'分镜拍摄','看成片'")

if __name__ == '__main__':
    paths = [OUT/f'{device}端_商家营销助手.html' for device in ('PC','手机')]
    results = [(path,integrate(path.read_text(encoding='utf-8'))) for path in paths]
    for path, result in results:
        path.write_bytes(result.encode('utf-8'))
        print(path.name, len(result))
