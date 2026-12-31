from pathlib import Path

SCRIPT=Path(__file__).with_name('account_sync.js').read_text('utf-8')
QUEUE=Path(__file__).with_name('queue_sync.js').read_text('utf-8')
MANAGER=Path(__file__).with_name('work_manager.js').read_text('utf-8')

def apply(page):
    page=page.replace('\r\n','\n')
    def replace(before,after):
        nonlocal page
        if page.count(before)!=1:raise RuntimeError('Workspace marker mismatch: '+before[:65])
        page=page.replace(before,after)

    replace("const identity = trialIdentity || 'standalone';","const identity = trialIdentity?'account-v2:'+trialIdentity:'standalone';")
    replace("  function loadPicture(record, urls, branches) {","  function loadPicture(record, urls, branches) {\n    if(record.video&&record.file?.cloudFile)return Promise.resolve(remoteVideo(record));")
    replace("      db = await connect();","      db = await connect().catch(e=>{if(!trialIdentity)throw e;memoryOnly=true;return {close(){}}});")
    start=page.index("      const tx = db.transaction(['state','media','tracks'],'readonly');",page.index('  async function restore() {',page.index('const localWorkspace =')))
    end=page.index("      if (!saved) return false;",start)
    replace(page[start:end],"      const [saved,pictures,songs]=await accountRead();\n")
    replace('        await commit(data);','        await accountCommit(data);')
    replace("    status = next;\n    const elements = document.querySelectorAll('[data-workspace-status]');",
            "    if(syncText&&trialIdentity&&['ready','saved'].includes(next))labels[next]=syncText;\n    status = next;\n    const elements = document.querySelectorAll('[data-workspace-status]');")
    start=page.index('  async function pack(value,budget,depth=0)')
    end=page.index("  window.addEventListener('pagehide',()=>{schedule();flush()});",start)
    replace(page[start:end],SCRIPT+'\n')
    replace("  return {historyChannel,openHistory,remember,restore,schedule,flush,markup,trialLink,verifyAccount};",
            "  return {historyChannel,openHistory,remember,restore,schedule,flush,markup,trialLink,verifyAccount,syncedStart};")
    replace(' render();tick();industryGallery.openFromLink();',' localWorkspace.syncedStart();render();tick();industryGallery.openFromLink();')
    replace("main.textContent='素材加载失败，请用新版 Edge 或 Chrome 打开完整 HTML 文件。'",
            "document.body.innerHTML='<p style=\"padding:24px\">账号数据暂时无法读取，已暂停同步，未覆盖原数据。<a href=\"/\">重新加载</a></p>';")
    replace("return trialIdentity ? B('trialHome','我的账号','shop',classes) : '';",
            "return trialIdentity ? B('trialHome',window.TRIAL_USER?.shared?'共享账号 '+esc(window.TRIAL_USER.username):'我的账号','shop',classes) : '';")
    replace("    if(page==='account')return;\n    const previous=page,wasChat", """    if(window.TRIAL_USER?.shared){
      pop('共享账号','<p>作品、门店和素材会同步到这个账号。任何访问此网址的人都能查看和修改共享内容，请勿上传隐私资料。</p><p>'+esc(syncText)+'</p><a href="/login" target="_blank" rel="noopener" class="btn wide">登录管理账号</a>');
      return;
    }
    if(page==='account')return;
    const previous=page,wasChat""")
    return enhance(page)

def enhance(page):
    def replace(before,after):
        nonlocal page
        if page.count(before)!=1:raise RuntimeError(before[:65])
        page=page.replace(before,after)
    # Share one hydration path between initial restore and live account updates.
    start=page.index('      media = loadedPictures;',page.index('  async function restore() {',page.index('const localWorkspace =')))
    end=page.index("      setStatus('saved');",start)
    hydrate=page[start:end]
    replace(hydrate,'      applyAccount(saved,state,branches,selectedStore,pictures,songs,loadedPictures,loadedTracks);\n')
    replace("const syncRoot='/api/trial/sync/'", "function applyAccount(saved,state,branches,selectedStore,pictures,songs,loadedPictures,loadedTracks){\n"+hydrate+"}\n"+QUEUE+"\nconst syncRoot='/api/trial/sync/'")
    replace(" window.lanScreen?.watch(lanPlaylist);"," localWorkspace.watchQueue();\n if(!window.TRIAL_USER?.shared)window.lanScreen?.watch(lanPlaylist);")
    replace("(window.lanScreen&&activeStoreId>=types.length?", """(window.TRIAL_USER?.shared?'<p class="sm muted">共享播单自动同步 · <a href="/login" target="_blank" rel="noopener">登录管理账号</a> 后可管理广告机播放链接</p>':window.lanScreen&&activeStoreId>=types.length?""")
    replace("bar(H('播放列表'),B('choose','添加视频','plus','link'))", """bar(H('播放列表'),'<div class="row" style="flex-wrap:wrap;gap:6px"><button type="button" class="link" data-fetch-queue>获取最新数据</button>'+B('choose','添加视频','plus','link')+'</div>')""")
    replace("pop('选择轮播视频',list+B('go:edit','去制作视频','plus','btn wide'))",
            "pop('选择轮播视频',list+B('go:edit','去制作视频','plus','btn wide')+workManager.queueUpload())")
    # Keep access on narrow screens when the desktop tools are hidden.
    menu_start=page.index('function homeMenu(){')
    menu_end=page.index('\n',menu_start)
    replace(page[menu_start:menu_end], """function homeMenu(){
      const visible=selector=>Array.from(portalHome.querySelectorAll(selector)).some(el=>el.getClientRects().length);
      const tools=document.createElement('template');
      tools.innerHTML=localWorkspace.trialLink('btn wide')+
        B('selectStore','切换门店','shop','btn wide')+localWorkspace.layoutButton()+
        B('project','两端接力','swap','btn wide')+B('help','操作手册','book','btn wide')+
        B('mtTab:0','美团工作台','bag','btn wide')+B('go:queue','门店轮播','tv','btn wide');
      for(const button of tools.content.querySelectorAll('[data-act]')){
        const action=button.dataset.act;
        if(visible('.topbar [data-act="'+action+'"]')||
          (action==='selectStore'&&visible('.topbar .workspace-store, #switch'))||
          (action==='go:queue'&&visible('.review-tabs [data-review="queue"]')))button.remove();
      }
      pop('商家营销助手',tools.innerHTML);
    }""")
    replace('verifyAccount,syncedStart};','verifyAccount,syncedStart,watchQueue,layoutButton};')
    replace('portalHome.append(sharedStyle);', """sharedStyle.textContent += `@media(max-width:410px){
      .workspace-open .review-tabs{display:flex;overflow-x:auto;scrollbar-width:none}
      .workspace-open .review-tabs button{flex:0 0 auto;padding:6px 8px!important}
    }`;
    portalHome.append(sharedStyle);""")
    replace('function currentStoreState() {', MANAGER+'\nfunction currentStoreState() {')
    replace('return {industry:sector, shop, items, queues, worklist,', 'return {industry:sector, shop, items, queues, workTrash, worklist,')
    replace('activeStoreId = storeId;\n  sector = stored.industry', 'workTrash=stored.workTrash||[];\n  activeStoreId = storeId;\n  sector = stored.industry')
    replace('function render(reset=true){','function render(reset=true){\n workManager.checkPage();')
    replace("return title('我的作品',B('go:edit','制作视频','plus','btn'))", "if(workManager.active())return workManager.draw();return title('我的作品',workManager.actions(B('go:edit','制作视频','plus','btn')))")
    replace('for(const store of branches().values())for(const v of store.worklist)if(v.jobId)saved.add(v.jobId);',
            'for(const store of branches().values()){for(const v of store.worklist)if(v.jobId)saved.add(v.jobId);for(const t of store.workTrash||[])if(t.jobId)saved.add(t.jobId)}')
    return page


def layout_entry(default):
    # Load the complete app as same-origin data. Only this small entry document
    # is navigated to by the display, so the app's frame restrictions stay intact.
    return """<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<title>商家营销助手</title></head><body>
<div id="error" hidden>页面加载失败，<button onclick="location.reload()">重新加载</button></div>
<script>
(async function(){
  let mode='__DEFAULT__';
  try {
    const saved=localStorage.getItem('merchant-layout');
    if(saved==='desktop'||saved==='mobile')mode=saved;
  }catch{}
  const controller=new AbortController();
  const timer=setTimeout(()=>controller.abort(),30000);
  try {
    const response=await fetch('/latest/'+mode,{
      mode:'same-origin',redirect:'error',cache:'no-store',signal:controller.signal
    });
    if(!response.ok)throw Error('layout unavailable');
    const html=await response.text();
    if(!html.includes('name="merchant-workspace"'))throw Error('invalid layout');
    document.open();
    document.write(html);
    document.close();
  }catch{
    document.getElementById('error').hidden=false;
  }finally{clearTimeout(timer)}
})();
</script></body></html>""".replace('__DEFAULT__',default).encode('utf-8')
