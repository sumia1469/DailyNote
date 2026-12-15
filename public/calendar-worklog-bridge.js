(function(){
 'use strict';
 const C=CalendarCore;
 function node(tag,cls,text){
  const el=document.createElement(tag);
  el.className=cls;
  if(text)el.textContent=text;
  return el;
 }
 async function read(date){
  const today=C.dateKey();
  const start=date||C.addDays(today,-7),end=C.addDays(date||today,date?1:22);
  const result=await authFetch('/api/calendar?start='+start+'&end='+end+'&timeline='+(date?'day':'list'));
  if(!result.ok)throw Error('캘린더 일정 조회 실패');
  const {events}=await result.json();
  return {start,end,events};
 }
 function slot(event,date){
  if(event.allDay)return ['종일'];
  const from=C.localTime(event.start),to=C.localTime(event.end);
  return [from.slice(0,10)<date?'00:00':from.slice(11),to.slice(0,10)>date?'24:00':to.slice(11)];
 }
 function section(date,events,hasLog){
  const block=node('section','log-calendar');
  const title=node('h3','log-calendar-title','캘린더 일정');
  title.prepend(AppIcons.make('calendar'));
  block.append(title);
  const entries=events.map(event=>({event,time:slot(event,date)}));
  entries.sort((a,b)=>Number(b.event.allDay)-Number(a.event.allDay)||a.time[0].localeCompare(b.time[0]));
  for(const {event,time} of entries){
   const off=event.kind==='dayoff';
   const row=node('button','log-event'+(off?' log-dayoff':''));
   row.type='button';
   const clock=node('span','log-event-time',time[0]);
   if(time[1])clock.append(node('span','log-event-end',time[1]));
   const detail=node('span','log-event-detail',(off?'휴무 · ':'')+event.title);
   if(event.description)detail.append(node('span','log-event-desc',event.description));
   row.append(clock,detail);
   row.addEventListener('click',()=>{
    const canAdd=!off&&canUse(hasLog?'worklogEdit':'worklogCreate');
    CalendarApp.openFromList(event,canAdd?()=>addTodo(event,date):null);
   });
   block.append(row);
  }
  return block;
 }
 function render(container,logs,data){
  if(!data)return;
  if(data.failed){
   container.append(node('p','log-event-desc','캘린더 일정을 불러오지 못했습니다. 새로고침해 주세요.'));
   return;
  }
  // Worklog cards are already ordered newest first. Never add placeholders to saved records.
  const cards=Array.from(container.children);
  const byDate=new Map();
  logs.forEach((log,index)=>byDate.set(log.workDate,cards[index]));
  const dates=new Set(byDate.keys());
  for(let d=data.start;d<data.end;d=C.addDays(d,1))dates.add(d);
  const ordered=[...dates].sort().reverse();
  const grouped=new Map();
  for(const event of data.events){
   const range=C.span(event);
   // Locate the first overlapping date without expanding a long multi-year event.
   let lo=0,hi=ordered.length;
   while(lo<hi){
    const mid=(lo+hi)>>>1;
    if(ordered[mid]>=range.end)lo=mid+1;
    else hi=mid;
   }
   for(let i=lo;i<ordered.length&&ordered[i]>=range.start;i++){
    const date=ordered[i];
    if(!grouped.has(date))grouped.set(date,[]);
    grouped.get(date).push(event);
   }
  }
  let index=0;
  for(const date of ordered){
   while(index<logs.length&&logs[index].workDate>=date)index++;
   if(!grouped.has(date))continue;
   let card=byDate.get(date);
   if(!card){
    card=node('article','worklog-card log-calendar-only');
    const header=node('div','card-header');
    header.append(node('div','card-date',date));
    card.append(header);
    container.insertBefore(card,cards[index]||null);
   }
   card.append(section(date,grouped.get(date),byDate.has(date)));
  }
 }
 async function addTodo(event,date){
  const owner=token;
  const response=await authFetch('/api/worklogs?date='+encodeURIComponent(date));
  if(!response.ok)throw Error('업무일지를 확인하지 못했습니다.');
  const logs=await response.json();
  if(!owner||owner!==token)throw Error('다시 로그인해 주세요.');
  const existing=logs[0],sourceId='calendar:'+event.id;
  const task={task:event.title,checked:false,children:[],sourceId};
  if(logs.some(log=>Array.isArray(log.todo)&&log.todo.some(item=>item?.sourceId===sourceId)))throw Error('이미 TODO에 추가된 일정입니다.');
  const payload=existing?{todo:[...(existing.todo||[]),task]}:{workDate:date,todo:[task],nextDayPlan:[],remarks:'',memo:''};
  const saved=await authFetch('/api/worklogs'+(existing?'/'+existing.id:''),{
   method:existing?'PUT':'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)
  });
  if(!saved.ok)throw Error('TODO에 추가하지 못했습니다.');
  if(owner===token)await loadList(currentFilterDate);
 }
 window.CalendarWorklogBridge={read,render};
})();
