const {test}=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const fs=require('node:fs');
const path=require('node:path');
const source=fs.readFileSync(path.join(__dirname,'../../web-speed/account_sync.js'),'utf8');
const state=shop=>({branches:[[1,{shop,worklist:[],queues:[]}]],activeStoreId:1,page:'home'});
const cloud=(shop='phone',version=4)=>({version,data:{ownerId:'user',schema:'editor-v1',state:state(shop),media:[],tracks:[]}});

// Simulate independent page loads sharing one account's draft store.
function openTab(records,server=cloud()){
  const requests=[];
  let reloads=0;
  function transaction(){
    const tx={abort(){tx.onabort()},objectStore:()=>store};
    function request(result){
      const rq={result};
      queueMicrotask(()=>{rq.onsuccess();tx.oncomplete?.()});
      return rq;
    }
    const store={
      getAllKeys:()=>request([...records.keys()]),get:key=>request(records.get(key)),
      put:(v,k)=>records.set(k,structuredClone(v)),delete:k=>records.delete(k)
    };
    return tx;
  }
  const ctx=vm.createContext({
    db:{transaction},trialIdentity:'user',historyId:()=>crypto.randomUUID(),
    window:{TRIAL_USER:{username:'user'},addEventListener(){}},
    document:{hidden:false,addEventListener(){},getElementById(){return {}},querySelector(){return null}},
    location:{reload(){reloads++}},sessionStorage:{getItem(){return null},removeItem(){},setItem(){}},
    media:[],tracks:[],status:'ready',setStatus(){},setInterval(){},setTimeout(){},clearTimeout(){},
    activeStoreId:1,page:'works',pending:false,saving:false,playing:false,modal:{open:false},portalHome:{},
    workManager:{active:()=>false},AbortSignal,
    fetch:async(url,opt)=>{
      requests.push([url,opt.method||'GET']);
      if(server.offline)throw Error('offline');
      if(opt.method==='POST'){
        const body=JSON.parse(opt.body);
        if(body.version!==server.version)return {ok:false,status:409};
        server.version++;server.data=body.data;
      }
      return {ok:true,json:async()=>structuredClone(server)};
    }
  });
  const api=vm.runInContext(source+'\n;({accountRead,accountCommit,pushAccount,refreshAccount,backupButton,draftKey,start(){readyForSync=true},conflict:()=>syncConflict})',ctx);
  return {api,requests,ctx,reloads:()=>reloads};
}
test('server snapshot wins over old, same-version and future local copies',async()=>{
  for(const v of [1,4,7]){
    const local={state:state('desktop'),ticket:'old',version:v,media:[],tracks:[]};
    const records=new Map([['accountQueue',local],['conflict-123',local]]);
    const {api,requests}=openTab(records);
    const [saved]=await api.accountRead();
    assert.equal(saved.data.branches[0][1].shop,'phone');
    assert.match(api.backupButton(),/副本 \(2\)/);
    api.start();await api.pushAccount();
    assert.deepEqual(requests,[['/api/trial/sync/state','GET']]);
    assert.equal(records.get('accountQueue'),local);
  }
});
test('empty account, server errors and identity mismatch never publish a local draft',async()=>{
  const records=new Map([['accountQueue',{ticket:'local'}]]);
  const {api}=openTab(records,{version:0,data:null});
  assert.equal((await api.accountRead())[0],null);
  for(const broken of [{offline:true},{version:5,data:null},{version:1,data:{ownerId:'other',schema:'editor-v1'}}]){
    const tab=openTab(records,broken);
    await assert.rejects(tab.api.accountRead());
    assert.equal(tab.requests.length,1);
    assert.equal(records.size,1);
  }
});
test('concurrent tabs retain the losing draft and reload the server winner',async()=>{
  const records=new Map(),server=cloud();
  const a=openTab(records,server),b=openTab(records,server);
  for(const tab of [a,b]){await tab.api.accountRead();tab.api.start()}
  await a.api.accountCommit(state('A'));await b.api.accountCommit(state('B'));
  assert.equal(records.size,2);
  await a.api.pushAccount();await b.api.pushAccount();
  assert.equal(b.api.conflict(),true);
  assert.equal(records.size,1);
  assert.equal(records.get(b.api.draftKey).state.branches[0][1].shop,'B');
  const next=openTab(records,server);
  assert.equal((await next.api.accountRead())[0].data.branches[0][1].shop,'A');
  assert.match(next.api.backupButton(),/副本/);
});
test('offline draft retries while open and cleans up its own record only',async()=>{
  const records=new Map([['conflict-1',{}]]),server=cloud();
  const {api}=openTab(records,server);
  await api.accountRead();api.start();
  server.offline=true;await api.accountCommit(state('changed'));await api.pushAccount();
  assert.equal(records.size,2);
  server.offline=false;await api.pushAccount();
  assert.equal(server.data.state.branches[0][1].shop,'changed');
  assert.deepEqual([...records.keys()],['conflict-1']);
});
test('automatic update waits until the view is safe',async()=>{
  const server=cloud(),tab=openTab(new Map(),server);
  await tab.api.accountRead();tab.api.start();server.version++;
  for(const key of ['pending','playing','saving','idle']){
    tab.ctx[key]=true;tab.api.refreshAccount();await new Promise(setImmediate);
    assert.equal(tab.reloads(),key==='idle'?1:0);tab.ctx[key]=false;
  }
});

test('automatic reload keeps the local store and never imports another store’s chat',async()=>{
  const server=cloud(),tab=openTab(new Map(),server);
  const storage=new Map();
  const session={getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)};
  tab.ctx.sessionStorage=session;
  await tab.api.accountRead();tab.api.start();
  server.data.state.branches.push([2,{shop:'other',worklist:[],queues:[]}]);
  server.data.state.activeStoreId=2;
  server.data.state.homeChat={input:'other store'};
  server.version++;
  tab.api.refreshAccount();await new Promise(setImmediate);
  const next=openTab(new Map(),server);
  next.ctx.sessionStorage=session;
  const [saved]=await next.api.accountRead();
  assert.equal(saved.data.activeStoreId,1);
  assert.equal(saved.data.page,'works');
  assert.equal(saved.data.homeChat,null);
  assert.equal(storage.size,0);
});

test('shared screen controls track remote activation and revocation without signing in',async()=>{
  const buttons=[];
  const box={
    dataset:{},set innerHTML(v){buttons.length=0},querySelector:()=>({}),
    lastChild:{append(b){if(b.type==='button')buttons.push(b.textContent)}}
  };
  let tick,url='',now=1;
  const ctx={
    document:{currentScript:{hasAttribute:()=>true},getElementById:()=>box,createElement:()=>({})},
    window:{TRIAL_USER:{id:'test',shared:true}},Date:{now:()=>now},
    setInterval(fn){tick=fn},setTimeout,clearTimeout,AbortController,
    fetch:async()=>({ok:true,json:async()=>({url,clips:[],revision:1})})
  };
  const file=path.join(__dirname,'../../本地商家素材制作/商家营销助手/lan-screen.js');
  vm.runInNewContext(fs.readFileSync(file,'utf8'),ctx);
  ctx.window.lanScreen.watch(()=>({store:'5',clips:[]}));
  await tick();
  assert.deepEqual(buttons,['获取播放链接']);
  url='http://localhost/player/sample';now+=6000;
  await tick();
  assert.deepEqual(buttons,['复制链接','预览','停用链接']);
  url='';now+=6000;
  await tick();
  assert.deepEqual(buttons,['获取播放链接']);
});

test('home opens before image downloads and duplicate reads share one response',async()=>{
  const server=cloud(),tab=openTab(new Map(),server);
  const file={cloudFile:'a'.repeat(64),type:'image/png',size:3,name:'sample.png'};
  server.data.media=[{file,video:false},{file,video:false}];
  const [,pictures]=await tab.api.accountRead();
  assert.equal(pictures.length,2);
  assert.deepEqual(tab.requests,[['/api/trial/sync/state','GET']]);
  assert.equal(pictures[0].file.cloudFile,file.cloudFile);
  const obtain=vm.runInContext('obtain',tab.ctx);
  let reads=0;
  tab.ctx.File=require('node:buffer').File;
  tab.ctx.fetch=async()=>{reads++;return {ok:true,blob:async()=>new Blob(['abc'])}};
  const [one,two]=await Promise.all([obtain(file),obtain({...file,name:'second.png'})]);
  assert.equal(reads,1);
  assert.equal(await one.text(),'abc');
  assert.equal(two.name,'second.png');
  await assert.rejects(obtain({...file,size:7}),/素材不完整/);
});
