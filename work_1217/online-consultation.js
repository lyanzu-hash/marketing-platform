// The online model can interpret a message. The local editor still owns all edits.
const onlineConsultation=(()=>{
  const endpoint='/api/consultation';
  const pending=new WeakSet();
  const owner=()=>document.querySelector('meta[name="merchant-workspace"]')?.content;
  const materials=()=>Boolean(owner()&&window.TRIAL_USER?.online_materials);
  async function requestMaterial(action, data){
    const headers={'X-Trial-User':owner()};
    const options={headers,cache:'no-store'};
    if(data){headers['Content-Type']='application/json';options.method='POST';options.body=JSON.stringify(data)}
    const response=await fetch('/api/materials/'+action,options);
    if(!response.ok){
      const result=await response.json().catch(()=>({}));
      throw Error(result.error||'在线素材服务暂时不可用');
    }
    return action==='voice'?response.blob():response.json();
  }
  const hosted=Boolean(window.TRIAL_USER?.hosted_deepseek);
  const codex=hosted||Boolean(window.TRIAL_USER?.lan_codex);
  const consentKey=(hosted?'hosted-deepseek:':'lan-codex:')+owner();
  const notice=hosted?'开启后，对话、相关商品资料、参考图和视频采样帧将发送到丛茂智算 DeepSeek Flash，消耗 AI 额度。':codex?'通过主机 Codex 将对话、方案和图片缩略图发送给 OpenAI，消耗主机额度。':'开启后发送对话、方案和参考图缩略图，可能消耗 AI 额度';
  let capability=codex?true:null;
  let optedIn=false,failed=false;
  if(codex){try{optedIn=(localStorage.getItem(consentKey)??sessionStorage.getItem(consentKey))==='1'}catch{}}
  function enable(value){
    optedIn=value;failed=false;
    if(codex){try{localStorage.setItem(consentKey,value?'1':'0');sessionStorage.removeItem(consentKey)}catch{}}
  }
  function fallback(){if(!codex)enable(false);failed=true;refresh()}
  let checking=false;
  const toolbar=()=>!owner()?'':(materials()?'<a class="online-materials-link" href="/online-materials" target="_blank" rel="noopener">在线素材制作</a>':'')+'<div class="online-consultation" hidden>'+
    '<button type="button" data-online-consultation aria-pressed="false">在线理解</button>'+
    '<small aria-live="polite">开启后发送对话、方案和参考图缩略图，可能消耗 AI 额度</small></div>';
  function refresh(){
    const bar=videoChatDock.querySelector('.online-consultation');
    if(!bar)return;
    bar.hidden=!capability;
    if(!capability)return;
    const button=bar.querySelector('button');
    button.disabled=page==='edit'&&pending.has(currentVideoConsultation());
    button.setAttribute('aria-pressed',String(optedIn));
    button.textContent=codex?(optedIn?'Codex 已开启':failed?'重试 Codex':'开启 Codex 识图与对话'):(optedIn?'在线理解已开启':failed?'重新开启在线理解':'开启在线理解');
    if(hosted)button.textContent=optedIn?'DeepSeek Flash 已开启':'开启 DeepSeek 识图与对话';
    bar.querySelector('small').textContent=hosted&&!optedIn?'当前使用本地模板。'+notice:notice;
    if(failed&&codex&&optedIn)bar.querySelector('small').textContent='上次请求失败，下次发送将继续使用 Codex。';else if(failed)bar.querySelector('small').textContent='当前使用本地文字模式。重新开启后，发送消息可重试识图。';
  }
  function discover(){
    const uid=owner();
    if(!uid||checking||capability!==null)return refresh();
    checking=true;
    fetch(endpoint,{headers:{'X-Trial-User':uid},cache:'no-store',signal:AbortSignal.timeout(4000)})
      .then(async response=>{capability=response.ok&&(await response.json()).available===true})
      .catch(()=>{capability=false})
      .finally(()=>{checking=false;refresh()});
  }
  document.addEventListener('click',event=>{
    if(!event.target.closest('[data-online-consultation]')||!capability)return;
    enable(!optedIn);
    refresh();
  });
  function knownRequest(text){
    return videoGuideIntent(text)||vagueVideoFeedback(text)||
      /\d|[几十百两]秒|秒钟|[元块]|横屏|竖屏|上一步|下一步|改成|更换|片尾|字幕|先拍|开场|开头|^顾客关心/.test(text);
  }
  function submit(session,text){
    const uid=owner(),message=text.trim();
    if(!message||pending.has(session))return;
    if(director.active(session)&&(director.live()||codex&&optedIn))return director.liveSend(session,message);
    if(director.active(session))return director.send(session,message,!!(optedIn&&capability&&uid));
    if(!optedIn||!capability||!uid||knownRequest(message))return submitVideoChat(session,message);
    pending.add(session);
    const form=videoChatDock.querySelector('#video-chat-form');
    const input=form?.querySelector('textarea');
    const send=form?.querySelector('[type=submit]');
    const status=form?.querySelector('.online-consultation small');
    const activeStore=activeStoreId;
    if(input)input.readOnly=true;
    if(send)send.disabled=true;
    if(status)status.textContent='正在理解这条消息…';
    refresh();
    (async()=>{
      let hint=null;
      try{
        const response=await fetch(endpoint,{method:'POST',headers:{'X-Trial-User':uid,'Content-Type':'application/json'},
          cache:'no-store',signal:AbortSignal.timeout(codex?115000:8000),
          body:JSON.stringify({message,subject:session.engine.snapshot().subject,awaiting:session.awaiting||''})});
        if(response.ok)hint=await response.json();
        if([401,403].includes(response.status)){capability=false;optedIn=false}
      }catch{}
      finally{
        if(input)input.readOnly=false;
        if(send)send.disabled=false;
        if(status)status.textContent=notice;
        pending.delete(session);refresh();
      }
      if(page==='edit'&&activeStore===activeStoreId&&currentVideoConsultation()===session)
        submitVideoChat(session,message,undefined,hint);
    })();
  }
  return {toolbar,discover,submit,materials,requestMaterial,fallback,codex,notice,enable,enabled:()=>!!(capability&&optedIn)};
})();
