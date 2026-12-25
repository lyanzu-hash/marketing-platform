// Compile the contact sheets into short silent editorial previews.
// Run with Node and FFmpeg on PATH before build-director.py if the storyboards change.
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const {execFileSync} = require('node:child_process');
const root=__dirname;
const source=fs.readFileSync(path.join(root,'..','industry-gallery.js'),'utf8');
const plans=vm.runInNewContext(source.split('const plans=')[1].split(';')[0]);
const fps=24;
const entries=[];
for(const [i,[title,,seconds]] of plans.entries()){
  const sector=Math.floor(i/4), row=i%4;
  const file=String(i).padStart(2,'0')+'.mp4';
  const input=path.join(root,'sector-'+sector+'.png');
  const edge=Math.round(seconds*.3), cuts=[edge,seconds-edge];
  entries.push({title,file,seconds,cuts});
  if(process.argv.length>2&&!process.argv.slice(2).includes(String(sector)))continue;
  const graph=['[0:v]split=3[a][b][c]'];
  for(const [k,duration] of [edge,seconds-2*edge,edge].entries()){
    const frameCount=duration*fps;
    const t='(on/'+(frameCount-1)+')';
    // Keep the stills intact. Reframe the camera across the middle shot,
    // then cut back out to the wider closing composition.
    const z=k===0?'1+0.083*'+t:k===1?'1.105':'1.08-0.08*'+t;
    const x=k===1?'(iw-iw/zoom)*'+(i%2?'(1-'+t+')':t):'(iw-iw/zoom)/2';
    const filter='crop=iw/3-14:ih/4-10:iw*'+k+'/3+7:ih*'+row+'/4+5,'+
      'scale=2400:1350:flags=bicubic,format=yuv444p,'+
      "zoompan=z='"+z+"':x='"+x+"':y='(ih-ih/zoom)/2':d="+frameCount+':s=640x360:fps='+fps+
      ',setsar=1,format=yuv420p';
    graph.push('['+'abc'[k]+']'+filter+'[v'+k+']');
  }
  graph.push('[v0][v1][v2]concat=n=3:v=1:a=0[out]');
  execFileSync('ffmpeg',['-loglevel','error','-y','-i',input,'-filter_complex_threads','2','-filter_complex',graph.join(';'),
    '-map','[out]','-an','-r',String(fps),'-c:v','libx264','-threads','3','-preset','veryfast','-crf','23',
    '-force_key_frames',cuts.join(','),'-movflags','+faststart',path.join(root,file)],{windowsHide:true});
  const actual=Number(execFileSync('ffprobe',['-v','error','-show_entries','format=duration','-of','csv=p=0',path.join(root,file)],{windowsHide:true}));
  if(Math.abs(actual-seconds)>0.01)throw Error(file+' duration mismatch '+actual);
  console.log(title,actual,fs.statSync(path.join(root,file)).size);
}
if(entries.every(e=>fs.existsSync(path.join(root,e.file))))fs.writeFileSync(path.join(root,'clips.json'),JSON.stringify(entries,null,2)+'\n');

