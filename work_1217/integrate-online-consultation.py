from pathlib import Path

ROOT = Path(__file__).resolve().parent


def integrate(text):
    start = '/* BEGIN ONLINE CONSULTATION */'
    end = '/* END ONLINE CONSULTATION */'
    source = start + '\n' + (ROOT / 'online-consultation.js').read_text(encoding='utf-8').rstrip() + '\n' + end
    if start in text:
        first = text.index(start)
        after = text.index(end, first) + len(end)
        return text[:first] + source + text[after:]
    edits = {
        'function renderVideoConsultation(': source + '\nfunction renderVideoConsultation(',
        '<div class="video-chat-compose">': '${onlineConsultation.toolbar()}\n   <div class="video-chat-compose">',
        'function submitVideoChat(session,message,choice)': 'function submitVideoChat(session,message,choice,interpretation)',
        ':session.engine.reply(text,session.awaiting);': ':session.engine.reply(text,session.awaiting,interpretation);',
        "submitVideoChat(currentVideoConsultation(), $('#video-chat-input').value);":
            "onlineConsultation.submit(currentVideoConsultation(), $('#video-chat-input').value);",
        "videoChatDock.innerHTML=renderVideoConsultation(session);":
            "videoChatDock.innerHTML=renderVideoConsultation(session);\n   onlineConsultation.discover();",
        '</head>': """<style>
.online-consultation{display:flex;gap:8px;align-items:center;padding:0 0 7px;color:#456888}
.online-consultation[hidden]{display:none}
.online-consultation button{flex:none;border:1px solid #d5e6fc;border-radius:8px;color:#1a5bab;background:#f1f7ff;padding:5px 8px;font-size:12px}
.online-consultation button[aria-pressed="true"]{background:#dcecff}
.online-consultation small{font-size:11px}
</style>
</head>""",
    }
    for anchor, replacement in edits.items():
        if text.count(anchor) != 1:
            raise ValueError(f'Online consultation anchor changed: {anchor}')
        text = text.replace(anchor, replacement, 1)
    return text
