"""Update only the editor's method picker. Invoked after smart-entry migration."""
from pathlib import Path

ROOT = Path(__file__).resolve().parent


def integrate(text: str) -> str:
    def once(before, after):
        nonlocal text
        if text.count(before) != 1:
            raise ValueError('Unexpected method picker anchor: ' + before[:75])
        text = text.replace(before, after)

    def section(start, stop, value):
        nonlocal text
        a = text.index(start)
        b = text.index(stop, a + len(start))
        text = text[:a] + value + text[b:]

    js = (ROOT / 'creation-methods.js').read_text(encoding='utf-8').rstrip()
    style = '<style id="creation-methods-css">\n'
    css = style + (ROOT / 'creation-methods.css').read_text(encoding='utf-8').rstrip() + '\n'
    section('function selectMaking(name){', 'function planIntro(d){', js + '\n')
    if 'sizeSpeakerPreview(box,d);' not in text:
        once(" const cv=find('canvas'),ctx=cv.getContext('2d'),time=t=>",
             " sizeSpeakerPreview(box,d);\n const cv=find('canvas'),ctx=cv.getContext('2d'),time=t=>")
        once("nextMaking='shoot';d.making='speaker';d.narration=snap(n);",
             """nextMaking='shoot';
  if(!source.narration)d.otherTiming=methodTiming(d);
  delete d.speakerPending;
  d.making='speaker';d.narration=snap(n);""")
        once("case 'pick':sel=i;shot=0;creationOutput.restore(getItem());render();break;",
             "case 'pick':pickEditorItem(i);break;")
        once("if(ok){homeVideoChat=null;page='edit';step=0;sel=first;",
             """if(ok){homeVideoChat=null;page='edit';step=0;sel=first;
  if(nextMaking==='speaker')items.slice(first).forEach(d=>d.speakerPending=true);
  """)
        once("else edRes=v.res;go('edit');break}",
             "else edRes=v.res;creationOutput.reopen(getItem());go('edit');break}")
    if style in text:
        section(style, '</style>', css)
        return text

    once('</head>', css + '</style>\n</head>')
    once("((making(d)==='speaker'||nextMaking==='speaker')?speakerPlan(d):",
         "(editorMethod(d)==='speaker'?speakerPlan(d):")
    once("if(a==='method'){selectMaking(v);render()}\n if(a==='chooseSpeaker'){nextMaking='speaker';render()}",
         """if(a==='method'||a==='chooseSpeaker'){
  if(!selectMaking(a==='method'?v:'speaker'))return;
  render();
  document.querySelector('.methodset [aria-pressed=true]')?.focus({preventScroll:true});
 }""")
    once("a('[data-start=speak]').onclick=()=>openSpeaker();",
         """a('[data-start=speak]').onclick=()=>{
   const d=getItem();
   if(d?.savedHost?.name===d?.name&&d?.savedHost)selectMaking('speaker');
   openSpeaker();
 };""")
    section('function patternEntry(d){','function patternPics(s){',"""function patternEntry(d){
 const t=methodTemplate(d);
 if(!t)return '';
 return '<div class="pt-entry"><div><small>已选模板</small><b>'+esc(t[0])+'</b></div>'+B('pickTemplate','换个模板','folder','link tiny')+'</div>';
}
""")
    return text
