// One editable draft per package. Local media IDs are remapped, never trusted on import.
;(() => {
  'use strict';
  let pending = null, download = '', busy = false;
  const picker = $('#project');
  const fail = message => { throw new Error(message); };
  const need = (condition, field) => {
    if (!condition) fail('请回到原来的手机或电脑，检查' + field + '后重新保存工程包。');
  };
  const integer = (n, min, max) => Number.isInteger(n) && n >= min && n <= max;
  const secondsOK = n => Number.isFinite(n) && n >= 0 && n <= 86400;
  const textOK = (s, max) => typeof s === 'string' && s.length <= max &&
    !/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f<>\u202a-\u202e\u2066-\u2069]/.test(s);
  const shape = (obj, keys) => !!obj && typeof obj === 'object' && !Array.isArray(obj) &&
    Object.keys(obj).length === keys.length && keys.every(k => Object.prototype.hasOwnProperty.call(obj, k));
  const allows = (o, k) => typeof k === 'string' && Object.prototype.hasOwnProperty.call(o, k);
  const optionalFields=['ask','answer','factName','intent','making','reading','extraPrompt','motion','narration'];
  function verifyNarration(d, files) {
    const n=d.narration;
    need(d.making==='speaker' && Array.isArray(d.cuts), '口播视频的三段画面');
    need(d.track>=0 && /^audio\/(?:wav|wave|x-wav)(?:;|$)/i.test(files[d.track]?.type || ''), '口播录音');
    need(shape(n,['rows','hidden','insert','preset','env','speed','music']) &&
      typeof n.hidden==='boolean' && typeof n.insert==='boolean' && typeof n.preset==='boolean' &&
      integer(n.speed,0,2) && integer(n.music,0,2), '口播设置');
    need(Array.isArray(n.env) && n.env.length<=4500 &&
      Array.from(n.env).every(value=>integer(value,0,255)), '口播声音');
    need(Array.isArray(n.rows) && integer(n.rows.length,1,16), '口播句数（1 到 16 句）');
    let count=0, seconds=0;
    for (const row of n.rows) {
      need(shape(row,['text','duration','style']) && textOK(row.text,60) && !!row.text.trim() &&
        Number.isFinite(row.duration) && row.duration>=0.01 && row.duration<=90, '每句口播的文字和时长');
      const s=row.style;
      need(shape(s,['font','size','align','color']) && integer(s.font,0,2) && integer(s.size,12,32) &&
        ['left','center','right'].includes(s.align) && integer(s.color,0,11), '每句字幕的样式');
      count+=row.text.length;
      seconds+=row.duration;
    }
    need(count<=240, '口播稿字数（最多 240 字）');
    need(seconds<=d.sec+0.1+1e-10, '口播和视频的总时长');
  }
  function verify(doc, files) {
    need(shape(doc, ['version','sector','shop','route','mode','mtRatio','edRes','item','sources']) &&
      doc.version === 1 && integer(doc.sector,0,types.length-1), '版本或行业');
    need(textOK(doc.shop,48) && doc.shop.trim(), '门店名称');
    need(allows(routes,doc.route) && ['mt','tv'].includes(doc.mode) &&
      allows(mtSizes,doc.mtRatio) && resList.includes(doc.edRes) &&
      !(doc.route==='flash' && doc.mtRatio==='9:16'), '视频规格');
    const d = doc.item, industry = types[doc.sector];
    const optional=optionalFields.filter(k=>d && allows(d,k));
    need(shape(d, ['name','unit','price','tag','text','sec','end','userText','m','base','cuts',
      'cover','track','volume','offset','accent','clean','plan',...optional]), '草稿内容');
    need((!allows(d,'ask') || integer(d.ask,0,3)) &&
      (!allows(d,'answer') || textOK(d.answer,36)) &&
      (!allows(d,'factName') || textOK(d.factName,14)) &&
      (!allows(d,'intent') || integer(d.intent,0,2)), '帮写时选的内容');
    need((!allows(d,'making') || ['shoot','photo','avatar','speaker'].includes(d.making)) &&
      (!allows(d,'reading') || textOK(d.reading,80)) &&
      (!allows(d,'extraPrompt') || textOK(d.extraPrompt,160)) &&
      (!allows(d,'motion') || integer(d.motion,0,2)), '制作方式和填写的内容');
    need(textOK(d.name,48) && textOK(d.text,180) && units.includes(d.unit) &&
      integer(d.tag,0,industry.tags.length-1) && typeof d.userText === 'boolean', '商品或服务资料');
    need(typeof d.price === 'string' && (!d.price || /^\d{1,5}(?:\.\d{1,2})?$/.test(d.price)), '价格');
    need(d.end === '' || (typeof d.end === 'string' &&
      /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2})?$/.test(d.end) &&
      Number.isFinite(Date.parse(d.end+'Z')) && new Date(d.end+'Z').toISOString().startsWith(d.end)), '截止时间');
    need(integer(d.sec,3,90) && integer(d.plan,0,2) && integer(d.cover,0,2) &&
      integer(d.base,-1,industry.seed.length-1) && typeof d.clean === 'boolean' &&
      typeof d.accent === 'string' && /^#[0-9a-f]{6}$/i.test(d.accent), '剪辑设置');
    need(integer(d.track,-1,files.length-1) && Number.isFinite(d.volume) && d.volume>=0 &&
      d.volume<=100 && secondsOK(d.offset), '声音设置');
    need(Array.isArray(doc.sources) && integer(doc.sources.length,1,4) &&
      integer(d.m,0,doc.sources.length-1), '用到的照片和视频');
    const refs = new Set([d.m]), attachments = new Set();
    if (d.cuts !== null) {
      need(Array.isArray(d.cuts) && d.cuts.length === 3, '三段画面是否齐全');
      let total = 0;
      for (const c of d.cuts) {
        const fields=['m','sec','kind','start','caption','fit'];
        if (typeof c?.redo === 'boolean') fields.push('redo');
        need(shape(c,fields) && integer(c.m,0,doc.sources.length-1) &&
          integer(c.sec,1,30) && integer(c.kind,0,2) && secondsOK(c.start) && textOK(c.caption,180) &&
          ['near','fit','fill'].includes(c.fit), '每段画面和字幕');
        refs.add(c.m);
        total += c.sec;
      }
      need(new Set(d.cuts.map(c=>c.kind)).size===3, '三段画面的顺序');
      need(total === d.sec, '视频总时长');
    }
    if (allows(d,'narration')) verifyNarration(d,files);
    need(refs.size === doc.sources.length, '用到的照片和视频');
    for (const a of doc.sources) {
      if (shape(a,['sample'])) {
        need(doc.sector<4 && integer(a.sample,0,4) && !!pics[sampleIndex(doc.sector,a.sample)], '示例素材');
      } else {
        need(shape(a,['file']) && integer(a.file,0,files.length-1) && !attachments.has(a.file) &&
          /^(image|video)\//.test(files[a.file].type), '照片或视频');
        attachments.add(a.file);
      }
    }
    if (d.track !== -1) {
      need(/^audio\//.test(files[d.track].type) && !attachments.has(d.track), '音频文件');
      attachments.add(d.track);
    }
    need(attachments.size === files.length, '附件数量');
  }
  function collect(d) {
    const files = [], sources = [], ids = new Map();
    function ref(m) {
      if (ids.has(m)) return ids.get(m);
      const s = media[m];
      if (!s || s.branch !== sector) fail('请重新选择本店的照片或视频。');
      const key = sources.length;
      if (s.original >= 0) sources.push({sample:s.original});
      else if (s.file instanceof Blob) sources.push({file:files.push(s.file)-1});
      else fail('找不到原来的照片或视频，请重新选一次。');
      ids.set(m,key);
      return key;
    }
    const item = {
      name:d.name, unit:d.unit, price:d.price, tag:d.tag, text:d.text, sec:d.sec, end:d.end || '',
      userText:!!d.userText, m:ref(d.m), base:d.base ?? -1,
      cuts:d.cuts?.map(c => ({m:ref(c.m),sec:c.sec,kind:c.kind,start:c.start ?? 0,
        caption:c.caption ?? '',fit:c.fit || 'fill',...(c.redo ? {redo:true} : {})})) ?? null,
      cover:d.cover ?? 0, track:-1, volume:d.volume ?? 70, offset:d.offset ?? 0,
      accent:d.accent || '#ffda92', clean:!!d.clean, plan:d.plan ?? 0
    };
    // Older projects omit guided answers and creation settings.
    for (const k of optionalFields) {
      if (d[k] != null) item[k]=d[k];
    }
    if (Number.isInteger(d.track) && d.track >= 0) {
      const file = tracks[d.track]?.file;
      if (!(file instanceof Blob)) fail('找不到原来的录音或音乐，请重新选一次。');
      item.track = files.push(file)-1;
    }
    const doc = {version:1,sector,shop,route,mode,mtRatio,edRes,item,sources};
    verify(doc,files);
    return {doc,files};
  }
  function start(title, message) {
    busy = true;
    pop(title,'<p role="status">'+esc(message)+'</p>', true);
  }
  function problem(title, error) {
    busy = false;
    pending = null;
    const reason=error?.message || '';
    const message=/JSON|字段|编码|校验|目录|长度|版本|结构/.test(reason)
      ? '这个工程包可能已损坏。请在原来的手机或电脑上重新保存，再把完整文件传过来。'
      : /[\u4e00-\u9fff]/.test(reason) ? reason : '请检查文件是否已保存完整，设备空间是否足够，再试一次。';
    pop(title,'<p role="alert">'+esc(message)+'</p>'+B('project','返回','back','btn wide'));
  }
  function clearDownload() {
    if (download) URL.revokeObjectURL(download);
    download = '';
  }
  function open() {
    pending = null;
    const d = getItem();
    if (playing) togglePlay();
    pop('换手机或电脑接着做',
      (d ? '<div class="status">'+esc(shop)+' · '+nameOf(d)+'<br><small>'+
        (d.cuts ? '已选 3 段画面 · '+d.sec+' 秒' : '草稿')+(tracks[d.track]?' · 含录音或音乐':'')+'</small></div>'+
        B('projectSave','保存这条草稿（工程包）','save','primary wide')+
        '<p>把下载的 .cmvideo 文件传到另一台设备，在那边打开视频助手，再点“打开工程包”。</p>' :
        '<p>已经在手机或电脑上做了一半？选之前保存的 .cmvideo 文件就能接着做。</p>')+
      B('projectLoad','打开工程包，接着做','folder',(d?'btn':'primary')+' wide')+
      note('工程包里有你的回答和用到的原文件，未加密。请只和信任的人互传。打开后会多一份草稿，原作品和发布记录都会保留。'));
  }
  async function save() {
    const currentDraft = getItem();
    if (!currentDraft) return open();
    try {
      start('正在保存草稿','正在把文字、画面和声音放在一个文件里，请别关闭网页。');
      const {doc,files} = collect(currentDraft);
      const result = await window.packStudio(doc,files);
      const filename = (doc.shop+'_'+(doc.item.name.trim() || '草稿')+'_工程包')
        .replace(/[\\/:*?"<>|\x00-\x1f]/g,'_') + '.cmvideo';
      clearDownload();
      download = URL.createObjectURL(result);
      busy = false;
      pop('工程包已备好','<div class="status" style="overflow-wrap:anywhere">'+esc(filename)+
        '<br><small>'+(files.length?'含 '+files.length+' 个原文件':'使用自带示例')+' · '+(result.size<1024*1024 ? Math.ceil(result.size/1024)+' KB' :
          (result.size/1048576).toFixed(1)+' MB')+'</small></div>'+
        '<p>在浏览器的下载列表里找到这个文件，传到另一台手机或电脑上。打开视频助手，点“两端接力”再选“打开工程包”。</p>'+
        '<a id="projectAgain" class="btn wide" download="'+esc(filename)+'" href="'+esc(download)+'">再下载一次</a>'+
        B('close','完成','','primary wide'));
      $('#projectAgain').click();
    } catch (error) { problem('草稿没能保存',error); }
  }

  async function loadMedia(file, urls) {
    const src = URL.createObjectURL(file);
    urls.push(src);
    const audio = file.type.startsWith('audio/'), video = file.type.startsWith('video/');
    const el = audio || video ? document.createElement(audio?'audio':'video') : new Image();
    if (video || audio) { el.preload='auto'; el.muted=true; el.playsInline=true; el.loop=video; }
    await new Promise((resolve,reject) => {
      const event = video || audio ? 'onloadeddata' : 'onload';
      function settle(ok) {
        clearTimeout(timer);
        el[event] = el.onerror = null;
        if (ok) resolve();
        else reject(new Error('这台设备打不开“'+file.name+'”。请在原来的设备上换个文件，再保存工程包。'));
      }
      const timer = setTimeout(() => settle(false), 15000);
      el[event] = () => settle(true);
      el.onerror = () => settle(false);
      el.src = src;
    });
    if (audio || video) need(secondsOK(el.duration) && el.duration>0, '媒体时长');
    if (audio) return {file,src,duration:el.duration};
    const w=video?el.videoWidth:el.naturalWidth, h=video?el.videoHeight:el.naturalHeight;
    need(w>0 && h>0 && w*h <= 100000000 && w<=16384 && h<=16384,'画面尺寸');
    let poster=src;
    if (video) {
      const canvas=document.createElement('canvas');
      const k=Math.min(260/w,480/h);
      canvas.width=Math.max(1,Math.round(w*k));
      canvas.height=Math.max(1,Math.round(h*k));
      canvas.getContext('2d').drawImage(el,0,0,canvas.width,canvas.height);
      poster=canvas.toDataURL('image/jpeg',.85);
    }
    return {src,el,video,poster,original:-1,file};
  }
  async function apply() {
    if (!pending || busy) return;
    const {doc,files} = pending, urls=[];
    pending=null;
    let attached=false;
    try {
      start('正在打开草稿','正在检查这台设备能否打开照片、视频和录音。');
      const srcs=[];
      for (const s of doc.sources) {
        if (s.sample !== undefined) {
          const k = sampleIndex(doc.sector,s.sample);
          srcs.push({src:sampleAssets[k],el:pics[k],poster:sampleAssets[k],original:s.sample,video:false});
        } else srcs.push(await loadMedia(files[s.file],urls));
      }
      const d=doc.item;
      const song=d.track<0 ? null : await loadMedia(files[d.track],urls);
      if (song) need(d.offset<song.duration,'音频起点');
      for (const cut of d.cuts || []) {
        const source=srcs[cut.m];
        if (source.video) need(cut.start<source.el.duration,'视频起点');
      }
      // Commit only after every attachment and all of its in/out references have been checked.
      if (doc.sector!==sector) changeSector(doc.sector);
      const indexes=srcs.map(s => media.push({...s,branch:sector})-1);
      const id=nextId++;
      const item={...d,id,uid:id,m:indexes[d.m],enabled:true,store:doc.shop};
      if (d.cuts) item.cuts=d.cuts.map(c=>({...c,m:indexes[c.m]}));
      else delete item.cuts;
      if (song) item.track=tracks.push(song)-1;
      else delete item.track;
      shop=doc.shop; route=doc.route; mode=doc.mode; mtRatio=doc.mtRatio; edRes=doc.edRes;
      sel=items.push(item)-1;
      attached=true;
      step=item.cuts?2:0; shot=0;
      busy=false;
      modal.close();
      go('edit');
      toast('草稿已打开，可以接着做了');
    } catch (error) {
      if (!attached) urls.forEach(url=>URL.revokeObjectURL(url));
      problem('没能打开工程包',error);
    }
  }
  async function load(file) {
    if (!file || busy) return;
    try {
      start('正在打开工程包','正在检查文件有没有传完整。');
      const {doc,files} = await window.unpackStudio(file);
      verify(doc,files);
      const oldShop=doc.sector===sector ? shop : (shelf.get(doc.sector)?.shop || types[doc.sector].name);
      const stop=doc.sector!==sector && live;
      pending={doc,files};
      busy=false;
      if (oldShop===doc.shop && !stop) return apply();
      const warnings=[];
      if (oldShop!==doc.shop) warnings.push('店名将从“'+esc(oldShop)+'”改为“'+esc(doc.shop)+'”。');
      if (stop) warnings.push('切换行业会关闭正在播放的演示屏。');
      pop('要打开这份草稿吗？','<div class="status">'+esc(types[doc.sector].label)+' · '+esc(doc.shop)+'<br>'+nameOf(doc.item)+'</div>'+
        note(warnings.join('<br>'))+'<p>原作品、轮播列表和发布记录都会保留。</p>'+
        B('projectApply','打开，接着做','next','primary wide')+B('close','取消','','btn wide'));
    } catch (error) { problem('没能打开工程包',error); }
  }
  modal.addEventListener('close',()=>{if (!busy && !modal.open) pending=null;});
  picker.addEventListener('change',()=>{
    const file=picker.files[0];
    picker.value='';
    load(file);
  });
  document.addEventListener('click',e=>{
    if (busy) return;
    const act=e.target.closest('[data-act]')?.dataset.act;
    if (act==='project') open();
    else if (act==='projectSave') save();
    else if (act==='projectLoad') picker.click();
    else if (act==='projectApply') apply();
  });
})();
