"""Refresh the shared clerk animation used by all preview and export paths."""
from base64 import b64encode
from pathlib import Path

ROOT = Path(__file__).resolve().parent


def integrate(text):
    start = text.find("// The same portrait is embedded")
    if start == -1:
        start = text.index("function drawClerk(")
    end = text.index("function sayLocal(", start)
    portrait = b64encode((ROOT / "clerk-cutout.png").read_bytes()).decode("ascii")
    character = (ROOT / "clerk-character.js").read_text(encoding="utf-8").replace(
        "/* CLERK PORTRAIT */", "data:image/png;base64," + portrait
    )
    text = text[:start] + character + "\n" + text[end:]
    if "function clerkIcon()" in text:
        start = text.index("function clerkIcon()")
        end = text.index("\nlet nextMaking", start)
        text = text[:start] + text[end+1:]
    if "await clerkPortrait.decode();" not in text:
        text = text.replace(" pics=await Promise.all(sampleAssets.",
                            " await clerkPortrait.decode();\n pics=await Promise.all(sampleAssets.", 1)
    start = text.index("function overlayClerk(")
    end = text.index("\ndocument.addEventListener(", start)
    overlay = """function overlayClerk(context, time) {
  const {width, height} = context.canvas;
  const base = Math.min(width, height);
  const portrait = height > width;
  const clerkHeight = base * (portrait ? .51 : .56);
  const clerkWidth = clerkHeight * .72;
  const right = base * .022;
  const bottom = -base * .015;
  drawClerk(context, width-clerkWidth-right, height-clerkHeight-bottom,
            clerkWidth, clerkHeight, time);
}"""
    text = text[:start] + overlay + text[end:]
    style_start = '<style id="clerk-cutout-layout">'
    style = style_start + """
#patternBox .pt-photo:has(img.pt-clerk)>img:first-child{width:100%;object-position:40% 50%}
#patternBox .pt-photo>img.pt-clerk{inset:auto 1% -3% auto;width:48%;height:102%;object-fit:contain;object-position:center bottom;filter:drop-shadow(-2px 2px 5px #19203080)}
#patternBox .pt-photo:has(img.pt-clerk)>span{left:6px;right:auto}
#patternBox .pt-photo:has(img.pt-clerk) .pt-playmark{inset:0 auto 0 34%;transform:translateX(-50%)}
.reader img{object-fit:contain;object-position:center bottom}
.ck-mini canvas{right:3px;width:29%}
</style>"""
    if style_start in text:
        first = text.index(style_start)
        after = text.index('</style>', first) + len('</style>')
        text = text[:first] + style + text[after:]
    else:
        text = text.replace('</head>', style + '\n</head>', 1)
    return (text.replace("overlayClerk(c,d,t,channel==='tv')", "overlayClerk(c,t)")
                .replace("试播数字人", "试播数字店员")
                .replace("drawClerk(c,W-266,H-303,252,303,t,voice)", "drawClerk(c,W-203,H-252,185,257,t,voice)")
                .replace("drawClerk(c,W-207,H-241,187,225,t,voice)", "drawClerk(c,W-203,H-252,185,257,t,voice)"))
