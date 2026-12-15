/* Optional Playwright regression, isolated local JSON data only. */
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),http=require('node:http'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE_PATH||'playwright'),tmp=fs.mkdtempSync(path.join(os.tmpdir(),'todo-menu-qa-'));
process.env.DATA_DIR=path.join(tmp,'data');process.env.UPLOAD_DIR=path.join(tmp,'uploads');delete process.env.REDIS_URL;delete process.env.UPSTASH_REDIS_REST_URL;delete process.env.VERCEL;
const ds=require('../src/datastore'),{makeUserRecord}=require('../src/auth'),handler=require('../src/server');let server,browser;
(async()=>{
 const password=crypto.randomBytes(24).toString('hex'),user=await ds.insert('users',{...makeUserRecord('메뉴검토',password),role:'member'}),other=await ds.insert('users',{...makeUserRecord('다른계정',password),role:'member'});
 const initial=[{task:'부모\n둘째 줄',checked:true,children:[{task:'하위 @[자료](files:1)',checked:false,children:[]}]},{task:'마지막',checked:false,children:[]}];
 const log=await ds.insert('work_logs',{userId:user.id,workDate:'2026-10-12',todo:initial,nextDayPlan:[{task:'내일',checked:false,children:[]}],remarks:'비고',memo:'메모'}),foreign=await ds.insert('work_logs',{userId:other.id,workDate:'2026-10-12',todo:initial});
 server=http.createServer(handler);await new Promise(r=>server.listen(0,'127.0.0.1',r));const base='http://127.0.0.1:'+server.address().port;
 browser=await chromium.launch({headless:true,executablePath:process.env.BROWSER_EXECUTABLE_PATH||undefined,args:['--no-sandbox']});const page=await browser.newPage({viewport:{width:1440,height:1000},hasTouch:true}),errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.goto(base);await page.locator('#username').fill('메뉴검토');await page.locator('#password').fill(password);await page.locator('.login-btn').click();await page.locator('#main-section').waitFor({state:'visible'});
 const rows=page.locator('[data-worklog-field=todo] .todo-item'),menu=page.locator('#todo-item-menu');const button=()=>rows.first().locator('.todo-menu-trigger');
 async function ready(){await page.locator('#loading-overlay').waitFor({state:'hidden'});await page.waitForFunction(()=>!document.querySelector('[data-todo-saving]'));}
 async function open(){await ready();await button().click();await menu.waitFor({state:'visible'});}
 async function choose(label){await menu.getByRole('menuitem',{name:label,exact:true}).click();await ready();}
 async function saved(){return ds.findOne('work_logs',x=>x.id===log.id);}
 const out=process.env.UI_CAPTURE_DIR||path.join(tmp,'captures');fs.mkdirSync(out,{recursive:true});
 for(const viewport of [{width:1440,height:1000},{width:390,height:844}]){
  await page.setViewportSize(viewport);await ready();
  const alignment=await rows.evaluateAll(items=>items.map(row=>{
   const menu=row.querySelector(':scope > .todo-menu-trigger'),drag=row.querySelector(':scope > .todo-drag-handle'),m=menu.getBoundingClientRect(),d=drag.getBoundingClientRect();
   return {menuFirst:menu.nextElementSibling===drag,rightmost:row.lastElementChild===drag,leftGap:d.left-m.right,x:d.right,w:d.width,h:d.height};
  }));
  assert.ok(alignment.every(x=>x.menuFirst&&x.rightmost&&x.leftGap>=7&&x.w>=44&&x.h>=44&&Math.abs(x.x-alignment[0].x)<1),'menu, spacing, and right-aligned handles at each indent');
  await rows.first().locator('.todo-drag-handle').dispatchEvent('contextmenu',{bubbles:true,cancelable:true});
  assert.equal(await button().getAttribute('aria-expanded'),'false','long press stays on the handle');
  if(viewport.width===390){await button().tap();await menu.waitFor({state:'visible'});}else await open();const touchTarget=await button().boundingBox();assert.ok(touchTarget.width>=44&&touchTarget.height>=44,'always-visible 44px row action');assert.equal(await menu.getByRole('menuitem').count(),4);assert.equal(await menu.locator('button > svg.app-icon').count(),4);
// Chromium 158+ serializes flex-start as its CSS alias flow-start.
  const alignments=await menu.locator('button').evaluateAll(nodes=>nodes.map(n=>getComputedStyle(n).justifyContent));
  assert.deepEqual(alignments.map(value=>value==='flow-start'?'flex-start':value),['flex-start','flex-start','flex-start','flex-start']);const iconX=await menu.locator('button > svg.app-icon').evaluateAll(nodes=>nodes.map(n=>n.getBoundingClientRect().left));assert.ok(iconX.every(x=>Math.abs(x-iconX[0])<1),'all menu icons share one left edge');const box=await menu.boundingBox();assert.ok(box.x>=0&&box.y>=0&&box.x+box.width<=viewport.width&&box.y+box.height<=viewport.height);await page.screenshot({path:path.join(out,'todo-menu-'+viewport.width+'.png')});
  await page.keyboard.press('End');assert.equal(await page.evaluate(()=>document.activeElement.textContent),'삭제');await page.keyboard.press('Home');assert.equal(await page.evaluate(()=>document.activeElement.textContent),'수정');await page.keyboard.press('ArrowDown');assert.equal(await page.evaluate(()=>document.activeElement.textContent),'미완료로 변경');await page.keyboard.press('Escape');assert.equal(await button().getAttribute('aria-expanded'),'false');assert.equal(await button().evaluate(n=>n===document.activeElement),true);
  await rows.first().locator('.todo-text-btn').click({button:'right'});await menu.waitFor({state:'visible'});await page.locator('.ui-title').click();await menu.waitFor({state:'hidden'});
  await button().focus();await page.keyboard.press('Shift+F10');await menu.waitFor({state:'visible'});await page.keyboard.press('Tab');await menu.waitFor({state:'hidden'});
  for(const key of ['todo','nextDayPlan','remarks','memo']){
   const item=page.locator('[data-worklog-field='+key+'] .todo-item').first();
   const trigger=item.locator('.todo-menu-trigger');
   const original=await item.locator('.todo-text-btn').boundingBox();
   await trigger.click();await choose('수정');
   assert.equal(await trigger.isVisible(),false,key+' editing hides its menu');
   assert.ok(await rows.nth(1).locator('.todo-menu-trigger').isVisible(),'other rows keep their menus');
   const input=await item.locator('.todo-inline-input-row textarea').boundingBox();
   assert.ok(Math.abs(input.x-original.x)<1,key+' editor reclaims the entire menu slot');
   await page.locator('.todo-inline-actions .secondary-btn').click();
   assert.ok(await trigger.isVisible() && await trigger.isEnabled());
  }
 }
 await open();await choose('복제');assert.equal(await rows.count(),5);let data=await saved();assert.deepEqual(data.todo,[initial[0],initial[0],initial[1]]);assert.equal(data.workDate,'2026-10-12');assert.equal(data.memo,'메모');
 await open();await choose('미완료로 변경');data=await saved();assert.equal(data.todo[0].checked,false);assert.equal(data.todo[0].children[0].checked,false);assert.equal(data.todo[1].checked,true);
 await open();await choose('완료로 변경');data=await saved();assert.equal(data.todo[0].children[0].checked,true);assert.equal(data.todo[1].children[0].checked,false);
 await open();await choose('수정');await page.locator('.todo-inline-input-row textarea').fill('수정 취소');assert.equal(await button().isDisabled(),true);await page.locator('.todo-inline-actions').getByRole('button',{name:'취소'}).click();assert.equal((await saved()).todo[0].task,initial[0].task);
 await open();await choose('삭제');const dialog=page.locator('.todo-delete-dialog');await dialog.waitFor({state:'visible'});assert.ok((await dialog.textContent()).includes('하위 항목 1개'));assert.equal(await dialog.getByRole('button',{name:'취소'}).evaluate(n=>n===document.activeElement),true);await page.keyboard.press('Escape');await dialog.waitFor({state:'hidden'});assert.equal((await saved()).todo.length,3);
 await open();await choose('삭제');await page.route('**/api/worklogs/'+log.id,route=>route.request().method()==='PUT'?route.fulfill({status:500,contentType:'application/json',body:JSON.stringify({message:'검증용 저장 오류'})}):route.continue());await dialog.getByRole('button',{name:'삭제',exact:true}).click();await dialog.getByRole('status').filter({hasText:'검증용 저장 오류'}).waitFor();assert.equal((await saved()).todo.length,3);await page.unroute('**/api/worklogs/'+log.id);await dialog.getByRole('button',{name:'삭제',exact:true}).click();await dialog.waitFor({state:'hidden'});await ready();assert.equal((await saved()).todo.length,2);assert.equal(await rows.count(),3);
 await open();await page.route('**/api/worklogs/'+log.id,route=>route.request().method()==='PUT'?route.fulfill({status:500,contentType:'application/json',body:JSON.stringify({message:'복제 실패'})}):route.continue());await choose('복제');await menu.getByRole('status').filter({hasText:'복제 실패'}).waitFor();assert.equal((await saved()).todo.length,2);await page.unroute('**/api/worklogs/'+log.id);await choose('복제');assert.equal((await saved()).todo.length,3);
 await page.reload();await ready();assert.equal(await rows.count(),5);await open();await page.evaluate(()=>document.querySelector('.ui-list-viewport').dispatchEvent(new Event('scroll')));await menu.waitFor({state:'hidden'});
 await page.locator('[data-worklog-field=memo] .todo-menu-trigger').click();assert.equal(await menu.getByRole('menuitem').count(),3);await choose('복제');assert.equal((await saved()).memo,'메모\n메모');
 assert.equal(await page.evaluate(async id=>(await authFetch('/api/worklogs/'+id,{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({todo:[]})})).status,foreign.id),404);
 await ds.update('users',user.id,{permissions:{worklogEdit:false}});await page.reload();await ready();assert.equal(await page.locator('.todo-menu-trigger').count(),0);assert.equal(await page.evaluate(async id=>(await authFetch('/api/worklogs/'+id,{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({todo:[]})})).status,log.id),403);
 assert.deepEqual(errors,[]);console.log(JSON.stringify({passed:true,captures:out,checks:['desktop/mobile bounds','right click and more','keyboard and dismissal','subtree copy isolation','complete/incomplete','edit cancel','delete confirm/cancel/failure/retry','duplicate failure/retry','persistence','plain text sections','edit permission and ownership']}));
})().catch(e=>{console.error(e);process.exitCode=1;}).finally(async()=>{await browser?.close();if(server)await new Promise(r=>server.close(r));});
