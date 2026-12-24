from base64 import b64encode
from pathlib import Path

ROOT = Path(__file__).resolve().parent


def integrate(text):
    def replace(old, new):
        nonlocal text
        if text.count(old) != 1:
            raise ValueError(f"Queue anchor changed: {old[:100]}")
        text = text.replace(old, new, 1)

    def embed(start, end, body, anchor):
        nonlocal text
        source = start + '\n' + body.rstrip() + '\n' + end
        if start in text:
            first = text.index(start)
            after = text.index(end, first) + len(end)
            text = text[:first] + source + text[after:]
        else:
            replace(anchor, source + '\n' + anchor)

    old = '// 预览借用本页素材。录制和投屏为每个分镜分配独立播放器，同一文件可从不同位置开始。'
    last = 'async function saveCover(d){return cutEngine.coverFile(d)}'
    i = text.index(old)
    j = text.index(last, i) + len(last)
    text = text[:i] + (ROOT / 'cuts.js').read_text(encoding='utf-8').rstrip() + text[j:]
    start = '/* BEGIN QUEUE PLAYBACK */'
    if start not in text:
        i = text.index("queues.map((d,i)=>", text.index("function screenPage(){"))
        j = text.index(".join('')||'<div class=\"empty\">还没有视频", i)
        text = text[:i] + 'queues.map(queueEntry)' + text[j:]
        replace('<span>自动循环</span></div>', '<span>自动循环</span><span>点视频可切换</span></div>')
        replace("(list.length?player():'<div class=\"empty\" style=\"margin-top:17px\">暂无可播内容</div>')",
                "(list.length?player()+'<div class=\"queue-audio-tools\">'+queueSoundButton()+'</div>':'<div class=\"empty\" style=\"margin-top:17px\">暂无可播内容</div>')")
        replace("case 'play':togglePlay();if(full())showUI();break;",
                "case 'queuePlay':playQueueItem(i);break;\n case 'queueSound':switchQueueSound();break;\n case 'play':togglePlay();if(full())showUI();break;")
        replace("document.querySelectorAll('[data-num]').forEach(x=>x.classList.toggle('here',+x.dataset.num==d.id))",
                "main.querySelectorAll('.queue [data-num]').forEach(row=>{const selected=Number(row.dataset.num)===d.id;row.classList.toggle('here',selected);const button=row.querySelector('.queue-select');if(selected)button.setAttribute('aria-current','true');else button.removeAttribute('aria-current')})")
        replace("res,name:device};dirty=false;", "res,name:device,audible:queueSoundEnabled};dirty=false;")
        replace("+'　静音循环</div><div>'+playable()", "+'　'+(queueSoundEnabled?'有声循环':'静音循环')+'</div><div>'+playable()")
        replace("syncBank(bank,d,t);ctx.save();paint(ctx,d,t,'tv',bank);ctx.restore()",
                "syncBank(bank,d,t,live.audible&&queueOriginalAudible(d));remoteQueueAudio(doc,d,t);ctx.save();paint(ctx,d,t,'tv',bank);ctx.restore()")
        replace("function updateQueue(){dirty=true;render()}",
                """function updateQueue(){
 dirty=true;
 if(page!=='queue')return render();
 const list=playable(),selected=list.findIndex(d=>d===current);
 idx=selected>=0?selected:Math.max(0,Math.min(idx,list.length-1));
 if(!list.length)resetPlayer();
 render(false);
}""")
        replace("function showFull(kind){if(kind=='live'&&!live)return;fullKind=kind;",
                "function showFull(kind){if(kind=='live'&&!live)return;const selected=idx;fullKind=kind;")
        replace("controls(true);resetPlayer(true);refreshPlayer(true);showUI();", "controls(true);resetPlayer(true);if(kind==='draft'&&page==='queue')idx=selected;refreshPlayer(true);showUI();")
    body = (ROOT / 'queue-playback.js').read_text(encoding='utf-8')
    text = text.replace("live.audible&&!queueNarration(d)", "live.audible&&queueOriginalAudible(d)")
    text = text.replace('门店轮播默认静音，请检查字幕。','门店轮播可开关声音，也请核对字幕。')
    text = text.replace('门店轮播默认静音。','门店轮播可开关声音。')
    for label, file in [('BRAISED PORK','queue-braised-pork.mp3'),('TOMATO EGGS','queue-tomato-eggs.mp3')]:
        sound = b64encode((ROOT / file).read_bytes()).decode('ascii')
        body = body.replace(f'/* QUEUE {label} */', 'data:audio/mpeg;base64,' + sound)
    embed(start, '/* END QUEUE PLAYBACK */', body, 'function screenPage(){')
    embed('<style id="queue-playback-css">', '</style>', """
.queue-select{display:flex;align-items:center;gap:7px;flex:1;min-width:0;text-align:left;padding:3px 0;min-height:48px;color:#173657}
.queue-select:disabled{cursor:default}
.queue-select svg{width:15px;height:15px;flex:none;color:#2269cc}
.queue-item-text{display:grid;flex:1;min-width:0;gap:4px}
.queue-item-text strong,.queue-item-text small{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.queue-item-text small{color:#506d92;font-size:12px}
.queue-select .thumb{width:42px;height:42px;flex:none}
.queue-audio-tools{display:flex;justify-content:flex-end;margin-top:7px}
.queue-audio-tools button{min-height:36px}
.queue .entry>.row{flex:none;gap:2px}
@media(max-width:420px){.queue .entry{gap:4px;padding-inline:6px}.queue-select{gap:4px}.queue .entry>.row button{width:27px;min-width:27px}.queue-select svg{display:none}}
""", '</head>')
    return text
