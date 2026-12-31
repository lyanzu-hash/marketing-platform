async function fetchDemo(url){
 const response=await fetch(url);
 if(!response.ok)throw Error('资源加载失败');
 return response.arrayBuffer();
}
let voiceTask,voiceReady=false;
function loadDemoVoice(){
 return voiceTask ||= fetchDemo(hostAssets[4]).then(data=>{
   for(const row of hTakes)row.pcm=new Int16Array(data,row.offset*2,row.pcm.length);
   voiceReady=true;
 }).catch(e=>{voiceTask=null;throw e});
}
function loadDemoPortraits(){
 [hPhoto,hShapes,hMotion].forEach((p,i)=>{if(!p.src)p.src=hostAssets[i]});
}
function lazySamples(){
 const result=[];
 sampleAssets.forEach((url,i)=>{
   let img;
   Object.defineProperty(result,i,{get(){
     if(!img){
       img=new Image();
       img.onload=()=>{if(page==='edit'||page==='queue')refreshPlayer(true)};
       img.src=url;
     }
     return img;
   }});
 });
 return result;
}
