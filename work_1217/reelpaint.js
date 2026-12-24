function paintReel(c,img,{s,mode,t,part,local,duration,title,brand,subtitle,demo,fit,movie,still,reverse,voice,tint}){
 const w=c.canvas.width,h=c.canvas.height,W=800,H=h/w*W;
 const iw=img.videoWidth||img.naturalWidth||img.width,ih=img.videoHeight||img.naturalHeight||img.height;
 const accent=tint||['#cee986','#f7d198','#7adfff','#ffbd54','#99d4ff'][s],avatar=mode===3;
 const r=Math.max(0,Math.min(1,local/duration)),ease=r*r*(3-2*r),back=mode===1?reverse:part%2===1;
 const ratio=Math.max(W/iw,H/ih)*(fit==='near'?1.075:1)*(1+(movie||still?0:.09)*(back?1-ease:ease));
 c.save();c.scale(w/W,w/W);c.imageSmoothingEnabled=true;c.textAlign='left';c.textBaseline='alphabetic';
 c.fillStyle='#0f1928';c.fillRect(0,0,W,H);
 c.drawImage(img,(W-iw*ratio)*.5,(H-ih*ratio)*.48,iw*ratio,ih*ratio);
 if(fit==='fit'){c.fillStyle='#050814ad';c.fillRect(0,0,W,H);let z=Math.min(W/iw,H/ih);c.drawImage(img,(W-iw*z)/2,(H-ih*z)/2,iw*z,ih*z)}
 const shade=c.createLinearGradient(0,H*.28,0,H);shade.addColorStop(0,'rgba(6,9,15,0)');shade.addColorStop(.62,'rgba(5,8,14,.62)');shade.addColorStop(1,'rgba(2,5,11,.85)');c.fillStyle=shade;c.fillRect(0,0,W,H);
 const font=(size,bold=true)=>c.font=(bold?'bold ':'')+size+'px "Microsoft YaHei","PingFang SC",sans-serif';
 const pill=(text,x,y,bright)=>{
  font(bright?23:18,bright);const box=Math.min(336,c.measureText(text).width+30);if(x<0)x=W+x-box;
  c.fillStyle=bright?accent:'rgba(13,21,32,.62)';c.beginPath();c.roundRect(x,y,box,bright?40:34,bright?11:9);c.fill();
  c.fillStyle=bright?'#152030':'#ffffff';c.fillText(text,x+15,y+(bright?28:24),box-30)
 };
 pill(brand,34,27,true);if(demo||avatar)pill(demo?'AI 生成示例':'AI 生成',-30,27,false);
 const space=avatar?485:716,spacing=avatar?36:39;
 let f=avatar?33:34;const lines=[];
 let text=String(subtitle||'').trim();
 do{
  lines.length=0;font(f);let row='';
  for(const ch of text){if(c.measureText(row+ch).width>space&&row){lines.push(row);row=''}row+=ch}
  if(row)lines.push(row);
  if(lines.length<=2||f<=20)break;f-=1;
 }while(true);
 const y=H-53-Math.max(0,lines.length-1)*spacing,entry=Math.pow(1-Math.min(1,local/.36),3);
 c.save();c.translate(0,10*entry);c.globalAlpha=1-.24*entry;
 c.shadowColor='#00102099';c.shadowBlur=5;c.shadowOffsetY=2;
 font(avatar?46:54);c.fillStyle='white';c.fillText(title,36,y-55,space);
 c.fillStyle=accent;c.fillRect(38,y-30,5,32);font(f);
 c.fillStyle='#fff';lines.forEach((line,n)=>c.fillText(line,56,y+spacing*n,space-20));c.restore();
 if(avatar)drawClerk(c,W-266,H-303,252,303,t,voice);
 c.restore()
}

