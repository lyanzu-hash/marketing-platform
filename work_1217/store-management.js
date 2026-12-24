let storeCreativePreferences={channel:'mt',duration:10};

function myShop() {
  go('store');
}

function preferenceLabel(){
  return (storeCreativePreferences.channel==='tv'?'门店屏幕':'美团视频')+' · '+storeCreativePreferences.duration+' 秒';
}

function editStoreCreativePreferences(){
  pop('创作偏好',
    '<label class="field" for="storeDefaultChannel">常用播放渠道</label>'+
    '<select id="storeDefaultChannel"><option value="mt" '+(storeCreativePreferences.channel==='mt'?'selected':'')+'>美团视频</option><option value="tv" '+(storeCreativePreferences.channel==='tv'?'selected':'')+'>门店屏幕</option></select>'+
    '<label class="field" for="storeDefaultDuration">默认时长</label>'+
    '<select id="storeDefaultDuration">'+[6,10,15,20,30].map(seconds=>'<option value="'+seconds+'" '+(storeCreativePreferences.duration===seconds?'selected':'')+'>'+seconds+' 秒</option>').join('')+'</select>'+
    note('用于本店的新方案。每条视频仍可以在对话中修改。')+
    B('storeSavePreferences','保存偏好','check','primary wide'));
}

function storeManagementPage() {
  const record=mtStore();
  const fields=[record.code,record.address,record.hours];
  const missing=fields.filter(value=>!value?.trim()).length;
  const status=record.sample?'示例门店资料':missing===3?'资料待填写':missing?'资料待补全':'资料已填写';
  const playback=live?'演示屏播放中':device?'已绑定 '+device:'尚未绑定屏幕';
  const count=queues.length?'可播放 '+playable().length+' / '+queues.length+' 条':'暂无视频';
  const row=(action,heading,caption,detail,icon,tone)=>B(action,
    '<span class="store-row-icon '+tone+'">'+I(icon)+'</span><span class="store-row-text"><strong>'+heading+'</strong><small>'+esc(caption)+'</small></span>'+
    (detail?'<span class="store-row-detail">'+esc(detail)+'</span>':'')+I('next'),'','store-row');
  return '<div class="store-management">'+
    '<div class="store-title"><h1>我的门店</h1><div class="store-actions" role="group" aria-label="门店切换与新建">'+
    B('ownShop','新建门店','plus','link')+B('selectStore','切换门店','swap','link')+'</div></div>'+
    '<section class="store-overview" aria-label="当前门店">'+
      '<div class="store-overview-top"><span class="store-status'+(missing&&!record.sample?' pending':'')+'">'+status+'</span>'+
      B('editShop','编辑资料','edit','link')+'</div>'+
      '<div class="store-identity"><div><h2>'+esc(shop)+'</h2><span class="store-industry">'+esc(profile.label)+'</span></div></div>'+
      '<img class="store-illustration" src="/* STOREFRONT ILLUSTRATION */" alt="" width="150" height="125">'+
      '<p class="store-line">'+esc(record.address||'待填写营业地址')+'</p>'+
      '<div class="store-overview-bottom"><p class="store-line">'+esc(record.hours||'待填写营业时间')+'</p>'+B('shop','修改店名','','link')+'</div>'+
    '</section>'+
    '<section class="store-menu" aria-label="门店管理">'+
      row('mtTab:0','平台资料',routes[route].label+' · '+(record.code||'待填写门店编号'),'','bag','blue')+
      row('go:store-products','商品与服务',record.list.length?record.list.slice(0,2).map(item=>item.name).join('、'):'维护本店商品、服务和价格',record.list.length+' 项','bag','orange')+
      row('go:materials','素材库','查看本店的照片和视频',ownClips().length+' 份','photo','green')+
      row('storePreferences','创作偏好',preferenceLabel(),'','edit','violet')+
      row('go:queue','门店轮播',playback+' · '+count,'','tv','blue')+
    '</section></div>';
}

function storeProductsPage(){
  return '<div class="store-management store-products-page">'+B('go:store','我的门店','back','link')+
    '<h1>商品与服务</h1><section class="card flow"><div class="store-catalog-route"><label for="route">美团业务</label>'+switcher()+'</div>'+
    catalog(mtStore())+'</section></div>';
}

document.addEventListener('click',event=>{
  const action=event.target.closest('[data-act]')?.dataset.act;
  if(action==='storePreferences')editStoreCreativePreferences();
  if(action==='storeSavePreferences'){
    const duration=Number(val('storeDefaultDuration'));
    const channel=val('storeDefaultChannel');
    if(![6,10,15,20,30].includes(duration)||!['mt','tv'].includes(channel))return;
    storeCreativePreferences={channel,duration};
    modal.close();
    render();
  }
});
