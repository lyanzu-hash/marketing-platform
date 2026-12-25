let manualReturn=null;
function help(){
 if(modal.open)modal.close();
 if(page==='manual')return;
 manualReturn={page,chat:conversationFlow.active(),store:activeStoreId,top:homeFind('#view').scrollTop};
 go('manual');
}
function manualPage(){
 const chapters=[
  ['快速制作','制作第一条营销视频',[
    ['选择渠道','在首页选「快速制作美团视频」或「快速制作门店屏幕视频」。已输入的需求和已添加的素材会一起带入。'],
    ['填写宣传内容','首次使用先填写店名、所属行业。可以先发照片，也可先说商品、服务和卖点。视频规格可随时点开修改。'],
    ['确认视频设置','选择横屏或竖屏、时长和营销目的。也可以在聊天框里说“改成 20 秒竖屏”。美团闪购默认横屏，请核对平台的实拍要求。'],
    ['生成预览','添加 1–3 份素材，按播放顺序前移或后移。选照片后点「用 Seedance 生成视频」，核对每段画面要求、费用和素材授权再提交。只选视频时直接剪辑。']
  ]],
  ['素材与模板','选素材和跟拍',[
    ['从本店选择','在「素材与预览」打开「本店素材库」，按文件名或标签搜索，按照片、视频筛选。再次点选可以取消。'],
    ['图生视频','在创作工具中打开图生视频。上传原图，填写价格、卖点和讲解稿。开通模型后可按分镜生成，逐镜核对再合成。也可以从「原图广告短片」提交 Seedance 任务。'],
    ['实拍和照片','快速制作中的照片由 Seedance 生成动态视频，单次生成 4 至 15 秒。任务中断可从「图生视频」查看记录。实拍视频按有效时长和切点安排镜头。视频太短时，补充实拍或缩短目标时长。'],
    ['跟着模板拍','在首页进入「行业模板库」，按行业选择样片或分镜，使用本店素材替换示例。拍坏的镜头可以单独换。']
  ]],
  ['对话与剪辑','修改已生成的视频',[
    ['调整商品和字幕','从作品打开视频，核对名称、价格和单位。在底部输入“第一镜字幕改成今日推荐”，再播放检查。'],
    ['调整镜头节奏','输入“第二个镜头放慢一点”。实拍降低播放速度，照片延长一秒。也可以输入“第二镜改成 4 秒”。'],
    ['检查成片','播放全片，查看画面、字幕、价格和声音。需要时在「更多调整」换素材、改顺序或选择封面。修改后重新导出。']
  ]],
  ['我的数字人','选择讲解方式',[
    ['商品旁讲解','在「数字人」中选「商品旁讲解」并核对讲解词。店员形象显示在商品画面旁，随讲解轻微浮动。设备语音用于本地试听。'],
    ['门店互动','在「门店轮播」打开「数字店员」，从播放列表选择商品。点价格或特点，系统按已填写的资料回答。没有中文语音时显示字幕。'],
    ['正面口播','在「数字人」中选「正面口播」。逐句核对文稿和字幕，导入整段录音后试听，再导出有声视频。']
  ]],
  ['美团发布','从导出到上架',[
    ['核对发布要求','确认业务入口、尺寸及商品信息。核对价格、活动期限和素材使用权。'],
    ['下载成片','选择单个视频或美团发布包，检查 MP4、封面、文案和发布清单。多尺寸导出后逐份检查裁切。'],
    ['提交和复盘','在美团商家后台上传并关联商品，提交审核。回来登记审核结果、曝光和销量，复盘时比较相同天数的数据。']
  ]],
  ['门店轮播','在店内循环播放',[
    ['选择屏幕','按实际屏幕方向选择尺寸，核对静音时字幕是否能读清。'],
    ['安排播单','把成片加入轮播，排序后打开播放窗口，移到外接屏全屏播放。演示屏用于本机试播。'],
    ['更新内容','活动到期、调价或缺货后更新播放列表，再到屏幕前检查一轮。']
  ]],
  ['保存与换设备','保存工程和成片',[
    ['本地保存','在同一浏览器、同一账号和门店下继续制作。关闭页面前确认保存状态，保留原始文件。'],
    ['两端接力','在电脑顶栏或手机更多菜单打开「两端接力」，导出工程包，在另一设备导入。成片另行下载保存。'],
    ['跨设备同步','登录试用版后可在「我的账号」手动上传工程备份。恢复云端工程会替换本机工作区，请先另存重要工程。']
  ]]
 ];
 main.innerHTML='<section class="help-page"><div class="help-head"><h1>商家操作手册</h1><button class="btn" data-help-back>'+I('back')+'返回</button></div>'+
   '<div class="help-layout"><nav aria-label="手册目录">'+chapters.map(([label],i)=>'<button data-help-index="'+i+'">'+label+I('next')+'</button>').join('')+'</nav>'+
   '<select aria-label="手册目录">'+chapters.map(([label],i)=>'<option value="'+i+'">'+label+'</option>').join('')+'</select>'+
   '<article class="card"></article></div></section>';
 const root=main.querySelector('.help-page');
 const menu=root.querySelector('select');
 const buttons=root.querySelectorAll('[data-help-index]');
 function select(index){
   menu.value=String(index);
   buttons.forEach((button,i)=>button.setAttribute('aria-pressed',String(i===index)));
   const [,heading,steps]=chapters[index];
   root.querySelector('article').innerHTML='<h2>'+heading+'</h2><ol>'+steps.map(([name,content])=>'<li><h3>'+name+'</h3><p>'+content+'</p></li>').join('')+'</ol>'+
     (index===4?B('rules','查阅当前业务要求','book','link'):'');
   homeFind('#view').scrollTop=0;
 }
 menu.onchange=()=>select(Number(menu.value));
 buttons.forEach((button,i)=>button.onclick=()=>select(i));
 root.querySelector('[data-help-back]').onclick=()=>{
   const previous=manualReturn;
   manualReturn=null;
   if(!previous||previous.store!==activeStoreId)return go('home');
   if(previous.chat)conversationFlow.resume();
   else go(previous.page);
   homeFind('#view').scrollTop=previous.top;
 };
 select(0);
}


