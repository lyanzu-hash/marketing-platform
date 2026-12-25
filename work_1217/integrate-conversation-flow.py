"""Embed the same conversation-first view in standalone and trial builds."""
import json
from pathlib import Path

R = Path(__file__).resolve().parent


def integrate(text):
    def load(path):
        return (R / path).read_text(encoding='utf-8').strip()

    def replace(old, new):
        nonlocal text
        if text.count(old)!=1:
            raise ValueError((old[:100],text.count(old)))
        text=text.replace(old,new)

    def section(start,end,new,after=''):
        nonlocal text
        a=text.index(start,text.index(after))
        b=text.index(end,a+len(start))
        text=text[:a]+new+'\n'+text[b:]

    js='/* BEGIN DIALOGUE */'
    tag='<style id="dialogue-css">'
    css=tag+'\n'+load('conversation-flow.css')+'\n'
    home=load('conversation-home.js').replace("'/*HOME_CHAT_CSS*/'",json.dumps(load('conversation-home.css'),ensure_ascii=False))
    source=js+'\n'+load('product-retouch.js')+'\n'+load('photo-batch.js')+'\n'+home+'\n'+load('conversation-flow.js')+'\n'
    # Keep the editor, the saved prompt and a reopened conversation on one price.
    if "priceUnit:d.unit" not in text:
        replace("subject:d.name.trim(), focus:focus||'', concern:",
                "subject:d.name.trim(), price:d.price||'', priceUnit:d.unit, focus:focus||'', concern:")
        replace(" const fields=new Set(['visual','closing','focus','concern','requirements'].filter(changed));",
                """ const fields=new Set(['visual','closing','focus','concern','requirements'].filter(changed));
 if(changed('price')||changed('priceUnit')){
   d.price=brief.price||'';
   if(units.includes(brief.priceUnit))d.unit=brief.priceUnit;
   updates.push(d.price?'店内价 '+d.price+' 元 / '+d.unit:'已移除店内价');
 }""")
        replace("unit:source?.unit||profile.unit, name, price:'', text,",
                "unit:brief.priceUnit||source?.unit||profile.unit, name, price:brief.price||'', text,")
    if js in text:
        section(js,'/* END DIALOGUE */',source.rstrip())
        section(tag,'</style>',css.rstrip())
        return text

    replace('</head>',css+'</style>\n</head>')
    replace('function createVideoConsultation(',source+'/* END DIALOGUE */\nfunction createVideoConsultation(')
    replace("header();homeScreen();renderVideoChatDock();if(page==='home')",
            """header();homeScreen();
 if(conversationFlow.active()){
   if(reset)resetPlayer(false);
   conversationFlow.draw();return;
 }
 videoChatDock.classList.remove('dialogue-dock');
 renderVideoChatDock();if(page==='home')""")
    replace("creationPlan.reset();homeVideoChat=null;", "creationPlan.reset();conversationFlow.pause();")
    replace("  homeVideoChat = null;\n  pendingListing = null;", "  conversationFlow.pause();\n  pendingListing = null;")
    replace("pc.querySelector('.pc-edit').onclick=()=>toEditor();",
            "pc.querySelector('.pc-edit').onclick=()=>conversationFlow.resume();")
    replace("a('[data-start=video]').onclick=()=>{selectMaking('photo');toEditor()};",
            "a('[data-start=video]').onclick=()=>startVideoChat('','photo');")
    replace("a('[data-start=avatar]').onclick=()=>{selectMaking('avatar');toEditor()};",
            "a('[data-start=avatar]').onclick=()=>startVideoChat('','avatar');")
    replace(" showWorkspace(active);\n}", " conversationHome.install(portalHome,active);\n showWorkspace(active);\n}")
    replace("用照片、视频或模板做一条短片，","说一句想法，先看看制作方案，")
    replace("做好后可下载或放到店里播。","再选素材做成短片。")
    replace("case 'go':modal.close();go(p);break;",
            "case 'go':modal.close();if(p==='edit')conversationFlow.resume();else go(p);break;")
    replace("['确认制作方案','点商品旁的", """['对话创作','在首页说一句想宣传什么，或先添加照片和视频。助手会给出三段画面建议，可以接着说“改成 15 秒，开头先拍特写”，也能点“分步调整”。选好素材再开始制作。方案由本地规则整理，请核对内容。'],['修改已有商品','点商品旁的""")
    section("function startVideoChat(","async function copyVideoChatPrompt(",
            """function startVideoChat(text='',method='',ids=[]){conversationFlow.start(text,method,ids)}""")
    replace("session.brief=result.brief;\n session.input='';","""if(conversationFlow.active())return conversationFlow.accept(session,text,before,result);
 session.brief=result.brief;
 session.input='';""")
    replace(" const feedback=[updates.length?", """ if(changed('channel')||changed('visual')){
   conversationFlow.applySizes(d,brief);
 }
 const feedback=[updates.length?""")
    replace(" if(brief.concern){\n  const result=mergeChatTopics(item,brief.concern,focus);",
            """ if(!session.proposal&&brief.concern){
  const result=mergeChatTopics(item,brief.concern,focus);""")
    replace(" if(focus && focus.length<=36 && !paired)item.cuts[1].caption=focus;",
            " if(!session.proposal&&focus && focus.length<=36 && !paired)item.cuts[1].caption=focus;")
    replace(" if (closing && closing.length <= 36) item.cuts[2].caption = closing;",
            " if (!session.proposal && closing && closing.length <= 36) item.cuts[2].caption = closing;")
    replace(" sel = items.push(item) - 1;\n nextMaking=brief.method",
            """ if(session.proposal)conversationFlow.commit(item,session);
 else conversationFlow.applySizes(item,brief);
 delete session.proposal;
 sel = items.push(item) - 1;
 nextMaking=brief.method""")
    replace("if(homeVideoChat===session)homeVideoChat=null;",
            "if(homeVideoChat===session){startVideoChat();return}")
    replace(" if (files.length > 3) return toast('一次最多添加 3 份素材');",
            """ if (files.length > 3) return toast('一次最多添加 3 份素材');
 if(conversationFlow.active()){
   await conversationFlow.receive(pending,files);
   return;
 }""")
    replace("document.addEventListener('change', event => {\n if (event.target.id !== 'videoChatUpload')",
            "document.addEventListener('change', async event => {\n if (event.target.id !== 'videoChatUpload')")
    replace(" if (button === 'chatUpload') openVideoChatUpload(session, true);",
            """ if(conversationFlow.active()&&session.pickingOnly&&button.startsWith('chat')){
    if(button==='chatUpload')openVideoChatUpload(session);
    if(button==='chatUseAttached')modal.close();
    if(button.startsWith('chatUseMedia:'))conversationFlow.useMaterial(session,+button.split(':')[1]);
    return;
 }
 if (button === 'chatUpload') openVideoChatUpload(session, true);""")
    replace("if (action === 'continue' && session.brief) pickVideoChatMaterial(session);",
            "if (action === 'continue' && session.brief){session.pickingOnly=false;pickVideoChatMaterial(session)}")
    return text
