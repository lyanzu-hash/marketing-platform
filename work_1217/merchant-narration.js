// Decode locally so playback, MP4 export and project handoff share one WAV.
async function prepareNarration(file) {
  if (!file || file.size > 20 * 1024 * 1024) throw Error('请选择 20 MB 以内的配音。');
  const rate = 22050;
  const context = new OfflineAudioContext(1, 1, rate);
  const buffer = await context.decodeAudioData(await file.arrayBuffer());
  if (buffer.duration < 1 || buffer.duration > 90) throw Error('请导入 1 到 90 秒的整段配音。');
  const mix = new OfflineAudioContext(1, buffer.length, rate);
  const input = mix.createBufferSource();
  input.buffer = buffer;
  input.connect(mix.destination);
  input.start();
  const pcm = (await mix.startRendering()).getChannelData(0);
  const data = new ArrayBuffer(44 + pcm.length * 2);
  const view = new DataView(data);
  const tag = (offset, value) => new Uint8Array(data, offset, value.length).set(new TextEncoder().encode(value));
  tag(0,'RIFF');
  view.setUint32(4,data.byteLength-8,true);
  tag(8,'WAVEfmt ');
  view.setUint32(16,16,true);
  view.setUint16(20,1,true);
  view.setUint16(22,1,true);
  view.setUint32(24,rate,true);
  view.setUint32(28,rate*2,true);
  view.setUint16(32,2,true);
  view.setUint16(34,16,true);
  tag(36,'data');
  view.setUint32(40,pcm.length*2,true);
  const envelope = [];
  for (let start=0; start<pcm.length; start+=490) {
    const end = Math.min(start+490,pcm.length);
    let sum = 0;
    for (let i=start; i<end; i++) {
      const value = Math.round(32767*Math.max(-1,Math.min(1,pcm[i])));
      view.setInt16(44+i*2,value,true);
      sum += value*value;
    }
    envelope.push(Math.min(255,Math.round(Math.sqrt(sum/(end-start))*.15)));
  }
  if (!envelope.some(value => value > 0)) throw Error('这段录音没有可听的声音，请换一段配音。');
  return {
    file:new File([data],'门店配音.wav',{type:'audio/wav'}),
    duration:pcm.length/rate,
    envelope
  };
}

function setNarrationTiming(narration, recording) {
  const weights = narration.rows.map(row => Math.max(1,row.text.trim().length));
  const total = weights.reduce((sum,weight) => sum + weight,0);
  // Keep a short minimum duration even for a one-character caption.
  const remaining = recording.duration - weights.length*.02;
  narration.rows.forEach((row,index) => {
    row.duration = .02 + remaining*weights[index]/total;
  });
  narration.env = recording.envelope;
  narration.preset = false;
  narration.imported = true;
  narration.speed = 1;
  narration.music = 0;
}
