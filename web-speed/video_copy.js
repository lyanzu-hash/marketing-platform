   const copyFacts=()=>({
     product:getter('aiv-subject'),goal:cinemaEngine.goals[$('aiv-goal').value]?.label||'商品介绍',
     focus:getter('ad-focus'),price:getter('ad-price'),unit:getter('ad-unit'),
     closing:getter('ad-close')||'欢迎到店了解',store:sample?getter('ad-shop'):shop
   });
   const copyKey=()=>JSON.stringify(copyFacts());
   const copyButton=document.createElement('button');
   copyButton.type='button';
   copyButton.textContent='AI 生成';
   copyButton.title='生成讲解稿和成片提示词';
   $('ad-brief-copy').before(copyButton);
   copyButton.onclick=()=>generateCopy();
   let copyVersion=0;
   async function generateCopy(){
     const facts=copyFacts(),key=copyKey();
     if(!facts.product)return log('请先填写商品名称。');
     if(!owner||sample)return log('请先切换到自己的门店。');
     if(caps.videoCopy===false)return log('文本模型未开通或额度不足，已保留当前内容。');
     if((manualScript||customAdBrief!==null)&&!confirm('用 AI 重新生成讲解稿和成片提示词？这会替换手动修改的内容。'))return;
     const version=++copyVersion,script=$('ad-script'),previous=[script.value,full.value];
     const current=()=>own()&&version===copyVersion&&key===copyKey()&&
       previous[0]===script.value&&previous[1]===full.value;
     copyButton.disabled=true;copyButton.textContent='生成中…';
     try{
       const result=await api('/api/materials/video-copy',{...facts,confirmed:true});
       if(!current())return;
       aiDraft={key,script:result.script,brief:result.brief};
       manualScript=false;customAdBrief=null;
       write();writeFull();
       log('AI 讲解稿\n'+result.script+'\n\n成片提示词已同步生成，请核对后使用。');
     }catch(error){
       if(current())log('AI 文案生成失败，已保留当前内容。'+error.message);
     }finally{
       if(version===copyVersion){copyButton.disabled=false;copyButton.textContent='AI 生成'}
     }
   }
