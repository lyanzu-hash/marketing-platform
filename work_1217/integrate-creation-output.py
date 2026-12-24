"""Embed the output selector and carry chosen ratios through preview and export."""
from pathlib import Path


ROOT = Path(__file__).resolve().parent


def integrate(text: str) -> str:
    def replace(old, new):
        nonlocal text
        if text.count(old) != 1:
            raise ValueError(f"Unexpected output selector anchor: {old}")
        text = text.replace(old, new)

    js = (ROOT / "creation-output.js").read_text(encoding="utf-8").rstrip()
    css = (ROOT / "creation-output.css").read_text(encoding="utf-8").rstrip()
    release = (ROOT / "release-package.js").read_text(encoding="utf-8").rstrip()
    start = text.index("const releasePackage = (() => {")
    end = text.index("function publishGuide(d){", start)
    text = text[:start] + release + "\n\n" + js + "\n\n" + text[end:]

    marker = '<style id="creation-output-css">'
    if marker in text:
        start = text.index(marker)
        end = text.index('</style>', start)
        return text[:start] + marker + '\n' + css + '\n' + text[end:]

    replace('</head>', marker + '\n' + css + '\n</style>\n</head>')
    replace("releasePackage.allowedRatios().map(v=>option('ratio'",
            "creationOutput.previewRatios(d).map(v=>option('ratio'")
    replace('上方比例用于预览，下载时可勾选一个或多个尺寸。</small>',
            """'+creationOutput.hint(d)+'</small>""")
    replace("case 'mode':mode=p;render();jumpClip();break;",
            "case 'mode':mode=p;creationOutput.remember(d);render();jumpClip();break;")
    replace("case 'ratio':mtRatio=p.replace('_',':');render();jumpClip();break;",
            "case 'ratio':mtRatio=p.replace('_',':');creationOutput.remember(d);render();jumpClip();break;")
    replace("if(el.id=='edsize'){edRes=el.value;render()}",
            "if(el.id=='edsize'){edRes=el.value;creationOutput.remember(getItem());render()}")
    replace("if(el.id=='route'){route=el.value;if(route==='flash'&&mtRatio==='9:16')mtRatio='16:9';render()}",
            "if(el.id=='route'){route=el.value;if(route==='flash'&&mtRatio==='9:16')mtRatio='16:9';if(page==='edit')creationOutput.remember(getItem());render()}")
    return text
