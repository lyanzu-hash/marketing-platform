const materialBrowser=(()=>{
  const byStore=new Map();
  const current=()=>{
    if(!byStore.has(activeStoreId))byStore.set(activeStoreId,{kind:'all',order:'new',query:'',choosing:false,picks:[]});
    return byStore.get(activeStoreId);
  };
  function rows(){
    const state=current();
    const clips=ownClips().filter(({m})=>(state.kind==='all'||m.video===(state.kind==='video'))&&
      (!state.query||[clipName(m),m.file?.name].join(' ').toLocaleLowerCase().includes(state.query.trim().toLocaleLowerCase())));
    if(state.order==='old')clips.reverse();
    if(state.order==='name')clips.sort((a,b)=>clipName(a.m).localeCompare(clipName(b.m),'zh'));
    if(!clips.length)return '<div class="material-empty"><strong>'+
      (state.query?'没有找到匹配的素材':'暂无此类素材')+'</strong><p>'+
      (state.query?'可以换个关键词，或清空搜索。':'上传照片或视频后，可以在制作短片时反复选用。')+'</p></div>';
    return clips.map(({m,i})=>{
      const selected=state.picks.includes(i);
      return '<div class="entry library-clip">'+
        '<button type="button" class="clip-preview" data-act="viewOriginal:'+i+'" aria-label="查看原片 '+esc(clipName(m))+'">'+
        '<img class="thumb" src="'+m.poster+'" alt="">'+(m.video?I('play'):'')+'</button>'+
        '<div class="grow"><small>'+mediaLabel(m)+'</small></div>'+
        B('libraryPick:'+i,state.choosing?(selected?'已选 '+(state.picks.indexOf(i)+1):'选这份'):'用来制作',selected?'check':'','btn tiny',
          state.choosing?'aria-pressed="'+selected+'"':'')+'</div>';
    }).join('');
  }
  function draw(){
    const state=current(),all=ownClips(),videos=all.filter(({m})=>m.video).length;
    const filters=[['all','全部'],['photo','照片'],['video','视频']];
    return '<div class="material-page"><h1>门店素材库</h1><p class="material-subtitle">'+esc(shop)+' · '+(all.length-videos)+' 张照片 / '+videos+' 段视频</p>'+
      '<section class="material-actions"><h2>本店创作素材</h2><p>留存商品照片、服务过程和门店场景，创作时直接选用。</p>'+
      B('originAlbum','上传照片或视频','plus','primary wide')+
      (state.choosing?B('libraryCreate','用已选素材开始'+(state.picks.length?' · '+state.picks.length+' 份':''),'next','btn wide',state.picks.length?'':'disabled')+
      B('libraryChoose','取消选择','','link'):B('libraryChoose','选择素材制作','','btn wide',all.length?'':'disabled'))+'</section>'+
      '<div class="material-filters" role="group" aria-label="素材类型">'+filters.map(([value,label])=>
        B('libraryType:'+value,label,'','btn','aria-pressed="'+(state.kind===value)+'"')).join('')+'</div>'+
      '<div class="library-tools"><select id="libraryOrder" aria-label="素材排序">'+
      [['new','最新添加'],['old','最早添加'],['name','按名称']].map(([key,label])=>'<option value="'+key+'" '+(key===state.order?'selected':'')+'>'+label+'</option>').join('')+'</select>'+
      '<input id="librarySearch"  type="search" aria-label="搜索素材名称" placeholder="搜索素材名称" value="'+esc(state.query)+'"></div>'+
      '<section id="materialResults" aria-label="素材搜索结果">'+rows()+'</section></div>';
  }
  function create(ids){
    const method=ids.some(i=>media[i]?.video)?'shoot':'photo';
    current().choosing=false;
    current().picks=[];
    modal.close();
    startVideoChat('',method,ids);
  }
  document.addEventListener('change',event=>{
    if(event.target.id!=='libraryOrder')return;
    current().order=event.target.value;
    $('#materialResults').innerHTML=rows();
  });
  document.addEventListener('input',event=>{
    if(event.target.id!=='librarySearch')return;
    current().query=event.target.value;
    $('#materialResults').innerHTML=rows();
  });
  document.addEventListener('click',event=>{
    const button=event.target.closest('[data-act]');
    const [action,value]=(button?.dataset.act||'').split(':');
    if(page!=='materials'||!action.startsWith('library')||button.disabled)return;
    const state=current();
    if(action==='libraryType'){state.kind=value;render();return}
    if(action==='libraryChoose'){state.choosing=!state.choosing;state.picks=[];render();return}
    if(action==='libraryCreate'){if(state.picks.length)create(state.picks);return}
    if(action==='libraryPick'){
      const id=Number(value);
      if(!state.choosing){create([id]);return}
      if(state.picks.includes(id))state.picks=state.picks.filter(i=>i!==id);
      else if(state.picks.length<3)state.picks.push(id);
      else {toast('一条短片最多选 3 份素材');return}
      render();
    }
  });
  return {draw};
})();
