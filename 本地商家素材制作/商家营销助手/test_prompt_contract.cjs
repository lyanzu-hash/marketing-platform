// Run with Node.js. Uses the scripts embedded in both shipped pages.
const fs=require("node:fs"),vm=require("node:vm"),path=require("node:path");
const assert=require("node:assert/strict");
const dir=path.join(__dirname,"../../outputs/商家营销助手_简版方案与原型");
for (const device of ["PC端","手机端"]) {
  const html=fs.readFileSync(path.join(dir,device+"_商家营销助手.html"),"utf8");
  const start=html.indexOf("function mergeMerchantPrompt("),end=html.indexOf("function createVideoConsultation(",start);
  assert.ok(start>=0 && end>start);
  const c=vm.createContext({cinemaEngine:{goals:{item:{label:"商品介绍"}}}});
  vm.runInContext(html.slice(start,end),c);
  const make=(title,price,focus)=>c.merchantAdBrief({title,price,focus,goal:'item',unit:'盒',storeName:'小林果园',script:title+'，'+focus+'，每盒'+price+'元。'});
  const first=make("鲜草莓","19.9","当天采摘"),second=make("鲜草莓","16.8","净含量 250 克");
  const text="结尾请展示包装上的净重。";
  assert.equal(c.mergeMerchantPrompt(first,null,second),second);
  assert.equal(c.mergeMerchantPrompt(first,first+"\n"+text,second),second+"\n"+text);
  const edit=s=>s.replace("先展示整体","先拍包装上的标识");
  assert.equal(c.mergeMerchantPrompt(first,edit(first),second),edit(second));
  assert.equal(c.mergeMerchantPrompt(first,first,second),second);
  assert.equal(c.mergeMerchantPrompt(first,first+"\n"+text,first),first+"\n"+text);
  assert.equal(c.mergeMerchantPrompt("时长 10 秒","时长 30 秒","时长 20 秒"),"时长 30 秒");
  for (const id of ["quick-prompt","ad-brief","aiv-prompt","final-prompt","clerk-brief","vh-prompt"]) assert.ok(html.includes('id="'+id+'"'),id);
  console.log("PASS",device,"recommendations, edits, conflicts, prompt editors");
}
