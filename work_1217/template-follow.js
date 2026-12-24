// Keep source files in the shop library independently of the editable timeline.
async function readShopAsset(file, guideLabel = '') {
  if (!/^(video|image)\//.test(file.type) || file.size > 200 * 1048576)
    throw Error('请选择 200 MB 以内的照片或视频');
  const branch = activeStoreId;
  const src = URL.createObjectURL(file);
  const video = file.type.startsWith('video/');
  const el = video ? document.createElement('video') : new Image();
  try {
    if (video) { el.playsInline = true; el.muted = true; el.preload = 'auto'; }
    await new Promise((resolve,reject) => {
      const timer=setTimeout(()=>end('读取超时，请重新选择'),15000);
      function end(message) {
        clearTimeout(timer);
        el.onloadeddata=el.onload=el.onerror=null;
        if (message) reject(Error(message)); else resolve();
      }
      el[video?'onloadeddata':'onload']=()=>end();
      el.onerror=()=>end('无法读取，请换用可播放的视频或 JPG 照片');
      el.src=src;
    });
    if (video && (!Number.isFinite(el.duration) || el.duration<1)) throw Error('视频至少需要 1 秒');
    let poster=src;
    if (video) {
      const c=document.createElement('canvas');
      c.width=320;
      c.height=Math.max(1,Math.min(640,Math.round(320*el.videoHeight/el.videoWidth)));
      c.getContext('2d').drawImage(el,0,0,c.width,c.height);
      poster=c.toDataURL('image/jpeg');
    }
    if (branch!==activeStoreId) throw Error('门店已切换，请重新选择素材');
    return media.push({src,el,video,poster,file,guideLabel,branch,original:-1})-1;
  } catch (error) {
    URL.revokeObjectURL(src);
    throw error;
  }
}

function ownClips() {
  return media.map((m,i)=>({m,i})).filter(({m})=>m.branch===activeStoreId&&m.original<0).reverse();
}
function clipName(m) {
  return m.guideLabel || m.file?.name || '门店实拍';
}
function startFromSource(i) {
  const m = media[i];
  if(!m || m.branch!==activeStoreId || m.original>=0)return;
  const id = nextId++;
  sel=items.push({id,uid:id,m:i,unit:profile.unit,name:'',price:'',text:'',tag:0,sec:10,
    end:'',enabled:true,store:shop,base:-1,making:m.video?'shoot':'photo'})-1;
  modal.close();
  nextMaking=getItem().making;
  toEditor();
}
function merchantLibrary() {
  const clips=ownClips();
  pop('门店素材库',
    '<small>'+esc(shop)+' · '+clips.length+' 份实拍 · 保存在当前浏览器</small>'+
    '<div class="row">'+B('smartVideo','智能成片','spark','primary grow')+
    B('originAlbum','添加素材','plus','btn grow')+'</div>'+
    (clips.length?clips.map(({m,i})=>
      '<div class="entry library-clip"><button type="button" class="clip-preview" data-act="viewOriginal:'+i+'" aria-label="查看原片 '+esc(clipName(m))+'">'+
      '<img class="thumb" src="'+m.poster+'" alt="">'+(m.video?I('play'):'')+'</button>'+
      '<div class="grow"><small>'+mediaLabel(m)+'</small>'+
      ''+'</div>'+B('material:'+i,'做视频','','link tiny')+'</div>').join('')
    :'<div class="empty">拍下第一段素材，或从相册添加照片和视频。</div>')+
    '<small>拍摄和补拍的原件都会保留。点击缩略图可查看、下载原片。</small>');
}
function viewOriginal(i) {
  const m=media[i];
  if(!m || m.branch!==activeStoreId || m.original>=0)return;
  pop('查看原片', ''+
    (m.video?'<video controls playsinline src="'+m.src+'" class="library-view"></video>':
    '<img class="library-view" src="'+m.src+'" alt="原片">')+
    '<small>'+mediaLabel(m)+'</small>'+
    '<a class="btn" download="'+esc(m.file.name)+'" href="'+m.src+'">下载原片</a>'+
    (m.video?B('smartVideo:'+i,'智能成片','spark','btn wide'):'')+
    B('backToLibrary','返回素材库','back','primary wide'));
  const film=modal.querySelector('video.library-view');
  if(film)modal.addEventListener('close',()=>film.pause(),{once:true});
}
async function addLibraryFiles(files) {
  const errors=[];
  pop('正在保存实拍','<p>请稍候，完成后会回到本店素材库。</p>',true);
  for(const file of files) {
    try { await readShopAsset(file); }
    catch(error) { errors.push(file.name+' · '+error.message); }
  }
  localWorkspace.schedule();
  const saved=await localWorkspace.flush();
  if(page==='home')render();
  if(errors.length || !saved) {
    pop('检查素材',(!saved?note('暂时无法持久保存，请保留原文件。'):'')+
      '<p>'+errors.map(esc).join('<br>')+'</p>'+B('backToLibrary','查看素材库','folder','primary wide'));
  } else merchantLibrary();
}

const templateFollow=(()=>{
  const sessions = new Map();
  const snapshot=()=>[...sessions];
  function restore(rows) {
    sessions.clear();
    for(const [k,d] of rows||[]) if(Array.isArray(d?.slots)&&d.slots.length===3)sessions.set(k,d);
  }
  function begin({box,cap,close,s,j,stages,pic,bt,watch,custom}) {
    const t=custom?.template||storePatterns[s][j], [title,subtitle,order,focus,duration,asset]=t;
    const branch=activeStoreId, key=branch+'/'+s+'/'+(custom?.key||j);
    const periods=custom?.seconds||timing(duration), kinds=orders[order];
    const presenter=asset===2, mustFilm=asset===0&&!custom?.swap;
    const positions=presenter?[1]:[0,1,2];
    const onlyPhoto=asset===1||presenter;
    const info=sessions.get(key)||{slots:[null,null,null],name:'',price:'',answer:'',unit:types[s].unit};
    // The template dialog owns its draft. Keep legacy answers on the suggested question.
    const multi=s===sector&&!custom, removed=new Map();
    const initial=[{ask:focus,custom:'',answer:info.answer||''}];
    const topics=multi?(info.concerns??=initial):initial;
    const owns=id=>Number.isInteger(id)&&media[id]?.branch===branch&&media[id]?.original<0&&id!==custom?.exclude;
    info.slots=info.slots.map(id=>owns(id)?id:null);
    let active=positions.find(i=>info.slots[i]===null)??positions[0];
    let busy=false, finished=false, warning='', before=null, last=-1;
    const stopReview=()=>$f('video.follow-original')?.pause();
    const $f=q=>box.querySelector(q);
    const chosen=()=>positions.filter(i=>owns(info.slots[i]));
    const needed=mustFilm?3:1;
    const ready=()=>chosen().length>=needed;
    const action=(name,text,cl='btn',extra='')=>'<button type="button" class="'+cl+'" data-follow="'+name+'" '+extra+'>'+text+'</button>';
    const save=()=>{sessions.set(key,info);localWorkspace.schedule()};
    const banner=(n,word)=>'<div class="follow-progress">'+[custom?'看分镜':'选模板','拍素材','填资料','看成片'].map((label,i)=>
      '<span class="'+(n===i?'at':n>i?'done':'')+'" '+(n===i?'aria-current="step"':'')+'><b>'+(n>i?'✓':i+1)+'</b>'+label+'</span>').join('')+'</div>';
    function resetOutput() {
      if(before&&!finished)({mode,route,mtRatio,edRes}=before);
      before=null;
    }
    function leave(){
      stopReview();
      resetOutput();
      box.onclick=null;
      box.removeEventListener('cancel',cancel);
      box.removeEventListener('close',leave);
      box.classList.remove('following');
    }
    function cancel(e){if(busy)e.preventDefault();else leave()}
    box.addEventListener('cancel',cancel);
    box.addEventListener('close',leave);
    box.classList.add('following');
    const scrollToTop=()=>{$f('.pt-scroll').scrollTop=0};
    function shoot() {
      stopReview();
      resetOutput();
      const count=chosen().length;
      const label=onlyPhoto?'拍照':'拍视频';
      const tip=mustFilm?'准备 3 份素材，优先实拍视频。每段前后各多留 1 秒。':'选 1 至 3 份素材，不足三段时会复用已选素材。';
      const review=owns(info.slots[last])?last:owns(info.slots[active])?active:-1;
      box.innerHTML=cap()+'<div class="pt-scroll">'+banner(1)+
        '<div class="pt-watch-title pt-guide"><h2 class="pt-title">'+esc(title)+'</h2>'+action('watch',custom?'调整分镜':I('play')+'再看样片','pt-again')+'</div>'+
        '<p class="pt-sub">'+esc(shop)+' · '+(presenter?'主播画面由模板提供，补一张商品图。':duration+' 秒 · '+tip)+'</p>'+
        '<div class="pt-steps follow-shots">'+stages.map(([name,hint,photo],i)=>{
          const m=media[info.slots[i]],auto=!positions.includes(i),isActive=i===active;
          const more=m?.video&&m.el.duration<periods[i]?' · 偏短，末帧会停留':'';
          const badge=auto?'模板':m?'已选':custom&&photo?'参考':'示意';
          return '<button type="button" class="pt-line follow-line '+(isActive?'active':'')+'" data-follow="slot'+i+'" '+
            (auto?'disabled':'aria-pressed="'+isActive+'"')+'><div class="pt-mini">'+pic(m?.poster||photo,name)+
            '<em class="'+(m?'real':'')+'">'+badge+'</em></div><div class="grow"><b>'+(i+1)+'　'+esc(name)+'</b>'+
            '<small>'+(presenter?'':periods[i]+' 秒')+more+'</small><p>'+esc(hint)+'</p></div>'+
            (auto?'':'<span class="follow-state">'+(isActive?'当前':m?'替换':'待添加')+'</span>')+'</button>';
        }).join('')+'</div>'+
        '<div class="follow-tools">'+
        '<b>第 '+(active+1)+' 镜 · '+esc(stages[active][0])+'</b>'+
        '<small>'+(onlyPhoto?'拍一张清晰的商品照片':('建议录 '+(periods[active]+2)+' 秒，成片取 '+periods[active]+' 秒'))+'</small>'+
        '<div class="follow-actions">'+action('camera',I('photo')+(owns(info.slots[active])?'重拍':label),'primary')+
        action('library','用本店素材')+action('upload','上传实拍','btn','data-pt="upload"')+'</div></div>'+
        '<div class="follow-status" role="status">'+esc(warning||'拍摄和上传的原片自动存入本店素材库，补拍保留原片。')+
        (review<0?'':action('review'+review,'回看第 '+(review+1)+' 镜原片','link tiny'))+'</div></div>'+
        '<div class="pt-footer"><span class="follow-count">'+(ready()?'素材已就绪':('已选 '+count+' / '+needed+' 镜'))+'</span>'+
        action('details','下一步，填资料'+I('next'),'primary',ready()?'':'disabled')+'</div>';
      scrollToTop();
    }
    function reviewOriginal(i) {
      const m=media[info.slots[i]];
      if(!owns(info.slots[i]))return;
      box.innerHTML=cap()+'<div class="pt-scroll">'+
        '<h2 class="pt-title">第 '+(i+1)+' 镜 · '+esc(stages[i][0])+'</h2>'+
        '<p class="pt-sub">'+esc(stages[i][1])+'</p>'+
        (m.video?'<video class="library-view follow-original" controls autoplay muted playsinline src="'+m.src+'"></video>':
          '<img class="library-view" alt="本店原片" src="'+m.src+'">')+
        '<p class="pt-sub">'+mediaLabel(m)+'</p></div>'+
        '<div class="pt-footer">'+action('slot'+i,'替换这一镜')+action('shots','返回分镜','primary')+'</div>';
      scrollToTop();
    }
    function library() {
      const own=ownClips().filter(({m,i})=>owns(i)&&(!onlyPhoto||!m.video));
      box.innerHTML=cap()+'<div class="pt-scroll">'+banner(1)+
        '<h2 class="pt-title">为第 '+(active+1)+' 镜选素材</h2><p class="pt-sub">'+esc(shop)+' · '+esc(stages[active][0])+'</p>'+
        '<div class="follow-library">'+(own.length?own.map(({m,i})=>
          action('reuse'+i,'<img src="'+m.poster+'" class="thumb" alt=""><div class="grow"><small>'+mediaLabel(m)+'</small></div><span>选用</span>','entry')
        ).join(''):'<div class="empty">本店还没有可用的'+(onlyPhoto?'照片':'实拍')+'，可以现在拍摄或上传。</div>')+
        '</div></div><div class="pt-footer">'+action('shots','返回分镜')+action('upload','上传实拍','primary')+'</div>';
      scrollToTop();
    }
    async function assign(start, ids, errors=[]) {
      if(branch!==activeStoreId)return;
      const sequence=positions.slice(positions.indexOf(start));
      ids.forEach((id,i)=>{if(owns(id)&&sequence[i]!=null)info.slots[sequence[i]]=id});
      if(ids.length) {
        last=sequence[ids.length-1]??start;
        active=positions.find(i=>info.slots[i]===null)??sequence[ids.length-1]??start;
        save();
      }
      const ok=await localWorkspace.flush();
      warning=(!ok?'本机保存未完成，请保留原文件。':ids.length?'已存入本店素材库。':'')+errors.join(' ');
      busy=false;
      if(box.open)shoot();
    }
    async function add(files,source) {
      if(!files.length||busy||!box.open||branch!==activeStoreId)return;
      const i=active, limit=presenter?1:3-i;
      if(files.length>limit){warning='从第 '+(i+1)+' 镜起最多可放 '+limit+' 份素材，请重新选择。';shoot();return}
      busy=true;
      const ids=[],errors=[];
      box.innerHTML='<div class="pt-scroll"><p class="pt-notice" role="status">正在读取实拍并存入门店素材库…</p></div>';
      for(const file of files) {
        try {
          if(onlyPhoto&&!file.type.startsWith('image/'))throw Error('请使用照片。');
          ids.push(await readShopAsset(file,title+' · '+stages[i+ids.length][0]+' · '+source));
        } catch(error) { errors.push(error.message) }
      }
      await assign(i,ids,errors);
    }
    function upload() {
      const input=document.createElement('input');
      input.type='file';input.accept=onlyPhoto?'image/*':'image/*,video/*';input.multiple=!presenter;
      input.onchange=()=>add(Array.from(input.files||[]),'上传');
      input.click();
    }
    const factId=i=>'followFact'+(i||'');
    function questions(open=false) {
      const full=topics.length===3;
      const picker=multi?'<details id="followTopics" '+(open?'open':'')+'>'+
        '<summary>补充关注点 <small>已选 '+topics.length+' / 3</small></summary>'+
        '<div class="options" role="group" aria-label="顾客关注点，最多三项">'+
        asks[s].map(([name],i)=>{
          const on=topics.some(r=>r.ask===i);
          return action('topic'+i,(on?I('check'):'')+esc(name),on?'on':'',
            'aria-pressed="'+on+'"'+(full&&!on?' disabled':''));
        }).join('')+'</div><small>'+(full?'已选满 3 项，再点已选项可取消。':'再次点击已选项可取消。')+'</small></details>':'';
      return picker+topics.map(({ask,answer},i)=>{
        const q=asks[s][ask];
        return '<label>'+esc(q[1])+'<input id="'+factId(i)+'" data-info="answer'+(i||'')+'" maxlength="36" aria-describedby="followAlert" placeholder="'+esc(q[2])+'" value="'+esc(answer)+'"></label>';
      }).join('')+'<small>回答选填，未核实的可以留空，不写入字幕。</small>';
    }
    function toggleTopic(ask) {
      if(!multi||!asks[s][ask])return;
      const i=topics.findIndex(r=>r.ask===ask);
      if(i>=0)removed.set(ask,topics.splice(i,1)[0]);
      else if(topics.length<3)topics.push(removed.get(ask)||{ask,custom:'',answer:''});
      else return;
      info.answer=topics[0]?.answer||'';
      $f('#followQuestions').innerHTML=questions(true);
      $f('#followAlert').textContent='';
      $f('[data-follow="topic'+ask+'"]').focus({preventScroll:true});
      save();
    }
    function details() {
      if(!ready())return;
      before={mode,route,mtRatio,edRes};
      if(info.outputChosen)creationOutput.restore(info);
      else if(presenter){mode='tv';edRes='720x1280'}
      else if(route==='unknown'||asset!==0){mode='tv';edRes=res}
      else mode='mt';
      const name=s===2?'服务项目':s===3?'菜品':'商品';
      const fields=chosen().map(i=>'<img src="'+media[info.slots[i]].poster+'" alt="已选第 '+(i+1)+' 镜">').join('');
      box.innerHTML=cap()+'<div class="pt-scroll">'+banner(2)+
        '<div id="templateDetails"><div class="follow-review"><div>'+fields+'</div><div class="grow">'+
        '<b>'+esc(title)+'</b><small>'+esc(shop)+' · '+(presenter?'按口播稿时长':periods.join(' + ')+' 秒')+'</small></div>'+
        action('shots','换镜头','link tiny')+'</div>'+
        '<div class="follow-fields"><label>'+name+'名称<input data-info="name" id="followName" required maxlength="14" placeholder="填写本店'+name+'名称" value="'+esc(info.name)+'"></label>'+
        '<label>店内价（元）<input data-info="price" id="followPrice" inputmode="decimal" maxlength="8" placeholder="选填" value="'+esc(info.price)+'"></label>'+
        '<label>单位<select data-info="unit">'+units.map(u=>'<option '+(u===info.unit?'selected':'')+'>'+u+'</option>').join('')+'</select></label></div>'+
        '<div id="followQuestions">'+questions()+'</div>'+
        creationOutput.markup(info)+'<div id="followAlert" role="alert"></div></div></div>'+
        '<div class="pt-footer">'+action('shots','上一步')+action('generate',presenter?'下一步，编辑口播':'生成同款视频'+I('next'),'primary')+'</div>';
      creationOutput.bind($f('#templateDetails'),info);
      $f('#templateDetails').oninput=e=>{
        const {info:key}=e.target.dataset;
        if(['name','price','unit'].includes(key))info[key]=e.target.value;
        else if(/^answer[12]?$/.test(key)){
          topics[Number(key.slice(6))].answer=e.target.value;
          info.answer=topics[0].answer;
        }else return;
        $f('#followAlert').textContent='';
        e.target.removeAttribute('aria-invalid');save();
      };
      save();
      scrollToTop();
    }
    function generate() {
      if(!ready()||finished||branch!==activeStoreId)return;
      const titleText=info.name.trim(),fact=info.answer.trim(),price=info.price.trim();
      const invalid=(selector,msg)=>{
        $f('#followAlert').textContent=msg;
        const field=$f(selector);field.setAttribute('aria-invalid','true');field.focus();
      };
      if(!titleText)return invalid('#followName','请先填写名称。');
      if(price&&(!/^\d{1,5}(\.\d{1,2})?$/.test(price)||Number(price)<=0))return invalid('#followPrice','价格请填正数，最多两位小数。');
      const unsafe=/[<>\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/;
      if(unsafe.test(titleText))return invalid('#followName','请使用普通文字。');
      const list=topics.map(row=>({...row,answer:row.answer.trim()}));
      const bad=list.findIndex(r=>unsafe.test(r.answer));
      if(bad>=0)return invalid('#'+factId(bad),'请使用普通文字。');
      const available=chosen().map(i=>info.slots[i]);
      const method=['shoot','photo','shoot','avatar'][asset];
      const d={id:nextId,uid:nextId,m:available[0],base:-1,unit:info.unit,name:titleText,price,text:fact,
        tag:0,sec:duration,end:'',enabled:true,store:shop,making:method,ask:focus,answer:fact,factName:titleText,
        userText:true,cover:0,plan:order,reelStyle:s,motion:order===1?1:0,templateRef:[s,j]};
      creationOutput.remember(info);
      for(const k of Object.keys(info))if(k.startsWith('output'))d[k]=snap(info[k]);
      if(s!==sector)d.customerConcern=asks[s][focus][1];
      if(multi)customerTopics.sync(d,list);
      else {
        writeFact(d);
        // The custom timeline supplies its own first and last captions.
        if(!fact)d.concerns=[];
      }
      const issue=customerTopics.issue(d);
      if(issue)return invalid('#'+factId(issue.i),issue.msg);
      const error=easyProblem(d);
      if(error)return invalid(list.length?'#followFact':'#followName',error);
      d.cuts=kinds.map((kind,i)=>{
        const id=info.slots[i]??available[i%available.length],m=media[id];
        // Allow up to one second for the camera to settle. Keep the source intact.
        const spare=m.video?m.el.duration-periods[i]:0;
        const start=Number.isFinite(spare)?Math.min(1,Math.max(0,Math.floor(spare*5)/10)):0;
        return {kind,sec:periods[i],m:id,fit:kind===1?'near':'fill',start,caption:''};
      });
      if(p0Templates.get(s,j)&&!custom){
        const facts=multi?customerTopics.facts(d):list.map(r=>r.answer).filter(Boolean);
        d.text=facts.join('，')||titleText;
        // The title is already visible in the overlay. Keep all verified facts, no duplicate or invented captions.
        const lines=facts.length>=3?facts:[titleText,...facts];
        if(lines.length<3)lines.push(mode==='mt'?'详情请查看商品':'欢迎到店了解');
        while(lines.length<3)lines.splice(1,0,titleText);
        d.cuts.forEach((cut,i)=>cut.caption=lines[i]);
        d.remixLabels=Array(3);
        kinds.forEach((kind,i)=>d.remixLabels[kind]=stages[i][0]);
        // New templates use only merchant media. Avoid misleading duplicate video starts.
        p0Workflow.spread(d.cuts,media);
      }
      if(s!==sector&&!p0Templates.get(s,j))d.cuts.forEach((f,i)=>{f.caption=i===0?d.name:i===1?fact:stages[i][0]});
      if(custom){
        delete d.templateRef;
        d.remixTitle=custom.swap?'本店商品版':'视频仿拍';
        if(custom.videoPrompt)d.videoPrompt=custom.videoPrompt;
        d.remixLabels=stages.map(row=>row[0]);
        d.cuts.forEach((f,i)=>f.caption=[d.name,fact,shop][i].slice(0,36));
        attachTune(d,s,duration<=6?1:0,duration<=6?6:10);
      }else if(asset<2&&j<4)attachTune(d,s,j,duration);
      nextId++;
      finished=true;
      sessions.delete(key);
      leave();close();
      if(!custom)patternDrafts.set(d,t);
      homeVideoChat=null;
      sel=items.push(d)-1;
      nextMaking=method;
      editOpen=false;
      step=presenter?0:2;shot=0;
      if(!presenter)addRecord(d,mode,getRes());
      go('edit');
      if(presenter){openSpeaker();return}
      if(!playing)togglePlay();
      toast('已按「'+title+'」剪好，原片已保留在门店素材库');
    }
    box.onclick=e=>{
      const q=e.target.closest('[data-follow]')?.dataset.follow;
      if(!q || busy)return;
      if(q==='watch'){leave();watch(j);return}
      if(q==='shots')shoot();
      if(q==='library')library();
      if(q==='details')details();
      if(q.startsWith('topic'))toggleTopic(Number(q.slice(5)));
      if(q==='upload')upload();
      if(q==='generate')generate();
      if(q.startsWith('review'))reviewOriginal(Number(q.slice(6)));
      if(q.startsWith('slot')){active=Number(q.slice(4));warning='';last=-1;shoot()}
      if(q.startsWith('reuse')){busy=true;assign(active,[Number(q.slice(5))])}
      if(q==='camera')captureDevice.open({
        kind:onlyPhoto?'image':'video',title:stages[active][0],tip:stages[active][1]+(onlyPhoto?'':' 建议录 '+(periods[active]+2)+' 秒。'),
        onFile:file=>add([file],'拍摄'),onBack:()=>{}
      });
    };
    shoot();
    return leave;
  }
  return {snapshot,restore,begin};
})();
