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
  let capability=null;
  let optedIn=false;
  let checking=false;
  const toolbar=()=>!owner()?'':(materials()?'<a class="online-materials-link" href="/online-materials" target="_blank" rel="noopener">在线素材制作</a>':'')+'<div class="online-consultation" hidden>'+
    '<button type="button" data-online-consultation aria-pressed="false">在线理解</button>'+
    '<small aria-live="polite">启用后仅发送当前这条文字和商品名</small></div>';
  function refresh(){
    const bar=videoChatDock.querySelector('.online-consultation');
    if(!bar)return;
    bar.hidden=!capability;
    if(!capability)return;
    const button=bar.querySelector('button');
    button.disabled=page==='edit'&&pending.has(currentVideoConsultation());
    button.setAttribute('aria-pressed',String(optedIn));
    button.textContent=optedIn?'在线理解已开启':'开启在线理解';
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
    optedIn=!optedIn;
    refresh();
  });
  function knownRequest(text){
    return videoGuideIntent(text)||vagueVideoFeedback(text)||
      /\d|[几十百两]秒|秒钟|[元块]|横屏|竖屏|上一步|下一步|改成|更换|片尾|字幕|先拍|开场|开头|^顾客关心/.test(text);
  }
  function submit(session,text){
    const uid=owner(),message=text.trim();
    if(!message||pending.has(session))return;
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
          cache:'no-store',signal:AbortSignal.timeout(8000),
          body:JSON.stringify({message,subject:session.engine.snapshot().subject,awaiting:session.awaiting||''})});
        if(response.ok)hint=await response.json();
        if([401,403].includes(response.status)){capability=false;optedIn=false}
      }catch{}
      finally{
        if(input)input.readOnly=false;
        if(send)send.disabled=false;
        if(status)status.textContent='启用后仅发送当前这条文字和商品名';
        pending.delete(session);refresh();
      }
      if(page==='edit'&&activeStore===activeStoreId&&currentVideoConsultation()===session)
        submitVideoChat(session,message,undefined,hint);
    })();
  }
  return {toolbar,discover,submit,materials,requestMaterial};
})();
