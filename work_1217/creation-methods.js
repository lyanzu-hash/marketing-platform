function selectMaking(name){
 const d=getItem(),active=d&&editorMethod(d);
 nextMaking=name;
 if(!d||active===name)return false;

 // A voice recording is tied to the script and timeline of its presenter version.
 // Keep it in this product's draft only, never as the music for another format.
 if(d.narration&&name!=='speaker'){
   d.savedHost={name:d.name,narration:d.narration,...methodTiming(d)};
   delete d.narration;
   applyMethodTiming(d,d.otherTiming||{track:-1,volume:70,offset:0});
   delete d.otherTiming;
 }
 delete d.speakerPending;
 if(name==='speaker'){
   if(d.savedHost&&d.savedHost.name===d.name){
     d.otherTiming=methodTiming(d);
     applyMethodTiming(d,d.savedHost);
     d.narration=d.savedHost.narration;
     delete d.savedHost;
     d.making='speaker';
   }else{
     // A first-time script is not a completed narration until the user saves it.
     d.speakerPending=true;
   }
 }else d.making=name;

 const tpl=methodTemplate(d);
 if(tpl){
   d.methodTemplateRef=d.templateRef;
   d.methodTemplateStyle=d.reelStyle;
 }
 patternDrafts.delete(d);
 delete d.templateRef;
 delete d.reelStyle;
 const ref=d.methodTemplateRef,previous=storePatterns[ref?.[0]]?.[ref?.[1]];
 if(previous&&['shoot','photo','speaker','avatar'][previous[5]]===name){
   d.templateRef=ref;
   if(Number.isInteger(d.methodTemplateStyle))d.reelStyle=d.methodTemplateStyle;
   patternDrafts.set(d,previous);
   delete d.methodTemplateRef;
   delete d.methodTemplateStyle;
 }
 shot=0;
 return true
}
function methodTiming(d){
 return {track:d.track??-1,volume:d.volume??70,offset:d.offset??0,seconds:d.sec,periods:d.cuts?.map(row=>row.sec)}
}
function applyMethodTiming(d,settings){
 const {track,volume,offset,seconds,periods}=settings;
 Object.assign(d,{track,volume,offset});
 if(seconds){
   d.sec=seconds;
   if(d.cuts){
     if(periods?.length===d.cuts.length)d.cuts.forEach((row,i)=>row.sec=periods[i]);
     else retime(d,seconds);
   }
 }
}
function methodTemplate(d){
 return patternDrafts.get(d)||storePatterns[d.templateRef?.[0]]?.[d.templateRef?.[1]];
}
function pickEditorItem(index){
 const previous=editorMethod(getItem());
 sel=index;
 shot=0;
 const d=getItem();
 // A new sample follows the chosen method. Returning to an edited item restores its own draft.
 if(!d.making&&!d.speakerPending&&!methodTemplate(d)&&!d.cuts&&d.factName==null){
   if(previous==='speaker')d.speakerPending=true;
   else d.making=previous;
 }
 nextMaking=d.speakerPending?'speaker':making(d);
 creationOutput.restore(d);
 render();
}
function sizeSpeakerPreview(box,d){
 // The home shortcut opens a portrait demo. From the editor, mirror its actual selected output.
 if(page==='edit')creationOutput.remember(d);
 const resolution=d.outputChosen?(d.outputMode==='mt'?mtSizes[d.outputRatio]:d.outputRes):'720x1280';
 const [w,h]=resolution.split('x').map(Number);
 const cv=box.querySelector('.vfilm canvas');
 const scale=Math.min(1,1280/Math.max(w,h));
 cv.width=Math.round(w*scale);
 cv.height=Math.round(h*scale);
 cv.parentElement.style.aspectRatio=w+'/'+h;
 box.querySelector('.vmute span').textContent=fmt(resolution);
}
function editorMethod(d){
 return (nextMaking==='speaker'||d.speakerPending||d.making==='speaker'||methodTemplate(d)?.[5]===2)?'speaker':making(d)
}
function methodHint(d,active){
 if(active==='avatar')return '店员在画面旁讲解，可修改讲解词。';
 if(active==='photo')return '用商品原图生成动态镜头，合成带讲解的广告。';
 if(active==='speaker')return d.narration?'沿用已保存的口播，请核对稿件和配音。':'先填资料，再编辑口播和导入配音。';
 return '选模板跟拍，或用已有视频剪辑。';
}
function methods(d){
 const method=editorMethod(d),active=['speaker','avatar'].includes(method)?'people':method;
 const entries=[['智能成片','spark','shoot'],['图生视频','photo','photo'],['数字人','play','people']];
 const buttons=entries.map(([label,icon,k])=>{
   const action=k==='shoot'?'smartVideo':k==='people'?'peoplePicker':'method:'+k;
   const attr='aria-pressed="'+(k===active)+'"'+(k===active?' data-video-plan-field="method"':'')+
     (k==='people'?' aria-haspopup="dialog"':k==='shoot'?' aria-haspopup="dialog" aria-description="选择模板跟拍或处理已有视频"':'');
   return B(action,label,icon,k===active?'on':'',attr)
 }).join('');
 return '<section class="creation-methods"><div class="method-heading"><h2 id="methodTitle">创作方式</h2>'+
   '<small id="methodHint" class="method-help">'+methodHint(d,method)+'</small></div>'+
   '<div class="methodset" role="group" aria-labelledby="methodTitle" aria-describedby="methodHint">'+buttons+'</div>'+
   patternEntry(d)+'</section>'
}
