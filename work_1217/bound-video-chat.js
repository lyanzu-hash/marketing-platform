const boundVideoChat = (() => {
  const openSessions = new WeakSet();
  const canShow = () => page === 'edit' && !conversationFlow.active();

  function mount(session, scroll = false) {
    main.classList.remove('bound-chat-open');
    main.querySelector('.bound-video-conversation')?.remove();
    if (!canShow() || !openSessions.has(session)) return;
    const view = homeFind('#view');
    const position = view.scrollTop;
    const section = document.createElement('section');
    section.className = 'dialogue bound-video-conversation';
    section.setAttribute('aria-label','视频创作对话');
    section.innerHTML = '<div class="bound-chat-heading">'+
      '<div><h1>继续对话</h1><p>'+esc(session.source?.name.trim()||'当前视频')+'</p></div>'+
      '<button type="button" class="btn" data-bound-chat="close">'+I('back')+'回到视频</button></div>'+
      '<div class="bound-chat-messages">'+session.messages.map((message,index)=>{
        const user = message.role === 'user';
        const latestReply = !user && index === session.messages.length-1;
        return '<div class="bound-chat-turn '+(user?'by-user':'by-assistant')+'"'+(latestReply?' role="status"':'')+'>'+
          '<span class="bound-chat-sender">'+(user?'你':'商家营销助手')+'</span>'+
          '<p class="dialogue-'+(user?'user':'assistant')+'">'+esc(message.text)+'</p></div>';
      }).join('')+'</div>';
    main.prepend(section);
    main.classList.add('bound-chat-open');
    syncButton();
    if (scroll) view.scrollTop=view.scrollHeight;
    else view.scrollTop=position;
  }

  function syncButton() {
    const button = videoChatDock.querySelector('[data-bound-chat="toggle"]');
    if (!button) return;
    const shown = main.classList.contains('bound-chat-open');
    button.textContent=shown?'回到视频':'对话记录';
    button.setAttribute('aria-expanded',String(shown));
  }

  function show(session) {
    if (!canShow()) return;
    if (playing) togglePlay();
    openSessions.add(session);
    mount(session,true);
  }

  function close(session) {
    openSessions.delete(session);
    mount(session);
    syncButton();
    homeFind('#view').scrollTop=0;
  }

  function update(session, action = session.feedbackAction) {
    if (!canShow()) return;
    const anchor = videoChatDock.querySelector('.video-chat-compose');
    if (!anchor) return;
    videoChatDock.querySelector('.bound-chat-feedback')?.remove();
    if (openSessions.has(session)) mount(session,true);
    if (!session.feedback) return;
    const row = document.createElement('div');
    row.className = 'bound-chat-feedback';
    row.setAttribute('role','status');
    const text = document.createElement('span');
    text.textContent=session.feedback;
    row.append(text);
    if (session.bound && ['voice','video'].includes(action)) {
      const button=document.createElement('button');
      button.type='button';
      button.textContent=action==='voice'?'编辑口播与配音':'查看当前视频';
      button.onclick=()=>{
        if (currentVideoConsultation()!==session) return;
        if (action==='voice') openSpeaker();
        else {
          if (openSessions.has(session)) close(session);
          if (step!==2) phase(2);
          else main.querySelector('[data-act="export"]')?.scrollIntoView({block:'nearest'});
        }
      };
      row.append(button);
    }
    anchor.before(row);
  }

  document.addEventListener('click', event => {
    const button=event.target.closest('[data-bound-chat]');
    if (!button || !canShow()) return;
    const session=currentVideoConsultation();
    if (button.dataset.boundChat==='close'||openSessions.has(session)) close(session);
    else show(session);
  });

  function restore() {
    if (canShow()) mount(currentVideoConsultation());
    else main.classList.remove('bound-chat-open');
    syncButton();
  }

  return {restore, show, syncButton, update};
})();
