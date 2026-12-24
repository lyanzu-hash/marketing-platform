// Node-only contract tests. No real browser or media encoder required.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),vm=require('node:vm');
const ROOT=path.resolve(__dirname,'../..'),dir=path.join(ROOT,'outputs','商家营销助手_简版方案与原型');
(async()=>{
 for(const name of ['PC端_商家营销助手.html','手机端_商家营销助手.html']){
  const html=fs.readFileSync(path.join(dir,name),'utf8');
  for(const match of html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script\s*>/gi))new vm.Script(match[1]);
  const start=html.indexOf('// 预览借用本页素材。录制和投屏为每个分镜分配独立播放器');
  const marker='async function saveCover(d){return cutEngine.coverFile(d)}';
  const end=html.indexOf(marker,start)+marker.length;
  assert(start>=0&&end>start);
  const state={chosen:null,body:null};
  const ctx=vm.createContext({
   Blob,DOMException,AbortController,Map,WeakMap,Math,Number,Set,console,setTimeout,clearTimeout,
   media:[{video:false}],tracks:[],document:{querySelector:()=>null,createElement:(tag)=>{assert.equal(tag,'canvas');return {getContext:()=>({}),toBlob:cb=>cb(new Blob(['jpeg'],{type:'image/jpeg'}))}}},
   window:{encodeMovie:async options=>{state.chosen=[options.width,options.height];options.draw({},0);return new Blob(['mp4'],{type:'video/mp4'})}},
   paint:(ctx,d,t,ch,bank)=>{state.coverOnly=bank?.coverOnly;},$:()=>({checked:true}),controller:null,getItem:()=>({name:'测试',m:0,sec:3,cuts:[{m:0,sec:3,start:0}]}),
   getRes:()=> '720x1280',mode:'mt',snap:x=>x,playing:false,progress:()=>{},
   pending:()=>{},savedURL:null,URL:{createObjectURL:()=> 'blob:fake',revokeObjectURL:()=>{}},
   pauseMovie:()=>{},pop:(title,body)=>{state.body=body},B:()=>'',esc:x=>x,note:x=>x,
   addRecord:()=>{},route:'food',routes:{food:{label:'外卖'}},isSample:()=>false,
   resetPlayer:()=>{},refreshPlayer:()=>{}
  });
  vm.runInContext(html.slice(start,end)+'\n;globalThis.api=cutEngine;',ctx);
  for(const method of ['movieBlob','coverBlob','filename','pending','progress','failure','finish','encodeFile'])assert.equal(typeof ctx.api[method],'function');
  let result=await ctx.api.movieBlob({m:0,sec:3},'mt','1080x1920',new AbortController().signal,()=>{});
  assert.equal(result.blob.type,'video/mp4');assert.deepEqual(state.chosen,[1080,1920]);
  const cover=await ctx.api.coverBlob({m:0,sec:3},'mt','1280x720',new AbortController().signal);
  assert.equal(cover.type,'image/jpeg');assert.equal(state.coverOnly,true);
  // Explicit resolution must be accepted by the single-size export method.
  assert.match(html.slice(start,end),/encodeFile\(requestedResolution\)/);
  assert(html.includes('window.merchantCloud='));
  assert(html.includes('今日营销建议'));
  assert(html.includes('跨设备')||html.includes('同步云端'));
  console.log('PASS',name,'JS parse, export contracts and chosen resolution');
 }
})().catch(e=>{console.error(e);process.exitCode=1});
