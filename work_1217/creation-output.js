const creationOutput = (() => {
  const allowed = () => releasePackage.allowedRatios();
  const current = () => allowed().includes(mtRatio) ? mtRatio : allowed()[0];

  // The aspect shown on the canvas is separate from a requested batch.
  function selected(d) {
    if (d?.outputMultiple && Array.isArray(d.outputRatios)) {
      const list = allowed().filter(r => d.outputRatios.includes(r));
      if (list.length) return list;
    }
    return [current()];
  }

  function restore(d) {
    if (!d?.outputChosen) return;
    if (d.outputMode === 'mt' || d.outputMode === 'tv') mode = d.outputMode;
    if (Object.prototype.hasOwnProperty.call(routes, d.outputRoute)) route = d.outputRoute;
    if (resList.includes(d.outputRes)) edRes = d.outputRes;
    mtRatio = allowed().includes(d.outputRatio) ? d.outputRatio : allowed()[0];
    if (!selected(d).includes(mtRatio)) mtRatio = selected(d)[0];
  }

  function remember(d) {
    if (!d) return;
    const list = selected(d);
    if (!list.includes(mtRatio)) mtRatio = list[0];
    Object.assign(d, {
      outputChosen:true, outputMode:mode, outputRoute:route, outputRatio:mtRatio,
      outputRes:edRes, outputRatios:list, outputMultiple:list.length > 1
    });
  }

  function reopen(d) {
    // An individual download may use a size outside the draft's original batch.
    if (mode === 'mt' && !selected(d).includes(mtRatio)) d.outputMultiple = false;
    remember(d);
  }

  function previewRatios(d) {
    const list = selected(d);
    return list.length > 1 ? list : allowed();
  }

  function hint(d) {
    const list = selected(d);
    return list.length > 1
      ? '已选 ' + list.length + ' 个尺寸。点击比例切换预览，下载时可调整。'
      : '上方比例用于预览，下载时可勾选一个或多个尺寸。';
  }

  function inner(d) {
    const mt = mode === 'mt', list = selected(d);
    const button = (key, value, text, active) =>
      '<button type="button" data-creation-' + key + '="' + value + '"' +
      (active === undefined ? '' : ' aria-pressed="' + active + '"') + '>' + text + '</button>';
    const options = Object.keys(routes).map(key =>
      '<option value="' + key + '"' + (key === route ? ' selected' : '') + '>' + esc(routes[key].label) + '</option>');
    const head = '<div class="co-heading">' +
      button('mode', 'mt', '美团视频', mt) + button('mode', 'tv', '门店屏幕', !mt) +
      (mt ? '<select data-creation-route aria-label="美团业务入口">' + options.join('') + '</select>' : '') + '</div>';
    if (!mt) {
      return head + '<label class="co-line"><b>屏幕尺寸</b><select data-creation-res aria-label="屏幕尺寸">' +
        resList.map(r => '<option value="' + r + '"' + (edRes === r ? ' selected' : '') + '>' +
          (+r.split('x')[0] > +r.split('x')[1] ? '横屏 ' : '竖屏 ') + fmt(r) + '</option>').join('') + '</select></label>';
    }
    return head + '<div class="co-line"><div class="co-count" role="status" aria-atomic="true">' +
      '<b>视频尺寸</b><span>' + (list.length === 1 ? '可多选 · ' : '') + '已选 ' + list.length + '</span></div>' +
      (list.length > 1 ? button('only', '', '只留 ' + current()) : '') +
      (list.length < allowed().length ? button('all', '', '全选') : '') + '</div>' +
      '<div class="co-ratios" role="group" aria-label="美团视频尺寸">' +
      allowed().map(r => button('ratio', r, '<b>' + r + '</b><small>' +
        mtSizes[r].replace('x', '×') + '</small>', list.includes(r))).join('') + '</div>';
  }

  function markup(d) {
    return '<div data-creation-output>' + inner(d) + '</div>';
  }

  function bind(root, d) {
    const box = root.matches?.('[data-creation-output]') ? root : root.querySelector('[data-creation-output]');
    if (!box || !d) return;
    function update(control, notice) {
      remember(d);
      const selector = control.tagName === 'BUTTON'
        ? 'button[data-creation-' + (control.hasAttribute('data-creation-mode') ? 'mode="' + mode + '"'
          : control.hasAttribute('data-creation-ratio') ? 'ratio="' + control.dataset.creationRatio + '"'
          : 'ratio="' + current() + '"') + ']'
        : 'select';
      box.innerHTML = inner(d);
      if (notice) box.querySelector('.co-count span').textContent += ' · ' + notice;
      box.querySelector(selector)?.focus({preventScroll:true});
      if (d === getItem()) localWorkspace.schedule();
    }
    box.onchange = e => {
      const el = e.target;
      const previous = selected(d);
      if (el.hasAttribute('data-creation-route')) route = el.value;
      else if (el.hasAttribute('data-creation-res')) edRes = el.value;
      else return;
      e.stopPropagation();
      const removed = previous.find(r => !allowed().includes(r));
      update(el, removed ? '已移除 ' + removed : '');
    };
    box.onclick = e => {
      e.stopPropagation();
      const el = e.target.closest('button');
      if (!el) return;
      const key = el.dataset, list = selected(d);
      if (key.creationMode) {
        mode = key.creationMode;
      } else {
        const r = key.creationRatio;
        let next;
        if ('creationOnly' in key) next = [current()];
        else if ('creationAll' in key) next = allowed();
        else if (!allowed().includes(r)) return;
        else if (!list.includes(r)) {
          next = [...list, r];
          mtRatio = r;
        } else if (list.length > 1) {
          next = list.filter(value => value !== r);
        } else {
          const status = box.querySelector('.co-count');
          status.querySelector('span').textContent = '至少保留一个尺寸，请先选其他尺寸';
          status.classList.add('co-required');
          return;
        }
        d.outputRatios = next;
        d.outputMultiple = next.length > 1;
        if (!next.includes(mtRatio)) mtRatio = next[0];
      }
      update(el);
    };
  }

  return {markup, bind, restore, selected, remember, reopen, previewRatios, hint};
})();
