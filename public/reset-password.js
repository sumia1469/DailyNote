(() => {
 const form = document.getElementById('recover-password-form');
 const help = document.getElementById('reset-help');
 const message = document.getElementById('recovery-message');
 let token = null;
 const submit = form.querySelector('button[type=submit]');
 function readLink() {
  if (!location.hash) return;
  const candidate = new URLSearchParams(location.hash.slice(1)).get('token');
  history.replaceState(history.state, '', location.pathname);
  if (submit.disabled) return;
  form.reset();
  message.textContent = '';
  message.classList.remove('success');
  token = null;
  form.hidden = true;
  help.textContent = '관리자에게 본인 확인을 받은 뒤 1회용 재설정 링크를 요청해 주세요.';
  if (!candidate || !/^[1-9][0-9]{0,15}\.[A-Za-z0-9_-]{43}$/.test(candidate)) {
   message.textContent = '링크 형식이 올바르지 않아요. 관리자에게 새 링크를 요청해 주세요.';
   return;
  }
  token = candidate;
  help.textContent = '본인만 아는 새 비밀번호를 입력하세요. 저장하면 이전 로그인은 종료돼요.';
  form.hidden = false;
 }
 window.addEventListener('hashchange', readLink);
 readLink();
 form.addEventListener('submit', async event => {
  event.preventDefault();
  if (submit.disabled || !token) return;
  const password = form.elements.password.value;
  const confirmation = form.elements.passwordConfirmation;
  if (password !== confirmation.value) {
   message.textContent = '비밀번호 확인이 일치하지 않습니다.';
   confirmation.focus();
   return;
  }
  submit.disabled = true;
  submit.textContent = '저장 중…';
  message.textContent = '';
  try {
   const response = await fetch('/api/auth/password-reset', {
    method:'POST', headers:{'Content-Type':'application/json'}, cache:'no-store',
    body:JSON.stringify({token,password,passwordConfirmation:confirmation.value})
   });
   const result = await response.json();
   if (!response.ok) throw new Error(result.message || '재설정하지 못했습니다. 다시 시도해 주세요.');
   token = null;
   form.reset();
   form.hidden = true;
   help.textContent = '새 비밀번호로 다시 로그인해 주세요.';
   message.classList.add('success');
   message.textContent = '비밀번호를 재설정했습니다. 로그인 아이디: ' + result.username;
  } catch (error) {
   message.textContent = error.message || '재설정하지 못했습니다. 다시 시도해 주세요.';
  } finally {
   submit.disabled = false;
   submit.textContent = '새 비밀번호 저장';
  }
 });
})();
