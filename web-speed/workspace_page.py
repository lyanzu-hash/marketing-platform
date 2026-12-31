from pathlib import Path

SCRIPT=Path(__file__).with_name('account_sync.js').read_text('utf-8')
QUEUE=Path(__file__).with_name('queue_sync.js').read_text('utf-8')
VIDEO_COPY=Path(__file__).with_name('video_copy.js').read_text('utf-8')
MANAGER=Path(__file__).with_name('work_manager.js').read_text('utf-8')

def apply(page):
    page=page.replace('\r\n','\n')
    # Carry the originating store through both single and batch photo edits.
    page=page.replace("'/api/materials/edit',{confirmed:true,", "'/api/materials/edit',{confirmed:true,branchId:activeStoreId,")
    def replace(before,after):
        nonlocal page
        if page.count(before)!=1:raise RuntimeError('Workspace marker mismatch: '+before[:65])
        page=page.replace(before,after)

    replace("const identity = trialIdentity || 'standalone';","const identity = trialIdentity?'account-v2:'+trialIdentity:'standalone';")
    replace("  function loadPicture(record, urls, branches) {","  function loadPicture(record, urls, branches) {\n    if(record.file?.cloudFile)return Promise.resolve(record.video?remoteVideo(record):remotePicture(record));")
    replace("      db = await connect();","      db = await connect().catch(e=>{if(!trialIdentity)throw e;memoryOnly=true;return {close(){}}});")
    start=page.index("      const tx = db.transaction(['state','media','tracks'],'readonly');",page.index('  async function restore() {',page.index('const localWorkspace =')))
    end=page.index("      if (!saved) return false;",start)
    replace(page[start:end],"      const [saved,pictures,songs]=await accountRead();\n")
    replace("function mediaLabel(m){let e=m.el;", "function mediaLabel(m){if(!m.video&&m.file?.cloudFile)return '照片 · 加载中…';let e=m.el;")
    replace("""'<img class="thumb" src="'+m.poster+'" alt="">'+(m.video?I('play'):'')""",
            """'<img class="thumb" '+(!m.video&&m.file?.cloudFile?'':'src="'+m.poster+'"')+' alt="">'+(m.video?I('play'):'')""")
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
      pop('共享账号','<p>作品、门店和素材会同步到这个账号。任何访问此网址的人都能查看和修改共享内容，请勿上传隐私资料。</p><p>'+esc(syncText)+'</p>');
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
    replace(" window.lanScreen?.watch(lanPlaylist);"," localWorkspace.watchQueue();\n window.lanScreen?.watch(lanPlaylist);")
    replace("(window.lanScreen&&activeStoreId>=types.length?window.lanScreen.panel(lanPlaylist):'')", """(
   window.lanScreen&&activeStoreId>=types.length?window.lanScreen.panel(lanPlaylist):
   '<section class="card" style="margin:12px 0"><b>广告机 · 门店轮播</b><p class="sm muted">'+
   (activeStoreId<types.length?'请先创建或切换到自己的门店，再启用播放链接。':'播放链接服务暂不可用，请刷新页面重试。')+'</p></section>')""")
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
          (action==='go:queue'&&visible('.pc-queue,.review-tabs [data-review="queue"]')))button.remove();
      }
      pop('商家营销助手',tools.innerHTML);
    }""")
    replace('verifyAccount,syncedStart};','verifyAccount,syncedStart,watchQueue,layoutButton};')
    replace("pc.innerHTML=bottom.innerHTML;", """pc.innerHTML=bottom.innerHTML;
 pc.querySelector('[data-route="history"]').insertAdjacentHTML('afterend','<button type="button" class="pc-queue">'+I('tv')+'门店轮播</button>');
 pc.querySelector('.pc-queue').onclick=()=>go('queue');""")
    replace('<button data-review="queue">门店播放</button>', '<button data-review="queue">门店轮播</button>')
    replace('function bindWorkspace(){', """const desktopShell=!document.title.includes('手机版');
function sizeWorkspace(){
  const w=window.innerWidth,h=window.innerHeight;
  if(!w||!h)return;
  let scale=1;
  if(desktopShell&&'zoom' in homeHost.style){
    scale=w<1100?w/1100:Math.max(1,Math.min(w/1600,h/900,2.5));
  }
  homeHost.style.zoom=String(scale);
  homeHost.style.setProperty('--shell-height',Math.floor(h/scale)+'px');
}
sizeWorkspace();
window.addEventListener('resize',sizeWorkspace);
window.addEventListener('pageshow',sizeWorkspace);
function positionReviewTabs(){
  const tabs=homeFind('.review-tabs'),parent=homeFind('.pcnav [data-route="history"]');
  if(!tabs||!parent)return;
  const wide=desktopShell&&!!homeFind('.layout.wide');
  const playback=homeFind('.pcnav .pc-queue');
  const inReview=page==='works'||page==='generations'||(page==='mt'&&mtTab>0);
  const standalone=wide&&page==='queue';
  playback.classList.toggle('active',standalone);
  if(standalone)playback.setAttribute('aria-current','page');
  else playback.removeAttribute('aria-current');
  parent.classList.toggle('active',inReview);
  if(!inReview)parent.removeAttribute('aria-current');
  tabs.hidden=!(inReview||(!wide&&page==='queue'));
  if(wide){
    parent.after(tabs);
    parent.setAttribute('aria-expanded',String(!tabs.hidden));
  }else{
    parent.removeAttribute('aria-expanded');
    homeFind('#view slot[name="workspace"]').before(tabs);
  }
}

function bindWorkspace(){""")
    replace('tabs.hidden=!reviewing;', 'positionReviewTabs();')
    replace('portalHome.append(sharedStyle);', """sharedStyle.textContent += `
    .layout.workspace-open .review-tabs{
      display:flex;align-items:stretch;justify-content:space-between;gap:4px;
      box-sizing:border-box;width:100%;margin:0 0 18px;padding:0;
      background:none;border:0;border-bottom:1px solid #cbdcf0;border-radius:0;
      overflow-x:auto;scrollbar-width:none
    }
    .layout.workspace-open .review-tabs button{
      position:relative;flex:0 0 auto;min-height:42px;padding:0 3px!important;
      font-size:13px;line-height:1.5;font-weight:500;color:#465f7c;border-radius:0
    }
    .layout.workspace-open .review-tabs button:is(:hover,.active){background:transparent;color:#105fdc}
    .layout.workspace-open .review-tabs button.active{font-weight:700}
    .layout.workspace-open .review-tabs button.active::after{
      content:'';position:absolute;left:0;right:0;bottom:0;height:3px;background:#176bea;border-radius:3px 3px 0 0
    }
    .layout.workspace-open .review-tabs button:focus-visible{outline:2px solid #176bea;outline-offset:-2px}
    @media(max-width:360px){
      .layout.workspace-open .review-tabs button{font-size:12px;padding:0!important}
    }
    @media(min-width:801px){
      .layout.wide .storebar:has(#switch){justify-content:flex-end!important;gap:16px}
      .layout.wide .storebar #storeAction{margin-left:0}
      .layout.wide .topbar .pcnav .review-tabs [data-review="queue"]{display:none!important}
      .layout.wide .topbar .pcnav [data-route="history"]::after{
        content:"";width:6px;height:6px;margin-left:auto;border:solid currentColor;
        border-width:0 1.5px 1.5px 0;transform:rotate(-45deg)
      }
      .layout.wide .topbar .pcnav [data-route="history"].active::after{transform:rotate(45deg)}
      .layout.wide .topbar .pcnav .review-tabs:not([hidden]){
        display:flex;flex-direction:column;align-items:stretch;gap:2px;margin:0 0 4px;
        padding:0 0 0 35px;border:0;background:none;overflow:visible;position:relative
      }
      .layout.wide .topbar .pcnav .review-tabs::before{
        content:"";position:absolute;left:25px;top:3px;bottom:3px;width:1px;background:#d9e4f3
      }
      .layout.wide .topbar .pcnav .review-tabs button{
        padding:0 12px!important;height:36px!important;min-height:36px;font-size:14px!important;
        border-radius:8px!important;white-space:nowrap;color:#526885
      }
      .layout.wide .topbar .pcnav .review-tabs button:hover{background:#eef4fe}
      .layout.wide .topbar .pcnav .review-tabs button.active{background:#e5efff;color:#125ed6;font-weight:650}
      .layout.wide .topbar .pcnav .review-tabs button.active::after{
        left:-11px;top:7px;bottom:7px;width:3px;height:auto;border-radius:3px
      }
    }
    `;
    sharedStyle.textContent += `
    .layout.wide .phone{height:var(--shell-height,100vh)!important;min-height:0!important;width:100%!important;max-width:none!important}
    .layout.wide .phone .screen{height:100%;min-height:0}
    .layout.wide .phone .screen #view.content{flex:1 1 0!important;min-height:0;overflow-y:auto!important}
    .layout.wide .phone .topbar{top:0;left:0;height:var(--shell-height,100vh)!important;justify-content:flex-start!important}
    .layout.wide .phone .topbar .head-left{flex:0 0 auto!important}
    .layout.wide .phone .topbar .pcnav,.layout.wide .phone .topbar .pctools{display:flex!important;flex-direction:column;flex:0 0 auto;align-items:stretch;width:100%}
    .layout:not(.wide) .phone{height:var(--shell-height,100vh);min-height:0;max-width:480px;width:100%}
    @media(min-width:501px){.layout:not(.wide) .phone{height:min(910px,calc(var(--shell-height,100vh) - 32px))}}
    `;
    portalHome.append(sharedStyle);
    if(desktopShell){
      // Keep the desktop sidebar when explicitly selected on a narrow device.
      for(const sheet of portalHome.querySelectorAll('style')){
        const css=sheet.textContent.split('min-width:801px').join('min-width:0px').split('max-width:800px').join('max-width:0px');
        if(css!==sheet.textContent)sheet.textContent=css;
      }
    }""")
    # Keep the two commercial text fields independent of shot prompts and rendering.
    replace("let manualScript=false,lastAdBrief='',customAdBrief=null;", "let manualScript=false,lastAdBrief='',customAdBrief=null,aiDraft=null;")
    replace("caps={vision:c.models?.vision===true", "caps={videoCopy:c.video_copy===true,vision:c.models?.vision===true")
    replace("const a=ad(),name=getter('aiv-subject');", """if(aiDraft&&aiDraft.key===copyKey()){$('ad-script').value=aiDraft.script;return}
     const a=ad(),name=getter('aiv-subject');""")
    replace("const next=ready?merchantAdBrief(", """if(aiDraft&&(aiDraft.key!==copyKey()||manualScript)){aiDraft=null;if(!manualScript)write()}
     const next=aiDraft?aiDraft.brief:ready?merchantAdBrief(""")
    replace("fullState.textContent=customAdBrief===null?'随商品资料同步更新，可直接修改。'", "fullState.textContent=customAdBrief===null?(aiDraft?'AI 已生成，请核对商品信息。':'本地草稿，可直接修改。')")
    replace("const full=$('ad-brief'),fullState=$('ad-brief-state');", "const full=$('ad-brief'),fullState=$('ad-brief-state');\n"+VIDEO_COPY)
    replace("function interpret(text,typed=true){","function interpret(text,typed=true,initial=false){")
    replace("value='';interpret(product)", "value='';interpret(product,true,true)")
    replace("if(/^(怎么拍|怎么拍摄|拍摄建议)", """if(/^(?:请|帮我)?(?:用AI|AI)?(?:写|生成|重写|重新生成)(?:讲解稿|口播稿|文案|成片提示词)(?:和成片提示词)?[？?。]*$/i.test(text))return generateCopy();
     if(/^(怎么拍|怎么拍摄|拍摄建议)""")
    replace("if(name&&fields.every(f=>/^(价格|单位)/", """if(!initial&&typed&&caps.videoCopy&&customAdBrief===null)return generateCopy();
     if(name&&fields.every(f=>/^(价格|单位)/""")
    replace("请先登录并开通图生视频，确认账号有剩余额度。","请检查图生视频模型配置和可用额度。")
    replace('function currentStoreState() {', MANAGER+'\nfunction currentStoreState() {')
    replace('return {industry:sector, shop, items, queues, worklist,', 'return {industry:sector, shop, items, queues, workTrash, worklist,')
    replace('activeStoreId = storeId;\n  sector = stored.industry', 'workTrash=stored.workTrash||[];\n  activeStoreId = storeId;\n  sector = stored.industry')
    replace('function render(reset=true){','function render(reset=true){\n workManager.checkPage();')
    replace("return title('我的作品',B('go:edit','制作视频','plus','btn'))", "if(workManager.active())return workManager.draw();return title('我的作品',workManager.actions(B('go:edit','制作视频','plus','btn')))")
    replace('for(const store of branches().values())for(const v of store.worklist)if(v.jobId)saved.add(v.jobId);',
            'for(const store of branches().values()){for(const v of store.worklist)if(v.jobId)saved.add(v.jobId);for(const t of store.workTrash||[])if(t.jobId)saved.add(t.jobId)}')
    # These cards live in the light DOM, outside the navigation shadow tree.
    replace('</head>', """<style>
    main .library>article.card{min-width:0;display:flex;flex-direction:column}
    main .library>article.card h3,main .library>article.card p{min-width:0;overflow-wrap:anywhere;white-space:normal}
    main .library>article.card .pill{flex-shrink:0}
    main .library>article.card>.row:last-child{display:grid!important;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;margin-top:auto}
    main .library>article.card>.row:last-child>button{width:100%;min-width:0;min-height:42px;height:auto;padding:8px 5px;white-space:normal;overflow-wrap:anywhere;line-height:1.4;gap:4px}
    main .library>article.card>.row:last-child>button:last-child:nth-child(odd){grid-column:1/-1}
    </style></head>""")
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
  const w=window.innerWidth,h=window.innerHeight;
  if(w&&h){
    const landscapePhone=mode==='mobile'&&h<500&&w<1000;
    mode=w>=801&&!landscapePhone?'desktop':'mobile';
  }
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
