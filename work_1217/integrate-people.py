"""Merge the entry points while retaining existing saved avatar/speaker method IDs."""
from pathlib import Path
root=Path(__file__).resolve().parent

def integrate(text):
    def inject(start,end,source,anchor):
        nonlocal text
        block=start+'\n'+(root/source).read_text(encoding='utf8').strip()+'\n'+end
        if start in text:
            i=text.index(start)
            text=text[:i]+block+text[text.index(end,i)+len(end):]
        else:
            i=text.index(anchor)
            text=text[:i]+block+'\n'+text[i:]

    inject('/* BEGIN DIGITAL PEOPLE */','/* END DIGITAL PEOPLE */','digital-people.js','/* BEGIN DIALOGUE */')
    inject('<style id="dh-style">','</style>','digital-people.css','</head>')
    i=text.index('function methods(d){')
    j=text.index('function planIntro(d){',i)
    methods=(root/'creation-methods.js').read_text(encoding='utf8')
    text=text[:i]+methods[methods.index('function methods(d){'):].rstrip()+'\n'+text[j:]
    # User photos are stills. Never draw the built-in host's animated mouth or eyes over them.
    if 'if(!digitalPeople.draw(c,left' not in text:
        a=text.index(' c.save();c.translate(left,top);c.scale(scale,scale);c.drawImage(hPhoto')
        b=text.index(' if(!wide&&(n.insert',a)
        text=text[:a]+' if(!digitalPeople.draw(c,left,0,wide?heroW:w,h)){\n'+text[a:b]+' }\n'+text[b:]
    text=text.replace("c.fillText('AI 生成示例',w-unit*.067", "c.fillText(digitalPeople.current()?'静态照片':'AI 生成示例',w-unit*.067")
    text=text.replace("""src="'+hostAssets[0]+'" alt="主播" ""","""src="'+(digitalPeople.current()?.src||hostAssets[0])+'" alt="主播" """)
    text=text.replace("""src="'+clerkImage+'"><p""","""src="'+(digitalPeople.current()?.src||clerkImage)+'"><p""")
    text=text.replace("  if (!clerkPortrait.naturalWidth) return;", "  if (digitalPeople.draw(context,x,y,width,height,true)||!clerkPortrait.naturalWidth) return;")
    text=text.replace("['数字店员与主播','选择讲解方式',[","['我的数字人','选择讲解方式',[")
    text=text.replace("['数字店员','选择「数字店员」","['商品旁讲解','在「数字人」中选「商品旁讲解」")
    text=text.replace("['数字主播','选择「数字主播」制作正面口播。","['正面口播','在「数字人」中选「正面口播」。")
    text=text.replace('<h2>数字主播</h2>','<h2>数字人 · 正面口播</h2>').replace('数字主播提示词','正面口播提示词')
    text=text.replace('<h2>数字店员</h2>','<h2>数字人 · 门店问答</h2>').replace('试播数字店员','试播门店问答')
    return text
