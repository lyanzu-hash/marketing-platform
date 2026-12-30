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
    const actions='<div class="hc-suggestion-actions">'+
      '<button type="button" data-suggest="mt">快速制作美团视频</button>'+
      '<button type="button" data-suggest="tv">快速制作门店屏幕视频</button>'+
      '<button type="button" data-suggest="products">管理商品</button></div>';
    quick.innerHTML='<div class="hc-suggestion-title">'+(askName?'今日营销建议':'今天想做什么？')+'</div>'+
      (askName?'<p>根据本店已录入商品推荐：<strong>'+esc(askName)+'</strong>。活动、价格和库存请核实。</p>':'<p>先从一条商品或服务介绍开始，使用本店照片或实拍视频。</p>')+
      actions;
    promptsSection.append(quick);
    const historyBar=document.createElement('div');
    historyBar.style.cssText='display:flex;gap:18px;margin:10px 4px;align-items:center';
    for(const [kind,label] of [['chat','历史对话'],['photo','精修记录']]){
      const button=document.createElement('button');
      button.type='button';button.dataset.archive=kind;button.textContent=label;
      button.style.cssText='font:600 14px system-ui;color:#155dc3;background:transparent;border:none;cursor:pointer;padding:7px 3px';
      button.onclick=()=>localWorkspace.openHistory(kind,id=>{
        if(!draft.ids.includes(id)&&draft.ids.length<20)draft.ids.push(id);
        draw();notice.textContent=draft.ids.includes(id)?'已添加精修图，可直接发送。':'已满 20 张，请先移除一张。';
      });
      historyBar.append(button);
    }
    promptsSection.append(historyBar);
    if(onlineConsultation.codex){
      const control=document.createElement('label');
      control.style.cssText='display:flex;gap:8px;align-items:center;font-size:12px;color:#395a80;margin:7px 8px;line-height:1.45';
      control.innerHTML='<input type="checkbox" data-codex-consent style="width:17px;height:17px;flex:none"><span><b>'+(window.TRIAL_USER?.deepseek_text?'DeepSeek Flash':'Codex')+' 识图与对话</b> · '+onlineConsultation.notice+'</span>';
      const toggle=control.querySelector('input');
      toggle.checked=onlineConsultation.enabled();
      toggle.onchange=()=>onlineConsultation.enable(toggle.checked);
      section.append(control);
    }
    quick.onclick=e=>{
      const action=e.target.closest('[data-suggest]')?.dataset.suggest;
      if(!action||draft.busy)return;
      if(action==='products'){go('store-products');return}
      const text=input.value.trim();
      if(draft.ids.length>3)return choose(false,true,()=>quick.querySelector('[data-suggest='+action+']').click());
      const ids=draft.ids.slice();
      draft.text='';draft.ids=[];
      conversationFlow.start(text,'',ids,{channel:action,explicit:true,subject:text?'':askName});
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
    add.title='添加最多 20 张照片或 3 份混合素材';
    send.setAttribute('aria-label','发送');
    send.innerHTML='<span class="hc-send-label">发送</span>'+send.innerHTML;
    function sync(){
      const blank=!input.value.trim()&&!draft.ids.length;
      resume.hidden=!pending||!blank||draft.busy;
      add.disabled=draft.busy||draft.ids.length>=(draft.ids.some(id=>media[id].video)?3:20);
      send.disabled=draft.busy;
      mic.disabled=draft.busy;
      adviceAction.disabled=draft.busy;
    }
    function choose(edit,auto,after){
      const pool=draft.ids;
      photoBatch.open(pool,input.value.trim()||askName||'',chosen=>{
        draft.ids=chosen;draw();
        notice.textContent='已选 '+chosen.length+' 张视频参考图，其他图片保留在素材库。';
        if(after)after();
      },{edit,auto,refresh:()=>{if(draft.ids===pool)draw()},label:after?'确认并继续':'用于视频'});
    }
    function draw(){
      assets.innerHTML=draft.ids.map((id,i)=>{
        const m=media[id];
        return '<div class="hc-asset"><div class="hc-item"><img alt="" src="'+esc(m.poster)+'"><span>'+(m.video?'视频':productRetouch.edited(id)?'已精修':'照片')+' '+(i+1)+'</span>'+
          '<button type="button" aria-label="移除第 '+(i+1)+' 份素材" data-home-remove="'+i+'">'+I('close')+'</button></div>'+
          (m.video?'':'<button type="button" class="hc-edit" data-edit="'+i+'">'+(productRetouch.edited(id)?'重新精修':'AI 商品精修')+'</button>')+'</div>';
      }).join('');
      if(draft.ids.length>1&&!draft.ids.some(id=>media[id].video)){
        assets.insertAdjacentHTML('afterbegin','<div class="hc-many"><b>'+draft.ids.length+' / 20 张</b><button type="button" data-batch>批量精修</button><button type="button" data-rank>AI 自动选图</button></div>');
        assets.insertAdjacentHTML('beforeend','<small>AI 选图会分析所有缩略图和拍摄需求，可能计费。'+(draft.ids.length>3?'发送时将先选图，确认后继续。':'')+'</small>');
      }else if(director.live()&&draft.ids.length)assets.insertAdjacentHTML('beforeend','<small>发送后，AI 会分析所选图片的缩略图。</small>');
      sync();
    }
    function submit(text){
      if(draft.busy||activeStoreId!==branch)return;
      if(draft.ids.length>3)return choose(false,true,()=>submit(text));
      if(!text.trim()&&!draft.ids.length){
        notice.textContent='说说想宣传什么，也可以先添加照片或视频。';
        input.focus();return;
      }
      const ids=draft.ids.slice();
      if(text===input.value)draft.text='';
      draft.ids=[];
      conversationFlow.start(text.trim(),'',ids,{channel:'mt',subject:text?'':askName});
    }
    input.oninput=()=>{draft.text=input.value;if(!draft.busy)notice.textContent='';sync()};
    input.onkeydown=e=>{
      if(e.key==='Enter'&&!e.isComposing&&e.keyCode!==229){e.preventDefault();submit(input.value)}
    };
    send.onclick=()=>submit(input.value);
    adviceAction.onclick=()=>{
      if(draft.busy)return;
      if(draft.ids.length>3)return choose(false,true,()=>adviceAction.click());
      const text=input.value.trim(),ids=draft.ids.slice();
      if(!text&&!ids.length&&pending)return conversationFlow.resume(true);
      draft.text='';draft.ids=[];
      conversationFlow.start(text,'',ids,{channel:ids.length&&ids.every(id=>!media[id].video)&&route==='flash'?'tv':mode==='tv'?'tv':'mt',subject:text?'':askName,advice:true});
    };
    find('[data-start=video]').onclick=()=>{
      if(draft.busy)return;
      if(draft.ids.length>3)return choose(false,true,()=>submit(input.value));
      aiVideoFlow.open(input.value.trim()||askName||'',media[draft.ids.find(id=>!media[id].video)]?.file);
    };
    assets.onclick=e=>{
      if(draft.busy)return;
      if(e.target.closest('[data-batch]'))return choose(true,false);
      if(e.target.closest('[data-rank]'))return choose(false,true);
      const edit=e.target.closest('[data-edit]');
      if(edit)return productRetouch.open(draft.ids,+edit.dataset.edit,()=>{
        draw();notice.textContent='已更新视频参考图，发送后继续制作。';
      });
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
      if(director.live()&&files.some(file=>!file.type.startsWith('image/'))){
        notice.textContent='请上传静态图片。';return;
      }
      const mixed=draft.ids.some(id=>media[id].video)||files.some(f=>f.type.startsWith('video/'));
      const max=mixed?3:20;
      if(files.length+draft.ids.length>max){
        notice.textContent=(mixed?'含视频时最多 3 份素材':'最多 20 张照片')+'，还可添加 '+Math.max(0,max-draft.ids.length)+' 份。';return;
      }
      draft.busy=true;
      notice.textContent='正在读取素材…';sync();
      const errors=[];
      for(const file of files){
        if(branch!==activeStoreId)break;
        notice.textContent='正在读取第 '+(files.indexOf(file)+1)+' / '+files.length+' 份素材…';
        try{draft.ids.push(await readShopAsset(file))}
        catch(error){errors.push(error.message)}
      }
      draft.busy=false;
      localWorkspace.schedule();
      if(activeStoreId===branch)find('.home-chat')?.onAssetsReady?.(errors);
    };
    if(director.live()){
      picker.accept='image/*';add.title='添加最多 20 张参考图';
      input.placeholder='上传最多 20 张参考图，或说说你的创作想法…';
      mic.style.setProperty('display','none','important');
      welcome.querySelector('p').textContent='说说你想主推什么，AI 帮你写文案、想拍法。';
      quick.innerHTML='<div class="hc-live-title"><span>视频准备在哪儿播放？</span><button type="button" class="hc-help" aria-expanded="false" aria-controls="hc-info">使用说明</button></div>'+
        '<p>选好播放场景，AI 会推荐合适的画面比例和时长。</p>'+
        actions;
      quick.insertAdjacentHTML('beforeend','<div id="hc-info" hidden>点开「本店 AI 建议」后，AI 会根据行业、商品名称、素材数量和播放偏好推荐拍法。发送消息时，对话和所选图片的缩略图会交给 OpenAI 分析。生成视频前会显示预计费用，确认后才会提交。</div>');
      const help=quick.querySelector('.hc-help'),info=quick.querySelector('#hc-info');
      help.onclick=()=>{info.hidden=!info.hidden;help.setAttribute('aria-expanded',String(!info.hidden))};
      const videoEntry=find('[data-start=video]');
      if(videoEntry)videoEntry.onclick=()=>{if(draft.ids.length||input.value.trim())submit(input.value);else picker.click()};
    }
    find('.store-sample')?.remove();
    digitalPeople.install(root);
    industryGallery.mount(root,advice,(description,ids=[])=>{
      if(draft.busy||branch!==activeStoreId)return;
      const text=input.value.trim();
      if(text.length+description.length+1>input.maxLength){
        notice.textContent='请先精简输入内容，再添加拍摄建议。';return;
      }
      if(!draft.ids.length&&ids.length){
        draft.ids=ids.filter(id=>media[id]?.branch===branch&&media[id].original<0&&!media[id].video).slice(0,3);
        draw();
      }
      input.value=(text?text+' ':'')+description;
      input.dispatchEvent(new Event('input'));
      notice.textContent=draft.ids.length?'已填入拍摄建议，请核对参考图后发送。':'已填入镜头安排，可补充商品信息或添加参考图。';
      input.focus();
    });

    draw();
  }
  return {install};
})();
