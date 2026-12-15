(function(){
'use strict';
const C=CalendarCore,H=CalendarHolidays,$=id=>document.getElementById(id),panel=$('view-calendar');
let user=null,active=false,view='month',selected=C.dateKey(),data={events:[],worklogs:[],memos:[],files:[]},editId=null,busy=false,loadNumber=0,controller=null,generation=0,alarmTimer=null,alarmBusy=false;
let query='',listDirty=false;
function refreshList(){
 if(listDirty&&location.hash==='#worklogs'&&!document.querySelector('[data-todo-editing]')){
  listDirty=false;
  loadList(currentFilterDate);
 }
}
function changedEvent(){
 listDirty=true;
 refreshList();
}
function openFromList(event,addTodo){
 if(!user||!can('calendarRead')||busy||document.querySelector('[data-todo-editing]'))return;
 open(event);
 if(!addTodo)return;
 let added=false;
 const add=button('TODO에 추가',async()=>{
  if(busy||added)return;
  const epoch=generation;
  setBusy(true);
  try{
   await addTodo();
   if(epoch===generation){added=true;add.disabled=true;add.textContent='추가 완료';}
  }catch(error){
   if(epoch===generation)$('calendar-event-error').textContent=error.message;
  }finally{setBusy(false);}
 },'secondary-btn');
 add.id='calendar-to-todo';
 $('calendar-event-error').before(add);
 dialog.addEventListener('close',()=>add.remove(),{once:true});
}
const filters={events:true,worklogs:true,memos:true,files:true},form=$('calendar-event-form'),dialog=$('calendar-event-dialog');
function node(tag,text,cls){const el=document.createElement(tag);if(text!==undefined)el.textContent=text;if(cls)el.className=cls;return el;}
function button(text,fn,cls){const b=node('button',text,cls);b.type='button';b.addEventListener('click',fn);return b;}
function can(key){return user?.permissions?.[key]!==false;}
async function api(path,method='GET',value,signal){const response=await fetch('/api/calendar'+path,{method,signal,headers:{Authorization:'Bearer '+localStorage.getItem('token'),...(value?{'Content-Type':'application/json'}:{})},...(value?{body:JSON.stringify(value)}:{})});const result=await response.json();if(response.status===401){showLoginScreen();throw Error('다시 로그인해 주세요.');}if(!response.ok)throw Error(result.message||'일정을 처리하지 못했습니다.');return result;}
function matches(text){return !query||String(text||'').toLocaleLowerCase().includes(query.toLocaleLowerCase());}
function events(){return filters.events?data.events.filter(e=>matches(e.title+' '+e.description)):[];}
function records(date){return {worklogs:filters.worklogs?data.worklogs.filter(x=>x.workDate===date&&matches(JSON.stringify([x.todo,x.nextDayPlan,x.remarks,x.memo]))):[],memos:filters.memos?data.memos.filter(x=>x.date===date&&matches(x.title+' '+(x.text||''))):[],files:filters.files?data.files.filter(x=>x.date===date&&matches(x.title+' '+(x.text||''))):[]};}
function holiday(date){return H.name(date)||data.events.filter(e=>e.kind==='dayoff'&&C.occurs(e,date)).map(e=>e.title).join(' · ');}
function dateClass(date){return ['cal-cell',date.slice(0,7)!==selected.slice(0,7)?'cal-outside':'',date===selected?'cal-selected':'',date===C.dateKey()?'cal-today':'',holiday(date)?'cal-holiday':'',C.weekday(date)===0?'cal-sunday':C.weekday(date)===6?'cal-saturday':''].join(' ');}
function dateButton(date,label){const b=button(label||String(Number(date.slice(8))),()=>choose(date),'cal-date');b.dataset.date=date;b.setAttribute('aria-label',date+(holiday(date)?' '+holiday(date):''));if(date===C.dateKey())b.setAttribute('aria-current','date');return b;}
function eventButton(e,cls=''){const b=button((e.kind==='dayoff'?'휴무 · ':'')+e.title,()=>open(e),'cal-event cal-'+e.color+(e.kind==='dayoff'?' cal-dayoff':'')+' '+cls);b.dataset.eventId=e.id;b.title=e.title+' · '+eventTime(e);return b;}
function eventTime(e){return e.allDay?e.start+(e.end!==e.start?' ~ '+e.end:'')+' · 종일':C.localTime(e.start).replace('T',' ')+' ~ '+C.localTime(e.end).replace('T',' ');}
function addRecordChips(container,date){const r=records(date),names={worklogs:'투두',memos:'메모',files:'파일'},strip=node('div',undefined,'cal-records');
 const total=Object.values(r).reduce((sum,items)=>sum+items.length,0);
 if(matchMedia('(max-width:600px)').matches&&total){const chip=button('• '+total,()=>choose(date),'cal-record');chip.setAttribute('aria-label',date+' '+Object.keys(r).filter(key=>r[key].length).map(key=>names[key]+' '+r[key].length).join(', '));chip.title=chip.getAttribute('aria-label');strip.append(chip);}
 else for(const key of Object.keys(r))if(r[key].length){const chip=button(String(r[key].length),()=>choose(date),'cal-record cal-record-'+key);chip.title=names[key]+' '+r[key].length;chip.setAttribute('aria-label',date+' '+names[key]+' '+r[key].length);chip.dataset.icon=key==='worklogs'?'check':key==='memos'?'edit':'files';strip.append(chip);}container.append(strip);}

function choose(date){if(!C.validDate(date)||date<'1900-01-01'||date>'2100-12-31')return;const old=C.range(selected,view);selected=date;const next=C.range(selected,view);if(old.start!==next.start||old.end!==next.end)load();else render();}
function render(){
 const range=C.range(selected,view);panel.dataset.mode=view;$('calendar-period').textContent=view==='month'?selected.slice(0,4)+'년 '+Number(selected.slice(5,7))+'월':view==='day'?selected:range.start+' ~ '+C.addDays(range.end,-1);document.querySelectorAll('[data-calendar-view]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.calendarView===view)));
 const grid=$('calendar-grid');grid.replaceChildren();if(!can('calendarRead'))grid.append(node('p','캘린더 조회 권한이 없습니다.'));else if(view==='month')month(grid,range);else timeline(grid,range);agenda();AppIcons.render(panel);
}
function month(grid,range){
 const names=node('div',undefined,'calendar-weekdays');['일','월','화','수','목','금','토'].forEach(t=>names.append(node('span',t)));grid.append(names);
 for(let start=range.start;start<range.end;start=C.addDays(start,7)){
  const end=C.addDays(start,7),week=node('div',undefined,'cal-week'),days=Array.from({length:7},(_,i)=>C.addDays(start,i));
  for(const date of days){const cell=node('div',undefined,dateClass(date));cell.append(dateButton(date));cell.append(node('span',holiday(date),'cal-holiday-name'));addRecordChips(cell,date);week.append(cell);}
  const bars=node('div',undefined,'cal-bars'),lanes=[];const list=events().filter(e=>{const s=C.span(e);return s.start<end&&s.end>start;}).sort((a,b)=>Number(b.allDay)-Number(a.allDay)||a.start.localeCompare(b.start)||a.id-b.id);
  const hidden=Array(7).fill(0),limit=matchMedia('(max-width:600px)').matches?1:2;
  for(const e of list){const s=C.span(e),from=Math.max(0,Math.round((Date.parse(s.start)-Date.parse(start))/C.DAY)),to=Math.min(7,Math.round((Date.parse(s.end)-Date.parse(start))/C.DAY));let lane=lanes.findIndex(occupied=>occupied<=from);if(lane<0)lane=lanes.length;lanes[lane]=to;if(lane>=limit){for(let d=from;d<to;d++)hidden[d]++;continue;}
   const b=eventButton(e);b.style.gridColumn=(from+1)+' / '+(to+1);b.style.gridRow=lane+1;if(!e.allDay)b.textContent=C.localTime(e.start).slice(11)+' '+e.title;bars.append(b);
  }
  week.append(bars);days.forEach((date,i)=>{if(hidden[i])week.children[i].querySelector('.cal-records').prepend(button('+'+hidden[i],()=>choose(date),'cal-record'));});grid.append(week);
 }
}
function timeline(grid,range){
 const days=[];for(let day=range.start;day<range.end;day=C.addDays(day,1))days.push(day);
 const scroll=node('div',undefined,'cal-time-scroll'),board=node('div',undefined,'cal-time-board'+(days.length===1?' cal-single-day':''));board.style.setProperty('--cal-days',days.length);
 const head=node('div',undefined,'cal-time-head');head.append(node('div'));for(const date of days){const cell=node('div',undefined,dateClass(date));cell.append(dateButton(date,Number(date.slice(5,7))+'/'+Number(date.slice(8))+' '+['일','월','화','수','목','금','토'][C.weekday(date)]));cell.append(node('small',holiday(date)));head.append(cell);}board.append(head);
 const all=node('div',undefined,'cal-allday-row');all.append(node('div','종일','cal-allday-label'));for(const date of days){const cell=node('div');for(const e of events().filter(e=>e.allDay&&C.occurs(e,date)))cell.append(eventButton(e));addRecordChips(cell,date);all.append(cell);}board.append(all);
 const body=node('div',undefined,'cal-time-body'),ruler=node('div',undefined,'cal-time-ruler');for(let h=0;h<24;h++){const t=node('span',String(h).padStart(2,'0')+':00');t.style.top=h*60+'px';ruler.append(t);}body.append(ruler);
 for(const date of days){const column=node('div',undefined,'cal-time-column');column.dataset.date=date;for(let h=0;h<24;h++){const b=node('div',undefined,'cal-time-slot');b.setAttribute('aria-hidden','true');column.append(b);}
  for(const item of C.layout(events(),date)){const b=eventButton(item.event,'cal-time-event');b.textContent=C.localTime(item.event.start).slice(11)+' '+item.event.title;b.style.top=item.top+'px';b.style.height=Math.max(18,item.minutes)+'px';b.style.left=(item.lane*100/item.columns)+'%';b.style.width='calc('+100/item.columns+'% - 3px)';column.append(b);}
  if(date===C.dateKey()){const minutes=Number(C.localTime(new Date().toISOString()).slice(11,13))*60+Number(C.localTime(new Date().toISOString()).slice(14,16)),line=node('div',undefined,'cal-now-line');line.style.top=minutes+'px';column.append(line);}body.append(column);
 }
 board.append(body);scroll.append(board);grid.append(scroll);board.style.setProperty('--cal-head-height',head.getBoundingClientRect().height+'px');scroll.scrollTop=480;
}
function agenda(){
 const a=$('calendar-agenda');a.replaceChildren();a.append(node('h3',selected+' '+['일','월','화','수','목','금','토'][C.weekday(selected)]));if(holiday(selected))a.append(node('p',holiday(selected)));

 if(!can('calendarRead'))return;
 const es=events().filter(e=>C.occurs(e,selected)).sort((a,b)=>Number(b.allDay)-Number(a.allDay)||a.start.localeCompare(b.start));a.append(node('h4','스케줄 '+es.length));const list=node('ul');for(const e of es){const li=node('li');li.append(eventButton(e,'cal-agenda-event'));const time=node('small',eventTime(e));time.title=eventTime(e);li.append(time);list.append(li);}a.append(list);if(!es.length)a.append(node('p','등록된 일정이 없습니다.'));
 const r=records(selected);for(const key of ['worklogs','memos','files']){if(!filters[key]||!r[key].length)continue;a.append(node('h4',({worklogs:'일일 투두',memos:'메모',files:'파일'})[key]+' '+r[key].length));const ul=node('ul');for(const item of r[key]){const li=node('li'),link=node('a',key==='worklogs'?'업무일지 · '+item.workDate:item.title);link.className='cal-agenda-link';link.title=link.textContent;link.href='#'+key+'/'+item.id;link.addEventListener('click',event=>{event.preventDefault();window.AppShell.openReference(link.hash);});li.append(link);if(key==='files')li.append(node('small',Math.ceil((item.sizeBytes||0)/1024)+' KB'));ul.append(li);}a.append(ul);if(!r[key].length)a.append(node('p','등록된 내용이 없습니다.'));}
}
async function load(strict=false){if(!active||!user)return;controller?.abort();controller=new AbortController();const request=++loadNumber,epoch=generation;const range=C.range(selected,view);$('calendar-status').textContent='일정을 불러오는 중입니다…';$('calendar-grid').classList.add('cal-loading');try{const result=can('calendarRead')?await api('?start='+range.start+'&end='+range.end,'GET',null,controller.signal):{events:[],worklogs:[],memos:[],files:[]};if(request!==loadNumber||epoch!==generation||!active)return;data=Object.fromEntries(['events','worklogs','memos','files'].map(key=>[key,Array.isArray(result[key])?result[key]:[]]));render();$('calendar-status').textContent=H.supported(Number(selected.slice(0,4)))?'':selected.slice(0,4)+'년 공휴일 자료가 없습니다. 주말과 직접 등록한 휴무만 표시합니다.';}catch(error){if(request===loadNumber&&epoch===generation&&active&&error.name!=='AbortError'){data={events:[],worklogs:[],memos:[],files:[]};render();$('calendar-status').replaceChildren(node('span','일정을 불러오지 못했습니다. '),button('다시 불러오기',load));if(strict===true)throw error;}}finally{if(request===loadNumber)$('calendar-grid').classList.remove('cal-loading');}}
function toggleAllDay(){const all=$('calendar-allday').checked;for(const id of ['calendar-start','calendar-end']){const field=$(id),value=field.value;field.type=all?'date':'datetime-local';field.value=all?value.slice(0,10):(value.includes('T')?value:value+'T09:00');field.min=all?'1900-01-01':'1900-01-01T00:00';field.max=all?'2100-12-31':'2100-12-31T23:59';}$('calendar-date-help').textContent=all?'종료일을 포함합니다. 종일 알림은 시작일 오전 9시를 기준으로 합니다.':'한국 시간 기준으로 등록됩니다.';}
function open(e=null,date=selected,hour=9){if(busy||!user||(!e&&!can('calendarCreate')))return;editId=e?.id||null;form.reset();$('calendar-event-error').textContent='';$('calendar-event-heading').textContent=e?(can('calendarEdit')?'일정 수정':'일정 상세'):'일정 추가';$('calendar-kind').value=e?.kind||'schedule';$('calendar-color').value=e?.color||'blue';$('calendar-title').value=e?.title||'';$('calendar-description').value=e?.description||'';$('calendar-reminder').value=e?.reminderMinutes??'';$('calendar-allday').checked=e?.allDay||false;
 for(const id of ['calendar-start','calendar-end'])$(id).type='datetime-local';$('calendar-start').value=e?(e.allDay?e.start+'T09:00':C.localTime(e.start)):date+'T'+String(hour).padStart(2,'0')+':00';$('calendar-end').value=e?(e.allDay?e.end+'T09:00':C.localTime(e.end)):(hour===23?C.addDays(date,1)+'T00:00':date+'T'+String(hour+1).padStart(2,'0')+':00');toggleAllDay();
 const readOnly=Boolean(e&&!can('calendarEdit'));Array.from(form.elements).forEach(field=>{if(!field.id.startsWith('calendar-event-'))field.disabled=readOnly;});$('calendar-event-save').hidden=readOnly;$('calendar-event-delete').hidden=!e||!can('calendarDelete');$('calendar-event-delete').textContent='삭제';dialog.showModal();$('calendar-title').focus();}
function close(){if(!busy){dialog.close();$('calendar-event-delete').textContent='삭제';}}
function setBusy(value){busy=value;$('calendar-event-save').disabled=value;$('calendar-event-delete').disabled=value;$('calendar-event-close').disabled=value;$('calendar-event-cancel').disabled=value;}
form.addEventListener('submit',async event=>{event.preventDefault();if(busy)return;const epoch=generation;const all=$('calendar-allday').checked,value={title:$('calendar-title').value,description:$('calendar-description').value,allDay:all,kind:$('calendar-kind').value,color:$('calendar-color').value,start:$('calendar-start').value+(all?'':':00+09:00'),end:$('calendar-end').value+(all?'':':00+09:00'),reminderMinutes:$('calendar-reminder').value===''?null:Number($('calendar-reminder').value)};setBusy(true);$('calendar-event-error').textContent='';try{const result=await api(editId?'/'+editId:'',editId?'PUT':'POST',value);if(epoch!==generation)return;dialog.close();selected=C.span(result).start;changedEvent();await load();checkReminders();}catch(error){if(epoch===generation)$('calendar-event-error').textContent=error.message;}finally{setBusy(false);}});
$('calendar-event-delete').addEventListener('click',async()=>{if(busy||!editId)return;if($('calendar-event-delete').textContent!=='삭제 확인'){$('calendar-event-delete').textContent='삭제 확인';$('calendar-event-error').textContent='이 일정을 삭제하려면 삭제 확인을 한 번 더 눌러 주세요.';return;}const epoch=generation;setBusy(true);try{await api('/'+editId,'DELETE');if(epoch!==generation)return;dialog.close();changedEvent();await load();}catch(error){if(epoch===generation)$('calendar-event-error').textContent=error.message;}finally{setBusy(false);}});
$('calendar-event-close').addEventListener('click',close);$('calendar-event-cancel').addEventListener('click',close);dialog.addEventListener('cancel',e=>{if(busy)e.preventDefault();});dialog.addEventListener('close',()=>{$('calendar-event-delete').textContent='삭제';});
$('calendar-allday').addEventListener('change',toggleAllDay);$('calendar-kind').addEventListener('change',()=>{if($('calendar-kind').value==='dayoff'){$('calendar-allday').checked=true;$('calendar-color').value='red';toggleAllDay();}});
$('open-calendar-btn').addEventListener('click',()=>open());$('calendar-today').addEventListener('click',()=>{selected=C.dateKey();load();});for(const [id,n] of [['calendar-prev',-1],['calendar-next',1]])$(id).addEventListener('click',()=>choose(view==='month'?C.monthMove(selected,n):C.addDays(selected,n*(view==='week'?7:1))));document.querySelectorAll('[data-calendar-view]').forEach(b=>b.addEventListener('click',()=>{view=b.dataset.calendarView;load();}));document.querySelectorAll('[data-calendar-filter]').forEach(input=>input.addEventListener('change',()=>{filters[input.dataset.calendarFilter]=input.checked;render();}));
const more=$('calendar-more-dialog'),moreButton=$('open-calendar-more-btn');
function closeMore(restore=false){if(more.open)more.close();if(restore)moreButton.focus();}
moreButton.addEventListener('click',()=>UIShell.dropdown.open(more,moreButton));
more.addEventListener('close',()=>{if(!more.open)moreButton.setAttribute('aria-expanded','false');});
$('calendar-refresh').addEventListener('click',()=>{closeMore();load();});
UIShell.searchDialog({dialog:$('calendar-search-dialog'),opener:$('open-calendar-search-btn'),closer:$('calendar-search-close'),form:$('calendar-search-form'),resetter:$('calendar-search-reset'),defaults:{query:''},write:value=>{$('calendar-jump').value=selected;$('calendar-query').value=query;},read:()=>({date:$('calendar-jump').value,query:$('calendar-query').value.trim()}),onApply:value=>{query=value.query;selected=value.date||selected;load();}});
let resizeFrame;window.addEventListener('resize',()=>{cancelAnimationFrame(resizeFrame);resizeFrame=requestAnimationFrame(()=>{closeMore();if(active)render();});});
const sentMemory=new Set();
function showReminder(e){const wrap=node('div',undefined,'cal-reminder-card');wrap.append(button('일정 알림 · '+e.title+' · '+eventTime(e),()=>{location.hash='calendar';selected=C.span(e).start;load();open(e);wrap.remove();}),button('×',()=>wrap.remove()));wrap.lastChild.setAttribute('aria-label','일정 알림 닫기');$('calendar-reminders').append(wrap);if($('calendar-reminders').children.length>5)$('calendar-reminders').firstChild.remove();try{if(window.Notification&&Notification.permission==='granted'){const n=new Notification(e.title,{body:eventTime(e),tag:'dailynote-calendar-'+e.id});n.onclick=()=>{window.focus();location.hash='calendar';selected=C.span(e).start;load();open(e);n.close();};}}catch{/* Unsupported mobile platforms still receive the in-app reminder. */}}
async function checkReminders(){if(!user||!can('calendarRead')||alarmBusy)return;alarmBusy=true;const epoch=generation,uid=user.userId;try{const today=C.dateKey(),result=await api('?start='+C.addDays(today,-1)+'&end='+C.addDays(today,3)+'&reminders=1');if(epoch!==generation||!user)return;const now=Date.now();for(const e of Array.isArray(result.events)?result.events:[]){const at=C.reminderAt(e);if(at===null||at>now||now-at>C.DAY||(e.allDay?C.span(e).end<=today:Date.parse(e.end)<now))continue;const key='calendar-alarm:'+uid+':'+e.id+':'+e.updatedAt+':'+e.reminderMinutes;if(sentMemory.has(key))continue;let sent=false;try{sent=Boolean(localStorage.getItem(key));}catch{}if(sent)continue;sentMemory.add(key);try{localStorage.setItem(key,String(now));}catch{}showReminder(e);}}catch{/* Calendar load presents API errors; reminders never interrupt another menu. */}finally{alarmBusy=false;}}
$('calendar-notify').addEventListener('click',async()=>{closeMore();if(!window.Notification){$('calendar-status').textContent='이 브라우저에서는 앱 안에서 일정 알림을 표시합니다.';return;}try{const permission=await Notification.requestPermission();$('calendar-status').textContent=permission==='granted'?'기기 알림을 켰습니다. 로그인한 앱을 열어 두세요.':'기기 알림이 허용되지 않았습니다. 앱 안의 알림은 계속 표시됩니다.';}catch{$('calendar-status').textContent='이 기기에서는 앱 안에서 일정 알림을 표시합니다.';}});
document.addEventListener('visibilitychange',()=>{if(!document.hidden){checkReminders();if(active)load();}});
window.CalendarApp={openFromList,refresh:()=>load(true),activate(key,value){const changed=!user||user.userId!==value.userId;if(changed){this.reset();user=value;alarmTimer=setInterval(checkReminders,30000);checkReminders();}else user=value;active=key==='calendar';if(key==='worklogs'&&listDirty)requestAnimationFrame(refreshList);if(!active){closeMore();$('calendar-search-dialog').close();}if(active)load();else{controller?.abort();++loadNumber;}},reset(){listDirty=false;generation++;query='';closeMore();$('calendar-search-dialog').close();user=null;active=false;controller?.abort();++loadNumber;clearInterval(alarmTimer);alarmTimer=null;data={events:[],worklogs:[],memos:[],files:[]};sentMemory.clear();$('calendar-grid').replaceChildren();$('calendar-agenda').replaceChildren();$('calendar-reminders').replaceChildren();if(dialog.open)dialog.close();}};
})();

