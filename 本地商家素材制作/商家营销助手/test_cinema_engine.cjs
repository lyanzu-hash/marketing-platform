const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict'),path=require('node:path');
const root=path.resolve(__dirname,'../..'),dir=path.join(root,'outputs','商家营销助手_简版方案与原型');
for(const name of ['PC端_商家营销助手.html','手机端_商家营销助手.html']){
 const html=fs.readFileSync(path.join(dir,name),'utf8');
 const a=html.indexOf('/* BEGIN CINEMA ENGINE */'),b=html.indexOf('/* END CINEMA ENGINE */',a);
 assert(a>0&&b>a);
 const ctx=vm.createContext({console});vm.runInContext(html.slice(a,b)+'\n;globalThis.engine=cinemaEngine;',ctx);const e=ctx.engine;
 for(let sector=0;sector<5;sector++)for(const goal of Object.keys(e.goals))for(const length of [3,6,10,15,90]){
  const s=e.plan(sector,goal,length);assert.equal(s.length,3);assert.equal(s.reduce((n,k)=>n+k.sec,0),length);assert(s.every(k=>k.sec>=1));assert.equal(new Set(s.map(k=>k.kind)).size,3);
 }
 assert.notEqual(e.plan(3,'intro',15)[0].title,e.plan(1,'intro',15)[0].title);
 assert.notEqual(e.plan(3,'intro',15)[0].kind,e.plan(3,'detail',15)[0].kind);
 const v=(duration)=>({video:true,el:{duration}});const photo={video:false,el:{naturalWidth:1200,naturalHeight:1200}};
 const plan=e.plan(3,'intro',10);
 let c=e.arrange([0],[v(15)],plan,{0:{cutCount:2,samples:[{time:3,quality:.2},{time:7,quality:1},{time:8,quality:1}]}});
 assert.equal(c.reduce((n,v)=>n+v.sec,0),10);
 for(let i=0;i<3;i++){assert(c[i].start+c[i].sec<=15.001);if(i)assert(c[i].start>=c[i-1].start+c[i-1].sec-.001);}
 assert.throws(()=>e.arrange([0],[v(4)],plan),/时长不足/);
 c=e.arrange([0,1,2],[v(3.1),v(3.1),v(4.2)],plan);assert.deepEqual(Array.from(c,k=>k.sec),[3,3,4]);
 c=e.arrange([0,1],[v(2),photo],plan);assert.equal(c[0].sec,2);assert.equal(c.reduce((n,k)=>n+k.sec,0),10);
 assert(e.bestWindow([{time:8,quality:1},{time:9,quality:1}],0,8,2)>5);
 const black=new Uint8Array(64*64*4);assert.equal(e.photoQuality(black,64,64).clipped,1);
 assert(e.prompt(plan[0],'红烧肉',['红色包装']).includes('红色包装'));
 assert(html.includes("api('/api/materials/video-plan'"));assert(html.includes('合成三个已审核镜头'));
 assert(html.includes('if(cinemaEngine.paint(c,d,t,channel,cache))return;'));
 for(let a=1;a<=12;a++)for(let b=1;b<=12;b++)for(const sec of [6,10,15]){
  const run=()=>e.arrange([0,1],[v(a),v(b)],e.plan(3,'intro',sec));
  if(a+b<sec){assert.throws(run);continue}
  const rows=run();assert.equal(rows.length,2);assert.equal(rows[0].sec+rows[1].sec,sec);
  assert(rows.every((r,i)=>r.start>=0&&r.start+r.sec<=[a,b][i]+.001));
 }
 assert.equal(e.arrange([0],[photo],plan).length,1);
 assert.equal(e.arrange([0],[v(12)],plan).length,1);
 assert.equal(e.arrange([0],[v(12)],plan,{0:{cutCount:1}}).length,2);
 assert.deepEqual(Array.from(e.align([{m:0,sec:3},{m:1,sec:3}],[photo,photo],[0,0,0,0,.5]),c=>c.sec),[4,2]);
 const calls=[];Object.assign(ctx,{media:[{el:{naturalWidth:1080,naturalHeight:1920}}],atTime:()=>({index:0,local:1,cut:{m:0,sec:5,fit:'fit'}}),isSample:()=>false});
 e.paint({canvas:{width:1920,height:1080},save(){},restore(){},fillRect(){},drawImage(...args){calls.push(args.slice(1))}},{cinemaGoal:'intro',clean:true},1,'mt');
 assert(calls[0][2]>=1920&&calls[0][3]>=1080);assert(calls[1][3]>900&&calls[1][3]<=1080);
 for(const [sw,sh] of [[1920,1080],[1080,1920],[1536,1024],[1080,1080]]){
  ctx.media[0].el={naturalWidth:sw,naturalHeight:sh};
  for(const motion of [undefined,0,1,2]){
   const widths=[];
   for(let i=0;i<72;i++){
    ctx.atTime=()=>({index:0,local:i/12,cut:{m:0,sec:6,fit:'fit'}});
    e.paint({canvas:{width:1920,height:1080},save(){},restore(){},fillRect(){},drawImage(...args){calls.push(args.slice(1))}},{cinemaGoal:'intro',clean:true,motion},i/12,'mt');
    const [x,y,w,h]=calls.at(-1);assert(x>=-.001&&y>=-.001&&x+w<=1920.001&&y+h<=1080.001);widths.push(w)
   }
   assert.equal(new Set(widths).size,motion===2?1:72);
   if(motion!==2)assert.equal(widths[71]>widths[0],motion!==1);
  }
 }
 console.log('PASS same ratio / mixed ratios: 72 moving positions, reverse and fixed controls');
 const proj=html.slice(html.indexOf('  const fail = message =>',html.indexOf('// One editable draft')),html.indexOf('  function start(title, message)',html.indexOf('// One editable draft')));
 const pc=vm.createContext({Blob,activeStoreId:7,sector:0,shop:'门店',route:'food',mode:'mt',mtRatio:'16:9',edRes:'1920x1080',types:[{tags:['test'],seed:[]}],routes:{food:{}},mtSizes:{'16:9':{}},resList:['1920x1080'],units:['份'],creationOutput:{selected:()=>[]},media:[{branch:7,original:-1,file:new Blob(['photo'],{type:'image/png'})}]});
 const aiCutSource=html.match(/const aiCut=[^;]+;/)[0];
 vm.runInContext(aiCutSource+proj+';this.collect=collect;this.verify=verify;',pc);
 const item={name:'实拍',unit:'份',price:'',tag:0,text:'实拍',sec:10,m:0,cinemaGoal:'intro',cuts:e.arrange([0],[photo],plan)};
 Object.assign(item.cuts[0],{aiOrigin:true,camera:'保持主体',cinemaTitle:'成品'});
 const pack=pc.collect(item);pc.verify(JSON.parse(JSON.stringify(pack.doc)),pack.files);assert.equal(pack.doc.item.cuts[0].camera,'保持主体');assert(pack.doc.item.cuts[0].aiOrigin);assert.equal(pack.doc.item.cinemaGoal,'intro');
 const trio=e.arrange([0,1,2],[photo,photo,photo],e.plan(3,'intro',6));
 assert.deepEqual(Array.from(trio,k=>k.sec),[2,2,2]);
 ctx.media=[photo,{video:false,el:{naturalWidth:1920,naturalHeight:1080}},photo];
 ctx.atTime=()=>({index:1,local:0,cut:trio[1]});
 let drawn;
 e.paint({canvas:{width:1920,height:1080},save(){},restore(){},fillRect(){},drawImage(img){drawn=img}},{cinemaGoal:'intro',clean:true,cuts:trio},2,'mt',Object.assign(new Map(),{coverOnly:true}));
 assert.equal(drawn,ctx.media[1].el);
 console.log('PASS',name,'industry/goal, bounded allocation, sampled clip window, no freeze, quality flags, 3-shot integration');
}
