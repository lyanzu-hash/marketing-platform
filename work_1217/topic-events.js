function topicField(d){
  return !d.name.trim()?'name':customerTopics.fieldId(customerTopics.issue(d)?.i||0);
}
document.addEventListener('input',e=>{
  const d=conversationFlow.topicDraft()||getItem(),el=e.target;
  if(!d||page!=='edit'||step||!el.closest('.plan-sheet,.dialogue-wizard'))return;
  if(el.hasAttribute('data-topic-answer'))customerTopics.setAnswer(d,+el.dataset.topicAnswer,el.value);
  if(el.id==='name')customerTopics.rename(d);
  if(el.id==='price')creationPlan.refresh();
});
document.addEventListener('change',e=>{
  const d=getItem();
  if(e.target.id==='unit'&&!step&&d){
    customerTopics.sync(d,customerTopics.rows(d));customerTopics.update(d);
  }
});
document.addEventListener('click',e=>{
 const z=e.target.closest('[data-act]');if(!z)return;
 const [k,p]=z.dataset.act.split(':'),d=conversationFlow.topicDraft()||getItem(),i=+p;
 switch(k){
  case 'ask':customerTopics.toggle(d,i);break;
  case 'topicExample':customerTopics.setAnswer(d,i,z.dataset.value);$('#'+customerTopics.fieldId(i))?.focus();break;
  case 'removeTopic':customerTopics.remove(d,i);break;
  case 'customConcern':customerTopics.custom(d);break;
  case 'editTopic':customerTopics.custom(d,i);break;
  case 'saveTopic':customerTopics.save(d,i);break;
