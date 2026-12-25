// 每家店、每项业务的数字只写入对应的 mtStore，示例不写入。
const statsView=(()=>{
 const selection=new WeakMap();
 const fmt=n=>n.toLocaleString('zh-CN',{maximumFractionDigits:2});
 const period=[1,3,7,14,30];
 function compare(a,b,u){
  const n=Math.round((b-a)*100)/100;
  return fmt(a)+' → '+fmt(b)+'，'+(n?(n>0?'多了':'少了')+fmt(Math.abs(n))+esc(u):'没有变化')
 }
 function result(v,example=false){
  const {days,unit,before,after,sold1,sold2}=v;
  const seen=after-before,sales=sold2-sold1;
  let next='下次只换视频开头，再选相同天数对比。';
  if(!after)next='先在顾客端确认商品已上架、视频能播放，再核对统计日期。';
  else if(seen<0)next='先查有没有缺货、暂停营业或活动结束，再从顾客端检查展示位置。';
  else if(sales<0||seen>0&&!sales)next='看看价格、规格和购买条件是否写清楚，也问问顾客还有哪些顾虑。';
  else if(sales>0)next='记下同期的优惠、库存和营业时间，再选相同天数观察一次。';
  return '<div class="stack">'+bar('<h3>前后各 '+days+' 天</h3>','<span class="pill">'+(example?'虚构示例':'店主手填')+'</span>')+
   '<div class="inspect"><b>曝光人数</b>　'+compare(before,after,'人')+'<br><b>销量</b>　'+compare(sold1,sold2,unit)+'</div>'+
   '<p>'+next+'</p><small>价格、活动和客流也会影响销量。仅凭这两段数据，无法判断视频带来了多少销量。</small></div>'
 }
 function panel(s){
  const title=bar('<h3>发布前后对比</h3>',B('statDemo','看示例','play','link tiny'));
  if(!s.list.length)return title+note('先在“商品与服务”里添加一项，再照商家后台手填数字。这里不会自动读取美团数据。')+B('statCatalog','去添加商品或服务','plus','btn wide');
  const last=selection.get(s)||s.measures[0]||{};
  const product=s.list.find(v=>v.code===last.code)||s.list[0],days=last.days||7;
  const v=s.measures.find(m=>m.code===product.code&&m.days===days&&m.unit===product.unit);
  const unit=product.unit||'件';
  const box=(id,label,decimal=false)=>field('stat'+id,label,'inputmode="'+(decimal?'decimal':'numeric')+'" placeholder="填写数字" autocomplete="off" maxlength="12" value="'+(v?.[id]??'')+'"');
  const column=pre=>'<div class="stack"><h3>发布'+(pre?'前':'后')+' '+days+' 天</h3>'+
   box(pre?'before':'after','曝光人数（人）')+box(pre?'sold1':'sold2','销量（'+esc(unit)+'）',true)+'</div>';
  return title+'<small>请照美团商家后台手填同一商品或服务的数据。跳过发布当天，两边各取同样天数。缺失的数字不要填成 0。</small>'+
   '<div><label class="field" for="statItem">商品或服务</label><select id="statItem">'+s.list.map((p,i)=>'<option value="'+i+'" '+(p===product?'selected':'')+'>'+esc(mtLabel(p))+'</option>').join('')+'</select></div>'+
   '<div class="bar"><label for="statDays">前后各看几天</label><select style="width:auto" id="statDays">'+period.map(n=>'<option value="'+n+'" '+(days===n?'selected':'')+'>'+n+' 天</option>').join('')+'</select></div>'+
   '<div class="two">'+column(true)+column(false)+'</div><small role="alert" id="statError" style="color:#aa361e" hidden></small>'+
   B('statSave','保存并看变化','','primary wide')+'<small>每个商品和天数组合保留最近一次手填结果。结果保存在当前浏览器。</small>'+
   '<div id="statResult" aria-live="polite">'+(v?result(v):'')+'</div>'
 }
 function context(){
  const s=mtStore(),p=s.list[Number($('#statItem').value)],days=Number($('#statDays').value);
  selection.set(s,{code:p.code,days});return {s,p,days}
 }
 function save(){
  const {s,p,days}=context();
  const v={code:p.code,days,unit:p.unit||'件'};
  const error=$('#statError');
  for(const key of ['before','after','sold1','sold2']){
   const input=$('#stat'+key),value=input.value.trim().normalize('NFKC'),sold=key.startsWith('sold');
   if(!(sold?/^\d{1,10}(?:\.\d{1,2})?$/:/^\d{1,10}$/).test(value)){
    error.hidden=false;error.textContent=!value?'请补齐四个数字。没有数据时，先到后台核对。':sold?'销量请填 0 或正数，最多两位小数。':'曝光人数请填 0 或正整数。';
    input.focus();return
   }
   v[key]=Number(value)
  }
  error.hidden=true;
  const i=s.measures.findIndex(m=>m.code===v.code&&m.days===days);
  if(i!==-1)s.measures.splice(i,1);
  s.measures.unshift(v);
  localWorkspace.schedule();
  const area=$('#statResult');area.innerHTML=result(v);
  area.scrollIntoView({block:'nearest'})
 }
 document.addEventListener('change',e=>{
  if(['statItem','statDays'].includes(e.target.id)){context();render()}
 });
 document.addEventListener('input',e=>{
  if(/^stat(before|after|sold1|sold2)$/.test(e.target.id)){
   $('#statResult').innerHTML='';$('#statError').hidden=true
  }
 });
 document.addEventListener('click',e=>{
  const a=e.target.closest('[data-act]')?.dataset.act;
  if(a==='statCatalog'){mtTab=0;render()}
  if(a==='statDemo')pop('示例商品的前后变化','<small>以下数字为演示编写，不来自本店，也不会保存。</small>'+result({days:7,unit:'件',before:820,after:960,sold1:38,sold2:38},true)+B('statClose','知道了','','primary wide'));
  if(a==='statClose')modal.close();
  if(a==='statSave')save()
 });
 return panel
})();
function dataPanel(s){return statsView(s)}
