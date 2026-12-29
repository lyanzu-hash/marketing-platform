(() => {
  const q = id => document.getElementById(id);
  const value = id => q(id).value.trim();
  const owner = document.querySelector('meta[name="merchant-workspace"]').content;
  const factKeys = ['store', 'product', 'price', 'time', 'location', 'selling'];
  const disabled = new WeakSet();
  let caps = {}, script, voice, cover, selectedTimer, live;
  const previewURLs = new Set();
  for(const [key,title] of [['references','商品照片'],['mask','蒙版'],['audio','录音或视频']]){
    const input=q(key), tray=q('tray-'+key), pick=q('pick-'+key), clear=q('clear-'+key);
    if(!tray)continue;
    const urls=[];
    pick.onclick=()=>input.click();
    clear.onclick=()=>{input.value='';input.dispatchEvent(new Event('change'))};
    input.addEventListener('change',()=>{
      tray.replaceChildren();
      urls.splice(0).forEach(url=>URL.revokeObjectURL(url));
      const files=Array.from(input.files);
      clear.hidden=!files.length;
      pick.textContent=(files.length?'更换':'＋ 选择')+title;
      if(key!=='audio')q('confirmed').checked=false;
      if(files.length>4){tray.textContent='最多选择 4 张照片，请重新选择。';return}
      files.forEach((file,i)=>{
        const tag=key!=='audio'?'img':file.type.startsWith('video/')?'video':'audio';
        const el=document.createElement(tag);
        el.alt=title+' '+(i+1);
        if(tag!=='img'){el.controls=true;el.playsInline=true;el.preload='metadata'}
        el.onerror=()=>el.replaceWith(document.createTextNode('无法预览第 '+(i+1)+' 份素材，请更换文件。'));
        el.src=URL.createObjectURL(file);urls.push(el.src);tray.append(el);
      });
    });
  }

  function notice(id, message, error = false) {
    const output = q(id);
    output.textContent = message;
    output.toggleAttribute('data-error', error);
  }

  async function api(action, data, binary = false) {
    const options = {cache: 'no-store', redirect: 'error', headers: {'X-Trial-User': owner}};
    if (data !== undefined) {
      options.method = 'POST';
      options.headers['Content-Type'] = 'application/json';
      options.body = JSON.stringify(data);
    }
    const response = await fetch('/api/materials/' + action, options);
    if (response.ok) return binary ? response.blob() : response.json();
    const result = await response.json().catch(() => ({}));
    const retry = result.retry_after === undefined ? '' : '。请等待 ' + result.retry_after + ' 秒。';
    throw Error((result.error || '服务未能完成请求（' + response.status + '）') + retry);
  }

  function dataURL(file, defaultMime) {
    if (!file) throw Error('请先选择文件');
    if (defaultMime && !file.type) file = new Blob([file], {type: defaultMime});
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = () => reject(Error('无法读取文件'));
      reader.readAsDataURL(file);
    });
  }

  async function references(required, firstOnly = false) {
    const files = [...q('references').files];
    if (required && !files.length) throw Error('请先添加商品原图');
    if (files.length > 4 || files.some(file => file.size > 8 * 1024 * 1024)) {
      throw Error('最多 4 张商品原图，每张不超过 8 MiB');
    }
    return Promise.all((firstOnly ? files.slice(0, 1) : files).map(file => dataURL(file)));
  }

  function facts() {
    if (!q('confirmed').checked || !value('store') || !value('product')) {
      throw Error('请核对门店和商品资料后勾选确认');
    }
    return {...Object.fromEntries(factKeys.map(key => [key, value(key)])), confirmed: true};
  }

  function preview(blob, name) {
    const media = q(name + '-preview'), link = q(name + '-download');
    if (previewURLs.delete(link.href)) URL.revokeObjectURL(link.href);
    const url = URL.createObjectURL(blob);
    previewURLs.add(url);
    media.src = link.href = url;
    media.hidden = link.hidden = false;
  }

  function download(blob, filename) {
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = filename;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 30000);
  }

  function showText(text) {
    q('voice-text').value = text;
    notice('transcribe-status', '转写完成，口播框内的文字可以校正。');
  }

  async function list(select) {
    const previous = select || value('batch-tasks');
    const result = await api('batch/list', {});
    const tasks = q('batch-tasks');
    tasks.replaceChildren(new Option('请选择任务', ''));
    for (const job of result.jobs) {
      const date = new Date(job.created * 1000).toLocaleString();
      tasks.add(new Option(date + ' · ' + job.id.slice(0, 8) + (job.accepted ? '' : ' · 待核对回执'), job.id));
    }
    tasks.value = previous;
  }

  async function batchStatus(id) {
    clearTimeout(selectedTimer);
    const result = await api('batch/status', {id});
    if (value('batch-tasks') !== id) return;
    const detail = result.status === 'queued' ? '排队中' + (result.queue?.position ? ' · 第 ' + result.queue.position + ' 位' : '')
      : ({running: '制作中', completed: '制作完成', failed: '制作失败'}[result.status] || '已提交');
    const progress = result.total ? ' · ' + (result.completed ?? 0) + '/' + result.total : '';
    notice('batch-status', detail + progress + (result.assets_expired ? ' · 成品已过期' : result.download ? ' · 可下载' : ''));
    q('batch-details').textContent = result.error ? String(result.error) : '';
    if (['queued', 'running'].includes(result.status)) {
      selectedTimer = setTimeout(() => batchStatus(id).catch(error => notice('batch-status', error.message, true)), 4000);
    }
  }

  function batchId() {
    const id = value('batch-tasks');
    if (!id) throw Error('请选择制图任务');
    return id;
  }

  async function audioData() {
    const file = q('audio').files[0];
    if (file?.size > 25_000_000) throw Error('录音或视频文件不能超过 25 MB');
    const extension = file?.name.split('.').at(-1).toLowerCase();
    const types = {mp3:'audio/mpeg', mpga:'audio/mpga', wav:'audio/wav', webm:'audio/webm',
      m4a:'audio/mp4', flac:'audio/flac', ogg:'audio/ogg', mp4:'video/mp4', mpeg:'video/mpeg'};
    return dataURL(file, types[extension]);
  }

  function finishRecording() {
    const turn = live;
    if (!turn?.node || turn.stopping) return;
    turn.stopping = true;
    clearTimeout(turn.timer);
    turn.source.disconnect();
    turn.node.port.postMessage('flush');
    q('live-stop').disabled = true;
    notice('transcribe-status', '正在完成实时转写…');
  }

  function closeRecording(turn) {
    clearTimeout(turn.timer);
    turn.stream?.getTracks().forEach(track => track.stop());
    if (turn.context && turn.context.state !== 'closed') turn.context.close().catch(() => {});
    if (live !== turn) return;
    live = null;
    q('live-stop').hidden = true;
    q('live-stop').disabled = false;
    q('live-start').disabled = !caps.live;
  }

  async function liveStart() {
    if (live) return;
    if (!navigator.mediaDevices?.getUserMedia || !window.AudioWorkletNode) {
      throw Error('当前浏览器无法实时录音，请选择录音文件转写');
    }
    const turn = live = {pending: Promise.resolve(), stopping: false};
    const cancel = () => {
      closeRecording(turn);
      if (turn.id) api('live/cancel', {id: turn.id}).catch(() => {});
    };
    try {
      turn.stream = await navigator.mediaDevices.getUserMedia({audio: true});
      turn.context = new AudioContext({sampleRate: 24000});
      if (turn.context.sampleRate !== 24000) throw Error('当前设备不支持所需录音采样率，请转写文件');
      await turn.context.audioWorklet.addModule('/online-pcm.js');
      await turn.context.resume();
      turn.id = (await api('live/start', {})).id;
      turn.node = new AudioWorkletNode(turn.context, 'merchant-pcm', {channelCount: 1, channelCountMode: 'explicit'});
      turn.source = turn.context.createMediaStreamSource(turn.stream);
      turn.node.port.onmessage = ({data}) => {
        turn.pending = turn.pending.then(async () => {
          if (live !== turn) return;
          if (data === null) {
            const {text} = await api('live/finish', {id: turn.id});
            showText(text);
            closeRecording(turn);
            return;
          }
          const audio = btoa(String.fromCharCode(...new Uint8Array(data)));
          const {preview} = await api('live/append', {id: turn.id, audio});
          if (preview && !turn.stopping) notice('transcribe-status', preview);
        }).catch(error => {
          cancel();
          notice('transcribe-status', error.message, true);
        });
      };
      const silence = turn.context.createGain();
      silence.gain.value = 0;
      turn.source.connect(turn.node).connect(silence).connect(turn.context.destination);
      q('live-stop').hidden = false;
      turn.timer = setTimeout(finishRecording, 25000);
      notice('transcribe-status', '正在转写（最多 25 秒）');
    } catch (error) {
      cancel();
      throw error;
    }
  }

  q('live-stop').onclick = finishRecording;
  q('batch-tasks').onchange = () => {
    clearTimeout(selectedTimer);
    q('batch-details').textContent = '';
  };
  q('facts').addEventListener('input', () => { q('confirmed').checked = false; });
  q('references').addEventListener('change', () => { q('confirmed').checked = false; });
  window.addEventListener('pagehide', () => {
    if (live) closeRecording(live);
    clearTimeout(selectedTimer);
  });

  async function makeImage(action) {
    const data = {...facts(), size: value('size'), visual: value('visual')};
    if (action === 'edit') {
      data.references = await references(true);
      const mask = q('mask').files[0];
      if (mask?.size > 4 * 1024 * 1024) throw Error('蒙版不能超过 4 MiB');
      if (mask) data.mask = await dataURL(mask);
    }
    cover = await api(action, data, true);
    preview(cover, 'cover');
    notice('image-status', '图片已生成。');
  }

  const actions = {
    vision: ['vision-status', async () => {
      const [image] = await references(true, true);
      const result = await api('vision', {image,storeName:value('store')});
      notice('vision-status', '疑似商品：' + result.product + '\n可见特征：' + result.observed.join('、')
        + '\n待确认：' + result.to_confirm.join('、'));
    }],
    copy: ['copy-status', async () => {
      const seconds = Number(value('seconds'));
      script = {...await api('copy', {...facts(), seconds}), seconds};
      q('script').textContent = Object.entries(script.copy).map(([platform, row]) => platform + '\n' + row.title + '\n' + row.body)
        .concat(script.shots.map((row, i) => '镜头 ' + (i + 1) + ' · ' + row.seconds + ' 秒\n'
          + row.visual + '\n字幕：' + row.caption + '\n口播：' + row.voice)).join('\n\n');
      q('voice-text').value = script.shots.map(row => row.voice).join('\n');
      notice('copy-status', '文案与分镜已生成。');
      q('handoff').disabled = false;
    }],
    poster: ['image-status', () => makeImage('poster')],
    edit: ['image-status', () => makeImage('edit')],
    transcribe: ['transcribe-status', async () => {
      const result = await api('transcribe', {audio: await audioData(), keywords: value('keywords')});
      showText(result.text);
    }],
    live: ['transcribe-status', liveStart],
    voice: ['voice-status', async () => {
      voice = await api('voice', {text: value('voice-text'), language: value('language')}, true);
      preview(voice, 'voice');
      notice('voice-status', 'AI 配音已生成。请试听核对商品名、时间和价格。');
    }],
    handoff: ['copy-status', async () => {
      if (!script) throw Error('请先生成文案与分镜');
      const data = {...script};
      if (cover) data.cover = await dataURL(cover);
      if (voice) data.voice = await dataURL(voice);
      download(await api('handoff', data, true), '视频交接素材.zip');
      notice('copy-status', '交接素材已导出。');
    }],
    recommend: ['recommend-status', async () => {
      const result = await api('recommend', {metrics: value('metrics')});
      notice('recommend-status', [result.title, result.why, result.next].join('\n'));
    }],
    queue: ['batch-status', async () => {
      q('batch-details').textContent = JSON.stringify(await api('batch/queue', {}), null, 2);
      notice('batch-status', '已查询队列。');
    }],
    batch: ['batch-status', async () => {
      const details = {...facts(), mode: value('batch-mode'), visual: value('visual'), references: await references(false)};
      details.id = crypto.randomUUID().replaceAll('-', '');
      try {
        await api('batch/submit', details);
      } finally {
        await list(details.id);
      }
      await batchStatus(details.id);
    }],
    list: ['batch-status', async () => { await list(); notice('batch-status', '任务列表已刷新。'); }],
    status: ['batch-status', () => batchStatus(batchId())],
    calls: ['batch-status', async () => {
      q('batch-details').textContent = JSON.stringify(await api('batch/calls', {id: batchId()}), null, 2);
      notice('batch-status', '调用记录已加载。');
    }],
    download: ['batch-status', async () => {
      download(await api('batch/download', {id: batchId()}, true), '商品制图.zip');
      notice('batch-status', '制图 ZIP 已下载。');
    }],
    official: ['catalog-status', async () => notice('catalog-status', (await api('catalog/official', {})).models.join('、'))],
    imageCatalog: ['catalog-status', async () => notice('catalog-status', (await api('catalog/image', {})).models.join('、'))],
  };

  document.querySelectorAll('[data-action]').forEach(button => {
    if (button.dataset.needs) button.disabled = true;
    button.onclick = async () => {
      const section = button.closest('section');
      if (disabled.has(section) || (live && section.contains(q('live-start')))) return;
      const [output, run] = actions[button.dataset.action];
      disabled.add(section);
      button.disabled = true;
      notice(output, '处理中…');
      try {
        await run();
      } catch (error) {
        notice(output, error.message || '未能完成操作', true);
      } finally {
        disabled.delete(section);
        button.disabled = button.id === 'live-start' && Boolean(live);
      }
    };
  });

  api('capabilities').then(result => {
    caps = result;
    const labels = {text:'文案、分镜与建议', vision:'识图', image:'海报', image_edit:'原图编辑',
      speech:'AI 配音', asr:'文件转写', workbench:'批量制图', live:'实时转写'};
    const available = Object.keys(labels).filter(key => caps[key]).map(key => labels[key]);
    notice('availability', available.length ? '已配置：' + available.join('、') : '暂未配置在线模型，请联系试用管理员。');
    document.querySelectorAll('[data-needs]').forEach(button => { button.disabled = !caps[button.dataset.needs]; });
    if (caps.workbench) list().catch(error => notice('batch-status', error.message, true));
  }).catch(error => notice('availability', error.message, true));
})();
