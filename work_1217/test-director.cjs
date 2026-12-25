const assert=require('node:assert/strict');
const vm=require('node:vm');
const director=vm.runInNewContext(require('node:fs').readFileSync(__dirname+'/director.js','utf8')+';director',{sector:1,shop:'餐饮测试店'});
const s={guide:{subject:''},materials:[]};
director.init(s,{});
const state=s.guide.director;
for(const [message,ask] of [['我想呈现小炒黄牛肉的炒菜制作流程','style'],['猛火爆炒','channel'],['门店屏幕','orientation'],['横屏','finish'],['纯画面',''],['多给牛肉特写','']]){
 director.local(s,message);assert.equal(state.ask,ask);
}
assert.equal(s.guide.subject,'小炒黄牛肉');
assert.match(state.prompt,/纯画面.*牛肉特写/);
director.local(s,'改成20秒');assert.equal(state.ask,'duration');
director.local(s,'改成12秒');assert.match(state.prompt,/16:9 · 12 秒/);
director.init(s,{});
director.local(s,'做一个10秒的横屏视频，放门店电视上，突出大火爆炒的烟火气，不要字幕');
assert.equal(s.guide.director.ask,'');
assert.match(s.guide.director.prompt,/不要字幕/);
console.log('PASS director');
