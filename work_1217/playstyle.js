const reelLengths=[[10,6,9,15],[10,6,9,15],[10,6,9,15],[10,6,9,15],[10,6,9,15]];
function reelBytes(encoded) {
 const data=atob(encoded),bytes=new Uint8Array(data.length);
 for(let n=0;n<bytes.length;n++)bytes[n]=data.charCodeAt(n);
 return bytes
}
function attachTune(d,s,j,duration){
 const key='reel'+s+j;
 let index=tracks.findIndex(x=>x.reel===key);
 if(index<0){
  const file=new File([reelBytes(tuneBank[s][j])],'同款配乐 · '+storePatterns[s][j][0]+'.m4a',{type:'audio/mp4'});
  index=tracks.push({reel:key,file,src:URL.createObjectURL(file),duration})-1;
 }
 d.track=index;d.offset=0;d.volume=85;
}
function tryReel(c,d,t,channel,cache){
 const seg=atTime(d,t),s=d.reelStyle,mt=channel==='mt';
 if(!Number.isInteger(s)||!seg||d.clean&&mt||timed(d)||Math.abs(c.canvas.width/c.canvas.height-16/9)>.06)return false;
 const m=media[seg.cut.m],img=cache?.get(seg.index)||m.el;
 if(!img||!(img.videoWidth||img.naturalWidth))return false;
 const mode=making(d)==='avatar'?3:making(d)==='photo'?1:0;
 let subtitle=mode===3?(seg.cut.caption?.trim()||subLine(d,t)):caption(d,seg.cut);
 let brand=mt?tags[d.tag]||'本店推荐':d.store||shop,title=d.name||'本店推荐';
 if(!mt&&d.price)brand+='   ¥'+d.price+'/'+unitText(d);
 if(subtitle.length>39||title.length>16)return false;
 paintReel(c,img,{s,mode,t,part:seg.index,local:seg.local,duration:seg.cut.sec,title,brand,subtitle,demo:isSample(d),fit:seg.cut.fit,movie:m.video,still:d.motion===2,reverse:d.motion===1,voice:true,tint:d.accent==='#ffda92'?null:d.accent});
 return true
}

