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
 const fallback='키보드의 마이크로 받아쓰기 하세요. iPhone은 키보드 오른쪽 아래에 있습니다.';
 const allowBrowser=location.origin==='https://dailynote-rose.vercel.app';
 const errors={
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
  function permissionHelp(s){
   if(session!==s)return;
   finish(s,'마이크 또는 음성 인식 권한을 확인해 주세요.');
   if(!editor.isConnected||!editor.getClientRects().length)return;
   const dialog=document.createElement('dialog');
   dialog.className='copy-confirm-dialog voice-permission';
   dialog.setAttribute('aria-label','마이크 접근 확인');
   dialog.innerHTML=`
    <h2>마이크 접근 확인</h2>
    <p role="status">음성 입력이 차단됐습니다. 마이크 권한을 요청하면 잠시 마이크를 켜서 접근 여부만 확인합니다.</p>
    <p class="voice-help"></p>
    <div class="copy-confirm-actions">
     <button type="button" class="primary-btn">마이크 권한 요청</button>
     <button type="button" class="secondary-btn">닫기</button>
    </div>`;
   const status=dialog.querySelector('[role=status]');
   const help=dialog.querySelector('.voice-help');
   const [request,close]=dialog.querySelectorAll('button');
   const apple=/iPhone|iPad|iPod/.test(navigator.userAgent)||(navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1);
   help.textContent=apple
    ? '요청창이 안 뜨면 기기 설정 → 앱 → 사용 중인 브라우저에서 마이크와 음성 인식 권한을 확인하세요. Chrome에서는 주소창 왼쪽에 마이크 아이콘이 보이면 눌러 이 사이트도 허용하세요.'
    : '요청창이 안 뜨면 주소창의 사이트 설정에서 마이크를 허용하고 기기 설정에서 브라우저의 마이크 권한을 확인하세요.';
   const dismiss=()=>dialog.close();
   close.onclick=dismiss;
   window.addEventListener('hashchange',dismiss);
   window.addEventListener('pagehide',dismiss);
   dialog.onclose=()=>{
    window.removeEventListener('hashchange',dismiss);
    window.removeEventListener('pagehide',dismiss);
    dialog.remove();
   };
   if(!navigator.mediaDevices?.getUserMedia){
    request.hidden=true;
    status.textContent='이 브라우저에서는 마이크 권한을 직접 요청할 수 없습니다. '+fallback;
   }
   request.onclick=async()=>{
    request.disabled=true;
    status.textContent='브라우저에서 마이크 접근을 허용해 주세요.';
    try{
     const stream=await navigator.mediaDevices.getUserMedia({audio:true,video:false});
     // Release even when the dialog closed while the permission prompt was open.
     stream.getTracks().forEach(track=>track.stop());
     if(!dialog.open)return;
     status.textContent='마이크 접근을 확인했습니다. 음성 인식 권한은 별도로 요청될 수 있습니다.';
     help.textContent='계속 차단되면 기기의 음성 인식 권한을 확인하거나 키보드 받아쓰기를 사용하세요.';
     request.textContent='음성 입력 다시 시도';
     request.onclick=()=>{
      dialog.close();
      if(editor.isConnected&&editor.getClientRects().length)begin();
     };
    }catch(error){
     if(!dialog.open)return;
     status.textContent=error.name==='NotFoundError'?'연결된 마이크를 찾을 수 없습니다.':
      error.name==='NotSupportedError'?'이 브라우저는 마이크 요청을 지원하지 않습니다. '+fallback:
      error.name==='NotReadableError'?'마이크가 사용 중입니다. 다른 앱을 확인하세요.':
      '마이크에 접근할 수 없습니다. 설정을 확인하고 다시 요청하세요.';
     request.textContent='권한 다시 요청';
    }finally{request.disabled=false;}
   };
   document.body.append(dialog);
   dialog.showModal();
  }
  function offerBrowser(target,reason){
   display(false,reason+' '+fallback);
   if(!allowBrowser){target.focus();return;}
   const consent=document.createElement('button');
   consent.type='button';
   consent.className='voice-undo';
   consent.textContent='동의하고 한 번 사용';
   consent.onclick=()=>begin(true);
   note.append(document.createElement('br'),'브라우저 음성 인식은 음성을 외부 서버로 보낼 수 있습니다. ',consent);
  }
  async function begin(browserMode=false){
   if(input.disabled||save.disabled||session)return;
   const target=editor.contains(field)?field:input;
   if(target.disabled||target.readOnly)return;
   const API=window.SpeechRecognition||window.webkitSpeechRecognition;
   if(!window.isSecureContext||!API){
    display(false,'이 브라우저에서는 앱 마이크를 사용할 수 없습니다. '+fallback);
    target.focus();return;
   }
   if(browserMode&&!allowBrowser)return;
   if(!browserMode&&(typeof API.available!=='function'||!('processLocally' in API.prototype))){
    offerBrowser(target,'기기 내 인식을 지원하지 않습니다.');return;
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
   function unavailable(){
    if(session!==s)return;
    finish(s,'');
    offerBrowser(target,'기기 내 한국어 인식을 사용할 수 없습니다.');
   }
   try{
    if(!browserMode){
     s.timer=setTimeout(unavailable,10000);
     const availability=await API.available({langs:['ko-KR'],processLocally:true});
     if(session!==s)return;
     clearTimeout(s.timer);
     if(availability!=='available'){unavailable();return;}
    }
    const engine=s.engine=new API();
    engine.lang='ko-KR';
    if(!browserMode){
     engine.processLocally=true;
     if(engine.processLocally!==true){unavailable();return;}
    }
    engine.continuous=!browserMode;engine.interimResults=true;
    engine.onstart=()=>{
     if(session!==s)return;
     clearTimeout(s.timer);s.started=true;note.textContent=browserMode?'듣고 있어요 · 브라우저 인식':'듣고 있어요 · 기기 내 처리';
    };
    engine.onresult=event=>{
     if(session!==s)return;
     const results=Array.from(event.results);
     const join=parts=>normalize(parts.map(r=>r[0].transcript.trim()).filter(Boolean).join(' '));
     s.final=join(results.filter(r=>r.isFinal));
     s.latest=join(results);s.changed=true;s.write(s.latest);
    };
    engine.onerror=e=>{
     if(e.error==='not-allowed'||(browserMode&&e.error==='service-not-allowed'))permissionHelp(s);
     else if(!browserMode&&['language-not-supported','service-not-allowed'].includes(e.error))unavailable();
     else finish(s,errors[e.error]||'음성 입력이 중단됐습니다. '+fallback);
    };
    engine.onend=()=>finish(s,s.final?'입력 내용을 확인하세요.':errors['no-speech']);
    note.textContent='마이크를 준비하고 있습니다…';
    s.timer=setTimeout(()=>finish(s,'마이크 권한을 확인해 주세요.'),30000);
    engine.start();
    }catch(error){
    if(error.name==='NotAllowedError'||error.name==='SecurityError')permissionHelp(s);
    else if(browserMode)finish(s,fallback);
    else unavailable();
   }
  }
  mic.addEventListener('click',()=>session?stop():begin());
  return {stop,cancel:cancelInput};
 }
 window.TodoDictation={attach};
})();
