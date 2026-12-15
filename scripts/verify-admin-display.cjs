const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),http=require('node:http'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE_PATH||'playwright');
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'admin-display-'));
process.env.DATA_DIR=path.join(tmp,'data');
process.env.UPLOAD_DIR=path.join(tmp,'uploads');
for(const key of ['REDIS_URL','UPSTASH_REDIS_REST_URL','VERCEL','DATABASE_URL'])delete process.env[key];
const ds=require('../src/datastore'),{makeUserRecord}=require('../src/auth'),handler=require('../src/server');
let browser,server;
(async()=>{
 const password=crypto.randomBytes(24).toString('hex');
 const user=await ds.insert('users',{...makeUserRecord('관리검토',password),role:'admin'});
 const original=[{task:'주간 회의 준비',children:[{task:'자료 검토',children:[]}]},{task:'보고서 작성',children:[]}];
 await ds.insert('work_logs',{userId:user.id,workDate:'2026-12-15',todo:original,nextDayPlan:['내일 업무'],memo:'',remarks:''});
 server=http.createServer(handler);await new Promise(r=>server.listen(0,'127.0.0.1',r));
 const base='http://127.0.0.1:'+server.address().port;
 browser=await chromium.launch({headless:true,executablePath:process.env.BROWSER_EXECUTABLE_PATH||undefined});
 const page=await browser.newPage({viewport:{width:1440,height:1000}}),errors=[];
 page.setDefaultTimeout(5500);
 page.on('pageerror',e=>{console.error(e.message);errors.push(e.message);});
 const out=process.env.UI_CAPTURE_DIR||tmp;fs.mkdirSync(out,{recursive:true});
 async function capture(name){
  await page.locator('#admin-loading').waitFor({state:'hidden'});
  await page.screenshot({path:path.join(out,name+'.png')});
  assert.ok(await page.evaluate(()=>document.body.scrollWidth<=innerWidth));
 }
 await page.goto(base);await page.fill('#username','관리검토');await page.fill('#password',password);await page.click('.login-btn');
 const markers=page.locator('.worklog-item-number');
 await page.locator('.todo-text-btn').first().waitFor();
 assert.equal(await markers.count(),0);
 async function settings(mode){
  return page.evaluate(async todoNumbering=>(await fetch('/api/admin/settings',{method:'PUT',headers:{'Content-Type':'application/json',Authorization:'Bearer '+localStorage.getItem('token')},body:JSON.stringify({todoNumbering})})).status,mode);
 }
 assert.equal(await settings('invalid'),400);
 await page.goto(base+'/admin.html');
 await page.locator('#panel-home').waitFor();
 await capture('admin-desktop');
 await page.setViewportSize({width:390,height:844});
 await capture('admin-mobile');
 await page.fill('#admin-filter','로마');
 assert.equal(await page.locator('#admin-catalog button:visible').count(),1);
 await page.click('[data-open=numbering]');
 await page.waitForSelector('#numbering-mode:enabled');
 assert.equal(await page.inputValue('#numbering-mode'),'none');
 for(const [mode,label] of [['decimal','1.1.'],['arabic','1.'],['paren','1)'],['roman','I.'],['dot','•'],['greek','α.']]){
  await page.selectOption('#numbering-mode',mode);
  assert.ok((await page.locator('#number-example').innerText()).includes(label));
 }
 await capture('admin-numbering');
 await page.click('#numbering-form [type=submit]');
 await page.getByText(/저장했습니다. 일일리스트/).waitFor();
 await page.click('#admin-up');await page.fill('#admin-filter','');
 await page.click('[data-open=permissions]');
 await page.waitForSelector('#permission-user option',{state:'attached'});
 assert.equal(await page.locator('#permission-form input[type=checkbox]').count(),27);
 await capture('admin-permissions');
 await page.click('#admin-menu-toggle');
 await page.locator('.admin-nav.is-open').waitFor();
 await page.click('[data-panel=appearance]');
 await page.locator('#admin-loading').waitFor({state:'hidden'});
 await page.waitForFunction(()=>document.querySelector('#font-size').value==='16');
 await capture('admin-appearance');
 await page.click('#appearance-form [type=submit]');
 await page.locator('#admin-status:not(:empty)').waitFor();
 await page.click('#admin-up');
 for(const id of ['users','notifications','boards','files','backups','logs','storage']){
  await page.click('[data-open="'+id+'"]');
  await page.locator('#panel-'+id).waitFor();
  await page.locator('#admin-loading').waitFor({state:'hidden'});
  assert.equal(await page.locator('#admin-status').innerText(),'');
  await page.click('#admin-up');
 }

 await page.goto(base);await markers.first().waitFor();
 assert.deepEqual(await markers.allTextContents(),['α.','α.','β.','α.']);
 await page.evaluate(id=>localStorage.setItem('dailynote-todo-numbering:'+id,'roman'),user.id);
 await page.reload();await markers.first().waitFor();
 assert.equal(await markers.first().innerText(),'I.');
 await page.evaluate(()=>document.getElementById('todo-numbering-open').click());
 await page.selectOption('#todo-numbering-style','site');
 await page.click('#todo-numbering-dialog [type=submit]');
 assert.equal(await markers.first().innerText(),'α.');
 assert.equal(await settings('none'),200);
 await page.reload();await page.locator('.todo-text-btn').first().waitFor();assert.equal(await markers.count(),0);
 assert.deepEqual((await ds.findAll('work_logs'))[0].todo,original);
 await ds.update('users',user.id,{role:'member',permissions:{users:true,appearance:false}});
 assert.equal(await settings('dot'),403);
 await page.goto(base+'/admin.html');await page.locator('#panel-home').waitFor();
 assert.equal(await page.locator('[data-open=numbering]').isVisible(),false);
 assert.equal(await page.locator('#admin-catalog button:visible').count(),1);
 assert.deepEqual(errors,[]);console.log('Admin display checks passed');
})().catch(e=>{console.error(e);process.exitCode=1;}).finally(async()=>{
 await browser?.close();if(server)await new Promise(r=>server.close(r));
 fs.rmSync(tmp,{recursive:true,force:true});
});
