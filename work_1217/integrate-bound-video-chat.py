"""Keep one visible conversation when a draft moves into production."""
from pathlib import Path

ROOT = Path(__file__).resolve().parent


def integrate(text):
    def replace(old, new):
        nonlocal text
        if text.count(old) != 1:
            raise ValueError(f"Video conversation anchor changed: {old[:100]}")
        text = text.replace(old, new, 1)

    def embed(start, end, source, anchor):
        nonlocal text
        contents = start + '\n' + (ROOT / source).read_text(encoding='utf-8').rstrip() + '\n' + end
        if start in text:
            first = text.index(start)
            after = text.index(end, first) + len(end)
            text = text[:first] + contents + text[after:]
        else:
            replace(anchor, contents + '\n' + anchor)

    start = '/* BEGIN BOUND VIDEO CHAT */'
    text = text.replace("\n toast('已带入需求总结，可以继续剪辑');", "", 1)
    text = text.replace(":session.engine.reply(text);", ":session.engine.reply(text,session.awaiting);", 1)
    if "const thread=main.querySelector('.bound-video-conversation')" not in text:
        replace("if(plan)plan.after(panel);else main.append(panel);",
                "const thread=main.querySelector('.bound-video-conversation');\n"
                "  if(thread)thread.append(panel);else if(plan)plan.after(panel);else main.append(panel);")
    if "session.feedback=conversationFlow.guidance(session)" not in text:
        replace(" session.messages.push({role:'user',text},{role:'assistant',text:session.feedback});",
                " if(result.intent==='ready')session.feedback=conversationFlow.guidance(session);\n"
                " if(result.intent==='alternate'&&session.brief)session.feedback=conversationFlow.alternate(session);\n"
                " session.messages.push({role:'user',text},{role:'assistant',text:session.feedback});")
    if start not in text:
        replace(" header();homeScreen();\n if(conversationFlow.active())",
                " header();homeScreen();\n main.classList.remove('bound-chat-open');\n if(conversationFlow.active())")
        replace(" if(reset) resetPlayer(false);refreshPlayer(true);readLength();",
                " if(reset) resetPlayer(false);refreshPlayer(true);readLength();\n boundVideoChat.restore();")
        replace('<p id="video-chat-feedback"',
                '${conversationFlow.active()?"":\'<button type="button" data-bound-chat="toggle" aria-expanded="false">继续对话</button>\'}\n'
                '     <p id="video-chat-feedback"')
        replace('const changed=result.brief&&Object.keys(before).some(key=>before[key]!==result.brief[key]);',
                'const changed=!result.unchanged&&result.brief&&Object.keys(before).some(key=>before[key]!==result.brief[key]);')
        replace(""" renderVideoChatDock(true);
 if(wasInput)$('#video-chat-input')?.focus({preventScroll:true});
 view.scrollTop=scrollTop;
}""", """ renderVideoChatDock(true);
 view.scrollTop=scrollTop;
 boundVideoChat.show(session);
 if(wasInput&&document.activeElement?.id!=='video-chat-input')$('#video-chat-input')?.focus({preventScroll:true});
}""")
        replace("return [field,label,line?.slice(key.length+1)];",
                "const value=line?.slice(key.length+1);\n   return [field,label,field==='requirements'?cleanVideoRequirements(value):value];")
    embed(start, '/* END BOUND VIDEO CHAT */', 'bound-video-chat.js', 'function renderVideoConsultation(')
    embed('<style id="bound-video-chat-css">', '</style>', 'bound-video-chat.css', '</head>')
    text = text.replace(
        " session.messages.push({role:'user',text},{role:'assistant',text:session.feedback});\n panel?.remove();",
        """ session.feedbackAction=['voice','video'].includes(result.intent)?result.intent:'';
 if(result.intent==='voice')session.feedback=session.bound
   ? '可以给当前视频加口播。核对稿件，试听后再保存到这条视频。'
   : '先打开要修改的视频，再编辑它的口播与配音。';
 if(result.intent==='video')session.feedback=session.bound
   ? '当前视频还在，可以继续看预览或下载。'
   : '请从作品里打开要查看的视频。';
 session.messages.push({role:'user',text},{role:'assistant',text:session.feedback});
 panel?.remove();""", 1) if 'session.feedbackAction=' not in text else text
    # Sending feedback from the player keeps the player visible. Only the
    # dedicated history button opens the transcript panel.
    text = text.replace(' boundVideoChat.show(session);\n if(wasInput',
                        ' boundVideoChat.update(session);\n if(wasInput', 1)
    text = text.replace('data-bound-chat="toggle" aria-expanded="false">继续对话',
                        'data-bound-chat="toggle" aria-expanded="false">对话记录', 1)
    return text
