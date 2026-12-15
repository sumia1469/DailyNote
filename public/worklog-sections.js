(function(root){
 const numberingModes = [
  ['none', '없음'],
  ['arabic', '아라비아 숫자 (1. / 2. / 3.)'],
  ['paren', '숫자와 괄호 · 1) 2) 3)'],
  ['decimal', '계층 번호 (1. / 1.1. / 1.1.1.)'],
  ['mixed', '혼합 번호 · 1. / 1-1. / 1)'],
  ['roman', '로마 숫자 (I. / II. / III.)'],
  ['romanLower', '로마 소문자 (i. / ii. / iii.)'],
  ['greek', '그리스 문자 (α. / β. / γ.)'],
  ['greekUpper', '그리스 대문자 (Α. / Β. / Γ.)'],
  ['hangul', '한글 가나다 (가. / 나. / 다.)'],
  ['jamo', '한글 자음 (ㄱ. / ㄴ. / ㄷ.)'],
  ['upper', '영문 대문자 (A. / B. / C.)'],
  ['lower', '영문 소문자 (a. / b. / c.)'],
  ['dot', '점 (•)'],
  ['circle', '빈 원 (○)'],
  ['square', '네모 (■)']
 ];
 const alphabets = {
  greek: 'αβγδεζηθικλμνξοπρστυφχψω',
  greekUpper: 'ΑΒΓΔΕΖΗΘΙΚΛΜΝΞΟΠΡΣΤΥΦΧΨΩ',
  hangul: '가나다라마바사아자차카타파하',
  jamo: 'ㄱㄴㄷㄹㅁㅂㅅㅇㅈㅊㅋㅌㅍㅎ',
  upper: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ',
  lower: 'abcdefghijklmnopqrstuvwxyz'
 };
 const bullets = {dot: '•', circle: '○', square: '■'};
 const romanSymbols = [
  [1000, 'M'], [900, 'CM'], [500, 'D'], [400, 'CD'], [100, 'C'],
  [90, 'XC'], [50, 'L'], [40, 'XL'], [10, 'X'], [9, 'IX'],
  [5, 'V'], [4, 'IV'], [1, 'I']
 ];
 let numberingStyle = 'none';

 function setNumberingStyle(style) {
  numberingStyle = numberingModes.some(([value]) => value === style) ? style : 'none';
  return numberingStyle;
 }

 function letters(index, alphabet) {
  let label = '';
  while (index > 0) {
   index--;
   label = alphabet[index % alphabet.length] + label;
   index = Math.floor(index / alphabet.length);
  }
  return label;
 }

 function roman(index) {
  let label = '';
  for (const [value, symbol] of romanSymbols) {
   label += symbol.repeat(Math.floor(index / value));
   index %= value;
  }
  return label;
 }

 function itemNumber(path, style = numberingStyle) {
  const index = path.at(-1);
  if (style === 'none') return '';
  if (Object.hasOwn(bullets, style)) return bullets[style];
  if (Object.hasOwn(alphabets, style)) return letters(index, alphabets[style]) + '.';
  if (style === 'paren') return index + ')';
  if (style === 'romanLower') return roman(index).toLowerCase() + '.';
  if (style === 'roman') return roman(index) + '.';
  if (style === 'arabic') return index + '.';
  if (style === 'mixed') {
   return path.length < 3 ? path.join('-') + '.' : path.slice(2).join('-') + ')';
  }
  return path.join('.') + '.';
 }

 function taskText(text) {
  // Remove a legacy list marker from the display while retaining the stored task.
  return text.replace(/^(?:\d+(?:[.-]\d+)*[.)]|\d+(?:-\d+)+)[ \t]+(?=\S)/, '');
 }
 function normalize(items){return (Array.isArray(items)?items:[]).filter(Boolean).map(item=>typeof item==='string'?{task:item,checked:false,children:[]}:{task:String(item.task||''),checked:!!item.checked,children:normalize(item.children)});}
 function read(log,key,parse,serialize){if(key==='todo'||key==='nextDayPlan')return normalize(log[key]);const items=normalize(log[key+'Items']);return Array.isArray(log[key+'Items'])&&serialize(items)===(log[key]||'')?items:parse(String(log[key]||''));}
 function patch(key,items,serialize){return key==='todo'||key==='nextDayPlan'?{[key]:items}:{[key]:serialize(items),[key+'Items']:items};}
 function create(log,key,title,services){
  const section=document.createElement('section');section.className=key==='remarks'||key==='memo'?'card-info-section':'card-section';section.dataset.worklogField=key;
  const heading=document.createElement('div');heading.className='worklog-field-heading';const h=document.createElement(key==='remarks'||key==='memo'?'h4':'h3');h.textContent=title;heading.append(h);section.append(heading);
  const checkable=key==='todo'||key==='nextDayPlan';
  const model={todo:read(log,key,services.parse,services.serialize)},list=document.createElement('div');list.className='todo-list';section.append(list);
  async function persist(items){const payload=patch(key,items,services.serialize);await services.save(log,payload);Object.assign(log,payload);model.todo=items;services.render();}
  if(services.canEdit){const add=document.createElement('button');add.type='button';add.className='worklog-field-add';add.textContent='＋';add.setAttribute('aria-label',title+' 항목 추가');heading.append(add);add.addEventListener('click',()=>{
   if(document.querySelector('[data-todo-editing],[data-todo-saving]'))return;
   const card=section.closest('.worklog-card');card.dataset.todoEditing='true';
   const dialog=document.createElement('dialog');dialog.className='journal-dialog section-entry-dialog';dialog.dataset.uiBound='true';dialog.setAttribute('aria-label',title+' 항목 추가');
   const form=document.createElement('form');form.className='todo-inline-editor';
   const input=document.createElement('textarea');input.rows=2;
   input.placeholder='내용을 입력하세요';input.setAttribute('aria-label',title+' 새 항목');
   const error=document.createElement('p');error.className='todo-inline-message';error.setAttribute('role','status');
   const actions=document.createElement('div');
   const cancel=document.createElement('button'),save=document.createElement('button');
   save.type='submit';
   form.append(input,error,actions);
   const voice=TodoInline.composer(form,input,actions,save,cancel,'등록');
   const plus=EditorAddMenu.attachFiles(actions,input);
   dialog.append(form);document.body.append(dialog);
   let busy=false;
   function close(){
    delete card.dataset.todoEditing;dialog.close();dialog.remove();
    if(add.isConnected)add.focus({preventScroll:true});
   }
   function requestClose(){
    voice?.cancel();
    if(!busy&&TodoInline.discard(input.value.trim()))close();
   }
   cancel.addEventListener('click',requestClose);
   dialog.addEventListener('cancel',event=>{event.preventDefault();requestClose();});
   dialog.addEventListener('click',event=>{
    const r=dialog.getBoundingClientRect();
    if(event.target===dialog&&(event.clientX<r.left||event.clientX>r.right||event.clientY<r.top||event.clientY>r.bottom))requestClose();
   });
   input.addEventListener('keydown',event=>{
    if(!event.isComposing&&event.key==='Enter'&&(event.ctrlKey||event.metaKey)){
     event.preventDefault();form.requestSubmit();
    }
   });
   form.addEventListener('submit',async event=>{
    event.preventDefault();if(busy||form.dataset.dictating)return;
    const added=services.parse(input.value);
    if(!added.length){error.textContent='내용을 입력하세요.';input.focus();return;}
    busy=true;save.disabled=cancel.disabled=input.disabled=true;
    const mic=form.querySelector('.voice-mic');
    if(mic)mic.disabled=true;
    if(plus)plus.disabled=true;
    save.setAttribute('aria-busy','true');card.dataset.todoSaving='true';
    try{await persist([...model.todo,...added]);close();}
    catch(e){error.textContent=e.message||'등록하지 못했습니다.';}
    finally{
     busy=false;delete card.dataset.todoSaving;save.disabled=cancel.disabled=input.disabled=false;
     save.removeAttribute('aria-busy');if(plus)plus.disabled=false;if(mic)mic.disabled=false;
    }
   });
   dialog.showModal();input.focus();
  });}
  function append(items, parentPath = []) {
   items.forEach((item, index) => {
    const path = [...parentPath, index + 1];
    const wrapper = document.createElement('div');
    wrapper.className = 'todo-node';
    wrapper.style.marginLeft = parentPath.length * 24 + 'px';

    const row = document.createElement('div');
    row.className = 'todo-item';
    row.classList.toggle('completed', checkable && item.checked);
    row.classList.add(item.children.length ? 'todo-parent' : 'todo-child');

    const check = document.createElement('input');
    check.type = 'checkbox';
    check.checked = item.checked;
    check.disabled = !services.canEdit;

    const text = document.createElement('div');
    text.className = 'todo-text-btn';
    text.tabIndex = 0;
    const label = checkable && numberingStyle !== 'none' ? taskText(item.task) : item.task;
    References.render(text, label);

    if (checkable) {
     check.setAttribute('aria-label', title + ' ' + label + ' 완료');
     row.append(check);
     const number = itemNumber(path, numberingStyle);
     if (number) {
      const marker = document.createElement('span');
      marker.className = 'worklog-item-number';
      marker.textContent = number;
      row.append(marker);
     }
    } else {
     const marker = document.createElement('span');
     marker.className = 'worklog-item-bullet';
     marker.textContent = '•';
     marker.setAttribute('aria-hidden', 'true');
     row.append(marker);
    }
    row.append(text);
    wrapper.append(row);
    list.append(wrapper);

    if(services.canEdit){const edit=TodoInline.attach(row,text,item,async(value,changes)=>{const copy=normalize(model.todo),target=flatten(copy)[flatten(model.todo).indexOf(item)];target.task=value;changes.additions.filter(a=>a.kind==='child').forEach(a=>TodoTree.add(copy,target,a.kind,a.task));changes.additions.filter(a=>a.kind==='sibling').reverse().forEach(a=>TodoTree.add(copy,target,a.kind,a.task));await persist(copy);},model.todo,title);TodoMenu.attach(row,text,item,model,persist,edit,title,checkable);TodoDrag.attach(row,item,model,persist,title);}
    if(checkable)check.addEventListener('change',async()=>{const card=section.closest('.worklog-card');if(document.querySelector('[data-todo-saving],[data-todo-editing]')){check.checked=item.checked;return;}card.dataset.todoSaving='true';const controls=[...document.querySelectorAll('.worklog-card button,.worklog-card input')].map(element=>({element,disabled:element.disabled}));controls.forEach(({element})=>element.disabled=true);const copy=normalize(model.todo),target=flatten(copy)[flatten(model.todo).indexOf(item)];flatten([target]).forEach(node=>node.checked=check.checked);try{await persist(copy);}catch(e){check.checked=item.checked;let message=section.querySelector('.section-save-error');if(!message){message=document.createElement('p');message.className='section-save-error todo-inline-message';message.setAttribute('role','status');section.append(message);}message.textContent=e.message||'완료 상태를 저장하지 못했습니다.';}finally{delete card.dataset.todoSaving;controls.forEach(({element,disabled})=>{if(element.isConnected)element.disabled=disabled;});}});
    append(item.children, path);
   });
  }
  if(model.todo.length)append(model.todo);else{const empty=document.createElement('p');empty.className='section-empty';empty.textContent='등록된 '+title+' 항목이 없습니다.';list.append(empty);}
  return section;
 }
 function flatten(items){return items.flatMap(item=>[item,...flatten(item.children||[])]);}
 const api={
  create,read,patch,normalize,itemNumber,taskText,numberingModes,setNumberingStyle,
  get numberingStyle() { return numberingStyle; }
 };if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.WorklogSections=api;
})(typeof window!=='undefined'?window:globalThis);
