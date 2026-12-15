(function(){
 'use strict';
 const terms=[
  [/웹\s*스퀘어/gu,'웹스퀘어'],[/오\s*티\s*피/gu,'OTP'],
  [/에이\s*피\s*아이/gu,'API'],[/에스\s*큐\s*엘/gu,'SQL'],
  [/자바\s*스크립트/gu,'JavaScript'],[/깃\s*허브/gu,'GitHub'],
  [/웹\s*소켓/gu,'WebSocket'],[/디\s*비(?=\s|$|[,.!?])/gu,'DB']
 ];
 function normalize(text){
  return terms.reduce((value,[pattern,term])=>value.replace(pattern,term),text);
 }
 const fallback='기기 내 한국어 인식을 사용할 수 없습니다. 키보드의 받아쓰기 기능을 확인해 주세요.';
 const errors={
  'not-allowed':'마이크 접근이 거부됐습니다. 브라우저의 마이크 권한을 확인해 주세요.',
  'service-not-allowed':fallback,
  'language-not-supported':fallback,
  'audio-capture':'마이크를 찾지 못했습니다. 기기 연결을 확인해 주세요.',
  'no-speech':'음성이 들리지 않았습니다. 마이크를 눌러 다시 시도하세요.'
 };
 function attach(editor,input,actions,save,cancel){
  const mic=document.createElement('button');
  mic.type='button';mic.className='voice-mic';
  const icon=AppIcons.make('mic');
  const wave=document.createElement('span');
  wave.className='voice-wave';wave.setAttribute('aria-hidden','true');
  for(let i=0;i<5;i++)wave.append(document.createElement('i'));
  const note=document.createElement('div');
  note.className='voice-status';note.setAttribute('role','status');
  const undo=document.createElement('button');
  undo.type='button';undo.className='voice-undo';undo.textContent='입력 되돌리기';undo.hidden=true;
  actions.before(note);actions.insertBefore(wave,save);actions.insertBefore(mic,save);
  let field=input,session=null;
  function display(active,message){
   const label=active?'음성 입력 정지':'한국어 음성 입력';
   mic.title=label;mic.setAttribute('aria-label',label);mic.setAttribute('aria-pressed',String(active));
   mic.replaceChildren(...(active?[]:[icon]));
   wave.hidden=!active;
   note.textContent=message;
  }
  display(false,'');
  editor.addEventListener('focusin',event=>{
   if(event.target.tagName==='TEXTAREA'&&!session)field=event.target;
  });
  editor.addEventListener('input',()=>{
   if(!session){note.replaceChildren();undo.onclick=null;}
  });
  function finish(s,message){
   if(s!==session)return;
   session=null;
   clearTimeout(s.timer);s.listeners.abort();s.observer.disconnect();
   if(s.engine){
    s.engine.onresult=s.engine.onerror=s.engine.onend=s.engine.onstart=null;
    try{s.engine.abort();}catch{}
   }
   for(const [node,disabled] of s.controls)node.disabled=disabled;
   s.target.readOnly=false;
   delete editor.dataset.dictating;
   const value=s.final;
   if(s.changed||value)s.write(value);
   display(false,message);
   if(value){
    undo.hidden=false;note.append(undo);
    undo.onclick=()=>{s.write('');s.target.focus();};
   }
  }
  function cancelInput(){if(session){session.final=session.latest||session.final;finish(session,'');}}
  function stop(){
   const s=session;
   if(!s||s.stopping)return;
   if(!s.started){cancelInput();return;}
   s.stopping=true;note.textContent='입력을 마치는 중…';
   s.timer=setTimeout(()=>finish(s,'음성 입력을 종료했습니다.'),3000);
   try{s.engine.stop();}catch{finish(s,'음성 입력을 종료했습니다.');}
  }
  async function begin(){
   if(input.disabled||save.disabled||session)return;
   const target=editor.contains(field)?field:input;
   if(target.disabled||target.readOnly)return;
   const API=window.SpeechRecognition||window.webkitSpeechRecognition;
   if(!window.isSecureContext||!API||typeof API.available!=='function'||!('processLocally' in API.prototype)){
    display(false,fallback);target.focus();return;
   }
   const original=target.value,start=target.selectionStart,end=target.selectionEnd;
   const before=original.slice(0,start),after=original.slice(end);
   const s=session={target,final:'',listeners:new AbortController(),controls:[],write(text){
    const insert=text&&start===end&&/\S$/.test(before)&&!/[([{]$/.test(before)?' '+text:text;
    target.value=text?before+insert+after:original;
    target.setSelectionRange(text?before.length+insert.length:start,text?before.length+insert.length:end);
    target.dispatchEvent(new Event('input',{bubbles:true}));
   }};
   undo.onclick=null;
   const {signal}=s.listeners;
   for(const node of editor.querySelectorAll('button,textarea')){
    if(node===target||node===cancel||node===mic)continue;
    s.controls.push([node,node.disabled]);node.disabled=true;
   }
   target.readOnly=true;editor.dataset.dictating='true';
   display(true,'기기 내 한국어 인식 확인 중…');
   const interrupt=()=>finish(s,'음성 입력을 중지했습니다.');
   window.addEventListener('pagehide',interrupt,{signal});
   window.addEventListener('hashchange',interrupt,{signal});
   document.addEventListener('visibilitychange',()=>{if(document.hidden)interrupt();},{signal});
   s.observer=new MutationObserver(()=>{
    if(!target.isConnected||!editor.getClientRects().length)interrupt();
   });
   s.observer.observe(document.body,{childList:true,subtree:true,attributes:true,attributeFilter:['hidden','open']});
   s.timer=setTimeout(()=>finish(s,'기기 내 인식 확인 시간이 초과됐습니다.'),10000);
   try{
    // Fail closed. Never request cloud recognition or download language data.
    const options={langs:['ko-KR'],processLocally:true,quality:'dictation'};
    const availability=await API.available(options);
    if(session!==s)return;
    clearTimeout(s.timer);
    if(availability!=='available'){
     finish(s,availability==='downloadable'?'기기에 한국어 음성 인식 팩이 필요합니다. 브라우저 설정을 확인하세요.':fallback);
     target.focus();return;
    }
    const engine=s.engine=new API();
    engine.lang='ko-KR';engine.processLocally=true;
    if(engine.processLocally!==true){finish(s,fallback);return;}
    if('quality' in engine)engine.quality='dictation';
    engine.continuous=true;engine.interimResults=true;
    engine.onstart=()=>{
     if(session!==s)return;
     clearTimeout(s.timer);s.started=true;note.textContent='듣고 있어요 · 기기 내 처리';
    };
    engine.onresult=event=>{
     if(session!==s)return;
     const results=Array.from(event.results);
     const join=parts=>normalize(parts.map(r=>r[0].transcript.trim()).filter(Boolean).join(' '));
     s.final=join(results.filter(r=>r.isFinal));
     s.latest=join(results);s.changed=true;s.write(s.latest);
    };
    engine.onerror=e=>finish(s,errors[e.error]||'음성 입력이 중단됐습니다. 다시 시도해 주세요.');
    engine.onend=()=>finish(s,s.final?'입력 내용을 확인하세요.':errors['no-speech']);
    note.textContent='마이크를 준비하고 있습니다…';
    s.timer=setTimeout(()=>finish(s,'마이크 권한을 확인해 주세요.'),30000);
    engine.start();
   }catch{finish(s,fallback);}
  }
  mic.addEventListener('click',()=>session?stop():begin());
  return {stop,cancel:cancelInput};
 }
 window.TodoDictation={attach};
})();
