const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const {once} = require('node:events');

const root=fs.mkdtempSync(path.join(os.tmpdir(),'dailynote-reset-browser-'));
delete process.env.VERCEL;
delete process.env.REDIS_URL;
delete process.env.UPSTASH_REDIS_REST_URL;
process.env.DATA_DIR=path.join(root,'data');
process.env.UPLOAD_DIR=path.join(root,'uploads');
const ds=require('../src/datastore');
const {makeUserRecord}=require('../src/auth');
const server=http.createServer(require('../src/server'));
const {chromium}=require(process.env.PLAYWRIGHT_MODULE_PATH || 'playwright');
const password='sample-initial-123';

(async()=>{
 let browser;
 try {
  await ds.insert('users',{...makeUserRecord('test-owner',password),role:'admin'});
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  const base='http://127.0.0.1:'+server.address().port;
  browser=await chromium.launch({headless:true,...(process.env.BROWSER_EXECUTABLE_PATH ? {executablePath:process.env.BROWSER_EXECUTABLE_PATH} : {})});
  for(const viewport of [{width:1440,height:1000},{width:390,height:844}]){
   const username='test-person-'+viewport.width,newPassword='sample-new-'+viewport.width;
   await ds.insert('users',{...makeUserRecord(username,password),role:'member',active:true,approval:'approved'});
   const admin=await browser.newPage({viewport});
   const user=await browser.newPage({viewport,isMobile:viewport.width<400,hasTouch:viewport.width<400});
   admin.setDefaultTimeout(12000);user.setDefaultTimeout(12000);
   const errors=[];
   for(const page of [admin,user])page.on('pageerror',e=>errors.push(e.message));
   await user.goto(base);
   await user.getByRole('link',{name:'비밀번호 재설정',exact:true}).click();
   await user.getByText('관리자에게 본인 확인을 받은 뒤',{exact:false}).waitFor();
   assert.equal(await user.locator('#recover-password-form').isVisible(),false);
   await admin.goto(base);
   await admin.locator('#username').fill('test-owner');
   await admin.locator('#password').fill(password);
   await admin.getByRole('button',{name:'로그인',exact:true}).click();
   await admin.locator('#main-section').waitFor({state:'visible'});
   await admin.goto(base+'/admin.html');
   await admin.locator('#admin-menu-toggle').click();
   await admin.getByRole('button',{name:'사용자 설정',exact:true}).click();
   await admin.getByRole('button',{name:username+' 사용자 메뉴',exact:true}).click();
   await admin.getByRole('menuitem',{name:'비밀번호 재설정 링크',exact:true}).click();
   await admin.getByRole('button',{name:'링크 발급',exact:true}).click();
   await admin.locator('#reset-link-url').waitFor({state:'visible'});
   const issued=await admin.locator('#reset-link-url').inputValue();
   assert.equal(new URL(issued).origin,base);
   await user.goto(issued);
   await user.locator('#recover-password-form').waitFor({state:'visible'});
   assert.equal(new URL(user.url()).hash,'');
   assert.ok(await user.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
   if(viewport.width<400) assert.ok(await user.locator('#recover-password').evaluate(e=>parseFloat(getComputedStyle(e).fontSize)>=16));
   await user.locator('#recover-password').fill(newPassword);
   await user.locator('#recover-confirmation').fill('sample-different');
   await user.getByRole('button',{name:'새 비밀번호 저장'}).click();
   await user.getByText('비밀번호 확인이 일치하지 않습니다.').waitFor();
   assert.equal(await user.locator('#recover-password').inputValue(),newPassword);
   await user.locator('#recover-confirmation').fill(newPassword);
   await user.getByRole('button',{name:'새 비밀번호 저장'}).click();
   await user.getByText('로그인 아이디: '+username,{exact:false}).waitFor();
   await user.getByRole('link',{name:'로그인으로 돌아가기'}).click();
   await user.locator('#username').fill(username);
   await user.locator('#password').fill(newPassword);
   await user.getByRole('button',{name:'로그인',exact:true}).click();
   await user.locator('#main-section').waitFor({state:'visible'});
   assert.deepEqual(errors,[]);
   console.log('Password recovery browser PASS '+viewport.width+'×'+viewport.height);
   await admin.close();
   await user.close();
  }
 } finally {
  await browser?.close();
  await new Promise(resolve=>server.close(resolve));
  fs.rmSync(root,{recursive:true,force:true});
 }
})().catch(error=>{console.error(error);process.exitCode=1;});
