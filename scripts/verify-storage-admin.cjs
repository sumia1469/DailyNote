const fs=require('node:fs'), os=require('node:os'), path=require('node:path'), http=require('node:http');
const {once}=require('node:events'), assert=require('node:assert/strict');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE_PATH||'playwright');
const root=fs.mkdtempSync(path.join(os.tmpdir(),'dailynote-storage-ui-'));
delete process.env.VERCEL;
process.env.DAILYNOTE_STORAGE='local';
process.env.DAILYNOTE_PORTABLE='1';
process.env.DATA_DIR=path.join(root,'data');
process.env.UPLOAD_DIR=path.join(root,'uploads');
const ds=require('../src/datastore'),{makeUserRecord}=require('../src/auth');
const server=http.createServer(require('../src/server'));
(async()=>{
 let browser;
 try {
  await ds.insert('users',{...makeUserRecord('sample-storage','sample-storage-password'),role:'admin'});
  server.listen(0,'127.0.0.1');await once(server,'listening');
  const base='http://127.0.0.1:'+server.address().port;
  browser=await chromium.launch({headless:true,...(process.env.BROWSER_EXECUTABLE_PATH?{executablePath:process.env.BROWSER_EXECUTABLE_PATH}:{}),args:['--no-sandbox']});
  for(const viewport of [{width:1440,height:1000},{width:390,height:844}]){
   const page=await browser.newPage({viewport});
   page.setDefaultTimeout(12000);
   const errors=[];page.on('pageerror',error=>errors.push(error.message));
   await page.goto(base);await page.locator('#username').fill('sample-storage');await page.locator('#password').fill('sample-storage-password');
   await page.getByRole('button',{name:'로그인',exact:true}).click();await page.locator('#main-section').waitFor({state:'visible'});
   await page.goto(base+'/admin.html');await page.locator('#admin-menu-toggle').click();
   await page.getByRole('button',{name:'저장소 설정',exact:true}).click();
   await page.getByText('현재 연결: 로컬 파일',{exact:false}).waitFor();
   assert.equal(await page.locator('#storage-url').isVisible(),false);
   await page.locator('#storage-mode').selectOption('postgres');
   assert.equal(await page.locator('#storage-url').getAttribute('type'),'password');
   await page.locator('#storage-url').fill('invalid');
   await page.getByRole('button',{name:'연결 테스트 및 스키마 준비'}).click();
   await page.locator('#storage-config-message').getByText('PostgreSQL 연결 주소와 SSL 설정을 확인해 주세요.').waitFor();
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
   // Only exercising the confirmation guard, not saving any local or real database configuration.
   await page.locator('#storage-mode').selectOption('local');
   await page.getByRole('button',{name:'다음 실행에 적용'}).click();
   await page.getByText('기존 자료가 자동 이전되지 않음을 확인해 주세요.').waitFor();
   assert.deepEqual(errors,[]);
   await page.close();
   console.log('Storage admin browser PASS '+viewport.width+'×'+viewport.height);
  }
 }finally{await browser?.close();await new Promise(resolve=>server.close(resolve));fs.rmSync(root,{recursive:true,force:true});}
})().catch(error=>{console.error(error);process.exitCode=1;});
