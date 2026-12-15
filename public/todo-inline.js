(function(){
 let menuId=0;
 function composer(editor,input,actions,save,cancel,verb){
  editor.classList.add('todo-composer');
  const top=document.createElement('div');
  top.className='composer-top';
  const caption=document.createElement('span');
  caption.textContent=input.getAttribute('aria-label');
  cancel.type='button';
  cancel.className='composer-close';
  cancel.title=verb==='등록'?'등록 취소':'수정 취소';
  cancel.setAttribute('aria-label','취소');
  cancel.append(AppIcons.make('close'));
  top.append(caption,cancel);
  editor.prepend(top);
  actions.classList.add('composer-actions');
  save.className='composer-send';
  save.title=verb+' (Ctrl/⌘ + Enter)';
  save.setAttribute('aria-label',verb);
  save.innerHTML='<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 20V4m-7 7 7-7 7 7"/></svg>';
  actions.append(save);
  function fit(){
   input.style.height='auto';
   input.style.height=Math.min(input.scrollHeight+2,Math.max(96,Math.min(240,innerHeight*.32)))+'px';
  }
  input.addEventListener('input',fit);
  requestAnimationFrame(fit);
  return window.TodoDictation?.attach(editor,input,actions,save,cancel);
 }
 function discard(changed){
  return !changed||window.confirm('작성 중인 내용을 버릴까요?');
 }
 function positionMenu(menu,button){
  const r=button.getBoundingClientRect(), view=window.visualViewport;
  const top=(view?.offsetTop||0)+10, bottom=top+(view?.height||innerHeight)-20;
  menu.style.maxHeight=Math.max(44,bottom-top)+'px';
  const height=menu.offsetHeight;
  const y=r.top-height-6>=top?r.top-height-6:r.bottom+6;
  menu.style.left=Math.max(10,Math.min(innerWidth-menu.offsetWidth-10,r.left))+'px';
  menu.style.top=Math.max(top,Math.min(bottom-height,y))+'px';
 }
 function attach(row,text,todo,onSave,items,title='TODO'){
  text.classList.add('todo-text-btn');
  text.title='더블클릭 또는 두 번 탭으로 '+title+' 수정';
  text.setAttribute('aria-label',(todo.task||'내용 없는 항목')+' 수정');
  function begin(initialAddition){
   const card=row.closest('.worklog-card');
   if(document.querySelector('[data-todo-saving],[data-todo-editing]'))return;
   card.dataset.todoEditing='true';
   row.classList.add('is-inline-editing');
   const controls=Array.from(document.querySelectorAll('.worklog-card button,.worklog-card input,#duplicate-worklog-btn,#open-worklog-btn,#filter-btn,#reset-filter-btn,#filter-date,#open-search-btn,#worklog-search-submit,#worklog-search-nav button')).map(element=>({element,disabled:element.disabled}));
   controls.forEach(({element})=>element.disabled=true);
   const editor=document.createElement('div');editor.className='todo-inline-editor';
   const input=document.createElement('textarea');input.rows=2;input.value=todo.task||'';input.setAttribute('aria-label',title+' 내용 수정');
   const actions=document.createElement('div');actions.className='todo-inline-actions';
   const additions=[];
   const drafts=document.createElement('div');
   function addDraft(kind){const wrap=document.createElement('label');wrap.className='todo-inline-draft';wrap.textContent=kind==='child'?'새 하위 항목':'새 같은 단계 항목';const field=document.createElement('textarea');field.rows=1;field.setAttribute('aria-label',wrap.textContent);const remove=document.createElement('button');remove.type='button';remove.textContent='삭제';remove.addEventListener('click',()=>{additions.splice(additions.findIndex(a=>a.field===field),1);wrap.remove();});wrap.append(field,remove);drafts.append(wrap);additions.push({kind,field});field.focus();}
   const inputRow=document.createElement('div');inputRow.className='todo-inline-input-row';
   const plus=document.createElement('button');plus.type='button';plus.className='todo-add-trigger';plus.textContent='＋';plus.setAttribute('aria-label','같은 단계 또는 하위 항목 추가');plus.setAttribute('aria-haspopup','dialog');plus.setAttribute('aria-expanded','false');
   const addMenu=document.createElement('dialog');addMenu.dataset.uiBound='true';addMenu.className='todo-inline-add-menu';addMenu.id='todo-add-menu-'+(++menuId);addMenu.setAttribute('role','menu');addMenu.hidden=true;plus.setAttribute('aria-controls',addMenu.id);
   function hideMenu(){if(addMenu.open)addMenu.close();addMenu.hidden=true;plus.setAttribute('aria-expanded','false');}
   for(const [kind,label] of [['sibling','같은 단계 추가'],['child','하위 항목 추가']]){const choice=document.createElement('button');choice.type='button';choice.setAttribute('role','menuitem');choice.textContent=label;choice.addEventListener('click',()=>{hideMenu();addDraft(kind);});addMenu.append(choice);}
   const [sibling,child]=addMenu.children;
   sibling.dataset.icon='plus';
   child.dataset.icon='indent';
   AppIcons.render(addMenu);
   let activeField=input;
   editor.addEventListener('focusin',event=>{
    if(event.target.tagName==='TEXTAREA')activeField=event.target;
   });
   window.References?.addFileChoices?.(addMenu,()=>activeField.isConnected?activeField:input,hideMenu);
   window.References?.updateFileChoices?.(addMenu);
   plus.setAttribute('aria-label','항목 추가 및 파일 참조');
   plus.replaceChildren(AppIcons.make('plus'));
   plus.addEventListener('click',()=>{
    addMenu.hidden=false;
    plus.setAttribute('aria-expanded','true');
    addMenu.showModal();
    positionMenu(addMenu,plus);
    addMenu.querySelector('button').focus({preventScroll:true});
   });
   addMenu.addEventListener('keydown',event=>{if(event.key==='Escape'){event.preventDefault();event.stopPropagation();hideMenu();plus.focus();}else if(['ArrowUp','ArrowDown'].includes(event.key)){event.preventDefault();const choices=[...addMenu.querySelectorAll('button:not([hidden])')];choices[(choices.indexOf(document.activeElement)+(event.key==='ArrowDown'?1:-1)+choices.length)%choices.length].focus();}});
   addMenu.addEventListener('cancel',event=>{event.preventDefault();hideMenu();plus.focus();});
   addMenu.addEventListener('click',event=>{
    if(event.target!==addMenu)return;
    const r=addMenu.getBoundingClientRect();
    if(event.clientX<r.left||event.clientX>r.right||event.clientY<r.top||event.clientY>r.bottom)hideMenu();
   });
   inputRow.append(input);
   actions.append(plus);
   const save=document.createElement('button');save.type='button';
   const cancel=document.createElement('button');
   const message=document.createElement('p');message.className='todo-inline-message';message.setAttribute('role','status');message.setAttribute('aria-live','polite');
   editor.append(inputRow,drafts,message,actions,addMenu);
   const voice=composer(editor,input,actions,save,cancel,'저장');
   text.hidden=true;row.append(editor);
   function requestClose(){
    voice?.cancel();
    if(!saving&&discard(input.value!==(todo.task||'')||additions.some(a=>a.field.value.trim())))close();
   }
   let saving=false;
   function close(){hideMenu();editor.remove();row.classList.remove('is-inline-editing');text.hidden=false;delete card.dataset.todoEditing;delete card.dataset.todoSaving;controls.forEach(({element,disabled})=>element.disabled=disabled);if(text.isConnected)text.focus({preventScroll:true});}
   async function submit(){
    if(saving||editor.dataset.dictating)return;
    const value=input.value.trim();
    if(!value){message.textContent=title+' 내용을 입력하세요.';input.focus();return;}
    if(additions.some(a=>!a.field.value.trim())){message.textContent='추가할 항목 내용을 입력하세요.';return;}
    if(value===(todo.task||'')&&!additions.length){close();return;}
    saving=true;card.dataset.todoSaving='true';editor.querySelectorAll('button,textarea').forEach(el=>{el.dataset.wasDisabled=String(el.disabled);el.disabled=true;});save.setAttribute('aria-busy','true');message.textContent='';
    try{await onSave(value,{additions:additions.map(a=>({kind:a.kind,task:a.field.value.trim()}))});close();}
    catch(error){message.textContent=error.message||'저장하지 못했습니다. 다시 시도해 주세요.';editor.querySelectorAll('button,textarea').forEach(el=>el.disabled=el.dataset.wasDisabled==='true');save.removeAttribute('aria-busy');delete card.dataset.todoSaving;input.focus();}
    finally{saving=false;}
   }
   save.addEventListener('click',submit);
   cancel.addEventListener('click',requestClose);
   editor.addEventListener('keydown',event=>{if(event.isComposing)return;if(event.key==='Escape'){event.preventDefault();if(!addMenu.hidden){hideMenu();plus.focus();}else requestClose();}else if(!addMenu.open&&event.key==='Enter'&&(event.ctrlKey||event.metaKey)){event.preventDefault();submit();}});
   input.focus({preventScroll:true});input.setSelectionRange(input.value.length,input.value.length);
  }
  let lastTap=0;
  text.addEventListener('pointerup',event=>{if(event.pointerType!=='touch'||event.target.closest('a')){lastTap=0;return;}const now=performance.now();if(lastTap&&now-lastTap<350){lastTap=0;event.preventDefault();begin();}else lastTap=now;});
  text.addEventListener('dblclick',event=>{if(!event.target.closest('a'))begin();});
  text.addEventListener('keydown',event=>{if(event.target===text&&!event.isComposing&&['Enter','F2'].includes(event.key)){event.preventDefault();begin();}});
  return begin;
 }
 window.TodoInline={attach,composer,discard,positionMenu};
})();

