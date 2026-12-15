const adminScroll=ListScroll.mount(document.querySelector('.admin-shell'));
const adminToken=localStorage.getItem('token');
let licenseStatus,backupFileRecords=[];
let me, directory=[], users=[], appearance={}, backgroundData=null, activePanel;
let panelEpoch=0;
const refreshDirty=new Set();
document.querySelector('.admin-shell').addEventListener('input',()=>{if(activePanel!=='home')refreshDirty.add(activePanel);});
document.querySelector('.admin-shell').addEventListener('change',event=>{
 if(event.target.id!=='permission-user')refreshDirty.add(activePanel);
});
adminScroll.setRefresh(()=>refresh(),()=>Boolean(me&&activePanel)&&!refreshDirty.has(activePanel));
let noticeVersion=0, noticeNext=null, noticeLoading=false, noticeObserver;
let notices=[], noticeFilters={query:'',recipient:'',read:''};
const rights=['boards','notifications','files','appearance','users','permissions'];
const permissionKeys=[...rights,'boardRead','boardCreate','boardEdit','boardDelete','calendarRead','calendarCreate','calendarEdit','calendarDelete','worklogRead','worklogCreate','worklogEdit','worklogDelete','fileRead','fileUpload','fileDownload','fileDelete','notificationRead','memoRead','memoCreate','memoEdit','memoDelete'];
const $=id=>document.getElementById(id);
function status(message,error=false){$('admin-status').textContent=message;$('admin-status').classList.toggle('error',error);}
async function busy(action){return AppLoading.run('처리 중입니다…',action);}
async function api(path,method='GET',body,blob=false){
 const panel=activePanel,epoch=panelEpoch;
 const response=await fetch(path,{method,headers:{Authorization:'Bearer '+adminToken,...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{})});
 if(response.status===401){localStorage.removeItem('token');location.replace('/');throw new Error('다시 로그인해 주세요.');}
 if(!response.ok){const error=await response.json().catch(()=>({}));throw new Error(error.message||'요청을 처리하지 못했습니다.');}
 const result=await (blob?response.blob():response.json());
 if(method==='GET'&&(panel!==activePanel||epoch!==panelEpoch))throw new DOMException('화면이 변경되었습니다.','AbortError');
 return result;
}
function options(select,items,valueKey='id',labelKey='username'){
 const selected=select.value;select.replaceChildren();
 for(const item of items){const option=document.createElement('option');option.value=item[valueKey];option.textContent=item[labelKey]+(item.active===false?' (비활성)':'');select.appendChild(option);}
 if(items.some(i=>String(i[valueKey])===selected))select.value=selected;
}
const userName=id=>directory.find(u=>Number(u.id)===Number(id))?.username||('사용자 '+id);
function row(title,detail){const div=document.createElement('div');div.className='admin-row';const strong=document.createElement('strong');strong.textContent=title;const small=document.createElement('small');small.textContent=detail;const actions=document.createElement('div');actions.className='admin-actions';div.append(strong,small,actions);return {div,actions};}
function button(label,action,danger=false){const b=document.createElement('button');b.type='button';b.className=danger?'danger-btn':'secondary-btn';b.textContent=label;b.addEventListener('click',()=>run(action));return b;}
async function run(action){status('');try{await busy(action);}catch(e){if(e.name!=='AbortError')status(e.message,true);}}
function empty(container){if(!container.children.length){const p=document.createElement('p');p.textContent='등록된 항목이 없습니다.';container.appendChild(p);}}
const adminGroups=[
 ['업무와 화면',[
  ['numbering','TODO·익일 계획 자동 번호와 글머리표','숫자 그리스 로마 기호 순번 없음'],
  ['appearance','글꼴, 화면 모드, 로그인 배경과 로딩','다크 테마 폰트']]],
 ['계정과 권한',[
  ['users','가입 승인, 사용자 정보와 비밀번호','계정 등록 초기화'],
  ['permissions','사용자별 역할과 기능 접근 범위','관리자 권한']]],
 ['게시물과 파일',[
  ['boards','공유게시판, 분류와 메뉴 순서','카테고리'],
  ['notifications','공지 등록과 읽음 상태','알림'],
  ['files','사용자 파일 조회와 관리','업로드 다운로드']]],
 ['데이터와 운영',[
  ['backups','자료 내보내기와 복원','ZIP'],
  ['storage','저장소 상태와 연결 설정','데이터베이스 Neon 로컬'],
  ['logs','접속 기록과 변경 이력','오류 감사']]]
];
function buildCatalog(){
 $('admin-overview').dataset.panel='home';
 for(const [title,items] of adminGroups){
  const group=document.createElement('section'),nav=document.createElement('div');
  for(const parent of [group,nav]){
   parent.hidden=true;
   const caption=document.createElement('h2');caption.textContent=title;parent.append(caption);
  }
  for(const [id,description,keywords] of items){
   const menu=UIConfig.menus.admin.find(item=>item.id===id);
   const link=document.createElement('button');
   link.type='button';link.dataset.panel=id;link.dataset.icon=menu.icon;
   link.textContent=menu.title;link.hidden=true;nav.append(link);
   const card=document.createElement('button');
   card.type='button';card.dataset.open=id;card.hidden=true;
   card.dataset.keywords=[title,menu.title,description,keywords].join(' ').toLowerCase();
   const label=document.createElement('span'),name=document.createElement('strong'),hint=document.createElement('small');
   name.textContent=menu.title;hint.textContent=description;label.append(name,hint);
   card.append(AppIcons.make(menu.icon),label);
   card.addEventListener('click',()=>{if(!link.hidden)link.click();});
   group.append(card);
  }
  $('admin-groups').append(nav);$('admin-catalog').append(group);
 }
 $('admin-up').addEventListener('click',()=>$('admin-overview').click());
 $('admin-filter').addEventListener('input',filterCatalog);
}
function filterCatalog(){
 const words=$('admin-filter').value.toLowerCase().trim().split(/\s+/);
 for(const card of $('admin-catalog').querySelectorAll('[data-open]')){
  card.hidden=document.querySelector('[data-panel="'+card.dataset.open+'"]').hidden||
    !words.every(word=>card.dataset.keywords.includes(word));
 }
 for(const group of document.querySelectorAll('#admin-groups > div,#admin-catalog > section')){
  group.hidden=!group.querySelector('button:not([hidden])');
 }
 $('admin-no-match').hidden=Boolean($('admin-catalog').querySelector('button:not([hidden])'));
}
buildCatalog();

const numberMode=$('numbering-mode');
for(const [value,label] of WorklogSections.numberingModes)numberMode.add(new Option(label,value));
function numberPreview(){
 const sample=$('number-example');sample.replaceChildren();
 for(const [path,title] of [[[1],'주간 회의 준비'],[[1,1],'자료 검토'],[[1,2],'일정 공유'],[[2],'보고서 작성']]){
  const line=document.createElement('div');
  line.style.paddingLeft=(path.length-1)*22+'px';
  const prefix=WorklogSections.itemNumber(path,numberMode.value);
  line.textContent=prefix?prefix+' '+title:title;
  sample.append(line);
 }
}
function lockNumbering(locked){
 for(const control of $('numbering-form').elements)control.disabled=locked;
}
numberMode.addEventListener('change',()=>{numberPreview();$('number-result').textContent='';});
$('number-clear').addEventListener('click',()=>{
 numberMode.value='none';numberMode.dispatchEvent(new Event('change',{bubbles:true}));
});
$('numbering-form').addEventListener('submit',event=>{
 event.preventDefault();
 if(numberMode.disabled||activePanel!=='numbering')return;
 const epoch=panelEpoch;
 lockNumbering(true);
 run(async()=>{
  try{
   const saved=await api('/api/admin/settings','PUT',{todoNumbering:numberMode.value});
   if(epoch!==panelEpoch)return;
   SiteSettings.apply(saved);refreshDirty.delete('numbering');
   $('number-result').textContent='저장했습니다. 일일리스트를 다시 열면 적용됩니다.';
  }finally{if(epoch===panelEpoch)lockNumbering(false);}
 });
});

function showPanel(key){
 $('admin-up').hidden=key==='home';
 document.querySelector('.admin-header').classList.toggle('compact-actions',!['notifications','files'].includes(key));
 if(key==='numbering'){lockNumbering(true);$('number-result').textContent='';}
 UIShell.dropdown.close();if(activePanel!==key){panelEpoch++;AppLoading.clear();AppLoading.run('불러오는 중입니다…',()=>new Promise(requestAnimationFrame));}adminScroll.capture();activePanel=key;const menu=UIConfig.menus.admin.find(menu=>menu.id===key);UIShell.title($('admin-title'),menu?.title||'관리 홈');UIShell.actions('admin',key,me?.permissions||{},[$('admin-create'),$('admin-search')]);document.querySelectorAll('.admin-panel').forEach(panel=>panel.hidden=panel.id!==(menu?.panel||'panel-home'));document.querySelectorAll('[data-panel]').forEach(button=>{if(button.dataset.panel===key)button.setAttribute('aria-current','page');else button.removeAttribute('aria-current');});adminScroll.activate(key);window.DataTools?.activate();}

function renderLicenseStatus(){
 const list=$('admin-users');if(!list)return;
 let note=$('license-status');
 if(!note){note=document.createElement('p');note.id='license-status';note.setAttribute('role','status');list.before(note);}
 note.replaceChildren(document.createTextNode(`무료 사용 ${licenseStatus.activeUserCount}/${licenseStatus.limit}명 · 관리자 포함. `));
 if(licenseStatus.atLimit)note.append(document.createTextNode(licenseStatus.overLimit?'한도 초과로 업무 기능이 차단되었습니다. 계정을 비활성화하여 6명 이하로 줄이세요. ':'7번째 사용자 등록·승인·재활성화에는 별도 라이선스가 필요합니다. '));
 const link=document.createElement('a');link.href='mailto:'+licenseStatus.contact;link.textContent='라이선스 문의 · '+licenseStatus.contact;note.append(link);
}
function setPermissionForm(){const u=users.find(u=>String(u.id)===$('permission-user').value);if(!u)return;$('permission-role').value=u.role;for(const key of permissionKeys){const box=$('permission-form').elements.namedItem(key);box.checked=u.permissions[key]===true;box.disabled=u.role==='admin';}}
function updatePermissionRole(){const admin=$('permission-role').value==='admin';for(const key of permissionKeys){const box=$('permission-form').elements.namedItem(key);box.disabled=admin;if(admin)box.checked=true;}}
function preview(){const form=$('appearance-form').elements;const values={...appearance,fontFamily:form.fontFamily.value,fontSize:Number(form.fontSize.value),spacing:form.spacing.value,theme:form.theme.value,background:form.background.value,loadingMotion:form.loadingMotion.value};window.SiteSettings.apply(values,{persist:false});const image=values.background==='custom'?(backgroundData||values.backgroundUrl):values.background==='autumn'?'images/login-autumn.webp':null;$('background-preview').style.backgroundImage=image?`url("${image}")`:'none';}
function setAppearance(values){appearance=values;for(const key of ['fontFamily','fontSize','spacing','theme','background','loadingMotion'])$('appearance-form').elements.namedItem(key).value=key==='loadingMotion'?LoadingMotion.normalize(values[key]):values[key];preview();}
async function refresh(reload=true){
 me=await api('/api/auth/me');if(me.mustChangePassword){location.replace('/change-password.html');return;}licenseStatus=await api('/api/license');
 if(licenseStatus.overLimit && !['users','permissions','storage'].includes(activePanel)) activePanel=me.permissions.users?'users':'permissions';
 window.AccountMenu.configure(me);
 const allowed=UIConfig.allowed('admin',me.permissions).map(menu=>menu.id);if(allowed.length)allowed.unshift('home');
 document.querySelectorAll('[data-panel]').forEach(b=>b.hidden=!allowed.includes(b.dataset.panel));
 filterCatalog();
 if(!allowed.length){$('admin-create').hidden=true;$('admin-search').hidden=true;$('admin-title').textContent='관리페이지';document.querySelectorAll('.admin-panel').forEach(p=>p.hidden=true);status('관리페이지에 접근할 권한이 없습니다.',true);return;}
 showPanel(allowed.includes(activePanel)?activePanel:allowed[0]);window.DataTools?.configure(me);if(['backups','logs'].includes(activePanel))await window.AdminOperations?.refresh(activePanel);
 if(activePanel==='boards'&&me.permissions.boards)await window.BoardAdmin?.load();
 if(['files','users','permissions'].includes(activePanel))directory=await api('/api/admin/directory');
 if((activePanel==='users'||activePanel==='permissions')&&(me.permissions.users||me.permissions.permissions)){users=await api('/api/admin/'+(me.permissions.users?'users':'permissions'));
 renderLicenseStatus();options($('permission-user'),users);setPermissionForm();}
 if(activePanel==='notifications'&&me.permissions.notifications){
  options($('notification-user'),[{id:'all',username:'전체 사용자 공통 공지'}]);
  options($('notice-recipient'),[{id:'',username:'전체 공지'}]);
  if(reload||!notices.length)await loadNotices(true);
  else if($('notice-load-more'))noticeObserver?.observe($('notice-load-more'));
 }
 if(activePanel==='files'&&me.permissions.files){const files=await api('/api/admin/files');backupFileRecords=files;window.DataTools?.setFiles(files);const list=$('admin-files');UIShell.dropdown.close();list.replaceChildren(...files.map(fileRow));empty(list);}
 if(activePanel==='users'&&me.permissions.users){const pendingUsers=users.filter(user=>user.approval==='pending');$('approval-count').textContent=pendingUsers.length;const requests=$('admin-approvals');requests.replaceChildren();pendingUsers.forEach(user=>{const r=row(user.username,'승인 대기 · '+(user.createdAt?new Date(user.createdAt).toLocaleDateString('ko-KR'):''));r.actions.append(button('승인',async()=>{await api('/api/admin/users/'+user.id+'/approve','POST',{});await refresh();status('가입신청을 승인했습니다. 이제 로그인할 수 있습니다.');}),button('반려',async()=>{if(!confirm('이 가입신청을 반려할까요?'))return;await api('/api/admin/users/'+user.id+'/reject','POST',{});await refresh();status('가입신청을 반려했습니다.');},true));requests.appendChild(r.div);});empty(requests);const list=$('admin-users');UIShell.dropdown.close();list.replaceChildren();users.forEach(user=>list.appendChild(userRow(user)));empty(list);}
 if(activePanel==='numbering'&&me.permissions.appearance){
  const values=await api('/api/admin/settings');
  numberMode.value=values.todoNumbering||'none';
  numberPreview();lockNumbering(false);
 }
 if(activePanel==='appearance'&&me.permissions.appearance){const values=await api('/api/admin/settings');backgroundData=null;$('background-file').value='';setAppearance(values);}
 refreshDirty.delete(activePanel);
}

function fileRow(file){
 const r=row(file.originalName,userName(file.userId)+' · '+Math.ceil(file.sizeBytes/1024)+'KB');
 r.div.classList.add('file-admin-row');r.actions.remove();
 const more=document.createElement('button');more.type='button';more.className='shell-icon file-admin-more';more.dataset.icon='more';more.setAttribute('aria-label',file.originalName+' 파일 메뉴');more.setAttribute('aria-haspopup','menu');more.setAttribute('aria-controls','file-admin-menu');more.setAttribute('aria-expanded','false');
 const form=document.createElement('form');form.className='file-admin-rename';form.hidden=true;
 const input=document.createElement('input');input.value=file.originalName;input.maxLength=200;input.required=true;input.setAttribute('aria-label','새 파일명');
 const actions=document.createElement('div');actions.className='admin-actions';
 const save=document.createElement('button');save.type='submit';save.className='secondary-btn';save.textContent='파일명 저장';save.dataset.icon='check';
 const cancel=document.createElement('button');cancel.type='button';cancel.className='secondary-btn';cancel.textContent='취소';
 const error=document.createElement('p');error.className='dialog-error';error.setAttribute('role','alert');
 actions.append(save,cancel);form.append(input,actions,error);
 function closeRename(){if(save.disabled)return;form.hidden=true;input.value=file.originalName;error.textContent='';more.focus();}
 cancel.addEventListener('click',closeRename);
 form.addEventListener('keydown',event=>{if(event.key==='Escape'){event.preventDefault();closeRename();}});
 form.addEventListener('submit',async event=>{
  event.preventDefault();if(save.disabled)return;const name=input.value.trim();if(!name){error.textContent='파일명을 입력하세요.';input.focus();return;}
  save.disabled=true;cancel.disabled=true;more.disabled=true;error.textContent='';
  try{await busy(()=>api('/api/admin/files/'+file.id,'PUT',{originalName:name}));file.originalName=name;r.div.querySelector('strong').textContent=name;more.setAttribute('aria-label',name+' 파일 메뉴');form.hidden=true;status('파일명을 변경했습니다.');more.focus();}
  catch(e){error.textContent=e.message;}
  finally{save.disabled=false;cancel.disabled=false;more.disabled=false;if(form.hidden)more.focus();}
 });
 more.addEventListener('click',()=>{
  const menu=$('file-admin-menu');menu.setAttribute('aria-label',file.originalName+' 파일 메뉴');
  const rename=document.createElement('button');rename.type='button';rename.textContent='파일명 변경';rename.dataset.icon='edit';rename.addEventListener('click',()=>{UIShell.dropdown.close();form.hidden=false;input.value=file.originalName;error.textContent='';input.focus();input.select();});
  const download=button('다운로드',async()=>{UIShell.dropdown.close();const data=await FileTransfer.download(file,suffix=>api('/api/admin/files/'+file.id+suffix,'GET',undefined,true));const url=URL.createObjectURL(data),a=document.createElement('a');a.href=url;a.download=file.originalName;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);});download.dataset.icon='download';
  const remove=button('삭제',async()=>{UIShell.dropdown.close();if(!confirm(file.originalName+' 파일을 삭제할까요?'))return;await api('/api/admin/files/'+file.id,'DELETE');await refresh();status('파일을 삭제했습니다.');},true);remove.dataset.icon='trash';remove.classList.add('menu-danger');
  menu.replaceChildren(rename,download,remove);UIShell.dropdown.open(menu,more);
 });
 const preview=document.createElement('button');preview.type='button';preview.className='file-preview-thumb';preview.textContent=FilePreview.typeOf(file)==='image'?'▧':'📄';preview.setAttribute('aria-label',file.originalName+' 미리보기');
 preview.style.cssText='width:48px;height:48px;border-radius:10px;border:1px solid #ddd;flex:none;cursor:pointer;overflow:hidden';
 const getBlob=()=>FileTransfer.download(file,suffix=>api('/api/admin/files/'+file.id+suffix,'GET',undefined,true));
 preview.addEventListener('click',()=>FilePreview.open(file,getBlob));
 r.div.prepend(preview);
 if(FilePreview.typeOf(file)==='image')FilePreview.thumbnail(file,getBlob,preview);
 r.div.querySelector('strong').style.cursor='pointer';r.div.querySelector('strong').addEventListener('click',()=>preview.click());
 r.div.append(more,form);return r.div;
}

function userRow(user){
 const r=row(user.username,(user.role==='admin'?'관리자':'일반 사용자')+' · '+(user.approval==='pending'?'승인 대기':user.approval==='rejected'?'반려':user.active?'활성':'비활성'));
 r.div.classList.add('user-admin-row');r.actions.remove();
 const more=document.createElement('button');more.type='button';more.className='shell-icon user-admin-more';more.dataset.icon='more';more.setAttribute('aria-label',user.username+' 사용자 메뉴');more.setAttribute('aria-haspopup','menu');more.setAttribute('aria-controls','user-admin-menu');more.setAttribute('aria-expanded','false');
 more.addEventListener('click',()=>{
  const menu=$('user-admin-menu');menu.setAttribute('aria-label',user.username+' 사용자 메뉴');
  const edit=button('수정',()=>{UIShell.dropdown.close();openUserDialog(user);});edit.dataset.icon='edit';
  menu.replaceChildren(edit);
  if(me.role==='admin'){
   const reset=button('비밀번호 초기화',()=>{UIShell.dropdown.close();const form=$('password-reset-form');form.reset();form.elements.id.value=user.id;$('password-reset-account').textContent='대상 사용자: '+user.username;$('password-reset-error').textContent='';$('password-dialog').showModal();});reset.dataset.icon='password';menu.appendChild(reset);
   if(user.active && user.approval==='approved'){
    const link=button('비밀번호 재설정 링크',()=>{UIShell.dropdown.close();openResetLinkDialog(user);});link.dataset.icon='password';menu.appendChild(link);
   }
  }
  UIShell.dropdown.open(menu,more);
 });
 r.div.appendChild(more);return r.div;
}

function noticeRow(note){
 const date=note.createdAt?new Date(note.createdAt).toLocaleDateString('ko-KR'):'';
 const r=row(note.title||note.message,(note.shared?'공통 공지':'이전 개별 공지')+' · '+date+' · 열람 '+note.readCount+'/'+note.audienceCount+'명'+(note.updatedAt?' · 수정됨':''));
 if(note.title){const preview=document.createElement('p');preview.className='notice-preview';preview.textContent=note.message;r.div.insertBefore(preview,r.actions);}
 r.div.classList.add('notice-admin-row');r.actions.remove();
 const more=document.createElement('button');more.type='button';more.className='shell-icon notice-admin-more';more.dataset.icon='more';more.setAttribute('aria-label',(note.title||'공지')+' 메뉴');more.setAttribute('aria-haspopup','menu');more.setAttribute('aria-controls','notice-admin-menu');more.setAttribute('aria-expanded','false');
 more.addEventListener('click',()=>{
  const menu=$('notice-admin-menu');
  const edit=button('수정',()=>{UIShell.dropdown.close();openNotificationDialog(note);});edit.dataset.icon='edit';
  const remove=button('삭제',async()=>{UIShell.dropdown.close();if(!confirm('이 공지 게시글을 삭제할까요?'))return;await api('/api/admin/notifications/'+note.id,'DELETE');await loadNotices(true);status('공지를 삭제했습니다.');},true);remove.dataset.icon='trash';remove.classList.add('menu-danger');
  menu.replaceChildren(edit,remove);UIShell.dropdown.open(menu,more);
 });
 r.div.appendChild(more);
 return r.div;
}
async function loadNotices(reset=false){
 if(!reset&&(noticeLoading||noticeNext===null||activePanel!=='notifications'))return;
 if(reset){UIShell.dropdown.close();noticeVersion++;noticeNext=0;noticeObserver?.disconnect();}
 const version=noticeVersion,offset=noticeNext;noticeLoading=true;
 const more=$('notice-load-more');if(more){more.disabled=true;more.textContent='불러오는 중…';}
 try{
  const params=new URLSearchParams({limit:'30',offset:String(offset),...noticeFilters});
  const data=await api('/api/admin/notifications?'+params);
  if(version!==noticeVersion||activePanel!=='notifications')return;
  const items=Array.isArray(data)?data:data.items;
  const list=$('admin-notifications');noticeObserver?.disconnect();$('notice-load-more')?.remove();
  if(reset){notices=[];list.replaceChildren();}
  const ids=new Set(notices.map(n=>n.id)),fragment=document.createDocumentFragment();
  for(const note of items){if(ids.has(note.id))continue;notices.push(note);fragment.appendChild(noticeRow(note));}
  list.appendChild(fragment);noticeNext=Array.isArray(data)?null:data.nextOffset;
  $('notice-summary').textContent=Array.isArray(data)?`${data.length}건`:`${data.filteredTotal} / ${data.total}개 게시글 · 현재 ${notices.length}건 표시`;
  empty(list);
  if(noticeNext!==null){
   const trigger=button('더 불러오기',()=>loadNotices());trigger.id='notice-load-more';list.appendChild(trigger);
   if('IntersectionObserver' in window){noticeObserver=new IntersectionObserver(entries=>{if(entries.some(entry=>entry.isIntersecting)&&!noticeLoading&&!window.PullRefresh?.refreshing)run(()=>loadNotices());},{root:document.querySelector('.admin-shell'),rootMargin:'0px 0px 160px 0px'});noticeObserver.observe(trigger);}
  }
 }catch(error){if(version===noticeVersion){const trigger=$('notice-load-more');if(trigger){trigger.disabled=false;trigger.textContent='다시 불러오기';}}throw error;}
 finally{if(version===noticeVersion)noticeLoading=false;}
}
$('admin-search').addEventListener('click',()=>{if(activePanel!=='notifications'||!me?.permissions.notifications)return;$('notice-search').value=noticeFilters.query;$('notice-recipient').value=noticeFilters.recipient;$('notice-read').value=noticeFilters.read;$('notice-search-dialog').showModal();$('notice-search').focus();});
$('notice-search-form').addEventListener('submit',event=>{event.preventDefault();noticeFilters={query:$('notice-search').value.trim(),recipient:$('notice-recipient').value,read:$('notice-read').value};$('notice-search-dialog').close();adminScroll.activate('notifications',0);run(()=>loadNotices(true));});
$('notice-search-all').addEventListener('click',()=>{noticeFilters={query:'',recipient:'',read:''};$('notice-search-form').reset();$('notice-search-dialog').close();adminScroll.activate('notifications',0);run(()=>loadNotices(true));});

function fileData(file){return new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result);reader.onerror=()=>reject(new Error('파일을 읽지 못했습니다.'));reader.readAsDataURL(file);});}
for(const b of document.querySelectorAll('[data-panel]'))b.addEventListener('click',()=>{if(b.hidden)return;noticeVersion++;noticeLoading=false;noticeObserver?.disconnect();showPanel(b.dataset.panel);run(()=>refresh(false));});
$('notification-reset').addEventListener('click',()=>{$('notification-dialog').close();});
function openNotificationDialog(note){const form=$('notification-form');form.reset();const f=form.elements;f.id.value=note?.id||'';f.userId.value='all';f.title.value=note?.title||'';f.message.value=note?.message||'';$('notice-target-hint').textContent=note&&!note.shared?'기존 개별 공지는 원래 게시 대상에게 수정 내용이 적용됩니다.':'모든 사용자가 함께 보는 공지입니다. 수정하면 사용자별 읽음 상태가 초기화됩니다.';$('notification-dialog-title').textContent=note?'공지 수정':'공지 등록';$('notification-form-error').textContent='';$('notification-dialog').showModal();$('notification-message').focus();}
$('admin-create').addEventListener('click',()=>{if(!me?.permissions[activePanel])return;if(activePanel==='notifications')openNotificationDialog();else if(activePanel==='files'){$('admin-upload-form').reset();$('admin-upload-error').textContent='';$('admin-upload-dialog').showModal();}else if(activePanel==='users')openUserDialog();});
function openUserDialog(user){const form=$('user-form');form.reset();const f=form.elements;f.id.value=user?.id||'';f.username.value=user?.username||'';f.active.value=String(user?.active!==false);f.password.required=!user;$('user-dialog-title').textContent=user?'사용자 수정':'사용자 등록';$('user-form-error').textContent=licenseStatus?.atLimit?'무료 사용 한도에 도달했습니다. 신규 활성 등록·승인은 제한됩니다. 이노마인드랩스: sumia1469@gmail.com':'';$('user-dialog').showModal();}
$('user-create').addEventListener('click',()=>openUserDialog());
for(const b of document.querySelectorAll('[data-close-dialog]'))b.addEventListener('click',()=>$(b.dataset.closeDialog).close());
async function submitDialog(form,dialog,errorId,action){
 const submit=form.querySelector('[type=submit]');if(submit.disabled)return;
 const closers=[...dialog.querySelectorAll('[data-close-dialog],#notification-reset')],states=closers.map(b=>b.disabled);
 const preventCancel=e=>e.preventDefault();dialog.addEventListener('cancel',preventCancel);
 submit.disabled=true;closers.forEach(b=>b.disabled=true);form.querySelector('.dialog-progress').hidden=false;$(errorId).textContent='';
 try{await busy(action);dialog.close();}catch(error){$(errorId).textContent=error.message;}
 finally{submit.disabled=false;closers.forEach((b,i)=>b.disabled=states[i]);dialog.removeEventListener('cancel',preventCancel);form.querySelector('.dialog-progress').hidden=true;}
}
const resetLinkDialog=$('reset-link-dialog'),resetLinkForm=$('reset-link-form'),resetLinkResult=$('reset-link-result');
const resetLinkURL=$('reset-link-url'),resetLinkStatus=$('reset-link-status'),resetLinkSubmit=resetLinkForm.querySelector('[type=submit]');
let resetLinkUserId=null;
function openResetLinkDialog(user){
 resetLinkUserId=user.id;
 $('reset-link-account').textContent='대상 사용자: '+user.username;
 resetLinkDialog.showModal();
}
resetLinkDialog.addEventListener('close',()=>{
 resetLinkUserId=null;resetLinkURL.value='';resetLinkStatus.textContent='';resetLinkResult.hidden=true;resetLinkSubmit.hidden=false;
});
resetLinkForm.addEventListener('submit',async e=>{
 e.preventDefault();
 if(resetLinkSubmit.disabled||resetLinkSubmit.hidden||!resetLinkUserId)return;
 const closers=[...resetLinkDialog.querySelectorAll('[data-close-dialog]')];
 const preventCancel=e=>e.preventDefault();
 resetLinkDialog.addEventListener('cancel',preventCancel);
 resetLinkSubmit.disabled=true;closers.forEach(b=>b.disabled=true);resetLinkStatus.textContent='발급 중…';
 try {
  const {token}=await api('/api/admin/users/'+resetLinkUserId+'/password-reset-link','POST',{});
  const link=new URL('/reset-password.html',location.origin);
  link.hash=new URLSearchParams({token}).toString();
  resetLinkURL.value=link.href;resetLinkResult.hidden=false;resetLinkSubmit.hidden=true;resetLinkStatus.textContent='';
  $('reset-link-copy').focus();
 } catch(error){resetLinkStatus.textContent=error.message;}
 finally {resetLinkSubmit.disabled=false;closers.forEach(b=>b.disabled=false);resetLinkDialog.removeEventListener('cancel',preventCancel);}
});
$('reset-link-copy').addEventListener('click',async()=>{
 try {await navigator.clipboard.writeText(resetLinkURL.value);if(resetLinkDialog.open)resetLinkStatus.textContent='링크를 복사했습니다.';}
 catch {if(resetLinkDialog.open){resetLinkURL.select();resetLinkStatus.textContent='선택한 링크를 직접 복사해 주세요.';}}
});
$('password-reset-form').addEventListener('submit',e=>{e.preventDefault();const form=e.target,f=form.elements;submitDialog(form,$('password-dialog'),'password-reset-error',async()=>{if(f.password.value!==f.passwordConfirmation.value)throw new Error('비밀번호 확인이 일치하지 않습니다.');await api('/api/admin/users/'+f.id.value+'/reset-password','POST',{password:f.password.value,passwordConfirmation:f.passwordConfirmation.value});form.reset();status('임시 비밀번호를 설정했습니다. 사용자에게 전달해 주세요. 로그인 후 본인 비밀번호로 변경해야 합니다.');});});
$('notification-form').addEventListener('submit',e=>{e.preventDefault();submitDialog(e.target,$('notification-dialog'),'notification-form-error',async()=>{const f=e.target.elements;await api('/api/admin/notifications'+(f.id.value?'/'+f.id.value:''),f.id.value?'PUT':'POST',{userId:f.userId.value==='all'?'all':Number(f.userId.value),title:f.title.value,message:f.message.value});e.target.reset();f.id.value='';await refresh();status('공지를 저장했습니다.');});});
$('user-form').addEventListener('submit',e=>{e.preventDefault();const form=e.target,f=form.elements;submitDialog(form,$('user-dialog'),'user-form-error',async()=>{if(!f.id.value&&!f.password.value)throw new Error('새 사용자 비밀번호를 입력하세요.');await api('/api/admin/users'+(f.id.value?'/'+f.id.value:''),f.id.value?'PUT':'POST',{username:f.username.value,password:f.password.value,active:f.active.value==='true'});form.reset();f.id.value='';await refresh();status('사용자를 저장했습니다.');});});
$('permission-user').addEventListener('change',setPermissionForm);$('permission-role').addEventListener('change',updatePermissionRole);
$('permission-form').addEventListener('submit',e=>{e.preventDefault();run(async()=>{const f=e.target.elements;const permissions=Object.fromEntries(permissionKeys.map(key=>[key,f.namedItem(key).checked]));await api('/api/admin/permissions/'+f.userId.value,'PUT',{role:f.role.value,permissions});await refresh();if(rights.some(key=>me.permissions[key]))status('권한을 저장했습니다.');});});
{
 const form=$('admin-upload-form'),input=$('admin-file'),zone=$('admin-file-dropzone'),hint=$('admin-file-help');
 let droppedFiles=null;
 const selected=()=>droppedFiles||Array.from(input.files||[]);
 const show=()=>{const files=selected();hint.textContent=files.length?files.length+'개 파일 선택: '+files.map(file=>file.name).join(', '):'여러 파일을 선택하거나 끌어다 놓으세요.';};
 input.addEventListener('change',()=>{droppedFiles=null;input.required=true;show();});
 ['dragenter','dragover'].forEach(type=>zone.addEventListener(type,event=>{
  if(!event.dataTransfer?.types?.includes('Files'))return;
  event.preventDefault();zone.classList.add('is-drag-over');event.dataTransfer.dropEffect='copy';
 }));
 ['dragleave','drop'].forEach(type=>zone.addEventListener(type,event=>{
  event.preventDefault();zone.classList.remove('is-drag-over');
  if(type==='drop'&&!form.querySelector('[type=submit]').disabled){
   droppedFiles=Array.from(event.dataTransfer?.files||[]);input.required=!droppedFiles.length;show();
  }
 }));
 form.addEventListener('submit',event=>{
  event.preventDefault();
  const files=selected();
  if(!files.length){$('admin-upload-error').textContent='등록할 파일을 선택하세요.';return;}
  submitDialog(form,$('admin-upload-dialog'),'admin-upload-error',async()=>{
   try{
    await FileTransfer.uploadMany(files,payload=>api('/api/upload','POST',payload),({index,total,file,percent})=>{
     $('admin-upload-error').textContent=file.name+' 업로드 '+(index+1)+'/'+total+' · '+percent+'%';
    });
   }catch(error){
    if(error.completed?.length)await refresh();
    throw Error(error.message+(error.completed?.length?' · 앞의 '+error.completed.length+'개 파일은 등록되었습니다.':''));
   }
   droppedFiles=null;form.reset();input.required=true;show();await refresh();
   status(files.length+'개 파일을 업로드했습니다.');
  });
 });
}
$('appearance-form').addEventListener('change',e=>{if(e.target.id!=='background-file')preview();});
$('background-file').addEventListener('change',()=>run(async()=>{const file=$('background-file').files[0];if(!file)return;if(file.size>1024*1024)throw new Error('배경 이미지는 최대 1MB입니다.');if(!['image/png','image/jpeg','image/webp'].includes(file.type))throw new Error('PNG·JPG·WebP 이미지를 선택하세요.');backgroundData=await fileData(file);$('screen-background').value='custom';preview();}));
$('appearance-default').addEventListener('click',()=>{refreshDirty.add('appearance');backgroundData=null;$('background-file').value='';setAppearance({fontFamily:'system',fontSize:16,spacing:'normal',theme:'light',background:'autumn',loadingMotion:'petal',backgroundUrl:appearance.backgroundUrl});status('기본값을 미리 보고 있습니다. 적용하려면 설정 저장을 누르세요.');});
$('appearance-form').addEventListener('submit',e=>{e.preventDefault();run(async()=>{const f=e.target.elements;const saved=await api('/api/admin/settings','PUT',{fontFamily:f.fontFamily.value,fontSize:Number(f.fontSize.value),spacing:f.spacing.value,theme:f.theme.value,background:f.background.value,loadingMotion:f.loadingMotion.value,...(backgroundData?{imageData:backgroundData.split(',')[1]}:{})});backgroundData=null;$('background-file').value='';window.SiteSettings.apply(saved);setAppearance(saved);refreshDirty.delete('appearance');status('화면·배경 설정을 저장했습니다.');});});
if(!adminToken)location.replace('/');else run(refresh);


window.AdminBoardContext={get user(){return me;},get activePanel(){return activePanel;},api,refresh};



window.BackupRefresh=refresh;window.BackupGetUser=()=>me;window.BackupGetFiles=()=>backupFileRecords;window.BackupActivePanel=()=>activePanel;
