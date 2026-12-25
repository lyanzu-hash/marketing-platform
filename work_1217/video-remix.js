// Start from a guided shoot or from an existing video. A reference contributes timing only.
const videoRemix=(()=>{
  const saved=new Map();
  const restore=rows=>{
    saved.clear();
    if(Array.isArray(rows)) for(const r of rows){
      if(r&&typeof r.key==='string'&&typeof r.title==='string'&&Array.isArray(r.seconds)&&r.seconds.length===3&&
        r.seconds.every(s=>Number.isInteger(s)&&s>0&&s<=30)&&Array.isArray(r.labels)&&r.labels.length===3&&r.labels.every(x=>typeof x==='string'))saved.set(r.key,r);
    }
  };
  const snapshot=()=>[...saved.values()];
  const actions=[
    ['trim','帮我剪得更好看','挑出三段画面，配上字幕和音乐','edit'],
    ['follow','我想模仿这条视频','看分镜和节奏，跟着拍本店素材','photo'],
    ['style','帮我修改视频画面','本机调色或用 AI 改画面','spark'],
    ['many','一条视频做多个版本','自选商品展示、品质介绍、到店引流等版本','folder'],
    ['swap','换成我家的商品','保留节奏，用本店素材替换镜头','swap'],
    ['update','更新以前的视频','沿用画面，更新字幕、价格或活动','clock']
  ];
  const button=(key,label,css='btn',attr='')=>'<button type="button" data-rx="'+key+'" class="'+css+'" '+attr+'>'+label+'</button>';
  const num=t=>Number(t.toFixed(1))+' 秒';
  const id=()=>Date.now().toString(36)+'-'+Math.random().toString(36).slice(2,10);
  function entry(root,find){
    find('[data-start=remix]').onclick=()=>open();
  }
  function versionTabs(d){
    if(!d.remixTitle)return '';
    const rows=d.remixGroup?items.filter(q=>q.remixGroup===d.remixGroup):[];
    if(rows.length<2)return '<span class="pill">'+esc(d.remixTitle)+'</span>';
    return '<div class="rx-switch" aria-label="成片版本">'+rows.map(x=>B('remixVersion:'+x.id,esc(x.remixTitle)+' · '+x.sec+' 秒','',x===d?'on':'','aria-pressed="'+(x===d)+'"')).join('')+'</div>';
  }
  document.addEventListener('click',e=>{
    const el=e.target.closest('[data-act]');if(!el)return;
    const [k,p]=el.dataset.act.split(':');
    if(k==='smartVideo'){if(modal.open)modal.close();open(p===undefined?undefined:Number(p))}
    if(k==='remixVersion'){
      const n=items.findIndex(d=>d.id===Number(p)&&d.remixGroup&&d.remixGroup===getItem()?.remixGroup);
      if(n<0||n===sel)return;
      sel=n;shot=0;step=2;editOpen=false;creationOutput.restore(getItem());go('edit');if(!playing)togglePlay();
    }
  });
  function open(initial){
    if(document.querySelector('#remixBox,#patternBox'))return;
    if(playing)togglePlay();
    const branch=activeStoreId,originalOutput={mode,route,edRes,mtRatio};
    const dialog=document.createElement('dialog');
    dialog.id='remixBox';dialog.setAttribute('aria-labelledby','rxTitle');
    document.body.append(dialog);
    const $r=q=>dialog.querySelector(q);
    const AC=new AbortController();
    let source=null,objectUrl='',cleanup=null,busy=false,committed=false,method='',result=null,job='',work=null;
    let active=true,previewSettings={},error='',writeIssue=false;
    const validPage=()=>active&&branch===activeStoreId;
    // One editable brief per clip and operation, independent of the local renderer.
    const notes=new Map();
    function mergeNote(previous,manual,next){
      if(previous===next)return manual;
      if(previous===manual)return next;
      return mergeMerchantPrompt(previous,manual,next);
    }
    function mountNote(key,build,anchor=$r('.rx-error')){
      const panel=document.createElement('section');panel.className='creation-note';
      panel.innerHTML='<label>创作提示词<textarea data-rx-prompt rows="4" maxlength="4000" aria-label="创作提示词"></textarea></label>'+
        '<small>本机按剪辑设置制作，提示词供记录和复制。</small>'+
        '<div><button type="button" data-rx-copy>复制提示词</button><button type="button" data-rx-reset>恢复推荐</button></div><small role="status"></small>';
      anchor.before(panel);
      const field=panel.querySelector('textarea'),msg=panel.querySelector('[role=status]');
      const reset=panel.querySelector('[data-rx-reset]'),copy=panel.querySelector('[data-rx-copy]');
      function fit(){
        field.style.height='auto';field.style.height=field.scrollHeight+4+'px';
      }
      function sync(){
        const recommended=build(),note=notes.get(key);
        if(note&&note.base!==recommended){
          note.text=mergeNote(note.base,note.text,recommended);
          note.base=recommended;
          msg.textContent='已同步剪辑设置，请核对手写内容。';
        }
        const text=note?.text??recommended;
        if(field.value!==text)field.value=text;
        reset.disabled=!notes.has(key);copy.disabled=!field.value.trim();fit();
      }
      field.oninput=()=>{notes.set(key,{base:build(),text:field.value});msg.textContent='';sync()};
      reset.onclick=()=>{notes.delete(key);msg.textContent='已按当前设置恢复。';sync()};
      copy.onclick=async()=>{
        try{
          if(navigator.clipboard)await navigator.clipboard.writeText(field.value);
          else{field.focus();field.select();if(!document.execCommand('copy'))throw Error()}
          msg.textContent='已复制提示词。';
        }catch{field.focus();field.select();msg.textContent='已选中，长按或按 Ctrl+C 复制。'}
      };
      sync();return sync;
    }
    function rhythmNote(r){
      return ['用本店素材制作「'+(r.title||'仿拍短片')+'」，只参考原片节奏。',...r.labels.map((l,i)=>'第 '+(i+1)+' 镜 · '+(r.seconds[i]||'待定')+' 秒 · '+(l||'待补充'))].join('\n');
    }
    const disposeSource=()=>{
      if(objectUrl)URL.revokeObjectURL(objectUrl);
      objectUrl='';source=null;work=null;result=null;notes.clear();
    };
    function leavePage(){
      if(cleanup){cleanup();cleanup=null}
      dialog.querySelectorAll('video').forEach(v=>{v.pause();v.removeAttribute('src');v.load()});
    }
    function close(){
      if(!active)return;
      active=false;AC.abort();leavePage();disposeSource();
      if(!committed)({mode,route,edRes,mtRatio}=originalOutput);
      if(dialog.open)dialog.close();dialog.remove();
    }
    function block(value){
      busy=value;
      dialog.querySelectorAll('[data-rx]').forEach(b=>{
        if(value&&!b.disabled){b.dataset.locked='1';b.disabled=true}
        if(!value&&b.dataset.locked){delete b.dataset.locked;b.disabled=false}
      });
    }
    dialog.oncancel=e=>{e.preventDefault();if(!busy)close()};
    dialog.onclose=()=>{if(!dialog.open&&!dialog.hidden)close()};
    const issue=message=>{
      const el=$r('.rx-error');
      if(!el)return;
      el.textContent=message;
      el.scrollIntoView({block:'nearest'});
    };
    function pageOf(title,body,footer='',back='',step=''){
      leavePage();
      dialog.innerHTML='<div class="rx-head">'+(back?button(back,I('back'),'rx-icon','aria-label="返回"'):'')+
        '<h2 id="rxTitle">'+title+'</h2>'+(step?'<small>'+step+'</small>':'')+
        button('close',I('close'),'rx-icon','aria-label="关闭智能成片"')+'</div>'+
        '<div class="rx-body">'+body+'<div class="rx-error" role="alert"></div></div>'+
        (footer?'<div class="rx-footer">'+footer+'</div>':'');
      if(!dialog.open)dialog.showModal();
      $r('.rx-body').scrollTop=0;
    }
    function start(){
      leavePage();disposeSource();method='';job='';
      const rhythms=[...saved.values()].filter(r=>r.branch===branch).reverse();
      const clips=ownClips().filter(x=>x.m.video);
      const demo=storePatterns[sector][0],frames=patternPics(sector===4?3:sector);
      const sample=button('sample',frames.map(url=>'<img alt="" src="'+url+'">').join('')+
        '<span>'+I('play')+esc(demo[0])+' · '+demo[4]+' 秒</span>','rx-example','aria-label="看样片，'+esc(demo[0])+'"');
      pageOf('智能成片','<div class="rx-start">'+
        '<section><h3>'+I('photo')+'模板跟拍</h3><p>还没拍？先选样片，再逐镜跟着拍。</p>'+
        sample+button('templates','选行业模板'+I('next'),'primary')+'</section>'+
        '<section><h3>'+I('play')+'用已有视频</h3><p>剪出多个版本，或模仿参考视频。</p>'+
        button('upload',I('plus')+'<b>上传视频</b><small>从本机或相册选择</small>','rx-upload')+
        button('library',I('folder')+'从素材库选择'+(clips.length?'（'+clips.length+'）':''),'btn')+'</section></div>'+
        '<small class="rx-format">可上传浏览器能播放的 MP4、MOV、WebM 视频，单个文件不超过 200 MB。</small>'+
        (rhythms.length?'<h3>本店保存的仿拍模板</h3><div class="rx-list">'+rhythms.map(r=>'<div class="rx-saved">'+
          button('reuse:'+r.key,'<b>'+esc(r.title)+'</b><small>'+r.seconds.join(' + ')+' 秒 · 重新跟拍</small>','rx-reuse')+
          button('remove:'+r.key,'移除','link tiny')+'</div>').join('')+'</div>':'')+
        '<input type="file" id="rxUpload" accept="video/*,.mp4,.webm,.mov" hidden>');
      $r('#rxUpload').onchange=e=>{
        const f=e.target.files?.[0];e.target.value='';if(f)choose(f);
      };
      if(error){issue(error);error=''}
    }
    function library(){
      const clips=ownClips().filter(x=>x.m.video);
      pageOf('选本店视频','<p>'+esc(shop)+' · '+clips.length+' 条视频</p>'+
        (clips.length?'<div class="rx-list">'+clips.map(({m,i})=>button('pick:'+i,'<img src="'+m.poster+'" alt=""><span><small>'+mediaLabel(m)+'</small></span>'+I('next'),'rx-clip')).join('')+'</div>':
        '<p class="rx-sub">本店暂时没有视频。返回后点「上传视频」即可从相册选择。</p>'),'','start');
    }
    function pick(i){
      const m=media[i];if(!m?.video||m.branch!==branch||m.original>=0)return;
      choose(m.file,i);
    }
    function choose(file,index){
      if(!file.type.startsWith('video/')||!file.size||file.size>200*1048576){
        error='请选择可播放的本机视频，文件不能超过 200 MB。';start();return;
      }
      leavePage();disposeSource();
      if(index==null)objectUrl=URL.createObjectURL(file);
      source={file,index,url:objectUrl||media[index].src};job=id();
      choices();
    }
    function sourceBar(){
      return '<div class="rx-source"><video muted playsinline controls preload="auto" src="'+source.url+'"></video><div><small class="rx-meta">'+(source.duration?num(source.duration):'正在读取视频…')+'</small>'+button('start','换视频','link tiny')+'</div></div>';
    }
    function choices(){
      ({mode,route,edRes,mtRatio}=originalOutput);
      method='';previewSettings={};
      pageOf('智能成片',sourceBar()+'<h3>你想怎么处理这条视频？</h3>'+
        '<div class="rx-choices">'+actions.map(([key,label,desc,icon])=>button('do:'+key,
          '<i>'+I(icon)+'</i><span><b>'+label+'</b><small>'+desc+'</small></span>'+I('next'),
          'rx-choice '+key,'disabled')).join('')+'</div>','','start','选做法');
      const v=$r('video'),meta=$r('.rx-meta');
      const invalid=()=>{meta.textContent='无法播放';issue('视频读取失败。请换用可播放的 MP4 视频，时长至少 1 秒。')};
      v.onloadedmetadata=()=>{
        if(!Number.isFinite(v.duration)||v.duration<1||!v.videoWidth){invalid();return}
        source.duration=v.duration;meta.textContent=num(v.duration)+' · '+v.videoWidth+' × '+v.videoHeight;
        dialog.querySelectorAll('.rx-choice').forEach(b=>b.disabled=false);
      };
      v.onerror=()=>{if(v.isConnected)invalid()};
    }
    async function storeFile(){
      if(source.index==null){
        source.index=await readShopAsset(source.file);
        localWorkspace.schedule();writeIssue=!await localWorkspace.flush();
      }
      return source.index;
    }
    async function analyze(){
      if(source.analysis)return source.analysis;
      pageOf('正在分析视频','<p>在本机查找画面变化和可用片段，原视频保持不变。</p><progress class="rx-meter" max="1" value="0"></progress>');
      const meter=$r('progress');
      const analysis=await videoScenes.analyze(source.file,{signal:AC.signal,onProgress:f=>{meter.value=f}});
      if(!validPage())throw Error('已取消分析');
      source.analysis=analysis;return analysis;
    }
    function thumbs(a){
      return '<div class="rx-scenes">'+a.scenes.map((s,i)=>'<figure><img src="'+s.thumbnail+'" alt="第 '+(i+1)+' 段"><figcaption>'+s.start.toFixed(1)+' – '+num(s.end)+'</figcaption></figure>').join('')+'</div>';
    }
    async function proceed(kind){
      method=kind;
      if(kind==='style'){restyle(false);return}
      const a=await analyze();
      if(!validPage())return;
      if(kind==='follow'||kind==='swap'){
        const total=Math.min(90,Math.max(3,Math.round(a.duration)));
        const plan=videoScenes.plan(a,total,{reference:true});
        const label=kind==='swap'?'换成我家的商品':'我想模仿这条视频';
        const r=work?.kind===kind?work:{kind,key:kind+'-'+job,branch,title:label,
          labels:lessons[sector].map(l=>l[0]),seconds:plan.map(s=>s.sec)};
        work=r;rhythm(r);return;
      }
      versions(kind);
    }
    function rhythm(r){
      const a=source?.analysis,swap=r.kind==='swap';
      work=r;
      pageOf(swap?'换成我家的商品':'按参考视频仿拍',
        (a?'<p>'+esc(a.note)+' 以下为原片时间，每个新镜头可设 1 到 30 秒。</p>'+thumbs(a):'<p>已载入本店模板，分镜时长和拍摄内容均可调整。</p>')+
        '<h3>安排本店的三个镜头</h3><p>'+(swap?'用本店照片或视频替换整段镜头，保留原片节奏。暂不支持在原画面中单独替换物体。':'只借用参考片的节奏，下面是按本店行业给出的拍法。可修改后逐镜跟拍。')+'</p>'+
        '<div class="rx-beats">'+r.labels.map((l,i)=>'<div><b>'+(i+1)+'</b><input aria-label="第 '+(i+1)+' 镜拍什么" data-label="'+i+'" maxlength="16" value="'+esc(l)+'"><input aria-label="第 '+(i+1)+' 镜时长" type="number" min="1" max="30" step="1" data-sec="'+i+'" value="'+r.seconds[i]+'">秒</div>').join('')+
        '</div><div class="rx-savebar"><label>模板名<input id="rxTitleInput" maxlength="18" value="'+esc(r.title)+'"></label>'+button('save','保存为模板','btn')+'</div><p class="rx-info" role="status">模板只保存镜头说明和时长。</p>',
        '<span id="rxTotal"></span>'+button('shoot',swap?'换上本店素材':'开始跟拍','primary'),source?'choices':'start','定分镜');
      function update(){
        r.title=$r('#rxTitleInput').value.trim();
        r.labels=[...dialog.querySelectorAll('[data-label]')].map(i=>i.value.trim());
        r.seconds=[...dialog.querySelectorAll('[data-sec]')].map(i=>Number(i.value));
        const ok=r.seconds.every(x=>Number.isInteger(x)&&x>=1&&x<=30)&&r.labels.every(Boolean);
        $r('#rxTotal').textContent=ok?'共 '+r.seconds.reduce((a,b)=>a+b,0)+' 秒':'请填镜头名和 1–30 整秒';
        $r('[data-rx=shoot]').disabled=!ok;
        $r('[data-rx=save]').disabled=!ok||!r.title;
        $r('.rx-info').textContent='模板只保存镜头说明和时长。';
      }
      const syncNote=mountNote(r.key,()=>rhythmNote(r));
      $r('.rx-body').oninput=e=>{if(!e.target.matches('[data-rx-prompt]')){update();syncNote()}};update();
    }
    function shoot(){
      const r=snap(work),swap=r.kind==='swap';
      const box=document.createElement('dialog');box.id='patternBox';
      box.className=document.title.includes('手机版')?'pt-phone':'';
      box.setAttribute('aria-label',swap?'换上本店商品':'按参考视频跟拍');
      const cap=()=>'<div class="pt-bar">'+button('back',I('back')+'返回分镜','link pt-back')+'<b>智能成片</b>'+button('close',I('close'),'icon','aria-label="关闭"')+'</div>';
      const pic=(url,name)=>url?'<img src="'+url+'" alt="'+esc(name)+'">':'<div class="pt-blank">'+I('photo')+'</div>';
      const stages=r.labels.map((l,i)=>[l,l===lessons[sector][i][0]?lessons[sector][i][1]:'按「'+l+'」取景，让主体清晰完整，拍摄时保持画面稳定。',source?.analysis?.scenes[i].thumbnail]);
      let exit;
      function end(returning){
        exit?.();box.close();box.remove();
        if(returning){dialog.hidden=false;rhythm(work)}
        else{committed=true;close()}
      }
      const sum=r.seconds.reduce((a,b)=>a+b,0);
      const custom={template:[r.title||'本店仿拍','',0,sector===3?1:0,sum,0],key:r.key,seconds:r.seconds,exclude:source?.index,swap,videoPrompt:notes.get(r.key)?.text??rhythmNote(r)};
      dialog.hidden=true;dialog.close();
      document.body.append(box);
      exit=templateFollow.begin({box,cap,close:()=>end(false),s:sector,j:0,stages,pic,watch:()=>end(true),custom});
      box.addEventListener('click',e=>{
        const act=e.target.closest('[data-rx]')?.dataset.rx;
        if(act==='back')end(true);
        if(act==='close'){exit();box.close();box.remove();close()}
      });
      box.addEventListener('cancel',e=>{if(!e.defaultPrevented){e.preventDefault();end(true)}});
      box.showModal();
    }
    function restyle(forVersion){
      pageOf('修改视频画面',sourceBar()+'<div id="rxStyle"></div>','',forVersion?'manyBack':'choices');
      cleanup=videoRestyle.mount($r('#rxStyle'),{
        file:source.file,preview:$r('video'),initialMode:forVersion?'ai':'local',onBusy:block,
        onResult:async(file,meta)=>{
          await storeFile();
          if(!validPage())return;
          const label=(meta.ai?'AI 创意':'本机调色')+' · '+(meta.style||'新版本');
          const m=await readShopAsset(file,label);
          result={index:m,ai:!!meta.ai,label,videoPrompt:meta.videoPrompt};
          localWorkspace.schedule();
          writeIssue=!await localWorkspace.flush();
          if(validPage())styled();
        }
      });
    }
    function styled(){
      const m=media[result.index];
      pageOf('新视频已生成','<video class="rx-result" controls muted autoplay playsinline src="'+m.src+'"></video><h3>'+esc(result.label)+'</h3>'+
        '<p>'+mediaLabel(m)+' · '+(writeIssue?'保存失败，请先下载文件。':'新视频和原片已分开保存在本店素材库。')+'</p>',
        '<a class="btn" href="'+m.src+'" download="'+esc(m.file.name)+'">下载新视频</a>'+button('manyBack','继续做多个版本','primary'),'choices');
    }
    const maxSec=()=>Math.min(90,Math.floor(source.duration+.04));
    let form={},chosen=new Set(),formKind='',variants=[];
    const choicesList=()=>[
      ['display','商品展示版',sector===0?'果实外观、颜色和细节':'展示外观、颜色和细节',6],
      ['quality','品质介绍版',sector===0?'新鲜度、果肉和包装':'讲清用料、品质或服务过程',10],
      ['visit','到店引流版','门店环境、商品和到店活动',15],
      ['screen','门店轮播版','商品介绍、价格和购买信息，静音播放',15],
      ['creative',result&&!result.ai?'调色创意版':'AI 创意版',result?'使用刚才生成的新画面':'需先生成创意画面，再自选时长',Number(form.creativeSec)||6]
    ];
    const labels={trim:'自动精剪',many:'一条视频做多个版本',update:'更新以前的视频'};
    function versionNote(singleKey){
      if(singleKey&&notes.has('versions'))return notes.get('versions').text;
      const entries=variants.filter(([k])=>singleKey?k===singleKey:chosen.has(k));
      const lines=['使用「'+shop+'」的实拍视频，介绍'+(form.name.trim()||'本店商品或服务')+'。'];
      if(form.fact.trim())lines.push('展示重点 · '+form.fact.trim());
      if(form.last.trim())lines.push('片尾字幕 · '+form.last.trim());
      for(const [k,label,,n] of entries){
        const sec=k==='single'?form.seconds:k==='creative'?form.creativeSec:n;
        const screen=k==='screen'||mode==='tv';
        const target=screen?'门店屏幕 '+fmt(k==='screen'?form.screenRes:edRes):'美团视频 '+creationOutput.selected(previewSettings).join(' / ');
        const audio=!screen&&form.music?'模板配乐':'静音';
        lines.push(label+' · '+(sec||'待定')+' 秒 · '+target+' · '+audio);
        if(screen&&form.price.trim())lines.push('店内价 · '+form.price.trim()+' 元 / '+form.unit);
        if(k==='creative'&&result?.videoPrompt)lines.push(result.videoPrompt);
      }
      if(method==='update')lines.push('保留原片顺序，叠加新字幕。');
      return lines.join('\n');
    }
    function versions(kind){
      method=kind;
      const a=source.analysis,limit=maxSec(),many=kind==='many',update=kind==='update';
      if(formKind!==kind||form.job!==job){
        const retained=form.job===job?form:{};
        formKind=kind;form={job,name:'',fact:'',price:'',last:'',unit:profile.unit,music:true,screenRes:res,...retained,seconds:Math.max(3,Math.min(limit,update?90:10))};
        chosen=new Set(many?[limit>=6?'display':'short']:['single']);
      }
      if(result&&!form.creativeSec)form.creativeSec=Math.min(15,Math.max(3,Math.floor(media[result.index].el.duration)));
      variants=many?choicesList():[['single',labels[kind],'',form.seconds]];
      if(many&&limit<6)variants.unshift(['short','短片展示版','按原视频可用时长剪辑',Math.max(3,limit)]);
      const input=(key,label,ph,len=36,attr='')=>'<label>'+label+'<input data-field="'+key+'" maxlength="'+len+'" placeholder="'+esc(ph)+'" value="'+esc(form[key])+'" '+attr+'></label>';
      const short=limit<3;
      const versionsHTML=variants.map(([key,label,desc,sec])=>{
        const creative=key==='creative',max=creative&&result?Math.floor(media[result.index].el.duration+.04):limit;
        const disabled=creative?!result||max<3:sec>limit&&key!=='short';
        return '<div class="rx-option"><label><input type="checkbox" value="'+key+'" '+(chosen.has(key)?'checked ':'')+(disabled?'disabled ':'')+'name="rxVersion">'+
          '<span><b>'+label+'</b><small>'+(disabled&&!creative?'原视频不足 '+sec+' 秒':creative&&result&&max<3?'新画面不足 3 秒':desc)+'</small></span></label>'+
          (creative&&!result?button('creative','去改画面','link tiny'):creative&&max>=3?'<input data-field="creativeSec" aria-label="创意版时长" type="number" min="3" max="'+Math.min(max,90)+'" value="'+sec+'">秒':'<b>'+sec+' 秒</b>')+'</div>';
      }).join('');
      const song='<label class="rx-check"><input type="checkbox" data-field="music" '+(form.music?'checked':'')+'>添加模板配乐</label>';
      pageOf(labels[kind],'<p>'+esc(a.note)+' 原片 '+num(a.duration)+'。</p>'+thumbs(a)+
        (many?'<h3>选择版本，可多选</h3><div class="rx-options">'+versionsHTML+'</div>':
          '<label>成片时长（秒）<input type="number" min="3" max="'+Math.max(3,limit)+'" data-field="seconds" value="'+form.seconds+'"></label>')+
        (short?'<p>素材不足 3 秒，最短版本会停留在尾帧。</p>':'')+
        (update?'<p class="rx-sub">按原顺序从开头截取，最多保留 90 秒。新字幕会叠加在画面上，原片内已有文字无法擦除。</p>':'')+
        '<div class="rx-fields">'+input('name','商品或服务名称','如鲜摘草莓',14,'required')+
          input('price','店内价（元）','选填',8,'inputmode="decimal"')+
          '<label>单位<select data-field="unit">'+units.map(u=>'<option '+(u===form.unit?'selected':'')+'>'+esc(u)+'</option>').join('')+'</select></label></div>'+
        input('fact',update?'新的商品介绍':'想让顾客了解的细节','请按商品实情填写，可留空')+
        input('last',update?'新活动或结尾字幕':'到店信息或片尾字幕','如本店地址、营业时间，可留空')+
        song+'<small>剪辑版不保留现场原声，超过配乐时长的部分静音。门店轮播版固定静音。</small>'+
        '<div id="rxOutput">'+creationOutput.markup(previewSettings)+'</div>'+
        '<label id="rxScreen" hidden>门店轮播版尺寸<select data-field="screenRes">'+resList.map(v=>'<option value="'+v+'" '+(v===form.screenRes?'selected':'')+'>'+fmt(v)+'</option>').join('')+'</select></label><p class="rx-info"></p>',
        '<span id="rxCount"></span>'+button('make','生成并预览','primary'),'choices','填资料');
      creationOutput.bind($r('#rxOutput'),previewSettings);
      const syncNote=mountNote('versions',()=>versionNote());
      for(const type of ['click','change'])$r('#rxOutput [data-creation-output]').addEventListener(type,syncNote);
      function refresh(){
        if(many)chosen=new Set([...dialog.querySelectorAll('[name=rxVersion]:checked')].map(c=>c.value));
        $r('#rxCount').textContent=many?'已选 '+chosen.size+' 个版本':'保留原片';
        $r('[data-rx=make]').disabled=!chosen.size;
        $r('[data-rx=make]').textContent=chosen.size>1?'生成 '+chosen.size+' 个版本':'生成并预览';
        $r('.rx-info').textContent=chosen.has('screen')?'门店轮播版将按门店屏幕尺寸生成，价格仅在门店版展示。':'生成后在「我的作品」里可以继续编辑和下载。';
        $r('#rxOutput').hidden=chosen.size===1&&chosen.has('screen');
        $r('#rxScreen').hidden=!chosen.has('screen');
        $r('.rx-check').hidden=$r('#rxOutput').hidden;syncNote();
      }
      $r('.rx-body').oninput=e=>{
        if(e.target.matches('[data-rx-prompt]'))return;
        const k=e.target.dataset.field;
        if(k)form[k]=e.target.type==='checkbox'?e.target.checked:e.target.value;
        refresh();
      };
      refresh();
    }
    async function make(){
      if(!chosen.size||busy)return;
      const name=form.name.trim(),fact=form.fact.trim(),last=form.last.trim(),price=form.price.trim(),unit=form.unit;
      const focus=(key,msg)=>{$r('[data-field="'+key+'"]').focus();issue(msg)};
      if(!name)return focus('name','请先填写商品或服务名称。');
      if(price&&(!/^\d{1,5}(\.\d{1,2})?$/.test(price)||!Number(price)))return focus('price','价格请填正数，最多两位小数。');
      if(/^[\d.，。!?]+$/.test(fact))return focus('fact','请注明数字代表的内容或单位。');
      if(/[<>]/.test(name+fact+last))return issue('请用普通文字填写资料。');
      const group=id(),list=[];
      const versionDefs=variants.filter(([key])=>chosen.has(key));
      creationOutput.remember(previewSettings);
      for(const [key,title,desc,n] of versionDefs){
        const creative=key==='creative';
        const sec=key==='single'?Number(form.seconds):creative?Number(form.creativeSec):n;
        const max=creative?Math.min(90,Math.floor(media[result.index].el.duration+.04)):Math.max(3,maxSec());
        if(!Number.isInteger(sec)||sec<3||sec>max)return focus(creative?'creativeSec':'seconds','请填写 3 至 '+max+' 之间的整数秒。');
        const nameOfShop=shop.slice(0,36),detail=fact||'近看细节',end=last||nameOfShop;
        const captions={
          display:['看看整体',detail,last||'再看一眼细节'],
          quality:['从外观到细节',detail,last||'选购时看清规格'],
          visit:[nameOfShop,fact||name,end===nameOfShop?'欢迎到店看看':end],
          screen:[name,detail,end],
          creative:[name,detail,end]
        }[key]||[name,detail,end];
        const d={base:-1,store:shop,name,price,unit,enabled:true,end:'',text:fact||name,userText:true,
          answer:fact,factName:name,ask:sector===3?1:0,tag:0,plan:0,cover:0,sec,track:-1,offset:0,volume:70,
          making:'shoot',videoDirection:'实拍剪辑 · '+title,videoPrompt:versionNote(key),remixTitle:title,remixGroup:group,remixLabels:['开头','中段','片尾'],reelStyle:sector};
        const problem=easyProblem({...d,text:captions.join(' ')});
        if(problem)return issue(problem);
        for(const k of Object.keys(previewSettings))if(k.startsWith('output'))d[k]=snap(previewSettings[k]);
        if(key==='screen'){d.outputMode='tv';d.outputRes=form.screenRes}
        list.push({key,d,captions,creative});
      }
      block(true);
      try{
        const index=await storeFile();if(!validPage())return;
        for(const {d,key,captions,creative} of list){
          const idx=creative?result.index:index;
          const a=creative||method==='update'?null:source.analysis;
          const arranged=a?videoScenes.plan(a,d.sec,{reference:key==='visit'}):timing(d.sec).map((sec,i,all)=>({sec,start:all.slice(0,i).reduce((v,k)=>v+k,0)}));
          d.m=idx;
          d.cuts=arranged.map(({sec,start},i)=>({m:idx,sec,start:Math.max(0,Math.min(start,media[idx].el.duration-.12)),kind:i,caption:captions[i].slice(0,36),fit:key==='quality'&&i===1?'near':'fill'}));
          if(form.music&&d.outputMode==='mt')attachTune(d,sector,d.sec<=6?1:0,d.sec<=6?6:10);
        }
        const first=items.length;
        for(const {d} of list){
          d.id=d.uid=nextId++;items.push(d);creationOutput.restore(d);addRecord(d,mode,getRes());
        }
        sel=first;creationOutput.restore(getItem());shot=0;editOpen=false;step=2;homeVideoChat=null;nextMaking='shoot';
        committed=true;close();go('edit');if(!playing)togglePlay();
        localWorkspace.schedule();
        const ok=await localWorkspace.flush();
        toast(!ok||writeIssue?'本机保存未完成，请下载并保留原文件。':'已生成 '+list.length+' 个版本，可在「我的作品」继续编辑。');
      }finally{if(active)block(false)}
    }
    dialog.onclick=async e=>{
      const btn=e.target.closest('[data-rx]');if(!btn||busy)return;
      const [act,k]=btn.dataset.rx.split(':');
      try{
        switch(act){
          case 'close':close();break;
          case 'start':start();break;
          case 'templates':case 'sample':close();showPatterns(act==='sample'?0:-1);break;
          case 'choices':choices();break;
          case 'upload':$r('#rxUpload').click();break;
          case 'library':library();break;
          case 'pick':pick(+k);break;
          case 'do':await proceed(k);break;
          case 'save':{
            saved.set(work.key,snap(work));localWorkspace.schedule();
            const ok=await localWorkspace.flush();
            if($r('.rx-info'))$r('.rx-info').textContent=ok?'已保存。下次点「智能成片」可直接使用。':'保存失败，请保留本页。';
            break;
          }
          case 'reuse':if(saved.get(k)?.branch===branch)rhythm(snap(saved.get(k)));break;
          case 'remove':if(saved.get(k)?.branch===branch){
            if(!btn.dataset.confirm){btn.dataset.confirm='1';btn.textContent='确认移除';return}
            saved.delete(k);localWorkspace.schedule();start()
          }break;
          case 'shoot':shoot();break;
          case 'make':await make();break;
          case 'creative':restyle(true);break;
          case 'manyBack':await proceed('many');break;
        }
      }catch(err){
        if(!validPage())return;
        block(false);if($r('progress'))choices();
        issue(err.message||'未能完成处理，请重新选择视频。');
      }
    };
    if(initial==null)start();else pick(initial);
  }
  return {entry,snapshot,restore,versionTabs,open};
})();
