const releasePackage = (() => {
  const encoder = new TextEncoder();
  const crcTable = Uint32Array.from({ length: 256 }, (_, byte) => {
    let crc = byte;
    for (let i = 0; i < 8; i++) crc = crc & 1 ? 0xedb88320 ^ (crc >>> 1) : crc >>> 1;
    return crc;
  });

  async function checksum(blob, signal) {
    let crc = 0xffffffff;
    const chunk = 1024 * 1024;
    for (let offset = 0; offset < blob.size; offset += chunk) {
      signal.throwIfAborted();
      const bytes = new Uint8Array(await blob.slice(offset, offset + chunk).arrayBuffer());
      for (const byte of bytes) crc = crcTable[(crc ^ byte) & 0xff] ^ (crc >>> 8);
    }
    return (crc ^ 0xffffffff) >>> 0;
  }

  async function zip(files, signal) {
    const body = [], directory = [];
    const now = new Date();
    const date = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();
    const time = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1);
    let offset = 0, directorySize = 0;

    // MP4, WebM and JPEG are already compressed. Keep each Blob as a ZIP entry.
    function entryHeader(view, start, crc, bytes, nameBytes) {
      view.setUint16(start, 20, true);
      view.setUint16(start + 2, 0x0800, true);
      view.setUint16(start + 6, time, true);
      view.setUint16(start + 8, date, true);
      view.setUint32(start + 10, crc, true);
      view.setUint32(start + 14, bytes, true);
      view.setUint32(start + 18, bytes, true);
      view.setUint16(start + 22, nameBytes, true);
    }

    for (const [name, blob] of files) {
      const nameBytes = encoder.encode(name);
      const crc = await checksum(blob, signal);
      const local = new DataView(new ArrayBuffer(30));
      local.setUint32(0, 0x04034b50, true);
      entryHeader(local, 4, crc, blob.size, nameBytes.length);
      body.push(local.buffer, nameBytes, blob);

      const central = new DataView(new ArrayBuffer(46));
      central.setUint32(0, 0x02014b50, true);
      central.setUint16(4, 20, true);
      entryHeader(central, 6, crc, blob.size, nameBytes.length);
      central.setUint32(42, offset, true);
      directory.push(central.buffer, nameBytes);
      offset += local.byteLength + nameBytes.length + blob.size;
      directorySize += central.byteLength + nameBytes.length;
    }
    signal.throwIfAborted();
    const footer = new DataView(new ArrayBuffer(22));
    footer.setUint32(0, 0x06054b50, true);
    footer.setUint16(8, files.length, true);
    footer.setUint16(10, files.length, true);
    footer.setUint32(12, directorySize, true);
    footer.setUint32(16, offset, true);
    return new Blob([...body, ...directory, footer.buffer], { type: 'application/zip' });
  }

  function textFile(text) {
    return new Blob(['\ufeff', text.join('\r\n'), '\r\n'], { type: 'text/plain;charset=utf-8' });
  }

  function checklist(d, widthHeight, target, videoName, coverName, mp4, short) {
    const store = mtStore();
    const warnings = mtProblems(d, target);
    if (store.entry !== '有上传入口' || store.sample) warnings.push('在商家后台核实当前门店和上传权限');
    if (d.making === 'speaker') warnings.push('数字人口播仅供演示，正式使用前核实合成内容规则');
    if (isSample(d) || target?.sample) warnings.push('示例资料仅供试用，真实发布前换成本店资料');
    if (route === 'flash' && d.cuts.some(cut => !media[cut.m].video)) warnings.push('闪购商品请换成动态实拍');
    if (target?.price && d.price && +target.price !== +d.price) warnings.push('平台与店内价格不同，请分别核对');
    if (!mp4) warnings.push('本次生成了 WebM，请核对商家后台的允许格式。若需 MP4，请用支持 MP4 导出的浏览器重试');
    if (short) warnings.push('部分实拍视频短于分镜时长，余下时长已停在尾帧');
    return textFile([
      '美团发布清单', '', '状态：材料已导出，尚未提交美团。',
      '门店：' + shop + (store.code ? '（' + store.code + '）' : ''),
      '业务入口：' + routes[route].label,
      '关联对象：' + (target ? target.name + '（' + target.code + '）' : '待在商家后台确认'),
      '视频：' + videoName + ' · ' + widthHeight + ' · ' + d.sec + ' 秒',
      '封面：' + coverName, '文案：发布文案.txt', '',
      '1. 播放整条成片，核对画面、字幕、声音、名称、价格、使用条件和活动时间。',
      '2. 登录商家后台，核对本店上传权限、关联对象和文件要求。',
      '3. 在后台上传视频，并按需添加封面和文案。提交后手动登记审核结果。',
      '4. 用顾客端检查实际出现的视频和播放效果。',
      ...(portal() ? ['', '商家后台：' + portal()] : []),
      ...(warnings.length ? ['', '提交前核对', ...warnings.map(warning => '• ' + warning)] : [])
    ]);
  }

  function allowedRatios() {
    return Object.keys(mtSizes).filter(ratio => route !== 'flash' || ratio !== '9:16');
  }

  function sizeChoice(ratio, selected) {
    const resolution = mtSizes[ratio];
    const [width, height] = resolution.split('x').map(Number);
    const scale = 30 / Math.max(width, height);
    return '<label><span class="shape" aria-hidden="true"><i style="width:' + Math.round(scale * width) +
      'px;height:' + Math.round(scale * height) + 'px"></i></span>' +
      '<span><b>' + ratio + '</b><small>' + fmt(resolution) + '</small></span>' +
      '<input type="checkbox" name="exportRatio" value="' + ratio + '"' + (selected.includes(ratio) ? ' checked' : '') + '></label>';
  }

  function open(wantPackage = false) {
    const d = getItem();
    if (controller || mode !== 'mt' || !d || !checkData(d) || !p0Workflow.valid(d,'mt')) return;
    if (playing) togglePlay();
    const ratios = allowedRatios();
    const current = ratios.includes(mtRatio) ? mtRatio : ratios[0];
    const initial = typeof creationOutput === 'undefined' ? [current] : creationOutput.selected(d);
    const warnings = [];
    if (isSample(d)) warnings.push('含示例素材，仅供体验。');
    if (route === 'unknown') warnings.push('入口待核实，仅供预览。');
    if (route === 'flash' && d.cuts.some(cut => !media[cut.m].video)) warnings.push('闪购上架请换成动态实拍。');
    if (d.making === 'speaker') warnings.push('口播仅供试做，请先核对合成内容规则。');
    pop('导出美团视频',
      '<div id="mtExport"><div class="summary-item">' + thumb(d) + '<div><b>' + nameOf(d) +
      '</b><small>' + esc(routes[route].label) + ' · ' + d.sec + ' 秒 · 当前预览 ' + current + '</small>' +
      '<small>' + esc(d.text) + (timed(d) ? ' · 展示至 ' + esc(d.end.replace('T',' ')) : '') + '</small></div></div>' +
      '<fieldset><legend>导出内容</legend><div class="chooser">' +
      '<label><input type="radio" name="exportKind" value="video"' + (wantPackage ? '' : ' checked') + '>仅视频</label>' +
      '<label><input type="radio" name="exportKind" value="package"' + (wantPackage ? ' checked' : '') + '>美团发布包</label>' +
      '</div></fieldset>' +
      '<div role="group" aria-labelledby="chooseSizes"><div class="size-header"><b id="chooseSizes">导出尺寸（可多选）</b>' +
      '<button id="onlyCurrent" type="button">仅当前</button><button id="allSizes" type="button">全选</button></div>' +
      '<div class="size-options">' + ratios.map(ratio => sizeChoice(ratio, initial)).join('') + '</div>' +
      '<small class="size-hint">' + (route === 'flash' ? '闪购提供以上三种比例。' : '') +
      '只生成勾选的尺寸。切换比例后，请核对画面裁切和字幕。</small></div>' +
      '<div class="export-summary"><div id="exportSummary" role="status" aria-live="polite"></div>' +
      (warnings.length ? '<div class="warn">' + warnings.join('') + '</div>' : '') + '</div>' +
      '<label class="verify"><input id="confirm" type="checkbox">' +
      (isSample(d) ? '我已核对画面和字幕，仅导出示例体验' : '已核对画面、文案、价格、活动时间和素材授权') + '</label>' +
      '<button type="button" class="primary wide" id="exportNow" disabled></button></div>');

    const root = modal.querySelector('#mtExport');
    const choices = [...root.querySelectorAll('[name=exportRatio]')];
    const confirm = root.querySelector('#confirm');
    const submit = root.querySelector('#exportNow');
    const chosen = () => choices.filter(el => el.checked && ratios.includes(el.value)).map(el => el.value);
    const packaged = () => root.querySelector('[name=exportKind]:checked').value === 'package';
    function refresh() {
      const sizes = chosen(), count = sizes.length, bundle = packaged();
      const files = bundle ? '每个尺寸含视频、封面、文案和清单。' : '仅含视频，不附封面和文案。';
      const format = count > 1 ? '按尺寸打成一个 ZIP' : bundle ? '发布包 ZIP' : '直接下载视频文件';
      root.querySelector('#exportSummary').innerHTML = count
        ? '<b>已选 ' + count + ' 个尺寸 · ' + format + '</b>' + files + '请到商家后台手动上传。'
        : '<b>请至少勾选一个尺寸</b>';
      submit.innerHTML = I('save') + (count === 0 ? '请选择尺寸'
        : bundle ? '下载发布包（' + count + ' 个尺寸）'
        : count === 1 ? '下载视频 · ' + sizes[0] : '下载 ' + count + ' 个视频（ZIP）');
      submit.disabled = !count || !confirm.checked;
    }
    function pick(all) {
      for (const el of choices) el.checked = all || el.value === current;
      refresh();
    }
    root.querySelector('#onlyCurrent').onclick = () => pick(false);
    root.querySelector('#allSizes').onclick = () => pick(true);
    root.oninput = refresh;
    root.onchange = refresh;
    submit.onclick = () => {
      const sizes = chosen();
      if (!confirm.checked || !sizes.length || controller || mode !== 'mt' || !checkData(d) || !p0Workflow.valid(d,'mt')) return;
      const resolutions = sizes.map(key => mtSizes[key]);
      if (sizes.length === 1 && !packaged()) return cutEngine.encodeFile(resolutions[0]);
      saveArchive(snap(d), resolutions, packaged());
    };
    refresh();
  }

  async function saveArchive(d, resolutions, bundle) {
    const count = resolutions.length, multiple = count > 1;
    const target = bundle ? mtRef(d) : null;
    const signal = cutEngine.pending(bundle ? '正在生成发布包' : '正在生成视频',
      '<span id="exportStep"></span><br>请保持页面在前台。完成后下载一个 ZIP 文件。');
    const files = [];
    let hasWebM = false, shortClip = false;
    try {
      const copy = bundle ? textFile([
        d.name, '', d.text,
        ...(d.price ? ['门店价：¥' + d.price + ' / ' + unitText(d)] : []),
        ...(timed(d) ? ['展示至 ' + d.end.replace('T', ' ')] : [])
      ]) : null;
      // Run one encoder at a time. Do not change the preview ratio or store
      // partial work records if the user cancels or one of the encoders fails.
      for (const [i, res] of resolutions.entries()) {
        signal.throwIfAborted();
        $('#exportStep').textContent = '第 ' + (i + 1) + ' / ' + count + ' 个尺寸 · ' + fmt(res);
        const { blob: movie, short } = await cutEngine.movieBlob(d, 'mt', res, signal,
          fraction => cutEngine.progress(.95 * (i + fraction * (bundle ? .9 : 1)) / count));
        signal.throwIfAborted();
        const mp4 = movie.type.startsWith('video/mp4');
        hasWebM ||= !mp4;
        shortClip ||= short;
        if(!mp4 && !isSample(d))throw Error('正式营销需要 MP4。请在试用服务器中允许 MP4 转码，或使用支持 MP4 的新版浏览器。');
        const ext = mp4 ? '.mp4' : '.webm';
        if (bundle) {
          const cover = await cutEngine.coverBlob(d, 'mt', res, signal);
          const folder = multiple ? res + '/' : '';
          const videoName = '成片' + ext, coverName = '封面.jpg';
          files.push([folder + videoName, movie], [folder + coverName, cover],
            [folder + '发布文案.txt', copy],
            [folder + '发布清单.txt', checklist(d, res, target, videoName, coverName, mp4, short)]);
        } else {
          files.push(['成片_' + res + ext, movie]);
        }
        cutEngine.progress(.95 * (i + 1) / count);
      }
      $('#exportStep').textContent = '正在打包 ' + files.length + ' 份文件';
      const archive = await zip(files, signal);
      signal.throwIfAborted();
      const file = cutEngine.filename(d, 'mt', multiple ? count + '个尺寸' : resolutions[0]) +
        (bundle ? '_发布包.zip' : '_视频.zip');
      if (savedURL) URL.revokeObjectURL(savedURL);
      savedURL = URL.createObjectURL(archive);
      for (const res of resolutions) addRecord(d, 'mt', res, '已导出');
      pop(bundle ? '发布包已生成' : '视频已生成',
        '<div class="status">' + esc(file) + '<br>' + resolutions.map(fmt).join('、') + '<br>' +
        (archive.size / 1048576).toFixed(2) + ' MB　' + files.length + ' 份文件</div>' +
        '<p>' + (bundle && multiple ? '每个尺寸在独立文件夹中。' : '') +
        '已请求下载，尚未提交美团。解压后请核对画面和字幕。</p>' +
        (hasWebM ? note('包内有 WebM 视频，请确认后台接受的格式。若需 MP4，请用支持 MP4 导出的浏览器重试。') : '') +
        (shortClip ? note('部分实拍短于镜头时长，余下时间已停在尾帧。') : '') +
        '<a id="again" class="btn" download="' + esc(file) + '" href="' + savedURL + '">重新下载' +
        (bundle ? '发布包' : '视频压缩包') + '</a>' +
        B('publishGuide', '查看美团提交步骤', 'next', 'primary wide') +
        B('go:works','查看我的作品','folder','btn wide'));
      $('#again').click();
    } catch (error) {
      cutEngine.failure(error);
    } finally {
      cutEngine.finish();
    }
  }

  document.addEventListener('click', event => {
    if (event.target.closest('[data-act="releasePackage"]')) open(true);
  });
  return {open, allowedRatios};
})();
