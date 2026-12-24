// The summary and the optional walkthrough share the same controls and draft.
const creationPlan=(()=>{
  let stage=0,expanded=false,branch=null;
  const stages=['商品','方式','关注点','尺寸'];
  function reset(){stage=0;expanded=false}
  function summary(d){
    const cost=d.price?'<em>'+esc(d.price)+' 元 / '+esc(d.unit)+'</em>':'';
    return '<img alt="" src="'+media[d.m].poster+'"><span><b>'+nameOf(d)+'</b>'+cost+
      '<small>'+(isSample(d)?'示例商品':'本店素材')+' · '+esc(tags[d.tag])+' · '+d.sec+' 秒</small></span>';
  }
  function refresh(){
    const el=$('.plan-product-info');
    if(el){
      const d=getItem();
      const title=el.querySelector('b'),cost=el.querySelector('em');
      title.textContent=d.name.trim()||'待填写名称';
      if(!cost&&d.price)title.after(document.createElement('em'));
      if(d.price)el.querySelector('em').textContent=d.price+' 元 / '+d.unit;
      else cost?.remove();
    }
  }
  function product(d){
    const open=stage===1||expanded||!d.name.trim();
    const itemsHtml=items.map((o,i)=>B('pick:'+i,'<img src="'+media[o.m].poster+'" alt=""><span>'+nameOf(o)+'</span>'+
      (sel===i?'<i>'+I('check')+'</i>':''),'','photo '+(sel===i?'on':''),'aria-pressed="'+(sel===i)+'"')).join('');
    return '<section class="plan-product"><div class="plan-product-top"><div class="plan-product-info">'+summary(d)+'</div>'+
      (stage?'':B('editProduct',open?'收起':'修改','edit','link tiny','aria-controls="productDetails" aria-expanded="'+open+'"'))+'</div>'+
      '<div id="productDetails"'+(open?'':' hidden')+'>'+
      bar(H('今天想介绍什么？'),B('catalogSelect','从美团资料选','bag','link tiny'))+
      '<div class="photos">'+itemsHtml+B('upload','用自己的','plus','photo add')+'</div>'+
      '<div class="fields">'+field('name',itemLabel()+'名称','maxlength="14" placeholder="填写名称" value="'+esc(d.name)+'"')+
      field('price','店内价（元）','inputmode="decimal" maxlength="8" placeholder="选填" value="'+esc(d.price)+'"')+
      '<div><label class="field" for="unit">单位</label><select id="unit">'+units.map(u=>'<option '+(d.unit===u?'selected':'')+'>'+u+'</option>').join('')+'</select></div></div></div></section>';
  }
  function extras(d){
    return '<details id="extraSettings" '+(timed(d)?'open':'')+'><summary>时长与活动设置</summary><div class="stack">'+
      bar('<b>视频时长</b>','<div class="opt">'+[6,10,15].map(t=>option('duration',t+' 秒',t,t===d.sec)).join('')+'</div>')+
      '<div class="tags">'+tags.map((v,i)=>option('tag',v,i,d.tag===i)).join('')+'</div>'+
      (timed(d)?field('end','活动结束时间','type="datetime-local" value="'+esc(d.end)+'"'):'')+
      B('smart','一句话填写资料','edit','link tiny')+'</div></details>';
  }
  function header(){
    if(branch!==activeStoreId){reset();branch=activeStoreId}
    return '<div class="plan-title bar"><h1>'+(stage?'分步调整':'确认制作方案')+'</h1>'+
      '<div class="plan-industry">'+sectorBar()+'</div>'+
      B('selectStore','切换门店','swap','link tiny plan-switch')+'</div>'+
      (stage?'<nav class="plan-steps" aria-label="调整制作方案">'+stages.map((label,i)=>
        B('adjustPlan:'+(i+1),'<i>'+(i+1)+'</i>'+label,'',i+1===stage?'current':'',i+1===stage?'aria-current="step"':'')
      ).join('')+'</nav>':'');
  }
  function markup(d,review){
    return header()+'<div class="grid editgrid startgrid plan-sheet" data-stage="'+stage+'"><section class="card form flow">'+
      product(d)+methods(d)+easyAsk(d)+extras(d)+'<span id="count" hidden></span></section>'+review+'</div>';
  }
  function mount(){
    const cta=$('.plan-sheet .intro > .cta');
    if(!cta){reset();return}
    if(stage){
      cta.innerHTML=B('adjustPlan:'+(stage-1),stage===1?'返回':'上一步','','btn plan-back')+
        B('adjustPlan:'+(stage===4?0:stage+1),stage===4?'完成调整':'下一步','next','primary grow');
    }else cta.insertAdjacentHTML('afterbegin',B('adjustPlan:1','分步调整','','btn plan-back'));
  }
  function reveal(id){
    if(!$('.plan-sheet'))return;
    const product=['name','price','unit'].includes(id);
    if(stage){stage=product||id==='end'?1:3;render()}
    if(product){expanded=true;showDetails(true)}
    if(id==='end')$('#extraSettings').open=true;
    $('#'+id)?.focus();
  }
  function showDetails(open){
    const panel=$('#productDetails'),button=$('[data-act="editProduct"]');
    if(!panel)return;
    panel.hidden=!open;
    if(button){
      button.setAttribute('aria-expanded',String(open));
      button.innerHTML=I('edit')+(open?'收起':'修改');
    }
    if(open){
      const photo=$('.photo.on'),all=$('.photos');
      all.scrollLeft+=photo.getBoundingClientRect().left-all.getBoundingClientRect().left-6;
    }
  }
  function adjust(to){
    if(stage===1&&to>1){
      const d=getItem();
      if(!d.name.trim()){toast('请先填写名称');return reveal('name')}
      if(!checkData(d))return;
    }
    if(stage===3&&to===4){
      const issue=customerTopics.issue(getItem());
      if(issue){toast(issue.msg);return reveal(customerTopics.fieldId(issue.i))}
    }
    stage=to;expanded=false;render();
    const focus=$('.plan-steps .current')||$('[data-act="editProduct"]');
    focus?.focus({preventScroll:true});
    $('.plan-title')?.scrollIntoView({block:'start'});
  }
  document.addEventListener('click',e=>{
    const button=e.target.closest('[data-act]');
    if(!button)return;
    const [act,value]=button.dataset.act.split(':');
    if(act==='adjustPlan')adjust(Number(value));
    if(act==='editProduct'){
      expanded=$('#productDetails').hidden;
      showDetails(expanded);
    }
    if((act==='duration'||act==='tag')&&$('#extraSettings'))$('#extraSettings').open=true;
  });
  return {markup,mount,refresh,reveal,reset};
})();
function editor(){
  const d=getItem();if(!d)return classicEditor();
  easyInit(d);
  const c=planOf(d),m=media[c[0].m];
  const review=editorMethod(d)==='speaker'?speakerPlan(d):making(d)!=='shoot'?planIntro(d):
    '<section class="card flow intro">'+bar(H('照着这三步拍'),B('readyHelp','拍前准备','photo','link tiny'))+
    '<div class="hero">'+picture(d,c[0])+'<div><span class="minibadge">'+(m.original>=0?'AI 示例图':'本店素材')+'</span><div><b id="heroN">'+nameOf(d)+'</b><p data-concern-hero>'+d.sec+' 秒 · '+esc(customerTopics.labels(d)||'实物展示')+'</p></div></div></div>'+
    concernPlanMarkup(d)+(d.videoPrompt?videoChatBriefMarkup(d):'')+'<div class="easylist">'+c.map((f,i)=>'<div'+(i===0?' data-video-plan-field="opening"':'')+'><i>'+(i+1)+'</i><b>'+lessons[sector][f.kind][0]+'</b><span data-concern-shot="'+f.kind+'">'+esc(easyHint(d,f.kind))+'</span></div>').join('')+'</div>'+
    '<div class="bar wrap">'+B('showPrompt','查看拍法','book','tiny link')+B('changePlan','换个开头','swap','link tiny')+'</div>'+
    creationOutput.markup(d)+'<div class="cta">'+B('phase:1','下一步，准备素材','photo','primary wide')+'</div></section>';
  return creationPlan.markup(d,review);
}
