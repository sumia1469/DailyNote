const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),http=require('node:http'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE_PATH||'playwright');
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'dictation-qa-'));process.env.DATA_DIR=path.join(tmp,'data');process.env.UPLOAD_DIR=path.join(tmp,'uploads');delete process.env.REDIS_URL;delete process.env.UPSTASH_REDIS_REST_URL;delete process.env.VERCEL;
const ds=require('../src/datastore'),{makeUserRecord}=require('../src/auth'),handler=require('../src/server');let browser,server;
(async()=>{
 const password=crypto.randomBytes(24).toString('hex');const user=await ds.insert('users',{...makeUserRecord('참조검토',password),role:'member'});
 server=http.createServer(handler);await new Promise(r=>server.listen(0,'127.0.0.1',r));const base='http://127.0.0.1:'+server.address().port;
 browser=await chromium.launch({headless:true,...(process.env.BROWSER_EXECUTABLE_PATH?{executablePath:process.env.BROWSER_EXECUTABLE_PATH}:{})});const context=await browser.newContext({viewport:{width:1440,height:1000}}),page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));await page.goto(base);await page.locator('#username').fill('참조검토');await page.locator('#password').fill(password);await page.locator('.login-btn').click();await page.locator('#main-section').waitFor({state:'visible'});
 page.setDefaultTimeout(5000);
 await page.click('#open-worklog-btn');
 await page.fill('#todo','업무');
 await page.click('#worklog-save-btn');
 await page.locator('#worklog-modal').waitFor({state:'hidden'});
 await page.reload();await page.locator('.todo-text-btn').first().waitFor();
 await page.evaluate(()=>{
   class Local {
    get processLocally(){return this.local}
    set processLocally(v){this.local=v}
    static async available(options){window.options=options;return window.availability}
    start(){window.speech=this;this.onstart()}
    stop(){this.onend()}
    abort(){window.aborted=true}
   }
   Object.defineProperty(window,'SpeechRecognition',{configurable:true,value:Local});
 });
 const field=page.locator('.todo-inline-input-row textarea, .section-entry-dialog textarea').filter({visible:true});
 const mic=page.locator('.voice-mic:visible');
 const speak=async isFinal=>page.evaluate(isFinal=>speech.onresult({results:[{0:{transcript:'웹 스퀘어 오 티 피'},isFinal}]}),isFinal);
 for(const width of [1440,390]){
   await page.setViewportSize({width,height:width===390?844:1000});
   if(width===1440)await page.locator('.todo-text-btn').first().press('F2');
   else await page.click('[data-worklog-field="todo"] .worklog-field-add');
   await field.fill('기존');
   await field.press('End');
   await page.evaluate(()=>{window.availability='unavailable';window.speech=null});
   await mic.click();
   await page.locator('.voice-status:visible').filter({hasText:'받아쓰기'}).waitFor();
   assert.equal(await page.evaluate(()=>window.speech),null);
   await page.evaluate(()=>window.availability='available');
   await mic.click();
   await page.waitForFunction(()=>window.speech?.processLocally && options.processLocally && speech.lang==='ko-KR');
   await speak(false);
   assert.equal(await field.inputValue(),'기존 웹스퀘어 OTP');
   await speak(true);
   await mic.click();
   assert.equal(await field.inputValue(),'기존 웹스퀘어 OTP');
   await page.click('.voice-undo');
   assert.equal(await field.inputValue(),'기존');
   await mic.click();
   await page.evaluate(()=>speech.onerror({error:'not-allowed'}));
   assert.equal(await field.inputValue(),'기존');
   await mic.click();await speak(true);await mic.click();
   await page.click('.composer-send:visible');
   await field.waitFor({state:'hidden'});
   await page.locator('.todo-text-btn').filter({hasText:'기존 웹스퀘어 OTP'}).first().waitFor();
 }
 await page.reload();
 await page.locator('.todo-text-btn').nth(1).waitFor();
 assert.deepEqual(await page.locator('.todo-text-btn').allTextContents(),Array(2).fill('기존 웹스퀘어 OTP'));
 assert.deepEqual(errors,[]);
 console.log('Dictation checks passed');
})().catch(e=>{console.error(e);process.exitCode=1;}).finally(async()=>{
 await browser?.close();if(server)await new Promise(r=>server.close(r));
 fs.rmSync(tmp,{recursive:true,force:true});
});
