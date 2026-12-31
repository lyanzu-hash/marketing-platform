// Installed in the account-specific generatedWorks closure only.
// Render remote cards without serializing placeholders into a user's workspace.
const accountFilms=__FILMS__;
const filmId=n=>'library:'+accountFilms[n].sha;
function filmRows(materials=false){
 const rows=materials?ownClips():worklist.map((v,i)=>({v,i}));
 if(activeStoreId!==types.length||shop!=='我的工作区')return rows;
 const films=accountFilms.map((f,n)=>{
   const i=worklist.findIndex(v=>v.key===filmId(n));
   if(i>=0){
     const v=worklist[i];
     return materials?{i:v.d.m,m:media[v.d.m]}:{i,v};
   }
   const [duration,videoWidth,videoHeight]=f.spec;
   const match=media.findIndex(m=>m?.branch===activeStoreId&&m.video&&m.original<0&&m.file?.cloudFile===f.sha);
   if(materials&&match>=0)return {i:match,m:media[match]};
   const m={video:true,original:-1,guideLabel:f.title,poster:'/api/trial/work-poster/'+n,el:{duration,videoWidth,videoHeight}};
   return {i:-1-n,m,v:{jobId:filmId(n),remote:m,target:'mt',memo:'原片',d:{name:f.title,sec:duration}}};
 });
 const used=new Set(films.map(row=>row.i));
 return [...rows.filter(row=>!used.has(row.i)),...films.filter(row=>materials||!workTrash.some(t=>t.jobId===row.v.jobId))];
}
async function importFilm(n){
 const f=accountFilms[n],id=types.length,list=worklist,branch=branches().get(id);
 if(id!==activeStoreId||branch?.shop!=='我的工作区')return;
 const found=list.find(v=>v.key===filmId(n));
 if(found)return found;
 const response=await fetch('/api/trial/work-film/'+n,{headers:{'X-Trial-User':window.TRIAL_USER.id},cache:'no-store'});
 if(!response.ok)throw Error('作品暂不可用');
 const file=await response.blob();
 if(file.size!==f.size||file.type!=='video/mp4')throw Error('作品不完整');
 let m=-1;
 for(const [k,row] of media.entries()){
   if(row.branch!==id||!row.video||row.file?.size!==file.size||row.original>=0)continue;
   if(row.file.cloudFile===f.sha){m=k;break}
   if(!(row.file instanceof Blob))continue;
   const a=new Uint8Array(await row.file.arrayBuffer()),b=new Uint8Array(await file.arrayBuffer());
   if(a.every((x,j)=>x===b[j])){m=k;break}
 }
 if(activeStoreId!==id||worklist!==list)return;
 if(m<0)m=await readShopAsset(new File([file],f.title+'.mp4',{type:'video/mp4'}),f.title,id);
 if(activeStoreId!==id||worklist!==list)return;
 const sec=+media[m].el.duration.toFixed(3),uid=nextId++;
 const d={id:uid,uid,m,base:-1,name:f.title,unit:types[branch.industry].unit,price:'',text:f.title,tag:0,store:branch.shop,route:branch.route,sec,end:'',enabled:true,making:'shoot',clean:true,cover:0,cuts:[{kind:0,m,start:0,sec,caption:'',fit:'fit'}]};
 const v={id:workId++,key:filmId(n),jobId:filmId(n),d,mode:'mt',target:'mt',res:'1280x720',state:'已保存',memo:'原片'};
 list.push(v);
 localWorkspace.schedule();
 if(!await localWorkspace.flush())toast('浏览器存储空间不足，作品仍可从服务器打开');
 return v;
}
let loadingFilm=false;
window.addEventListener('click',async event=>{
 const button=event.target.closest?.('[data-act]');
 const action=/^(filmPreview|open|log|fromwork|viewOriginal|libraryPick):-([1-5])$/.exec(button?.dataset.act);
 if(!action||!button.closest('.library,.library-clip'))return;
 event.preventDefault();event.stopImmediatePropagation();
 if(loadingFilm)return toast('正在读取原片，请稍候');
 const view=page;
 loadingFilm=true;button.disabled=true;
 try{
   toast('正在读取原片…');
   const v=await importFilm(+action[2]-1);
   if(!v||view!==page||!worklist.includes(v)||modal.open)return;
   const index=['viewOriginal','libraryPick'].includes(action[1])?v.d.m:worklist.indexOf(v);
   const selector='[data-act="'+action[1]+':'+index+'"]';
   render(false);
   document.querySelector('.library '+selector+',.library-clip '+selector)?.click();
 }catch(e){toast('读取原片失败，请重试')}
 finally{loadingFilm=false;button.disabled=false}
},true);
