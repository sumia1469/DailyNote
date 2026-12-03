(() => {
 const card=document.getElementById('storage-admin-card');
 const form=document.getElementById('storage-config-form');
 const select=document.getElementById('storage-mode');
 const address=document.getElementById('storage-url');
 const message=document.getElementById('storage-config-message');
 const enable=document.getElementById('storage-confirm-switch');
 const test=document.getElementById('storage-test');
 const submit=form.querySelector('button[type=submit]');
 const labels={local:'로컬 파일',postgres:'PostgreSQL / Neon',redis:'기존 Redis'};
 let busy=false;
 function sync(){
  const usesDB=select.value==='postgres';
  document.getElementById('storage-postgres-field').hidden=!usesDB;
  test.hidden=!usesDB;
  address.required=usesDB;
 }
 async function request(body){
  const response=await fetch('/api/admin/storage',{cache:'no-store',headers:{Authorization:'Bearer '+localStorage.getItem('token'),...(body?{'Content-Type':'application/json'}:{})},...(body?{method:'POST',body:JSON.stringify(body)}:{})});
  if(response.status===403&&!body)return null;
  const data=await response.json();
  if(!response.ok)throw Error(data.message||'저장소 설정을 확인하지 못했습니다.');
  return data;
 }
 async function refresh(keepMessage=false){
  try{
   const data=await request();if(!data)return;
   card.hidden=false;form.hidden=!data.canConfigure;
   document.getElementById('storage-hosted-note').hidden=data.canConfigure;
   const pending=data.pending&&data.pending!==data.mode?' · 다음 실행: '+labels[data.pending]:'';
   document.getElementById('storage-current').textContent='현재 연결: '+data.active+pending;
   select.value=(data.pending||data.mode)==='postgres'?'postgres':'local';sync();
   if(!keepMessage)message.textContent='';
  }catch(error){if(!card.hidden)message.textContent=error.message;}
 }
 async function run(action){
  if(busy)return;
  if(select.value==='postgres'&&!address.reportValidity())return;
  if(action==='save'&&!enable.checked){message.textContent='기존 자료가 자동 이전되지 않음을 확인해 주세요.';enable.focus();return;}
  busy=true;submit.disabled=true;test.disabled=true;select.disabled=true;
  message.textContent='확인 중…';
  try{
   const result=await request({action,mode:select.value,url:select.value==='postgres'?address.value.trim():undefined,confirm:enable.checked});
   message.textContent=result.message+(result.hasUsers===false?' 대상 DB에 아직 계정이 없어요. 최초 실행 또는 백업 복원이 필요합니다.':'');
   if(action==='save'){address.value='';enable.checked=false;await refresh(true);}
  }catch(error){message.textContent=error.message;}
  finally{busy=false;submit.disabled=false;test.disabled=false;select.disabled=false;}
 }
 select.addEventListener('change',()=>{if(select.value!=='postgres')address.value='';sync();});
 test.addEventListener('click',()=>run('test'));
 form.addEventListener('submit',e=>{e.preventDefault();void run('save');});
 document.querySelector('[data-panel="storage"]').addEventListener('click',()=>{if(!busy)void refresh();});
})();
