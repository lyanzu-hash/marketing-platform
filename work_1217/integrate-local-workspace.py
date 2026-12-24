"""Embed the workspace implementation in both standalone demo pages."""
from pathlib import Path


ROOT = Path(__file__).resolve().parent
OUTPUT = ROOT.parent / "outputs" / "商家营销助手_简版方案与原型"
BEGIN = "/* BEGIN LOCAL WORKSPACE */"
END = "/* END LOCAL WORKSPACE */"


def replace_once(text, original, replacement):
    if replacement in text:
        return text
    if text.count(original) != 1:
        raise ValueError(f"Expected one integration anchor: {original}")
    return text.replace(original, replacement, 1)


def integrate(text, source):
    text = text.replace("script-src 'unsafe-inline';style-src 'unsafe-inline';",
                        "script-src 'self' 'unsafe-inline';style-src 'self' 'unsafe-inline';", 1)
    block = f"{BEGIN}\n{source.rstrip()}\n{END}"
    if BEGIN in text:
        start, rest = text.split(BEGIN, 1)
        _, tail = rest.split(END, 1)
        text = start + block + tail
    else:
        marker = "(async()=>{\n pics=await Promise.all(sampleAssets.map"
        text = replace_once(text, marker, block + "\n" + marker)
    for original, replacement in (
        ("function render(reset=true){\n", "function render(reset=true){\n localWorkspace.schedule();\n"),
        (" changeSector(0);page=\"home\";", ' if (!await localWorkspace.restore()) { changeSector(0); page="home"; }'),
        (" if (!await localWorkspace.restore()) { changeSector(0); page=\"home\"; }\n render();tick()", " if (!await localWorkspace.verifyAccount()) return;\n if (!await localWorkspace.restore()) { changeSector(0); page=\"home\"; }\n render();tick()"),
        ("media-src blob: data:;object-src", "media-src blob: data:;connect-src 'self';object-src"),
        ("作品保留在当前页面。刷新或关闭前请先导出需要的视频。", "'+localWorkspace.markup()+'"),
        ("a('.appname').innerHTML='商家营销助手<small>互动演示 · 刷新后重置</small>';", "a('.appname').innerHTML='商家营销助手'+localWorkspace.markup();"),
        ("<small>互动演示 · 刷新后重置</small>", "<small>商家试用</small>"),
        ("互动演示只在当前页面保留资料。请在刷新或关闭前保存草稿和视频。", "作品和实拍素材保存在此浏览器。换设备时请通过两端接力导出并导入草稿。"),
        ("当前页的作品、登记和播单仅本次有效，关闭或刷新前请另存视频和工程。", "作品、登记和播单保存在此浏览器。更换设备时请先导出所需作品和工程包。"),
        ("每个商品和天数组合保留最近一次手填结果。刷新页面后清空。", "每个商品和天数组合保留最近一次手填结果。"),
        ("function homeMenu(){pop('商家营销助手',B('selectStore'", "function homeMenu(){pop('商家营销助手',localWorkspace.trialLink('btn wide')+B('selectStore'"),
        ("B('help','操作手册','book')+'</div>');", "B('help','操作手册','book')+localWorkspace.trialLink()+'</div>');"),
        ("function createVideoConsultation(context = {}) {", "function createVideoConsultation(context = {}, saved = null) {"),
        ("  return {opening, reply, recommend, sync, snapshot:()=>({...draft}), currentBrief:()=>brief};", """  if (saved) {
    Object.assign(draft,saved.draft);
    Object.assign(recommendation,saved.recommendation);
    for (const key of saved.answered) answered.add(key);
    brief = saved.brief;
  }
  function saveState() {
    return {context,draft,recommendation,answered:[...answered],brief};
  }
  return {opening, reply, recommend, sync, saveState, snapshot:()=>({...draft}), currentBrief:()=>brief};"""),
        ("function addRecord(d,channel,r,status){\n", "function addRecord(d,channel,r,status){\n localWorkspace.schedule();\n"),
        (" uploadFiles(files, ids => {\n  if (pending.key !== videoConsultationKey()) return;",
         """ const hadSelection = Boolean(getItem());
 uploadFiles(files, ids => {
  if (hadSelection && pending.key !== videoConsultationKey()) return;
  if (!hadSelection) {
    pending.session.key = videoConsultationKey();
    homeVideoChat = pending.session;
  }
  localWorkspace.schedule();"""),
        ("textOK(d.factName,14)", "textOK(d.factName,48)"),
        ("if (native) engine.recommend(native);", """if (native) {
   engine.recommend(native);
   if (source.videoDirection) {
     const lines = source.videoDirection.split('\\n');
     const value = label => lines.find(line => line.startsWith(label+'｜'))?.slice(label.length+1);
     engine.sync({
       focus:value('想让顾客记住的内容') ?? native.focus,
       concern:value('顾客关心的问题') ?? source.customerConcern ?? '',
       visual:value('画面与风格') ?? native.visual,
       closing:value('片尾') ?? native.closing,
       requirements:value('补充要求') ?? '',
       channel:/用于美团/.test(lines[0]) ? 'mt' : /用于门店屏幕/.test(lines[0]) ? 'tv' : ''
     });
   }
 }"""),
    ):
        text = replace_once(text, original, replacement)
    return text


if __name__ == "__main__":
    source = (ROOT / "local-workspace.js").read_text(encoding="utf-8")
    results = {}
    for device in ("PC", "手机"):
        file = OUTPUT / f"{device}端_商家营销助手.html"
        results[file] = integrate(file.read_text(encoding="utf-8"), source)
    for file, result in results.items():
        file.write_bytes(result.encode("utf-8"))
