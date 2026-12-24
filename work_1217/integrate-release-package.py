from argparse import ArgumentParser
from pathlib import Path


def add_selector(html: str, package_source: str) -> str:
    """Refresh existing editor builds without touching any embedded media."""
    start = html.index("const releasePackage = (() => {")
    end = html.index("function publishGuide(d){", start)
    html = html[:start] + package_source.rstrip() + "\n\n" + html[end:]
    style = '<style id="mt-size-export">'
    css = Path(__file__).with_name('size-export.css').read_text(encoding='utf-8')
    if style in html:
        start = html.index(style)
        html = html[:start] + html[html.index('</style>\n', start) + len('</style>\n'):]
    html = html.replace('</head>', style + '\n' + css.rstrip() + '\n</style>\n</head>', 1)

    if "if(mode==='mt')return releasePackage.open(false);" in html:
        return html

    def replace(old, new):
        nonlocal html
        if html.count(old) != 1:
            raise ValueError("Missing or duplicated export anchor: " + old)
        html = html.replace(old, new)

    replace("function exportCheck(){", "function exportCheck(){\n if(mode==='mt')return releasePackage.open(false);")
    replace("if(el.id=='confirm')", "if(el.id=='confirm'&&!el.closest('#mtExport'))")
    replace("async function encodeFile(){", "async function encodeFile(resolution=getRes()){")
    replace("const d=snap(getItem()),r=getRes(),ch=mode;", "const d=snap(getItem()),r=resolution,ch=mode;")
    replace("Object.keys(mtSizes).filter(v=>route!=='flash'||v!=='9:16').map",
            "releasePackage.allowedRatios().map")
    replace("""'<div class="row files">'+B('export','下载视频'""",
            """'<div class="row files">'+B('export',mt?'只下载视频':'下载视频'""")
    replace("""(end?note(mt?routes[route].short:""",
            """(mt?'<small class="size-hint">上方比例用于预览，下载时可勾选一个或多个尺寸。</small>':'')+
  (end?note(mt?routes[route].short:""")
    return html


def integrate(html: str, package_source: str) -> str:
    if "const releasePackage = (() => {" in html:
        return add_selector(html, package_source)

    # Return reusable blobs from the existing movie and cover encoders.
    start = html.index(" function finish(bank){")
    end = html.index("   if(savedURL)URL.revokeObjectURL(savedURL);", start)
    html = html[:start] + """ function finish(){
   controller=null;resetPlayer();refreshPlayer(true)
 }
 async function movieBlob(d,ch,r,signal,update=progress){
   const [width,height]=r.split('x').map(Number),bank=bankFor(d);
   try{
    const music=(ch==='mt'||d.making==='speaker')?track(d):null;
    await ready(bank,signal);
    const fromVideo=bank.size>0,short=banks.get(bank).short;
    const options={width,height,seconds:d.sec,signal,realtime:fromVideo,progress:update,
     draw(ctx,t){
      if(fromVideo)sync(bank,d,t);
      paint(ctx,d,t,ch,bank)
     }
    };
    if(music&&!music.file)throw new Error('原音频已不可用，请重新选择文件。');
    const blob=music?await window.encodeWithSound({...options,audioFile:music.file,offset:+d.offset||0,volume:level(d)})
                    :await window.encodeMovie(options);
    return {blob,short,music};
   }finally{release(bank)}
 }
 async function encodeFile(){
   if(!$('#confirm')?.checked||controller)return;
   const d=snap(getItem()),r=getRes(),ch=mode;
   const signal=pending('正在生成视频','文件在本机合成，请保持页面在前台。');
   try{
    const {blob,short,music}=await movieBlob(d,ch,r,signal);
""" + html[end:]
    start = html.index("  }catch(e){failure(e)}finally{finish(bank)}", start)
    end = html.index("   const file=filename(d,ch,r)+'_封面.jpg'", start)
    html = html[:start] + """   }catch(e){failure(e)}finally{finish()}
 }
 async function coverBlob(d,ch,r,signal){
   const rows=timeline(d),k=rows[d.cover]?Number(d.cover):0;
   const time=rows.slice(0,k).reduce((sum,frame)=>sum+Number(frame.sec),0);
   const bank=bankFor(d,document,k);
   try{
    await ready(bank,signal);
    const can=document.createElement('canvas');
    [can.width,can.height]=r.split('x').map(Number);
    const ctx=can.getContext('2d',{alpha:false});
    if(!ctx)throw new Error('无法生成封面，请降低分辨率后重试。');
    paint(ctx,d,time+.00001,ch,bank);
    const blob=await new Promise(resolve=>can.toBlob(resolve,'image/jpeg',.95));
    signal.throwIfAborted();
    if(!blob)throw new Error('无法生成 JPG，请降低分辨率后重试。');
    return blob;
   }finally{release(bank)}
 }
 async function coverFile(original){
   if(controller||!original)return;
   const d=snap(original),r=getRes(),ch=mode;
   const signal=pending('正在生成封面','按所选分镜的起点提取当前画幅。');
   try{
    const blob=await coverBlob(d,ch,r,signal);
""" + html[end:]
    old_exports = """  }catch(e){failure(e)}finally{finish(bank)}
 }
 return {motion,sound,bankFor,sync,stop,encodeFile,coverFile}"""
    new_exports = """   }catch(e){failure(e)}finally{finish()}
 }
 return {motion,sound,bankFor,sync,stop,encodeFile,coverFile,movieBlob,coverBlob,filename,pending,progress,failure,finish}"""
    if html.count(old_exports) != 1:
        raise ValueError("Could not locate the video engine exports")
    html = html.replace(old_exports, new_exports)

    marker = " (mt?'<div class=\"rule\"></div>'+bar('<h3>正式发布</h3>'"
    if html.count(marker) != 1:
        raise ValueError("Could not locate the release page")
    html = html.replace(marker, "  (mt?B('releasePackage','下载美团发布包','save','btn wide'):'')+\n" + marker)

    marker = "function publishGuide(d){"
    if html.count(marker) != 1:
        raise ValueError("Could not locate the release guide")
    return add_selector(html.replace(marker, package_source.rstrip() + "\n\n" + marker), package_source)


if __name__ == "__main__":
    parser = ArgumentParser(description="Embed the release-package action into stand-alone merchant Demos.")
    parser.add_argument("html", type=Path, nargs="+")
    args = parser.parse_args()
    package = Path(__file__).with_name("release-package.js").read_text(encoding="utf-8")
    updated = {path: integrate(path.read_text(encoding="utf-8"), package) for path in args.html}
    for path, html in updated.items():
        path.write_text(html, encoding="utf-8", newline="\n")
