

let mtTab=0;
const stores=new Map(),mtAreas=['商品与服务','发布记录','经营数据'];
const portal=()=>route==='local'?'https://ecom.meituan.com/':route==='flash'||route==='food'?'https://e.waimai.meituan.com/':'';
const portalTitle=()=>route==='local'?'美团经营宝':route==='flash'?'美团商家工作台':'美团外卖商家端';
const mtLink=(href,txt,cl='')=>'<a class="'+cl+'" href="'+href+'" target="_blank" rel="noopener noreferrer">'+txt+' ↗</a>';
const actionTarget=()=>route==='local'?'团购套餐':route==='food'?'外卖商品':route==='flash'?'闪购商品':'待核实项目';
const mtRef=(d)=>mtStore().list.find(x=>x.code===(d.bindings?.[route]||''))||mtStore().list.find(x=>x.uid===d.uid);
const mtLabel=(v)=>v.name+' · '+v.spec;
function mtStore(){
 let id=sector+':'+route;
 if(!stores.has(id)){
 const primary=route===profile.route&&sector!==4;
 const list=primary?seed.map(([name,price,text,,unit],i)=>({uid:items[i].uid,code:'DEMO-'+(sector+1)+'0'+(i+1),name,price,spec:[[ '250 克 / 盒','500 克 / 斤','125 克 / 盒'],['米白 · M','驼色 · L','蓝色 · M'],['小型车外洗 1 次','吸尘 1 次','打蜡 1 次'],['标准份','标准份','标准份']][sector][i],unit,stock:[26,15,0][i],status:['上架中','上架中','已下架'][i],video:['暂无视频','已关联视频','未关联'][i],sample:true})):[];
 stores.set(id,{code:primary?'DEMO-8800'+sector:'',address:primary?'益阳市 · 示例商圈 '+(12+sector)+' 号':'',hours:primary?'09:00 – 21:00':'',entry:primary?'演示入口':'待核实',list,sim:[],measures:[],sample:primary})
 }return stores.get(id)
}
function mtCard(){const s=mtStore();
 return '<section class="card flow">'+bar(H('美团门店资料'),B('editShop','编辑资料','edit','link tiny'))+
 '<div class="shopinfo">'+I('shop')+'<div class="grow"><h3>'+esc(shop)+'</h3><small>'+esc(s.code||'待填门店编号')+' · '+(s.sample?'示例资料':'本地资料')+'</small></div><span class="pill">未授权</span></div>'+
 '<div class="biz bar"><b>签约业务</b>'+switcher()+'</div>'+
 infoRows([['经营类目',profile.label],['门店地址',s.address||'待填写'],['营业时间',s.hours||'待填写'],['视频权限',s.entry],['视频位置',route==='local'?'团购头图视频（待核实）':route==='food'?'商品或门店品牌视频（待核实）':route==='flash'?'商品视频（待核实）':'待核实']])+
 '<div class="rule"></div>'+bar('<h3>业务资料</h3>',B('rules','上架要求','book','link tiny'))+'<p class="muted tiny">'+routes[route].short+'</p>'+
 (route==='flash'?B('flashFlow','查看闪购接口与流程','info','link tiny'):'')+
 (portal()?mtLink(portal(),'打开'+portalTitle(),'btn centered'):'')+
 '<small>本地体验，无账号连接。切换业务后请重新确认门店和商品建档资料。</small></section>'
}
function infoRows(a){return '<div class="infoRows">'+a.map(([k,v])=>'<div><span>'+esc(k)+'</span><b>'+esc(v)+'</b></div>').join('')+'</div>'}
function catalog(s){
 return bar('<h3>'+actionTarget()+' · '+s.list.length+'</h3>',B('listing:new','手动建档','plus','link tiny'))+
 s.list.map((x,i)=>{const product=items.find(q=>q.uid===x.uid);
 return '<div class="listing">'+bar((product?thumb(product):I('bag'))+'<div class="grow"><h3>'+esc(x.name)+'</h3><small>'+esc(x.code)+' · '+(x.sample?'示例':'手填')+'</small></div>',B('listing:'+i,'详情','','link tiny'))+
 '<div class="bar wrap"><div><b>¥'+esc(x.price)+'</b> / '+esc(x.unit)+'　'+esc(x.spec)+'</div><span class="badge '+(x.status==='上架中'&&x.stock>0?'':'gray')+'">'+esc(x.status)+'</span></div>'+
 bar('<small>'+(route==='local'?'余量':'库存')+' '+x.stock+'　·　'+esc(x.video)+'</small>',B('makeMT:'+i,'制作视频','edit','btn tiny'))+'</div>'}).join('')+
 (!s.list.length?note('选择已开通的业务，按商家后台的真实资料手动建档。可先制作门店视频。'):'')+
 '<small>手动建档只保存在当前页面，不会修改美团商品和库存。</small>'
}
function mtPage(){
 const s=mtStore();
 return title('美团工作台',sectorBar())+'<div class="grid mtgrid">'+mtCard()+'<section class="card flow"><div class="options tabs">'+mtAreas.map((v,i)=>option('mtTab',v,i,i===mtTab)).join('')+'</div>'+[catalog,historyMT,dataPanel][mtTab](s)+'</section></div>'
}
function choice(id,label,arr,now){return '<div><label class="field" for="'+id+'">'+label+'</label><select id="'+id+'">'+arr.map(k=>'<option '+(now===k?'selected':'')+'>'+esc(k)+'</option>').join('')+'</select></div>'}
const mField=(id,label,val,limit=40)=>field(id,label,'maxlength="'+limit+'" value="'+esc(val)+'"');
function editShop(){
 const s=mtStore();pop('核对美团门店',note('只填写必要的营业资料，请勿输入账号密码、验证码或密钥。')+mField('businessName','门店名称',shop,12)+mField('shopCode','平台门店编号',s.code,32)+mField('street','营业地址',s.address,80)+mField('hours','营业时间',s.hours)+choice('storeEntry','店主核实的视频权限',['待核实','演示入口','有上传入口','暂无入口'],s.entry)+'<small id="mtErr"></small>'+B('saveShop','保存本地资料','','primary wide'))
}
function listing(i,prefill=false){const v=mtStore().list[i]||{},d=prefill?getItem():null;
 pop((v.code?'查看与编辑':'手动登记')+actionTarget(),note('请照商家端填写。这里的价格是平台价格，门店屏价格单独维护。')+
 mField('entryCode','商品或套餐编号',v.code,40)+mField('entryName','平台名称',v.name??d?.name,14)+mField('entrySpec','规格或服务范围',v.spec??d?.text,36)+
 '<div class="two">'+mField('entryPrice','平台价（元）',v.price,8)+choice('entryUnit','单位',units,v.unit||d?.unit||profile.unit)+'</div>'+
 '<div class="two">'+field('entryStock',route==='local'?'可预约量':'库存','type="number" min="0" step="1" value="'+(v.stock??'')+'"')+choice('entryStatus','商品状态',['上架中','已下架','待审核','审核退回'],v.status||'待审核')+'</div>'+
 choice('entryVideo','视频信息',['暂无视频','已关联视频','未关联','待核验'],v.video||'待核验')+
 '<small id="mtErr"></small>'+B('saveListing:'+(prefill?'apply':Number.isInteger(i)?i:'new'),'保存到本地','','primary wide'))
}
const val=id=>$('#'+id).value.trim(),mtError=t=>{$('#mtErr').textContent=t;$('#mtErr').style.color='#a53318'};
function saveListing(k){
 let s=mtStore(),i=+k,v=s.list[i],d=getItem();
 const x={code:val('entryCode'),name:val('entryName'),price:val('entryPrice'),unit:val('entryUnit'),spec:val('entrySpec'),stock:+val('entryStock'),status:val('entryStatus'),video:val('entryVideo'),uid:v?.uid||(k==='apply'?d.uid:0),sample:false};
 if(!x.code||!x.name||!x.spec||!val('entryStock')||!Number.isSafeInteger(x.stock)||x.stock<0||!/^\d{1,5}(\.\d{1,2})?$/.test(x.price)||+x.price<=0)return mtError('请填写编号、名称和规格，价格为正数，库存为非负整数。');
 if(s.list.some((o,j)=>o.code===x.code&&i!==j))return mtError('这个编号已存在，请从已有档案选择。');
 if(v){s.list[i]=x;for(let z of items)if(z.bindings?.[route]===v.code)z.bindings[route]=x.code}
 else s.list.push(x);if(k==='apply'){(d.bindings??={})[route]=x.code}
 modal.close();render();toast('已保存本地资料')
}
let pendingListing=null;
function makeMT(i){
 const x=mtStore().list[i],n=items.findIndex(d=>x.uid===d.uid);
 if(n<0){pendingListing=x;pop('为'+esc(x.name)+'添加实拍',note('选择本店的一份实拍作为起始素材，随后可以逐镜拍摄或从相册补齐。')+B('addOrigin','选择实拍素材','photo','primary wide'));return}
 sel=n;const d=getItem();(d.bindings??={})[route]=x.code;mode='mt';step=shot=0;go('edit');if(d.name!==x.name||d.unit!==x.unit)toast('平台资料有差异，请核对名称与单位');
}
function flashFlow(){
 pop('美团闪购 · 对接路径',note('公开接口适用于相应的闪购业务。须先申请能力、取得商家授权并映射门店。体验版没有调用接口。')+
 [['上传商品视频',380,'获得视频标识，保存对应的本地版本。'],['转码结果推送',10193,'失败则检查格式和文件，再重新上传。'],['绑定或解绑商品',383,'本例关联一件商品，每条视频最多关联三个商品。'],['查询商品视频',381,'核对关联与不可用、正常、转码中或冻结状态。'],['查询商品审核',487,'单独记录商品审核原因、上架和下架状态。']].map(([t,n,v],i)=>'<div>'+mtLink('https://tscc.meituan.com/home/doc/market/'+n,(i+1)+'　'+t)+'<p>'+v+'</p></div>').join('')+
 '<p>转码成功后还需检查商品与视频状态。视频内容审核以后台可见结果为准，最后去顾客端确认实际展示。</p>')
}
function mtProblems(d,x){
 const s=mtStore(),p=[];
 if(route==='unknown')p.push('未确认业务入口');if(s.entry==='暂无入口')p.push('暂无上传权限');
 if(!x)p.push('未选择平台对象');
 else{if(x.name!==d.name||d.unit!==x.unit)p.push('名称或单位不同');if(x.status!=='上架中'||x.stock<=0)p.push('未上架或库存不足')}
 if(expired(d))p.push('活动过期');if(d.cuts.some(f=>f.redo))p.push('还有待补拍镜头');
 return p
}
function releaseBoard(d){
 const x=mtRef(d),s=mtStore(),blocking=mtProblems(d,x),mt=mode==='mt',simOK=!blocking.length;
 const warnings=[];
 if(isSample(d))warnings.push('含 AI 示例，仅供演示');
 if(mt&&route==='flash'&&d.cuts.some(f=>!media[f.m].video))warnings.push('闪购请换成动态实拍');
 if(d.cuts.some(f=>checks(f).length&&media[f.m].original<0))warnings.push('部分镜头有质量提醒');
 if(mt&&x?.price&&d.price&&+x.price!==+d.price)warnings.push('平台与店内价格不同，逐版核对');
 const target='<div>'+bar('<label class="field" for="mtSelect">关联'+actionTarget()+'</label>',B('listing:apply','补录资料','plus','link tiny'))+
 '<select id="mtSelect"><option value="">请选择后台商品或服务</option>'+s.list.map((v,i)=>'<option value="'+i+'" '+(x===v?'selected':'')+'>'+esc(mtLabel(v))+'</option>').join('')+'</select></div>';
 return '<div class="grid cutting release">'+previewPane(d,true)+'<section class="card flow">'+
 bar(H(mt?'发布到'+(route==='unknown'?'美团':routes[route].label):'投放到门店屏'),mt?B('go:mt','工作台','bag','link tiny'):B('go:queue','播放列表','tv','link tiny'))+
 (mt?bar('<span class="ellipsis">'+esc(shop)+' · '+esc(s.code||'待填店号')+'</span>',B('editShop',s.entry,'edit','link tiny'))+target+
 (x?bar('<small>¥'+esc(x.price)+' / '+esc(x.unit)+' · 余量 '+x.stock+' · '+x.status+'</small>',B('listing:'+s.list.indexOf(x),'核对资料','','link tiny')):''):
 infoRows([['门店',shop],['屏幕',device||'未绑定演示屏'],['门店价',d.price?'¥'+d.price+' / '+unitText(d):'不显示'],['停止时间',timed(d)?d.end.replace('T',' '):'手动停止']]))+
 ((mt?blocking:[]).concat(warnings).length?'<div class="inspect amber">'+(mt?blocking:[]).concat(warnings).join('。')+'。</div>':'<div class="inspect">请再核对画面、字幕、权益和展示时间。</div>')+
 '<div class="row files">'+B('export','下载视频','save','btn grow')+B('coverSave','封面','photo','btn')+B('saveCopy','文案','book','btn')+'</div>'+
 (mt?'<div class="rule"></div>'+bar('<h3>正式发布</h3>',B('rules','查阅要求','','link tiny'))+'<small>用本店实拍生成文件，在官方商家端上传并提交。回来手动登记审核与展示结果。</small>'+
 B('publishGuide','去美团发布','next','primary wide')+bar(B('simulate','演练发布流程','play','link tiny',simOK?'':'disabled'),B('newLog','登记实际结果','edit','link tiny')):
 '<p class="muted tiny">加入后可调整顺序、设置屏幕方向、绑定演示屏并预览整轮播放。同一商品会更新为本次版本。</p>'+B('enqueue','加入门店轮播','tv','primary wide'))+'</section></div>'
}


function publishGuide(d){
 const s=mtStore(),x=mtRef(d),p=mtProblems(d,x);
 if(isSample(d))p.push('把示例图换成本店实拍');if(route==='flash'&&d.cuts.some(f=>!media[f.m].video))p.push('请用动态实拍，不能拼成照片轮播');
 if(s.entry!=='有上传入口'||!s.code||s.sample)p.push('请在商家后台核对店号和上传权限');if(x?.sample)p.push('核对实际商品编号、规格和平台价');
 const dest=route==='food'?'找到本店的商品视频位置。如要发门店品牌视频，请单独核对权限与素材要求。':route==='local'?'打开对应团购套餐，查看是否能上传头图视频。':'找到对应在售商品，在编辑商品时查看视频上传位置。';
 pop('到美团发布', (p.length?'<div class="inspect amber"><b>上传前请先处理</b><br>'+p.map(esc).join('。')+'。</div>':'')+
 '<p>1　下载美团版，播放一遍。确认文件格式、大小、时长和画面符合本店上传页要求。</p>'+
 (portal()?'<p>2　登录'+portalTitle()+'，确认是 '+esc(shop)+'。'+dest+'</p>'+
 '<p>3　上传成片，按需加封面和文案，核对'+esc(x?x.name+'（'+x.code+'）':'关联的商品或套餐')+'，在美团确认提交。</p>'+
 '<p>4　回来记下处理结果。最后用顾客手机打开本店，检查是否能看到并播放。</p>'+
 mtLink(portal(),'打开'+portalTitle(),'primary centered'):'<p>请先选本店实际开通的美团业务。如果没有入口，可先用门店屏播放。</p>')+
 '<small>这里只打开商家后台。文件要由店主在美团上传。找不到视频位置时，请向平台核实。</small>'+
 bar(B('export','下载视频','save','link'),B('newLog','登记结果','edit','link')))
}
function historyMT(s){
 const real=worklist.map((v,i)=>({v,i})).filter(({v})=>v.mode==='mt'&&v.d.route===route&&v.state!=='示例作品');
 return bar('<h3>在美团提交后</h3>','<span class="pill">店主手填</span>')+
 (real.map(({v,i})=>'<div class="listing">'+bar('<div class="grow"><h3>'+nameOf(v.d)+' · 第 '+v.id+' 版</h3><small>'+esc(v.state)+'　'+esc(v.memo)+'</small></div>',B('log:'+i,'登记结果','edit','link tiny'))+B('open:'+i,'打开此版修改','','link tiny')+'</div>').join('')||note('这里还没有你保存的视频。在“发视频”页下载后可以登记结果。'))+
 '<div class="rule"></div>'+bar('<h3>发布练习</h3>','<span class="pill">模拟，未提交</span>')+
 (s.sim.map((v,i)=>'<div class="listing">'+bar('<h3>'+esc(v.name)+'</h3>',B('simView:'+i,v.pos===5?'查看':'继续练习','','link tiny'))+'<small>'+esc(v.state)+' · '+esc(v.target)+'<br>'+esc(v.memo)+'</small></div>').join('')||'<p class="muted">先制作一条，再到“发视频”选择“演练发布流程”。</p>')+
 (route==='flash'?B('flashFlow','查看授权后可接入的功能','info','link tiny'):'')
}
function simView(i){
 const s=mtStore(),v=s.sim[i],x=s.list.find(x=>x.code===v.code);
 const prompt=['已选择视频，提交前最后核对门店和商品。','视频处理中。处理完成后，再确认要放在哪件商品下。','视频可以使用了。核对名称和编号，再关联到这件商品。','已关联。请查看后台是否有审核结果，练习时可任选一种情况。','后台状态正常。请模拟用顾客手机打开这件商品，确认视频可以播放。','本次练习完成。正式发布时要亲自检查顾客看到的画面。','示例退回原因是字幕与实际规格不符。请核对商品信息，改好再提交新版本。'];
 const next=['模拟上传','模拟处理成功','确认关联','模拟后台通过','确认顾客能看到'];
 pop('发布练习 · '+v.state,note('全程模拟，不会上传文件或修改美团资料。')+infoRows([['门店',v.shop],['商品',v.target],['商家编号',v.code],['商品状态',x?.status||'待核对'],['视频进度',v.state]])+
 '<p>'+prompt[v.pos]+'</p>'+
 (v.pos<5?B('simNext:'+i,next[v.pos],'next','primary wide'):v.pos===6?B('open:'+worklist.findIndex(a=>a.id===v.work),'回去改这一版','edit','primary wide'):B('mtHistory','查看发布记录','book','primary wide'))+
 (v.pos===3?B('simFail:'+i,'模拟退回，看怎么改','','btn wide'):'')+B('mtHistory','回到美团工作台','','link tiny'))
}
document.addEventListener('change',e=>{
 if(e.target.id==='mtSelect'){const d=getItem(),v=mtStore().list[e.target.value];(d.bindings??={})[route]=v?.code||'';render()}
 if(e.target.id==='origin'&&pendingListing){let file=e.target.files[0];e.target.value='';if(!file)return;const m=pendingListing;pendingListing=null;modal.close();page='edit';mode='mt';let n=items.length;uploadFiles([file]).then(()=>{if(items.length>n){let d=getItem();m.uid=d.uid;d.bindings={[route]:m.code};d.unit=m.unit;d.name=m.name;d.text=m.spec;d.answer=m.spec;d.factName=m.name;d.userText=true;render()}else go('mt')})}
});
document.addEventListener('click',e=>{
 const el=e.target.closest('[data-act]');if(!el)return;
 const [k,p]=el.dataset.act.split(':'),i=+p,d=getItem();
 if(!['mtTab','flashFlow','editShop','saveShop','listing','saveListing','makeMT','addOrigin','coverSave','saveCopy','publishGuide','newLog','simulate','simNext','simView','simFail','mtHistory'].includes(k))return;
 const s=mtStore();
 switch(k){
 case 'mtTab':mtTab=i;render();break;
 case 'flashFlow':flashFlow();break;
 case 'editShop':editShop();break;
 case 'saveShop':{if(!val('businessName')||!val('shopCode'))return mtError('请先填写店名、门店编号。');
 Object.assign(s,{code:val('shopCode'),address:val('street'),hours:val('hours'),entry:val('storeEntry'),sample:val('shopCode').startsWith('DEMO-')});shop=val('businessName');[...items,...queues].forEach(x=>x.store=shop);dirty=true;modal.close();render();break}
 case 'listing':listing(i,p==='apply');break;
 case 'saveListing':saveListing(p);break;
 case 'makeMT':makeMT(i);break;
 case 'addOrigin':$('#origin').click();break;
 case 'coverSave':saveCover(d);break;
 case 'saveCopy':downloadText(d.name+'\n'+d.text+'\n'+(timed(d)?'展示至 '+d.end.replace('T',' '):'')+'\n'+getScript(d),d.name+'_发布文案');break;
 case 'publishGuide':publishGuide(d);break;
 case 'newLog':{let v=addRecord(d,'mt',getRes());log(worklist.indexOf(v));break}
 case 'simulate':{const x=mtRef(d);if(mtProblems(d,x).length)return;const v=addRecord(d,'mt',getRes());s.sim.unshift({name:d.name,shop,target:mtLabel(x),code:x.code,pos:0,state:'待上传',memo:'',work:v.id});simView(0);break}
 case 'simView':simView(i);break;
 case 'simNext':case 'simFail':{let v=s.sim[i];v.pos=k==='simFail'?6:v.pos+1;v.state=['待上传','处理中','待关联','等待审核结果','待顾客端核实','已确认展示','审核退回'][v.pos];if(v.pos===6)v.memo='字幕与规格不符，请修订';simView(i);break}
 case 'mtHistory':mtTab=1;modal.close();go('mt');break
 }
})

