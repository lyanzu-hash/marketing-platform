import re
def integrate(t):
    def edit(a,b):
        nonlocal t
        t=t.replace(a,b)
    edit("H('看看这三段')","H('查看成片 · '+d.cuts.length+' 个镜头')")
    edit("shot<2?B('shot:'","shot<d.cuts.length-1?B('shot:'")
    edit("'镜头后移',shot===2","'镜头后移',shot===d.cuts.length-1")
    edit("['铺满','留边','特写']","['铺满','完整显示','特写']")
    edit("'已选 3 段画面 · '+d.sec","'已选 '+d.cuts.length+' 段画面 · '+d.sec")
    edit("d.cuts?.[2]?.caption","d.cuts?.at(-1)?.caption")
    t=re.sub(r'(d.cuts=orders\[\w+\].map\(\w+=>d.cuts.find\([^;]*?\)\))(?!\.filter)',r'\1.filter(Boolean)',t)
    edit("function retime(d,s){d.sec=s;d.cuts?.forEach((f,i)=>f.sec=timing(s)[i])}", """function retime(d,s){
      if(d.cinemaGoal&&d.cuts?.length){
        const total=d.cuts.reduce((n,c)=>n+c.sec,0),rows=d.cuts;
        let left=s;rows.forEach((c,i)=>{c.sec=i===rows.length-1?left:Math.min(left-rows.length+i+1,Math.max(1,Math.round(s*c.sec/total)));left-=c.sec;});
      }else d.cuts?.forEach((f,i)=>f.sec=timing(s)[i]);
      d.sec=s
    }""")
    edit("'reelStyle','videoDirection','videoPrompt'];","'reelStyle','videoDirection','videoPrompt','cinemaGoal','aiVoice'];")
    edit("d.cuts.length === 3, '三段画面是否齐全'","(d.cinemaGoal?integer(d.cuts.length,1,3):d.cuts.length===3)&&d.cover<d.cuts.length, '画面与封面位置'")
    edit("size===3, '三段画面的顺序'","size===d.cuts.length, '镜头顺序'")
    edit("        const fields=['m','sec','kind','start','caption','fit'];","""        const fields=['m','sec','kind','start','caption','fit'];
        if(allows(c,'cinemaTitle')){need(textOK(c.cinemaTitle,24),'镜头名');fields.push('cinemaTitle')}
        if(allows(c,'camera')){need(textOK(c.camera,400),'运镜说明');fields.push('camera')}
        if(allows(c,'aiOrigin')){need(typeof c.aiOrigin==='boolean','来源');fields.push('aiOrigin')}""" if "fields.push('cinemaTitle')" not in t else "        const fields=['m','sec','kind','start','caption','fit'];")
    if " '营销目的校验'" not in t:
        edit("    const optional=optionalFields.filter", """    if(d&&allows(d,'cinemaGoal'))need(['intro','detail','visit'].includes(d.cinemaGoal), '营销目的校验');
    if(d&&allows(d,'aiVoice'))need(typeof d.aiVoice==='boolean','声音来源');
    const optional=optionalFields.filter""")
    edit("fit:c.fit || 'fill',...(c.redo", "fit:c.fit || 'fill',...(c.cinemaTitle?{cinemaTitle:c.cinemaTitle}:{}),...(c.camera?{camera:c.camera}:{}),...(c.aiOrigin?{aiOrigin:true}:{}),...(c.redo")
    edit("if (d.cuts) item.cuts=d.cuts.map(c=>({...c,m:indexes[c.m]}));", "if (d.cuts) {item.cuts=d.cuts.map(c=>({...c,m:indexes[c.m]}));if(d.cinemaGoal)item.remixLabels=Object.fromEntries(item.cuts.map(c=>[c.kind,c.cinemaTitle||'镜头']))}")
    if "case 'musicSync14'" not in t:
        edit("case 'audioLoad':","case 'musicSync14':cinemaEngine.syncMusic(d).catch(e=>toast(e.message));break;case 'audioLoad':")
        edit("(song?bar('<small class=","(song&&d.cinemaGoal&&!d.aiVoice&&d.cuts.length>1?B('musicSync14','按音乐重音调整切点','','btn wide'):'')+(song?bar('<small class=")
    if 'cinemaEngine.photoFrame(c,img,w,h' not in t:
        edit(' c.drawImage(img,(w-ww)*(detail?.59:.5),(h-hh)*.5,ww,hh);', ''' if(segment&&making(d)==='photo'&&!m.video&&d.active?.fit==='fit'&&d.motion!==2)cinemaEngine.photoFrame(c,img,w,h,sw,sh,segment.local,d.active.sec,segment.index,d.motion,'fit');
 else c.drawImage(img,(w-ww)*(detail?.59:.5),(h-hh)*.5,ww,hh);''')
    if 'cinemaEngine.photoFrame(c,img,W,H' not in t:
        edit("if(fit==='fit'){c.fillStyle='#050814ad';", "if(fit==='fit'&&!movie&&!still&&mode===1)cinemaEngine.photoFrame(c,img,W,H,iw,ih,local,duration,part,reverse?1:0,'fit');else if(fit==='fit'){c.fillStyle='#050814ad';")
    return t
