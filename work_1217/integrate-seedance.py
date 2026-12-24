"""Refresh photo generation in the two shipped HTML baselines, preserving unrelated styles."""
from pathlib import Path
from tempfile import NamedTemporaryFile

ROOT=Path(__file__).resolve().parent
OUT=ROOT.parent/'outputs'/'商家营销助手_简版方案与原型'

def integrate(text):
    # Authenticated generated assets are served by the same origin as the editor.
    text=text.replace("img-src blob: data:;", "img-src 'self' blob: data:;")
    text=text.replace("media-src blob: data:;", "media-src 'self' blob: data:;")
    def change(old,new):
        nonlocal text
        if new in text:return
        if text.count(old)!=1:raise ValueError(f'Unexpected Seedance integration point: {old}')
        text=text.replace(old,new,1)
    def block(start,end,file,anchor):
        nonlocal text
        content=start+'\n'+(ROOT/file).read_text(encoding='utf8').strip()+'\n'+end
        if start in text:
            first=text.index(start)
            text=text[:first]+content+text[text.index(end,first)+len(end):]
        else:
            change(anchor,content+'\n'+anchor)
    block('/* BEGIN SEEDANCE */','/* END SEEDANCE */','seedance-production.js','/* BEGIN AI VIDEO FLOW */')
    block('<style id="seedance-style">','</style>','seedance-production.css','</head>')
    block('<style id="generation-history-style">','</style>','generation-history.css','</head>')
    block('/* BEGIN GENERATION HISTORY */','/* END GENERATION HISTORY */','generation-history.js','/* BEGIN SEEDANCE */')
    change("const reviewing=page==='works'||page==='queue'", "const reviewing=page==='works'||page==='generations'||page==='queue'")
    change('<button data-review="works">我的作品</button>', '<button data-review="works">我的作品</button><button data-review="generations">AI 生成记录</button>')
    change('repeat(4,minmax(0,1fr));gap:4px;padding:4px;border:1px solid #e0ebf9','1fr 1.35fr 1fr 1fr 1fr;overflow-x:auto;gap:4px;padding:4px;border:1px solid #e0ebf9')
    change("if(page==='i2v'){resetPlayer(false);aiVideoFlow.mount();return}", "if(page==='generations'){resetPlayer(false);generationHistory.mount();return}\n if(page==='i2v'){resetPlayer(false);aiVideoFlow.mount();return}")
    change("function go(p){", "function go(p){\n if(page==='generations')generationHistory.leave();")
    change(' const [m] = sources;',""" const special=['avatar','speaker'].includes(brief.method)||['avatar','speaker'].includes(session.proposal?.making);
 if(!special&&seedanceProduction.photos(sources))return seedanceProduction.begin(session,sources);
 const [m] = sources;""")
    change("isSample(d)?'含 AI 示例':'本地素材'","seedanceProduction.label(d)")
    change("(d.videoPrompt?videoChatBriefMarkup(d):'')+p0Workflow.panel(d,mode)+",
           "seedanceProduction.convertButton(d)+(d.videoPrompt?videoChatBriefMarkup(d):'')+p0Workflow.panel(d,mode)+")
    # At most 90 seconds split into 15-second clips across at most 3 inputs.
    change('integer(d.cover,0,2) &&','integer(d.cover,0,d.cinemaGoal?7:2) &&')
    change('integer(doc.sources.length,1,4)','integer(doc.sources.length,1,d.cinemaGoal?9:4)')
    change('d.cinemaGoal?integer(d.cuts.length,1,3)','d.cinemaGoal?integer(d.cuts.length,1,8)')
    change("need(new Set(d.cuts.map(c=>c.kind)).size===d.cuts.length, '镜头顺序');",
           "need((d.cinemaGoal&&d.cuts.some(c=>c.aiOrigin))||new Set(d.cuts.map(c=>c.kind)).size===d.cuts.length, '镜头顺序');")
    return text

if __name__=='__main__':
    results=[]
    for device in ('PC','手机'):
        path=OUT/f'{device}端_商家营销助手.html'
        page=path.read_text(encoding='utf8')
        for name,file in [('P0 WORKFLOW','p0-workflow.js'),('AI VIDEO FLOW','ai-video-flow.js')]:
            start,end=f'/* BEGIN {name} */',f'/* END {name} */'
            page=page[:page.index(start)+len(start)]+'\n'+(ROOT/file).read_text(encoding='utf8')+'\n'+page[page.index(end):]
        result=integrate(page)
        if integrate(result)!=result:raise ValueError('Non-repeatable build')
        results.append((path,result))
    for path,result in results:
        with NamedTemporaryFile(dir=OUT,delete=False) as f:
            f.write(result.encode('utf8'))
        Path(f.name).replace(path)
        print(path.name)
