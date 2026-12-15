const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),http=require('node:http'),assert=require('node:assert/strict');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE_PATH||'playwright');
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'writing-browser-'));process.env.DATA_DIR=path.join(tmp,'data');process.env.UPLOAD_DIR=path.join(tmp,'uploads');delete process.env.REDIS_URL;delete process.env.UPSTASH_REDIS_REST_URL;delete process.env.VERCEL;
const ds=require('../src/datastore'),{makeUserRecord}=require('../src/auth'),handler=require('../src/server');let server,browser;
(async()=>{
 await ds.insert('users',{...makeUserRecord('검토계정','local-password-123'),role:'admin',approval:'approved'});await ds.insert('site_settings',{values:{background:'none'}});await ds.insert('boards',{name:'개발 공유',group:'공유게시판',categories:['개발'],active:true,inMenu:true,order:0});
 server=http.createServer(handler);await new Promise(r=>server.listen(0,'127.0.0.1',r));const base='http://127.0.0.1:'+server.address().port;
 browser=await chromium.launch({headless:true,executablePath:process.env.BROWSER_EXECUTABLE_PATH,args:['--no-sandbox']});const page=await browser.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.goto(base);await page.locator('#username').fill('검토계정');await page.locator('#password').fill('local-password-123');await page.locator('.login-btn').click();await page.locator('#main-section').waitFor({state:'visible'});await page.waitForFunction(()=>document.getElementById('loading-overlay').hidden);
 async function full(id){assert.equal(await page.locator('#'+id).evaluate(x=>x.tagName),'SECTION',id+' is a page');assert.equal(await page.locator('#'+id).evaluate(x=>x.matches(':modal')),false);assert.equal(new URL(page.url()).searchParams.get('write'),id);assert.equal(await page.evaluate(()=>history.state.writingPage),id);const b=await page.locator('#'+id).boundingBox(),v=page.viewportSize();assert.equal(Math.round(b.x),0,id);assert.equal(Math.round(b.y),0,id);assert.equal(Math.round(b.width),v.width,id);assert.equal(Math.round(b.height),v.height,id);assert.equal(await page.locator('#'+id).evaluate(x=>getComputedStyle(x).borderRadius),'0px');assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));await themeAndEdgeScroll(id);}
 async function checkFooter(id){
  const host=page.locator('#'+id),footer=host.locator('.ui-writing-footer');
  assert.equal(await host.locator('.ui-writing-header [type=submit]').count(),0);
  assert.equal(await host.locator('[type=submit]').count(),1);
  const cancel=await footer.getByRole('button',{name:'취소',exact:true}).boundingBox();
  const submit=await footer.locator('[type=submit]').boundingBox();
  const box=await host.boundingBox();
  assert.ok(cancel && submit && cancel.x+cancel.width<=submit.x && Math.abs(cancel.y-submit.y)<1,id+' action pair');
  assert.ok(cancel.height>=44 && submit.height>=44 && submit.x+submit.width<=box.width,id+' touch targets fit');
  assert.ok(Math.abs((await footer.boundingBox()).y+(await footer.boundingBox()).height-(box.y+box.height))<1,id+' visible viewport footer');
  await host.locator('.ui-writing-paper').evaluate(n=>n.scrollTop=n.scrollHeight);
  assert.equal((await footer.locator('[type=submit]').boundingBox()).y,submit.y,id+' stationary action bar');
  await host.locator('.ui-writing-paper').evaluate(n=>n.scrollTop=0);
 }
 async function themeAndEdgeScroll(id){
  for(const theme of ['light','white','dark']){
   const result=await page.evaluate(({id,theme})=>{
    const old=document.body.dataset.theme;document.body.dataset.theme=theme;
    const host=document.getElementById(id),paper=host.querySelector('.ui-writing-paper,.memo-paper'),header=host.querySelector('.ui-writing-header,.memo-editor-header');
    const surface=getComputedStyle(document.body).getPropertyValue('--surface').trim(),probe=document.createElement('div');probe.style.backgroundColor=surface;document.body.append(probe);const expected=getComputedStyle(probe).backgroundColor;probe.style.color=getComputedStyle(document.body).getPropertyValue('--text').trim();const expectedText=getComputedStyle(probe).color;probe.remove();
    const h=host.getBoundingClientRect(),p=paper.getBoundingClientRect(),style=getComputedStyle(paper);
    const spacer=document.createElement('div');spacer.style.height='1600px';paper.append(spacer);const before=paper.scrollTop;paper.scrollTop=paper.scrollHeight;const scrolls=paper.scrollTop>0;paper.scrollTop=before;spacer.remove();
    const controls=[...host.querySelectorAll('.board-toolbar button,.board-format button,.category-tab[aria-checked=true]')].map(x=>getComputedStyle(x).color),footer=host.querySelector('.memo-save-state');
    const result={expected,expectedText,controls,footer:footer?getComputedStyle(footer).backgroundColor:null,host:getComputedStyle(host).backgroundColor,paper:getComputedStyle(paper).backgroundColor,header:getComputedStyle(header).backgroundColor,left:p.left,right:p.right,hostRight:h.right,width:innerWidth,contentWidth:paper.clientWidth-parseFloat(style.paddingLeft)-parseFloat(style.paddingRight),overflow:paper.scrollWidth>paper.clientWidth,scrolls,theme,id};
    document.body.dataset.theme=old;return result;
   },{id,theme});
   assert.equal(result.host,result.expected,id+' '+theme+' full canvas color');assert.equal(result.paper,result.expected,id+' paper color');assert.equal(result.header,result.expected,id+' header color');
   for(const color of result.controls)assert.equal(color,result.expectedText,id+' theme control text');if(result.footer)assert.equal(result.footer,result.expected,id+' footer theme');
   assert.ok(Math.abs(result.left)<1&&Math.abs(result.right-result.width)<1,id+' scrollbar at viewport edge');
   assert.ok(result.contentWidth<=841,id+' centered readable column');assert.equal(result.overflow,false,id+' no horizontal overflow');assert.ok(result.scrolls,id+' scrolling available');
  }
  if(process.env.UI_CAPTURE_DIR&&page.viewportSize().width===1440){
   await page.evaluate(()=>document.body.dataset.theme='dark');await capture('dark-'+id);await page.evaluate(()=>document.body.dataset.theme='light');
  }
 }
 async function scrollAndKeyboard(id){
 const host=page.locator('#'+id),paper=host.locator('.ui-writing-paper,.memo-paper').first();
 const result=await paper.evaluate(x=>{const overflow=getComputedStyle(x).overflowY;const old=x.scrollTop;x.scrollTop=x.scrollHeight;const moved=x.scrollTop>0;x.scrollTop=old;return {overflow,moved,height:x.clientHeight,total:x.scrollHeight};});
 assert.equal(result.overflow,'auto',id+' scroll owner');if(result.total>result.height)assert.ok(result.moved,id+' scrolls');
 if(id==='worklog-modal'){assert.ok(result.total>result.height&&result.moved,'journal content scrolls to the bottom');}
 if(id==='worklog-modal')assert.equal(await page.locator('#worklog-form').evaluate(x=>getComputedStyle(x).display),'flex');
 else assert.notEqual(await host.evaluate(x=>getComputedStyle(x).backgroundColor),'rgba(0, 0, 0, 0)',id+' opaque page');
 await page.evaluate(()=>{Object.defineProperty(visualViewport,'height',{configurable:true,get:()=>360});Object.defineProperty(visualViewport,'offsetTop',{configurable:true,get:()=>40});visualViewport.dispatchEvent(new Event('resize'));});
 if(['calendar-event-dialog','upload-dialog','admin-upload-dialog'].includes(id))await checkFooter(id);
 const box=await host.boundingBox();assert.equal(Math.round(box.height),360,id+' keyboard height');assert.equal(Math.round(box.y),40,id+' keyboard offset');
 assert.ok(await paper.evaluate(x=>x.clientHeight>0&&x.getBoundingClientRect().bottom<=400),id+' paper remains bounded');
 if(process.env.UI_CAPTURE_DIR&&page.viewportSize().width===390){fs.mkdirSync(process.env.UI_CAPTURE_DIR,{recursive:true});await page.waitForFunction(()=>!document.getElementById('loading-overlay')||document.getElementById('loading-overlay').hidden);await page.screenshot({path:path.join(process.env.UI_CAPTURE_DIR,'keyboard-'+id+'.png')});}
 await page.evaluate(()=>{delete visualViewport.height;delete visualViewport.offsetTop;visualViewport.dispatchEvent(new Event('resize'));});
 }
 async function capture(name){if(process.env.UI_CAPTURE_DIR){await page.waitForFunction(()=>!document.getElementById('loading-overlay')||document.getElementById('loading-overlay').hidden);fs.mkdirSync(process.env.UI_CAPTURE_DIR,{recursive:true});await page.screenshot({path:path.join(process.env.UI_CAPTURE_DIR,name+'-'+page.viewportSize().width+'.png')});}}
 for(const viewport of [{width:1440,height:1000},{width:390,height:844}]){
  await page.setViewportSize(viewport);await page.goto(base+'/#worklogs');await page.locator('#open-worklog-btn').click();await full('worklog-modal');await scrollAndKeyboard('worklog-modal');await page.locator('#todo').fill('첫 항목');await page.locator('#todo').fill('둘째 항목');await page.locator('#worklog-modal [aria-label="실행 취소"]').click();assert.equal(await page.locator('#todo').inputValue(),'첫 항목');await page.locator('#worklog-modal [aria-label="다시 실행"]').click();assert.equal(await page.locator('#todo').inputValue(),'둘째 항목');await capture('writing-journal');await page.locator('#modal-close-btn').click();
  await page.goto(base+'/#memos');await page.locator('#open-memo-btn').click();await full('memo-editor');await scrollAndKeyboard('memo-editor');await capture('writing-memo');await page.locator('#memo-close').click();
  await page.goto(base+'/#calendar');await page.locator('#open-calendar-btn').click();await full('calendar-event-dialog');await checkFooter('calendar-event-dialog');await scrollAndKeyboard('calendar-event-dialog');await capture('writing-calendar');await page.locator('#calendar-event-cancel').click();await page.locator('#calendar-event-dialog').waitFor({state:'hidden'});
  await page.goto(base+'/#boards/1');await page.locator('#board-create').click();await full('board-editor');await scrollAndKeyboard('board-editor');await page.locator('#board-title').fill('공통 작성 화면');await page.locator('#board-body').fill('본문 내용');assert.ok(await page.locator('#board-editor .editor-tools').isVisible());assert.ok(await page.locator('#board-undo').isVisible());await capture('writing-board');await page.locator('[data-board-close=board-editor]').first().click();
  await page.goto(base+'/admin.html');await page.locator('#admin-menu-toggle').click();await page.locator('[data-panel=notifications]').click();await page.locator('#admin-create').click();await full('notification-dialog');await scrollAndKeyboard('notification-dialog');await page.locator('#notification-title').fill('공지 제목');await page.locator('#notification-message').fill('공지 내용');await page.route('**/api/admin/notifications',r=>r.request().method()==='POST'?r.fulfill({status:503,contentType:'application/json',body:JSON.stringify({message:'저장 실패 검증'})}):r.continue());await page.locator('#notification-form [type=submit]').click();await page.locator('#notification-form-error').filter({hasText:'저장 실패'}).waitFor();assert.equal(await page.locator('#notification-message').inputValue(),'공지 내용');await capture('writing-notice');await page.unroute('**/api/admin/notifications');await page.locator('[data-close-dialog=notification-dialog]').click();
  // Every menu create action opens a page, including management and uploads.
  await page.goto(base+'/#files');await page.locator('#open-upload-btn').click();await full('upload-dialog');await checkFooter('upload-dialog');await scrollAndKeyboard('upload-dialog');
  await page.locator('#file-input').setInputFiles({name:'cancel.txt',mimeType:'text/plain',buffer:Buffer.from('cancel')});
  await page.locator('#upload-dialog [data-writing-cancel]').click();await page.locator('#upload-dialog').waitFor({state:'hidden'});
  await page.locator('#open-upload-btn').click();assert.equal(await page.locator('#file-input').evaluate(x=>x.files.length),0);
  await page.goBack();await page.locator('#upload-dialog').waitFor({state:'hidden'});assert.equal(new URL(page.url()).hash,'#files');
  for (const [panel,id] of [['boards','board-manage-dialog'],['users','user-dialog'],['files','admin-upload-dialog']]) {
    await page.goto(base+'/admin.html');await page.waitForFunction(()=>window.AdminBoardContext?.user);
    await page.evaluate(key=>document.querySelector('[data-panel="'+key+'"]').click(),panel);
    await page.locator('#admin-create').click();await full(id);await capture('registration-'+panel);
    assert.ok(await page.locator('#'+id+' .ui-writing-header').isVisible());
    if(panel==='files'){await checkFooter(id);await scrollAndKeyboard(id);}
    if(panel==='boards') {
      await page.locator('#board-manage-name').fill('페이지 등록 검사');
      await page.locator('#board-manage-description').fill('저장 실패에도 유지');
      await page.route('**/api/admin/boards',r=>r.request().method()==='POST'?r.fulfill({status:503,contentType:'application/json',body:JSON.stringify({message:'등록 실패 검사'})}):r.continue());
      await page.locator('#board-manage-save').click();await page.locator('#board-manage-error').filter({hasText:'등록 실패'}).waitFor();
      assert.equal(await page.locator('#board-manage-description').inputValue(),'저장 실패에도 유지');
      await page.unroute('**/api/admin/boards');
      await page.locator('#board-manage-save').click();await page.locator('#'+id).waitFor({state:'hidden'});
      await page.locator('.board-admin-title').filter({hasText:'페이지 등록 검사',exact:true}).first().waitFor();
      await page.locator('#admin-create').click();await full(id);
      // Browser Back during a pending save cannot discard the form.
      await page.locator('#board-manage-name').fill('저장 중 뒤로가기');
      let pending;await page.route('**/api/admin/boards',r=>r.request().method()==='POST'?new Promise(resolve=>{pending=async()=>{await r.fulfill({status:503,contentType:'application/json',body:JSON.stringify({message:'지연 저장 실패'})});resolve();};}):r.continue());
      await page.locator('#board-manage-save').click();await page.waitForFunction(()=>document.getElementById('board-manage-save').disabled);
      await page.goBack();await full(id);assert.equal(await page.locator('#board-manage-name').inputValue(),'저장 중 뒤로가기');
      assert.ok(pending);await pending();await page.unroute('**/api/admin/boards');await page.locator('#board-manage-error').filter({hasText:'지연 저장 실패'}).waitFor();
    }
    await page.goBack();await page.locator('#'+id).waitFor({state:'hidden'});assert.equal(new URL(page.url()).searchParams.has('write'),false);
  }
  // Memo uses its async autosave when navigating back; errors retain input.
  await page.goto(base+'/#memos');await page.locator('#open-memo-btn').click();await page.locator('#memo-title').fill('뒤로가기 저장 검사');await page.locator('#memo-body').fill('본문 유지');
  await page.route('**/api/memos*',r=>r.request().method()==='POST'?r.fulfill({status:503,contentType:'application/json',body:JSON.stringify({message:'메모 저장 실패 검사'})}):r.continue());
  await page.goBack();await page.locator('#memo-status').filter({hasText:'메모 저장 실패'}).waitFor();await full('memo-editor');await scrollAndKeyboard('memo-editor');assert.equal(await page.locator('#memo-body').innerText(),'본문 유지');
  await page.unroute('**/api/memos*');await page.locator('#memo-close').click();await page.locator('#memo-editor').waitFor({state:'hidden'});
  assert.equal(new URL(page.url()).hash,'#memos');
  await page.goto(base+'/admin.html#boards');await page.waitForFunction(()=>window.AdminBoardContext?.user);await page.evaluate(()=>document.querySelector('[data-panel=boards]').click());await page.locator('#panel-boards').waitFor({state:'visible'});const more=page.locator('.board-admin-more').first();await more.click();const menu=page.locator('#board-admin-menu'),b=await menu.boundingBox(),t=await more.boundingBox();assert.ok(b.width<=Math.min(360,viewport.width-24));assert.ok(Math.abs(b.y-t.y)<220);assert.equal(await menu.evaluate(x=>x.matches(':modal')),false);await capture('writing-menu');await page.keyboard.press('Escape');await page.waitForFunction(()=>document.activeElement.classList.contains('board-admin-more'));
 }
 assert.deepEqual(errors,[]);console.log('PASS all registration pages, Back navigation, management CRUD, busy Back, memo failure retention; writing screens: PC/mobile viewport, journal undo/redo, memo/calendar/board/notice, save failure input, anchored menu and Escape focus');
})().catch(e=>{console.error(e);process.exitCode=1;}).finally(async()=>{await browser?.close();if(server)await new Promise(r=>server.close(r));fs.rmSync(tmp,{recursive:true,force:true});});
