let queueSoundEnabled=true;
const queueSampleClips=new Map();

function queueAudioActive(){
  return fullKind==='live'?!!live?.audible:page==='queue'&&queueSoundEnabled;
}

function queueNarration(item){
  const track=tracks[item.track];
  if(track?.src)return Number(item.volume??70)>0?track:null;
  if(!isSample(item)||item.userText||item.name!==seed[item.base]?.[0])return null;
  const key=sector+':'+item.base;
  if(queueSampleClips.has(key))return queueSampleClips.get(key);
  const extras={
    '3:1':'/* QUEUE BRAISED PORK */',
    '3:2':'/* QUEUE TOMATO EGGS */'
  };
  let clip=null;
  if(extras[key])clip={src:extras[key],duration:10,level:.8};
  else if(sector<4&&item.base===0){
    const narration=defaultHost(item),file=hAudio(narration);
    if(file)clip={src:URL.createObjectURL(file),duration:hTotal(narration),level:.8};
  }
  queueSampleClips.set(key,clip);
  return clip;
}

function queueOriginalAudible(item){
  return Number(item.volume??70)>0&&!queueNarration(item);
}

function queueEntry(item,index){
  const available=item.enabled&&!expired(item);
  const status=expired(item)?'已到期':item.enabled?item.sec+' 秒'+(item.price?' · ¥'+esc(item.price)+'/'+esc(unitText(item)):''):'已停播';
  return '<div class="entry '+(available?'':'off')+'" data-num="'+item.id+'">'+
    '<button type="button" class="queue-select" data-act="queuePlay:'+item.id+'" aria-label="播放 '+nameOf(item)+'"'+(available?'':' disabled')+'>'+
    '<span class="num muted sm">'+(index+1)+'</span>'+thumb(item)+
    '<span class="queue-item-text"><strong>'+nameOf(item)+'</strong><small>'+status+'</small></span>'+I('play')+'</button>'+
    '<div class="row">'+ic('up:'+index,'up','上移',!index)+ic('down:'+index,'down','下移',index===queues.length-1)+
    ic('switch:'+index,item.enabled?'pause':'play',item.enabled?'停播':'启用',expired(item))+ic('remove:'+index,'del','移出列表')+'</div></div>';
}

function playQueueItem(id){
  const index=playable().findIndex(item=>item.id===id);
  if(index<0||page!=='queue')return;
  idx=index;
  current=null;
  elapsed=0;
  playing=true;
  refreshPlayer(true);
  const preview=main.querySelector('.playgrid .preview');
  if(innerWidth<=800&&preview?.getBoundingClientRect().bottom<100)
    preview.scrollIntoView({block:'start',behavior:'smooth'});
}

function queueSoundButton(){
  return B('queueSound',queueSoundEnabled?'声音已开':'声音已关','','btn tiny',
    'aria-pressed="'+queueSoundEnabled+'"');
}

function switchQueueSound(){
  if(page!=='queue')return;
  queueSoundEnabled=!queueSoundEnabled;
  const button=main.querySelector('[data-act=queueSound]');
  if(button){
    button.textContent=queueSoundEnabled?'声音已开':'声音已关';
    button.setAttribute('aria-pressed',String(queueSoundEnabled));
  }
  if(current)prep(current,elapsed,playing);
}

function remoteQueueAudio(doc,item,elapsed){
  const clip=live?.audible?queueNarration(item):null;
  const at=Math.max(0,Number(item.offset)||0)+elapsed;
  let audio=doc.querySelector('audio.queue-remote-audio');
  if(!clip||at>=clip.duration){
    audio?.pause();
    return;
  }
  if(!audio){
    audio=doc.createElement('audio');
    audio.className='queue-remote-audio';
    audio.hidden=true;
    doc.body.append(audio);
  }
  if(audio.getAttribute('src')!==clip.src){
    audio.src=clip.src;
    audio.volume=clip.level??Math.min(1,Math.max(0,Number(item.volume??70)/100));
  }
  if(Math.abs(audio.currentTime-at)>.4)audio.currentTime=at;
  if(audio.paused)audio.play()?.catch(()=>{});
}
