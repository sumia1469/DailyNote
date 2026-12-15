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
   assert.equal(await page.getByText('동의하고 한 번 사용').count(),0);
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
   const permission=page.getByRole('dialog',{name:'마이크 접근 확인'});
   await permission.waitFor();
   assert.ok(await permission.evaluate(el=>el.offsetWidth<=innerWidth));
   if(width===1440){
    await page.evaluate(()=>{
     navigator.mediaDevices.getUserMedia=async options=>{
      window.constraints=options;
      window.audioContext=new AudioContext();
      return window.probe=audioContext.createMediaStreamDestination().stream;
     };
    });
    await permission.getByText('마이크 권한 요청').click();
    assert.deepEqual(await page.evaluate(()=>window.constraints),{audio:true,video:false});
    await permission.getByText('음성 입력 다시 시도').waitFor();
    assert.deepEqual(await page.evaluate(()=>probe.getTracks().map(t=>[t.kind,t.readyState])),[['audio','ended']]);
    await page.evaluate(()=>audioContext.close());
   }else{
    await page.evaluate(()=>navigator.mediaDevices.getUserMedia=()=>Promise.reject(new DOMException('blocked','NotAllowedError')));
    await permission.getByText('마이크 권한 요청').click();
    await permission.getByText('권한 다시 요청').waitFor();
   }
   await permission.getByText('닫기').click();
   await permission.waitFor({state:'hidden'});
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
 // Intercept all requests in this isolated page. No traffic goes to production.
 const mock=await browser.newPage({viewport:{width:390,height:844}});
 mock.setDefaultTimeout(3000);
 await mock.route('**/*',route=>route.fulfill({contentType:'text/html',body:'<main><textarea></textarea><footer><button></button></footer></main>'}));
 await mock.goto('https://dailynote-rose.vercel.app/');
 await mock.addScriptTag({path:path.join(__dirname,'../public/todo-dictation.js')});
 await mock.evaluate(()=>{
   window.AppIcons={make:()=>document.createElement('span')};
   Object.defineProperty(window,'SpeechRecognition',{value:undefined});
   Object.defineProperty(window,'webkitSpeechRecognition',{configurable:true,value:class {
    start(){window.activeSpeech=this;this.onstart()}
    abort(){}
   }});
   TodoDictation.attach(document.querySelector('main'),document.querySelector('textarea'),document.querySelector('footer'),document.querySelector('button'));
 });
 await mock.click('.voice-mic');
 assert.equal(await mock.evaluate(()=>!!window.activeSpeech),false);
 await mock.getByText('동의하고 한 번 사용').click();
 assert.equal(await mock.evaluate(()=>activeSpeech.lang),'ko-KR');
 await mock.evaluate(()=>{
   activeSpeech.onresult({results:[{0:{transcript:'업무 확인'},isFinal:true}]});
   activeSpeech.onend();
   window.activeSpeech=null;
 });
 assert.equal(await mock.inputValue('textarea'),'업무 확인');
 await mock.click('.voice-mic');
 assert.equal(await mock.evaluate(()=>!!window.activeSpeech),false);
 await mock.getByText('동의하고 한 번 사용').click();
 await mock.evaluate(()=>{
   activeSpeech.onerror({error:'not-allowed'});
   window.activeSpeech=null;
   navigator.mediaDevices.getUserMedia=async()=>({getTracks:()=>[{stop(){window.released=true}}]});
 });
 await mock.getByText('마이크 권한 요청').click();
 await mock.getByText('음성 입력 다시 시도').click();
 assert.equal(await mock.evaluate(()=>released&&!activeSpeech),true);
 await mock.getByText('동의하고 한 번 사용').waitFor();
 await mock.evaluate(()=>delete window.webkitSpeechRecognition);
 await mock.click('.voice-mic');
 assert.equal(await mock.getByText('동의하고 한 번 사용').count(),0);
 assert.equal(await mock.inputValue('textarea'),'업무 확인');
 await mock.close();
 console.log('Dictation checks passed');
})().catch(e=>{console.error(e);process.exitCode=1;}).finally(async()=>{
 await browser?.close();if(server)await new Promise(r=>server.close(r));
 fs.rmSync(tmp,{recursive:true,force:true});
});
