const {test}=require('node:test');
const assert=require('node:assert/strict');
const http=require('node:http'),{once}=require('node:events'),{Pool}=require('pg');
const connection=process.env.DAILYNOTE_TEST_PG_URL;
test('PostgreSQL installs the schema twice safely and runs login, data, files, backup and reset', {skip:!connection}, async()=>{
 const address=new URL(connection);
 assert.ok(['127.0.0.1','localhost'].includes(address.hostname)&&address.pathname.includes('test'),'Use a disposable loopback test database');
 const check=new Pool({connectionString:connection});
 let server,ds;
 try {
  const {rows}=await check.query("SELECT to_regnamespace('dailynote') AS existing");
  assert.equal(rows[0].existing,null,'Test needs a fresh database (no data is deleted)');
  process.env.DAILYNOTE_STORAGE='postgres';
  process.env.DAILYNOTE_POSTGRES_URL=connection;
  process.env.ADMIN_USERNAME='storage-admin';
  process.env.ADMIN_PASSWORD='dailynote-sample-password-01';
  delete process.env.DAILYNOTE_ALLOW_EMPTY_DB;
  delete process.env.VERCEL;
  const handler=require('../src/server');
  ds=require('../src/datastore');
  await Promise.all([ds.prepare(),ds.prepare()]);
  assert.equal((await check.query('SELECT count(*)::int AS n FROM dailynote.schema_migrations')).rows[0].n,1);
  const tables=(await check.query("SELECT table_name FROM information_schema.tables WHERE table_schema='dailynote'")).rows.map(x=>x.table_name);
  assert.deepEqual(tables.sort(),['backup_receipts','counters','deliveries','file_chunks','oauth_state','records','schema_migrations','sessions'].sort());
  server=http.createServer(handler);server.listen(0,'127.0.0.1');await once(server,'listening');
  const base='http://127.0.0.1:'+server.address().port;
  const call=async(path,method='GET',data,token)=>{
   const response=await fetch(base+path,{method,headers:{...(data?{'Content-Type':'application/json'}:{}),...(token?{Authorization:'Bearer '+token}:{})},...(data?{body:JSON.stringify(data)}:{})});
   const text=await response.text();let body;try{body=JSON.parse(text);}catch{body=text;}
   return {status:response.status,body};
  };
  assert.equal((await call('/api/settings')).status,503,'Do not silently bootstrap an empty production DB');
  await ds.initializeAdmin({username:process.env.ADMIN_USERNAME,password:process.env.ADMIN_PASSWORD,permitEmpty:true});
  assert.equal(await ds.initializeAdmin({username:'never-overwrite',password:'unused-example-password',permitEmpty:true}),false);
  const login=await call('/api/auth/login','POST',{username:process.env.ADMIN_USERNAME,password:process.env.ADMIN_PASSWORD});
  assert.equal(login.status,200);
  const token=login.body.token;
  const summary=await call('/api/admin/storage','GET',null,token);
  assert.deepEqual(summary.body,{mode:'postgres',active:'PostgreSQL / Neon',pending:null,canConfigure:false});
  assert.equal((await call('/api/admin/storage','POST',{mode:'local',action:'save',confirm:true},token)).status,403);
  const work=await call('/api/worklogs','POST',{workDate:'2026-12-03',todo:[{task:'합성 일지',checked:false,children:[]}]},token);
  assert.equal(work.status,201);
  const uploaded=await call('/api/upload','POST',{filename:'sample.txt',mime:'text/plain',data:Buffer.from('sample file').toString('base64')},token);
  assert.equal(uploaded.status,201);
  assert.equal((await call('/api/upload/'+uploaded.body.id,'GET',null,token)).body,'sample file');
  const before=await ds.findAll('users');
  const receipt={key:'synthetic:once'};
  assert.equal(await ds.commitBackup({work_logs:[{id:100,userId:login.body.userId,workDate:'2026-12-02'}]},receipt,null,[],before),true);
  assert.equal(await ds.commitBackup({},receipt,null,[],before),false);
  const next=await ds.insert('work_logs',{userId:login.body.userId});
  assert.equal(next.id,101);
  const generated=await call('/api/admin/users/'+login.body.userId+'/password-reset-link','POST',{},token);
  assert.equal(generated.status,201);
  const newPassword='dailynote-new-sample-only';
  const body={token:generated.body.token,password:newPassword,passwordConfirmation:newPassword};
  const attempts=await Promise.all([call('/api/auth/password-reset','POST',body),call('/api/auth/password-reset','POST',body)]);
  assert.deepEqual(attempts.map(x=>x.status).sort(),[200,400]);
  assert.equal((await call('/api/auth/me','GET',null,token)).status,401);
  const second=await call('/api/auth/login','POST',{username:process.env.ADMIN_USERNAME,password:newPassword});
  assert.equal(second.status,200);
  assert.equal((await call('/api/upload/'+uploaded.body.id,'GET',null,second.body.token)).body,'sample file');
  const connectionProbe=require('../src/postgres-store').createStore(connection);
  try {
   await connectionProbe.prepare();
   const stored=(await connectionProbe.findAll('files')).find(item=>item.id===uploaded.body.id);
   const bytes=await connectionProbe.readFile(stored.storedName+(stored.chunkCount?'.0':''));
   assert.deepEqual(bytes,Buffer.from('sample file'),'A fresh pool reads the same persistent attachment bytes');
  } finally {await connectionProbe.close();}
  process.env.DAILYNOTE_PORTABLE='1';
  const localSettings=await call('/api/admin/storage','GET',null,second.body.token);
  assert.equal(localSettings.body.canConfigure,true);
  const testDB=await call('/api/admin/storage','POST',{mode:'postgres',action:'test',url:connection},second.body.token);
  assert.equal(testDB.status,200);
  assert.equal(testDB.body.hasUsers,true);
  assert.equal(JSON.stringify(testDB.body).includes(connection),false);
  delete process.env.DAILYNOTE_PORTABLE;
  assert.equal(await ds.incrementOAuthAttempts('attempt:synthetic'),1);
  assert.equal(await ds.incrementOAuthAttempts('attempt:synthetic'),2);
  await ds.putOAuthCode('code:synthetic',{expiresAt:Date.now()+12000,sample:true});
  assert.equal((await ds.consumeOAuthCode('code:synthetic')).sample,true);
  assert.equal(await ds.consumeOAuthCode('code:synthetic'),null);
 }finally{
  if(server)await new Promise(resolve=>server.close(resolve));
  if(ds)await ds.close().catch(()=>{});
  await check.end();
 }
});
