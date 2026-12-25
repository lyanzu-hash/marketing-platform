"""Update the packaged V1.5.5 clients without replaying historic migrations."""
from pathlib import Path
from runpy import run_path
import base64,json,re
root=Path(__file__).resolve().parent
preview_dir=root/'template-previews'
clips=json.loads((preview_dir/'clips.json').read_text('utf8'))
plans=re.findall(r"^  \['([^']+)','[^']+',(\d+),",(root/'industry-gallery.js').read_text('utf8'),re.M)
if not plans or plans!=[(clip['title'],str(clip['seconds'])) for clip in clips]:
    raise ValueError('Template list changed. Rebuild previews with node work_1217/template-previews/build.cjs')
preview_data=json.dumps([dict(cuts=clip['cuts'],src='data:video/mp4;base64,'+
    base64.b64encode((preview_dir/clip['file']).read_bytes()).decode('ascii')) for clip in clips])
for path in (root.parent/'outputs').rglob('*端_商家营销助手.html'):
    html=path.read_text(encoding='utf8')
    for key,files in [('LOCAL WORKSPACE',['local-workspace']),('SMART CREATION',['video-scenes','video-restyle','video-remix']),('GENERATION HISTORY',['generation-history']),('P0 WORKFLOW',['director','live-video','store-advice','industry-gallery','p0-workflow']),('ONLINE CONSULTATION',['online-consultation']),('SEEDANCE',['seedance-production'])]:
        i=html.index('/* BEGIN '+key+' */')+len('/* BEGIN '+key+' */')
        j=html.index('/* END '+key+' */',i)
        html=html[:i]+'\n'+'\n'.join((root/(name+'.js')).read_text(encoding='utf-8-sig') for name in files)+'\n'+html[j:]
    html=run_path(str(root/'integrate-conversation-flow.py'))['integrate'](html)
    marker='<style id="generation-history-style">'
    i=html.index(marker)+len(marker)
    html=html[:i]+'\n'+(root/'generation-history.css').read_text(encoding='utf8')+html[html.index('</style>',i):]
    marker='<style id="seedance-style">'
    i=html.index(marker)+len(marker)
    html=html[:i]+'\n'+(root/'seedance-production.css').read_text(encoding='utf8')+html[html.index('</style>',i):]
    html=run_path(str(root/'integrate-people.py'))['integrate'](html)
    for marker,asset in [('INDUSTRY_ART','industry-covers'),('HOME_STORY','storyboards'),('PET_ART','template-previews/sector-5')]:
        art=base64.b64encode((root/(asset+'.png')).read_bytes()).decode('ascii')
        html=html.replace('/*'+marker+'*/','data:image/png;base64,'+art)
    html=html.replace('/*PREVIEW_DATA*/[]',preview_data)
    icons=base64.b64encode((root/'tool-icons.svg').read_bytes()).decode('ascii')
    html=html.replace('/*HOME_ICONS*/','data:image/svg+xml;base64,'+icons)
    html=html.replace("'/*GALLERY_STYLE*/'",json.dumps((root/'industry-gallery.css').read_text('utf-8-sig')+(root/'home-feature.css').read_text('utf-8-sig')))
    html=html.replace('function showPatterns(startWith=-1){',
        'function showPatterns(){return industryGallery.open()}\nfunction legacyPatterns(startWith=-1){')
    html=html.replace("return own.map(card).join('') + (samples.length ? '<small>行业示例</small>'+samples.map(card).join('') : '');",
                      "return own.map(card).join('');")
    html=html.replace("if (!await localWorkspace.restore()) { changeSector(0); page=\"home\"; }",'''
 if (!await localWorkspace.restore() || (activeStoreId<types.length && shop===profile.name)) {
   const own=storeOptions().find(entry=>entry.id>=types.length||entry.name!==types[entry.industry].name);
   if(own)changeSector(own.id);
   else changeSector(newStoreId(),4,'我的工作区');
   page="home";
 }''')
    html=html.replace("B('statDemo','看示例','play','link tiny')","''")
    html=html.replace('按行业选择样片或分镜，使用本店素材替换示例。拍坏的镜头可以单独换。','选好拍摄节奏后，将镜头安排添加到对话，补充本店商品和参考图。')
    html=html.replace("\n \n if (!await localWorkspace.restore()", "\n\n if (!await localWorkspace.restore()")
    html=html.replace('<span class="pill">体验版</span>', '')
    html=html.replace("function title(t,right){","function title(t,right=''){")
    # Older smart cuts saved their prompt but no direction. Complete the
    # package on export, keeping import validation and existing drafts intact.
    fallback="    if(item.videoPrompt&&!item.videoDirection&&d.remixTitle)item.videoDirection='实拍剪辑 · '+d.remixTitle;"
    if fallback not in html:
        marker='    const ratios=creationOutput.selected(d);'
        i=html.index(marker,html.index('function collect(d)'))
        html=html[:i]+fallback+'\n'+html[i:]
    html=html.replace('每个商品和天数组合保留最近一次手填结果。刷新页面后清空。','每个商品和天数组合保留最近一次手填结果。结果保存在当前浏览器。')
    if 's.measures.unshift(v);\n  localWorkspace.schedule();' not in html:
        html=html.replace('s.measures.unshift(v);','s.measures.unshift(v);\n  localWorkspace.schedule();')
    html=html.replace(' render();tick()\n})().catch', ' render();tick();industryGallery.openFromLink()\n})().catch')
    html=html.replace("btn('onlineVoice','生成 AI 配音','','hidden')","btn('onlineVoice','AI 口播配音','')")
    html=html.replace(""" if(find('[data-v=onlineVoice]')){
   onlineConsultation.requestMaterial('capabilities').then(caps=>{
     if(caps.speech&&box.open)find('[data-v=onlineVoice]').hidden=false;
   }).catch(()=>{});
 }""","")
    html=html.replace("       const audio=await onlineConsultation.requestMaterial('voice',{text});","""       const caps=await onlineConsultation.requestMaterial('capabilities');
       if(!caps.speech)throw Error('主机未配置实时语音服务。可先导入本人录音。');
       if(!box.open||!confirm('将整篇口播稿发送至 OpenAI 生成普通话 AI 配音，可能产生 API 费用。继续吗？')){find('#vmsg').textContent='未提交配音。';return}
       const audio=await onlineConsultation.requestMaterial('voice',{text,language:'普通话'});""")
    html=html.replace("     recording=loaded;","     recording=loaded;d.aiVoice=file.name==='AI 配音.wav';")
    html=html.replace("  delete d.speakerPending;","  if(!recording)d.aiVoice=false;\n  delete d.speakerPending;") if 'if(!recording)d.aiVoice=false;' not in html else html
    html=html.replace("textContent=recording?(spokenText()","textContent=recording?(d.aiVoice?'AI 配音 · ':'')+(spokenText()")
    html=html.replace("H('数字主播')+concernPlanMarkup(d)","H(d.aiVoice?'数字主播 · AI 配音':'数字主播')+concernPlanMarkup(d)")
    path.write_bytes(html.encode('utf8'))
    print(path.name)
