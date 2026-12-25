/* Account controls for the authenticated trial page. */
(() => {
  'use strict';
  const uid = window.TRIAL_USER?.id;
  if (!uid) return;
  const inVideoEditor = Boolean(document.querySelector('meta[name="merchant-workspace"]'));

  const escape = value => String(value).replace(/[&<>"']/g, ch =>
    ({'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'})[ch]);
  const cost = fen => fen == null ? '未设置单价' : '¥' + (fen / 100).toFixed(2);
  const role = user => user.role === 'admin' ? '管理员' : '商家';
  const expiry = seconds => new Date(seconds * 1000).toLocaleString('zh-CN', {
    timeZone: 'Asia/Shanghai', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false
  });

  class SessionChanged extends Error {}
  async function request(name, body) {
    const headers = {'X-Trial-User': uid};
    const options = {headers, cache: 'no-store'};
    if (body !== undefined) {
      headers['Content-Type'] = 'application/json';
      options.method = 'POST';
      options.body = JSON.stringify(body);
    }
    let response;
    try { response = await fetch('/api/trial/' + name, options); }
    catch { throw new Error('暂时无法连接服务，请稍后重试'); }
    if (response.status === 401) throw new SessionChanged();
    const data = await response.json().catch(() => null);
    if (!response.ok || !data) throw new Error(data?.error || '服务暂时不可用，请稍后重试');
    return data;
  }

  function meter(label, used, limit) {
    if (limit === -1) return `<div class="tr-meter"><div class="tr-row"><b>${label}</b><small>不限次数</small></div><div>今日已用 <strong>${used}</strong> 次</div></div>`;
    const remaining = Math.max(0, limit - used);
    const note = !limit ? '已关闭' : !remaining ? '已达上限' : '还可用 ' + remaining + ' 次';
    return `<div class="tr-meter">
      <div class="tr-row"><b>${label}</b><small>${note}</small></div>
      <div><strong>${used}</strong> / ${limit} 次</div>
      <progress aria-label="${label}" max="${limit || 1}" value="${Math.min(used, limit)}"></progress>
    </div>`;
  }

  function account(user) {
    return `<section class="tr-block">
      <div class="tr-row">
        <h3>${escape(user.username)}</h3><span class="tr-role">${role(user)}</span>
      </div>
      <h4>今日用量</h4>
      ${meter(inVideoEditor ? '服务端制作' : '本地制作', user.local_used, user.local_limit)}
      ${meter('AI 调用', user.ai_used, user.ai_limit)}
      <div class="tr-row tr-cost"><b>今日估算成本</b><strong>${cost(user.cost_fen)}</strong></div>
      <p>${inVideoEditor ? '浏览器内剪辑和导出不占用服务端额度。' : ''}每天北京时间 0 点重置。一次制作可能多次调用 AI，成本按配置的调用单价估算，仅供参考。</p>
    </section>
    <details class="tr-block tr-change">
      <summary>修改密码</summary>
      <form method="post" id="tr-change">
        <input type="hidden" name="username" value="${escape(user.username)}" autocomplete="username">
        <label>当前密码<input required name="old_password" type="password" autocomplete="current-password"></label>
        <label>新密码<input required name="new_password" type="password" autocomplete="new-password" placeholder="请设置 8–128 位密码"></label>
        <label>确认新密码<input required name="confirm" type="password" autocomplete="new-password"></label>
        <div class="tr-error" role="alert"></div>
        <button class="tr-primary" type="submit">保存并重新登录</button>
      </form>
    </details>
    <div class="tr-error" id="tr-logout-error" role="alert"></div>
    <button type="button" id="tr-logout">退出登录</button>`;
  }

  function summary(users) {
    const sum = key => users.reduce((n, u) => n + u[key], 0);
    const fees = users.some(u => u.cost_fen == null) ? null : sum('cost_fen');
    return `<div class="tr-row"><h3>今日汇总</h3><small>已启用 ${users.filter(u => u.enabled).length} / ${users.length} 个账号</small></div>
      <div class="tr-stats">
        <div>${inVideoEditor ? '服务端制作' : '本地制作'}<strong>${sum('local_used')} 次</strong></div>
        <div>AI 调用<strong>${sum('ai_used')} 次</strong></div>
        <div>估算成本<strong>${cost(fees)}</strong></div>
      </div>
      <p>含管理员与已停用账号的当日用量，每天北京时间 0 点重置。估算成本仅供参考。</p>`;
  }

  function userRow(u) {
    const self = u.id === uid;
    const counts = (used, limit) => used + ' / ' + (limit === -1 ? '不限' : limit);
    const limit = (title, key) =>
      `<label>${title}<input name="${key}" type="number" min="${(self || u.lan_ai) && key === 'ai_limit' ? -1 : 0}" max="1000000" step="1" required value="${u[key]}"></label>`;
    return `<summary>
        <span class="tr-row"><b>${escape(u.username)}${self ? '（我）' : ''}</b>
          <span class="tr-status ${u.enabled ? '' : 'tr-off'}">${u.enabled ? '已启用' : '已停用'}</span>
        </span>
        <small>${inVideoEditor ? '服务端' : '本地'} ${counts(u.local_used, u.local_limit)}　AI ${counts(u.ai_used, u.ai_limit)}　估算成本 ${cost(u.cost_fen)}</small>
      </summary>
      <form method="post">
        <div class="tr-limits">${limit(inVideoEditor ? '服务端每日上限' : '本地每日上限', 'local_limit')}${limit('AI 每日上限', 'ai_limit')}</div>
        <small>每日上限可设为 0–1000000 次，设为 0 即关闭该项。${(self || u.lan_ai) ? 'AI 上限填 -1 表示不限次数，模型服务仍按实际调用计费。' : ''}</small>
        <div class="tr-row">
          <label class="tr-check"><input type="checkbox" name="enabled" ${u.enabled ? 'checked' : ''} ${self ? 'disabled' : ''}>启用账号</label>
          <button type="submit" class="tr-primary">保存设置</button>
        </div>
        <div class="tr-error" role="alert"></div>
      </form>`;
  }

  async function leave(name, body) {
    let saved;
    try { saved = await window.flushTrialWorkspace?.(); } catch { saved = false; }
    if (saved === false) {
      const action = name === 'password' ? '修改密码并退出' : '退出登录';
      if (!window.confirm('最新内容可能尚未保存，仍要' + action + '吗？')) return;
    }
    await request(name, body);
    window.leaveTrialWorkspace?.();
    location.replace('/');
  }

  window.openTrialAccount = async function openTrialAccount(host,back) {
    if (document.getElementById('tr-modal')) return;
    const dialog = document.createElement(host?'section':'dialog');
    dialog.className = host?'trial tr-modal tr-page':'trial tr-modal';
    dialog.id = 'tr-modal';
    dialog.setAttribute('aria-labelledby', 'tr-heading');
    dialog.innerHTML = `<header>
      <h2 id="tr-heading">账号与用量</h2>
      <button type="button" aria-label="关闭" id="tr-close">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6L18 18M6 18L18 6"/></svg>
      </button>
    </header><div class="tr-content"><p role="status">正在读取账号信息…</p></div>`;
    const find = selector => dialog.querySelector(selector);
    const content = find('.tr-content');
    const reload = () => location.replace('/');
    if(host){
      const button=find('#tr-close');
      button.textContent='返回';button.setAttribute('aria-label','返回上一页');
      button.onclick=back;
      host.replaceChildren(dialog);
    }else{
    find('#tr-close').onclick = () => dialog.close();
    dialog.onclose = () => dialog.remove();
    document.body.appendChild(dialog);
    dialog.showModal();
    }

    function failure(error, target) {
      if (error instanceof SessionChanged) {
        content.innerHTML = '<p>登录已失效或账号已切换，请重新登录。</p><button type="button" class="tr-primary">重新登录</button>';
        content.querySelector('button').onclick = reload;
        return;
      }
      target.textContent = error.message;
    }

    async function perform(button, target, task) {
      if (button.disabled) return;
      target.textContent = '';
      button.disabled = true;
      try { await task(); }
      catch (error) { failure(error, target); }
      finally { button.disabled = false; }
    }

    function showAccount(user) {
      if (user.id !== uid || !user.enabled) throw new SessionChanged();
      Object.assign(window.TRIAL_USER, user);
      const view = find('#tr-account');
      view.innerHTML = account(user);
      view.firstElementChild.classList.add("tr-usage");
      if (window.TRIAL_USER.online_materials && user.ai_limit) {
        const link = document.createElement('a');
        link.href = '/online-materials';
        link.className = 'tr-secondary';
        link.textContent = '在线素材制作';
        view.prepend(link);
      }
      if (inVideoEditor && window.merchantCloud) {
        const cloud=document.createElement('section');
        cloud.className='tr-block';
        cloud.innerHTML='<div class="tr-row"><h3>跨设备同步</h3><button type="button" class="tr-secondary" data-cloud="refresh">刷新</button></div>'+
          '<p id="tr-cloud-meta" role="status">读取云端备份…</p>'+
          '<small>将当前所有门店工程、素材及历史记录备份到账号云端（最多80 MiB）。恢复会替换本机工作区，不包含已下载的成片文件。</small>'+
          '<div class="tr-cloud-buttons"><button class="tr-primary" type="button" data-cloud="upload">同步到云端</button>'+
          '<button class="tr-secondary" type="button" data-cloud="restore">恢复到本机</button>'+
          '<button class="tr-secondary" type="button" data-cloud="remove">删除云端备份</button></div>'+
          '<p id="tr-cloud-message" role="status"></p><a href="/privacy" target="_blank" rel="noopener">试用服务与隐私说明</a>';
        view.prepend(cloud);
        const meta=cloud.querySelector('#tr-cloud-meta'),message=cloud.querySelector('#tr-cloud-message');
        let cloudRunning=false;
        async function refreshCloud(){
          const result=await window.merchantCloud.meta();
          meta.textContent=result.size?'云端版本 '+result.version+' · '+expiry(result.updated)+' · '+(result.size/1048576).toFixed(2)+' MiB':'尚无云端备份';
          cloud.querySelector('[data-cloud=restore]').disabled=!result.size;
          cloud.querySelector('[data-cloud=remove]').disabled=!result.size;
        }
        cloud.onclick=async event=>{
          const btn=event.target.closest('[data-cloud]');
          if(!btn||cloudRunning||btn.disabled)return;
          const op=btn.dataset.cloud;
          if(op==='upload'&&!window.confirm('同意将全部门店工程和其中的素材上传到试用服务器？'))return;
          if(op==='restore'&&!window.confirm('恢复会替换当前浏览器工作区。未同步内容可能丢失，请先另存重要工程和成片。继续吗？'))return;
          if(op==='remove'&&!window.confirm('删除云端工程备份？本机副本和历史服务端任务不会删除。'))return;
          cloudRunning=true;cloud.querySelectorAll('button').forEach(b=>b.disabled=true);message.textContent='正在处理，请勿关闭页面…';
          try{
            if(op==='upload')await window.merchantCloud.upload();
            if(op==='restore'){await window.merchantCloud.restore();return;}
            if(op==='remove')await window.merchantCloud.remove();
            await refreshCloud();
            message.textContent=op==='upload'?'已同步到云端。':op==='remove'?'云端备份已删除。':'已刷新。';
          }catch(error){message.textContent=error.message;}
          finally{cloudRunning=false;cloud.querySelectorAll('button').forEach(b=>b.disabled=false);refreshCloud().catch(()=>{});}
        };
        refreshCloud().catch(error=>{meta.textContent=error.message});
      }
      const logout = find('#tr-logout');
      logout.onclick = () => perform(logout, find('#tr-logout-error'), () => leave('logout', {}));
      const form = find('#tr-change');
      form.onsubmit = event => {
        event.preventDefault();
        const {old_password, new_password, confirm} = form.elements;
        const password = new_password.value;
        perform(form.querySelector('button'), form.querySelector('[role=alert]'), async () => {
          const n = Array.from(password).length;
          if (n < 8 || n > 128 || !password.trim()) throw new Error('密码需为 8–128 位，且不能全为空格');
          if (password !== confirm.value) throw new Error('两次输入的新密码不一致');
          await leave('password', {old_password: old_password.value, new_password: password});
        });
      };
    }

    function enableAdmin() {
      const admin = find('#tr-admin');
      admin.innerHTML = `<section class="tr-block" id="tr-stats"></section>
        <section class="tr-block"><div class="tr-row"><h3>运行状态</h3><button class="tr-secondary" type="button" id="tr-health-refresh">刷新</button></div><p id="tr-health" role="status">读取运行状态…</p></section>
        <section class="tr-block">
          <div class="tr-row"><h3>邀请商家</h3><button type="button" class="tr-secondary" id="tr-invite-btn">生成邀请码</button></div>
          <div id="tr-code" hidden>
            <div class="tr-row"><textarea readonly rows="2" aria-label="邀请码" spellcheck="false"></textarea><button type="button" class="tr-secondary">复制</button></div>
            <small></small>
            <p role="status"></p>
          </div>
          <div class="tr-error" role="alert" id="tr-invite-error"></div>
        </section>
        <section class="tr-block">
          <div class="tr-row"><h3>账号管理</h3><button type="button" class="tr-secondary" id="tr-refresh">刷新用量</button></div>
          <input id="tr-search" type="search" placeholder="搜索账号" aria-label="搜索账号">
          <div class="tr-error" role="alert" id="tr-list-error"></div>
          <div id="tr-users"></div>
          <p id="tr-empty" hidden>未找到匹配的账号</p>
        </section>`;

      const health=find('#tr-health');
      const healthRefresh=find('#tr-health-refresh');
      async function loadHealth(){
        const data=await request('health');
        health.textContent='磁盘剩余 '+data.disk_free_mib+' MiB · 视频工具 '+(data.ffmpeg&&data.font?'可用':'需检查')+
          ' · 排队 '+data.jobs.queued+' · 制作中 '+data.jobs.running+' · 已完成 '+data.jobs.completed+' · 失败 '+data.jobs.failed+
          ' · 外部模型 '+(data.ai_enabled?'已开启':'未开启')+' · 平台每日AI上限 '+(data.global_ai_limit??'未设置')+
          (data.disk_free_mib<384?' · 磁盘告警：请尽快清理或扩容':'');
      }
      healthRefresh.onclick=()=>perform(healthRefresh,health,loadHealth);
      loadHealth().catch(error=>failure(error,health));
      const invite = find('#tr-invite-btn');
      const code = find('#tr-code textarea');
      const notice = find('#tr-code p');
      invite.onclick = () => perform(invite, find('#tr-invite-error'), async () => {
        const result = await request('invite', {});
        code.value = result.link || result.code;
        if(result.qr){
          let qr=find('#tr-code img');
          if(!qr){qr=document.createElement('img');qr.alt='手机扫码注册';qr.width=180;find('#tr-code').append(qr)}
          qr.src=result.qr;
          code.setAttribute('aria-label','局域网邀请链接');
        }
        notice.textContent = '';
        find('#tr-code').hidden = false;
        find('#tr-code small').textContent = '仅可使用一次，北京时间 ' + expiry(result.expires) + ' 前有效。离开页面前请复制保存。';
        invite.textContent = '再生成一个';
      });
      code.onclick = () => code.select();
      find('#tr-code button').onclick = async () => {
        try {
          await navigator.clipboard.writeText(code.value);
          notice.textContent = code.value.includes('#invite=')?'邀请链接已复制':'邀请码已复制';
        } catch {
          code.focus();
          code.select();
          code.setSelectionRange(0, code.value.length);
          notice.textContent = '已选中邀请码，请手动复制';
        }
      };

      const search = find('#tr-search');
      const stats = find('#tr-stats');
      const list = find('#tr-users');
      const refresh = find('#tr-refresh');
      let users = [];

      function filter() {
        const query = search.value.toLowerCase().trim();
        let any = false;
        users.forEach((user, i) => {
          const matched = user.username.toLowerCase().includes(query);
          list.children[i].hidden = !matched;
          if (matched) any = true;
        });
        find('#tr-empty').hidden = any;
      }
      search.oninput = filter;

      function renderRow(row, i) {
        const user = users[i];
        row.innerHTML = userRow(user);
        const form = row.querySelector('form');
        const save = form.querySelector('button');
        form.oninput = () => { save.textContent = '保存设置'; };
        form.onsubmit = event => {
          event.preventDefault();
          const {enabled, local_limit, ai_limit} = form.elements;
          if (user.enabled && !enabled.checked && !window.confirm('确定停用账号“' + user.username + '”吗？')) return;
          perform(save, form.querySelector('[role=alert]'), async () => {
            const result = await request('user', {
              id: user.id, enabled: enabled.checked,
              local_limit: local_limit.valueAsNumber, ai_limit: ai_limit.valueAsNumber
            });
            if (!row.isConnected) return;
            users[i] = result.user;
            if (user.id === uid) showAccount(result.user);
            stats.innerHTML = summary(users);
            renderRow(row, i);
            row.querySelector('button').textContent = '已保存';
          });
        };
      }

      refresh.onclick = () => perform(refresh, find('#tr-list-error'), async () => {
        if (!users.length) stats.textContent = '正在读取用量…';
        try {
          const result = await request('users');
          users = result.users;
          const me = users.find(u => u.id === uid);
          if (!me) throw new SessionChanged();
          showAccount(me);
          stats.innerHTML = summary(users);
          list.replaceChildren();
          users.forEach((_, i) => {
            const row = document.createElement('details');
            renderRow(row, i);
            list.appendChild(row);
          });
          filter();
        } finally {
          if (!users.length) stats.textContent = '暂无汇总数据';
        }
      });

      const mine = find('#tr-mine-tab');
      const manage = find('#tr-admin-tab');
      function switchTab(isAdmin) {
        mine.setAttribute('aria-pressed', String(!isAdmin));
        manage.setAttribute('aria-pressed', String(isAdmin));
        find('#tr-account').hidden = isAdmin;
        admin.hidden = !isAdmin;
        content.scrollTop = 0;
        if (isAdmin && !users.length) refresh.click();
      }
      find('nav').hidden = false;
      manage.onclick = () => switchTab(true);
      mine.onclick = () => switchTab(false);
    }

    try {
      const {user} = await request('me');
      if (!dialog.isConnected||(!host&&!dialog.open)) return;
      content.innerHTML = `<nav hidden aria-label="账号功能">
          <button type="button" id="tr-mine-tab" aria-pressed="true">我的账号</button>
          <button type="button" id="tr-admin-tab" aria-pressed="false">管理后台</button>
        </nav><div id="tr-account"></div><div id="tr-admin" hidden></div>`;
      showAccount(user);
      if (user.role === 'admin') enableAdmin();
      else { find('nav').remove(); find('#tr-admin').remove(); }
    } catch (error) {
      content.innerHTML = '<div class="tr-error" role="alert"></div><button type="button" class="tr-primary">重试</button>';
      content.querySelector('button').onclick = () => {
        dialog.remove();
        openTrialAccount(host,back);
      };
      failure(error, content.querySelector('[role=alert]'));
    }
  };
})();
