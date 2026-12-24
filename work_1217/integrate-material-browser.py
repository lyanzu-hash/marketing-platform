from pathlib import Path

ROOT = Path(__file__).resolve().parent


def integrate(text):
    def replace(old, new):
        nonlocal text
        if text.count(old) != 1:
            raise ValueError(f"Material browser anchor changed: {old[:95]}")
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

    start = '/* BEGIN MATERIAL BROWSER */'
    if 'class="material-next-step"' not in text:
        replace("strip(d)+'<div class=\"viewfinder\">'+picture(d,d.cuts[shot])+'</div>'+", 
                """(d.videoPrompt?'<div class="material-next-step"><strong>素材已选好</strong><span>核对画面后，就可以生成一版预览。想改方案也能继续发消息。</span></div>':'')+
 strip(d)+'<div class="viewfinder">'+picture(d,d.cuts[shot])+'</div>'+""")
    if "page==='materials'?materialBrowser.draw()" not in text:
        replace("page==='store-products'?storeProductsPage():library()",
                "page==='store-products'?storeProductsPage():page==='materials'?materialBrowser.draw():library()")
        replace("const current=active?'home':reviewing?'history':",
                "const current=active?'home':reviewing?'history':page==='materials'?'materials':")
    if "function merchantLibrary() {modal.close();go('materials');}" not in text:
        first = text.index('function merchantLibrary() {')
        last = text.index('function viewOriginal(', first)
        text = text[:first] + "function merchantLibrary() {modal.close();go('materials');}\n" + text[last:]
    if '选一张清楚的照片或一段实拍。已有素材也可以重复用。' not in text:
        replace("pop('为这条视频选素材',",
                "pop('为这条视频选素材',\n   (session.proposal?note('为「'+esc(session.proposal.name)+'」选一张清楚的照片或一段实拍。已有素材也可以重复用。'):'')+")
    embed(start, '/* END MATERIAL BROWSER */', 'material-browser.js', 'function homeWords(){')
    embed('<style id="material-browser-css">', '</style>', 'material-browser.css', '</head>')
    return text
