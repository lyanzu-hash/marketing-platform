// The home composer holds unattached assets outside the editable timeline.
const conversationHome=(()=>{
  const drafts=new Map();
  function install(root,active){
    if(!active)return;
    const find=s=>root.querySelector(s);
    if(find('.home-chat'))return;
    const branch=activeStoreId;
    if(!drafts.has(branch))drafts.set(branch,{text:'',ids:[],busy:false});
    const draft=drafts.get(branch);
    draft.ids=draft.ids.filter(id=>media[id]?.branch===branch&&media[id].original<0);
    const style=document.createElement('style');
    style.textContent='/*HOME_CHAT_CSS*/';
    root.append(style);
    const section=document.createElement('section'),input=find('#message'),send=find('#send'),add=find('#add');
    const composer=find('.composer');
    const welcome=find('.home-welcome');
    const conversation=document.createElement('div');
    conversation.className='home-conversation';
    const promptsSection=document.createElement('div');
    promptsSection.className='home-chat-prompts';
    section.className='home-chat';
    section.setAttribute('aria-label','告诉助手想拍什么');
    welcome.before(conversation);
    conversation.append(welcome,promptsSection);
    section.innerHTML='<div class="hc-body"><div class="hc-assets"></div></div>'+
      '<div class="hc-notice" role="status"></div>'+
      '<input id="homeAttachments" type="file" accept="image/*,video/*" multiple hidden>';
    promptsSection.innerHTML='<button type="button" id="homeResume" hidden>继续上次对话<span></span>'+I('next')+'</button>';
    welcome.querySelector('p').textContent='选一个发布渠道，或直接告诉助手你想拍什么。';
    const realProduct=mtStore().list.find(x=>!x.sample&&x.name?.trim());
    const ownProduct=items.find(x=>x.name?.trim()&&media[x.m]?.original<0&&!isSample(x));
    const product=realProduct||ownProduct;
    const askName=product?.name?.trim();
    const quick=document.createElement('div');
    quick.className='hc-suggestions';
    quick.innerHTML='<div class="hc-suggestion-title">'+(askName?'今日营销建议':'今天想做什么？')+'</div>'+
      (askName?'<p>根据本店已录入商品推荐：<strong>'+esc(askName)+'</strong>。活动、价格和库存请核实。</p>':'<p>先从一条商品或服务介绍开始，使用本店照片或实拍视频。</p>')+
      '<div class="hc-suggestion-actions"><button type="button" data-suggest="mt">快速制作美团视频</button><button type="button" data-suggest="tv">快速制作门店屏幕视频</button>'+
      '<button type="button" data-suggest="templates">行业模板库</button><button type="button" data-suggest="ad">原图广告短片</button>'+
      (activeStoreId<types.length?'':'<button type="button" data-suggest="products">管理商品</button>')+'</div>';
    promptsSection.append(quick);
    quick.onclick=e=>{
      const action=e.target.closest('[data-suggest]')?.dataset.suggest;
      if(!action||draft.busy)return;
      if(action==='products'){go('store-products');return}
      if(action==='templates'){showPatterns();return}
      if(action==='ad'){localAd();return}
      const text=input.value.trim();
      const ids=draft.ids.slice();
      draft.text='';draft.ids=[];
      conversationFlow.start(text,'',ids,{channel:action,subject:text?'':askName});
    };
    const advice=find('.v3-advice');
    const adviceTitle=advice.querySelector('.v3-advice-top b');
    adviceTitle.lastChild.textContent=' AI 拍摄建议';
    const adviceAction=find('#startAdvice');
    adviceAction.textContent='采用拍摄建议';
    find('#enterTemplates').hidden=true;
    const quickTools=find('.quickblock');
    const materials=find('.v3-hometemplate');
    const toolsPanel=document.createElement('div');
    toolsPanel.className='home-tools';
    quickTools.before(toolsPanel);
    toolsPanel.append(quickTools,materials);
    quickTools.querySelector('.v3-label').textContent='创作工具';
    find('.nav').before(section);
    find('.hc-body').append(composer);
    send.insertAdjacentHTML('beforebegin',speechInput.button());
    const mic=find('.speech-launch');
    mic.onclick=()=>speechInput.open(input,send);
    const picker=find('#homeAttachments'),assets=find('.hc-assets'),notice=find('.hc-notice');
    const resume=find('#homeResume');
    const pending=conversationFlow.pending();
    resume.querySelector('span').textContent=pending;
    resume.onclick=()=>conversationFlow.resume();
    input.value=draft.text;
    input.placeholder='说说今天想拍什么…';
    input.maxLength=500;
    add.title='添加 1–3 份照片或视频';
    send.setAttribute('aria-label','发送');
    send.innerHTML='<span class="hc-send-label">发送</span>'+send.innerHTML;
    function sync(){
      const blank=!input.value.trim()&&!draft.ids.length;
      resume.hidden=!pending||!blank||draft.busy;
      add.disabled=draft.busy||draft.ids.length===3;
      send.disabled=draft.busy;
      mic.disabled=draft.busy;
      adviceAction.disabled=draft.busy;
    }
    function draw(){
      assets.innerHTML=draft.ids.map((id,i)=>{
        const m=media[id];
        return '<div class="hc-item"><img alt="" src="'+esc(m.poster)+'"><span>'+(m.video?'视频':'照片')+' '+(i+1)+'</span>'+
          '<button type="button" aria-label="移除第 '+(i+1)+' 份素材" data-home-remove="'+i+'">'+I('close')+'</button></div>';
      }).join('');
      sync();
    }
    function submit(text){
      if(draft.busy||activeStoreId!==branch)return;
      if(!text.trim()&&!draft.ids.length){
        notice.textContent='说说想宣传什么，也可以先添加照片或视频。';
        input.focus();return;
      }
      const ids=draft.ids.slice();
      if(text===input.value)draft.text='';
      draft.ids=[];
      startVideoChat(text.trim(),'',ids);
    }
    input.oninput=()=>{draft.text=input.value;if(!draft.busy)notice.textContent='';sync()};
    input.onkeydown=e=>{
      if(e.key==='Enter'&&!e.isComposing&&e.keyCode!==229){e.preventDefault();submit(input.value)}
    };
    send.onclick=()=>submit(input.value);
    adviceAction.onclick=()=>{
      if(draft.busy)return;
      const text=input.value.trim(),ids=draft.ids.slice();
      if(!text&&!ids.length&&pending)return conversationFlow.resume(true);
      draft.text='';draft.ids=[];
      conversationFlow.start(text,'',ids,{channel:ids.length&&ids.every(id=>!media[id].video)&&route==='flash'?'tv':mode==='tv'?'tv':'mt',subject:text?'':askName,advice:true});
    };
    find('[data-start=video]').onclick=()=>{
      if(draft.busy)return;
      aiVideoFlow.open(input.value.trim()||askName||'',media[draft.ids.find(id=>!media[id].video)]?.file);
    };
    const localAd=()=>{
      if(draft.busy)return;
      if(draft.ids.some(id=>media[id].video)){notice.textContent='图生视频使用照片，请先移除视频，或选择智能成片。';return}
      const text=input.value.trim(),ids=draft.ids.slice();
      draft.text='';draft.ids=[];
      conversationFlow.start(text,'photo',ids,{channel:'tv',subject:text?'':askName,photoAd:true});
    };
    assets.onclick=e=>{
      const btn=e.target.closest('[data-home-remove]');
      if(!btn)return;
      draft.ids.splice(Number(btn.dataset.homeRemove),1);
      if(!draft.busy)notice.textContent='';
      draw();add.focus({preventScroll:true});
    };
    add.onclick=()=>picker.click();
    // A workspace refresh may replace the shadow DOM during an upload.
    section.onAssetsReady=errors=>{
      notice.textContent=errors.join(' ');
      draw();
      const count=find('.v3-hometemplate small');
      if(count)count.textContent=ownClips().length+' 项实拍 · 上传和复用';
    };
    picker.onchange=async()=>{
      const files=Array.from(picker.files||[]);
      picker.value='';
      if(!files.length||draft.busy||activeStoreId!==branch)return;
      if(files.length+draft.ids.length>3){
        notice.textContent='每条短片最多添加 3 份素材，还能选 '+(3-draft.ids.length)+' 份。';return;
      }
      draft.busy=true;
      notice.textContent='正在读取素材…';sync();
      const errors=[];
      for(const file of files){
        if(branch!==activeStoreId)break;
        try{draft.ids.push(await readShopAsset(file))}
        catch(error){errors.push(error.message)}
      }
      draft.busy=false;
      localWorkspace.schedule();
      if(activeStoreId===branch)find('.home-chat')?.onAssetsReady?.(errors);
    };
    draw();
  }
  return {install};
})();
