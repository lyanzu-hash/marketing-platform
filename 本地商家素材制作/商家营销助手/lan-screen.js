/* Only publish after the merchant confirms sharing. */
window.lanScreen = (() => {
  const hosted = document.currentScript.hasAttribute('data-hosted');
  const shared = !!window.TRIAL_USER?.shared;
  const audience = hosted ? '任何持有链接的人都能播放，请勿分享私密视频。' : '同一局域网内持链接即可播放。';
  const states = new Map();
  let read;
  function panel(get){
    read=get;
    const current=states.get(get().store);
    if(shared && current)current.checked=0;
    setTimeout(tick,0);
    return '<section class="card" style="margin:12px 0" id="lan-screen"></section>';
  }
  function draw(s,data){
    const box=document.getElementById('lan-screen');
    if(!box || !data.store || read().store!==data.store || states.get(data.store)!==s)return;
    const diff=!shared && s.url && JSON.stringify(data.clips)!==s.saved;
    const msg=s.error || (s.busy?'正在连接…':diff?'本机播单与屏幕不同，确认后可更新。':s.url?'已同步 · 广告机每 5 秒检查更新':'启用后，'+audience);
    const signature=JSON.stringify([msg,s.url,data.clips.length,data.skip,s.busy]);
    if(box.dataset.signature===signature)return;
    box.dataset.signature=signature;
    box.innerHTML='<b>广告机 · '+(hosted?'门店轮播':'局域网轮播')+'</b><p style="margin:6px 0;font-size:13px"></p><div class="row" style="flex-wrap:wrap;gap:8px"></div>';
    box.querySelector('p').textContent=(shared?'共享播单自动同步 · 仅播放已启用并同步的成片':data.clips.length+' 条 AI 成片')+(data.skip?' · '+data.skip+' 条本地剪辑或示例不投放':'')+'　'+msg;
    const row=box.lastChild;
    function btn(text,fn,primary=false){
      const b=document.createElement('button');
      b.type='button';b.className=primary?'primary':'btn';b.textContent=text;b.disabled=!!s.busy;
      b.onclick=e=>{e.stopPropagation();fn()};row.append(b);
    }
    if(s.url){
      const input=document.createElement('input');
      input.readOnly=true;input.value=s.url;input.style='flex:1 1 290px;min-width:0;padding:10px;border:1px solid #cfdef4;border-radius:9px';
      input.onclick=()=>input.select();row.append(input);
      btn('复制链接',async()=>{
        try{await navigator.clipboard.writeText(input.value)}
        catch{input.select();if(!document.execCommand('copy'))return alert('请长按或手动复制链接')}
        box.querySelector('p').textContent='已复制，可粘贴至小达智显的网页节目。';
      },true);
      btn('预览',()=>window.open(s.url,'_blank','noopener'));
      if(diff)btn('同步本机播单',()=>{if(confirm('用本机当前播单替换广告机播单？'))request(s,read(),'sync')});
      btn('停用链接',()=>{if(confirm('停用后广告机将停止播放，重新启用会生成新链接。'))request(s,read(),'disable')});
    }else if(s.ready)btn(shared?'获取播放链接':'启用播放链接',()=>{if(confirm((shared?'发布本店启用的成片？':'发布本店启用的 AI 成片？')+audience+'后续播单变更会自动同步。'))request(s,read(),'enable')},true);
    if(s.error)btn('重新检查',()=>request(s,read(),'status'));
  }
  async function request(s,data,action,background=false){
    if(s.busy)return;
    if(s.checking){
      if(action!=='status')s.pending={action,revision:s.rev};
      return;
    }
    s.checking=true;
    if(!background){s.busy=true;s.error='';draw(s,data)}
    const controller=new AbortController();
    const timer=setTimeout(()=>controller.abort(),12000);
    try{
      const r=await fetch('/api/lan-screen',{signal:controller.signal,method:'POST',headers:{'Content-Type':'application/json','X-Trial-User':window.TRIAL_USER.id},
        body:JSON.stringify({action,store:data.store,revision:s.rev,clips:shared?[]:data.clips})});
      const result=await r.json();
      if(!r.ok)throw Error(result.error);
      s.error='';s.url=result.url;s.rev=result.revision;s.saved=JSON.stringify(result.clips);s.ready=true;
      s.auto=!shared && !!s.url && s.saved===JSON.stringify(data.clips);
    }catch(e){
      s.error=e.name==='AbortError'?'检查播放链接超时，请重试':e.message||'连接失败';
      s.auto=false;
      if(!shared&&e instanceof TypeError)setTimeout(()=>{
        if(!s.busy&&s.error&&read().store===data.store)request(s,read(),action==='sync'?'sync':'status')
      },7000);
    }finally{
      clearTimeout(timer);
      s.checked=Date.now();s.busy=false;s.checking=false;
      const pending=s.pending;s.pending=null;
      draw(s,read());
      if(pending&&!s.error&&pending.revision===s.rev&&read().store===data.store)request(s,read(),pending.action);
    }
  }
  function tick(){
    if(!read)return;
    const data=read();
    if(!data.store)return;
    let s=states.get(data.store);
    if(!s){
      if(!document.getElementById('lan-screen')&&(shared||!data.clips.length))return;
      states.set(data.store,s={});
      return request(s,data,'status');
    }
    if(shared && !s.checking && !document.hidden && document.getElementById('lan-screen') &&
       Date.now()-s.checked>=5000)return request(s,data,'status',true);
    if(s.auto && !s.busy && JSON.stringify(data.clips)!==s.saved)return request(s,data,'sync');
    draw(s,data);
  }
  setInterval(tick,1200);
  return {panel,watch(get){read=get}};
})();
