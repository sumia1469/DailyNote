const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const { once } = require('node:events');

const dir = fs.mkdtempSync(path.join(os.tmpdir(),'dailynote-reset-test-'));
process.env.DATA_DIR = path.join(dir,'data');
process.env.UPLOAD_DIR = path.join(dir,'uploads');
delete process.env.VERCEL;
delete process.env.REDIS_URL;
delete process.env.UPSTASH_REDIS_REST_URL;
const redisTestUrl = process.env.PASSWORD_RESET_TEST_REDIS_URL;
if (redisTestUrl) {
 const target = new URL(redisTestUrl);
 if (target.protocol !== 'redis:' || target.hostname !== '127.0.0.1' || Number(target.port) <= 1024 || Number(target.port) === 6379)
  throw Error('Use an isolated loopback Redis on a non-default port.');
 process.env.REDIS_URL = redisTestUrl;
}
const handler = require('../src/server');
const ds = require('../src/datastore');
const { makeUserRecord } = require('../src/auth');
const server = http.createServer(handler);
const initial = 'synthetic-passphrase-01';
let base, owner, member, inactive, managerLogin, memberLogin, adminLogin;
before(async () => {
 if (redisTestUrl && Number(await ds.command('DBSIZE'))) throw Error('Use an empty disposable Redis instance.');
 owner = await ds.insert('users',{...makeUserRecord('sample-owner',initial),role:'admin'});
 member = await ds.insert('users',{...makeUserRecord('sample-member',initial),role:'member',approval:'approved',active:true});
 inactive = await ds.insert('users',{...makeUserRecord('sample-inactive',initial),role:'member',approval:'pending',active:false});
 await ds.insert('users',{...makeUserRecord('sample-delegate',initial),role:'member',permissions:{users:true}});
 server.listen(0,'127.0.0.1');
 await once(server,'listening');
 base = 'http://127.0.0.1:'+server.address().port;
 adminLogin = (await login(owner.username)).data.token;
 memberLogin = (await login(member.username)).data.token;
 managerLogin = (await login('sample-delegate')).data.token;
});
after(async () => {
 await new Promise(resolve=>server.close(resolve));
 if (redisTestUrl) await ds.close();
 fs.rmSync(dir,{recursive:true,force:true});
});
async function req(route,options={}) {
 const {method='POST',body,session} = options;
 const response = await fetch(base+route,{method,headers:{
   ...(body ? {'Content-Type':'application/json'} : {}),
   ...(session ? {'Authorization':'Bearer '+session} : {})
 },...(body ? {body:JSON.stringify(body)} : {})});
 const data=await response.json();
 return {status:response.status,data,headers:response.headers};
}
const login=(username,password=initial)=>req('/api/auth/login',{body:{username,password}});
const route=id=>'/api/admin/users/'+id+'/password-reset-link';
const issue=(id,session=adminLogin)=>req(route(id),{session,body:{}});
const redeem=(token,password='synthetic-new-passphrase',confirmation=password)=>req('/api/auth/password-reset',{body:{token,password,passwordConfirmation:confirmation}});

test('administrator alone issues links for active approved accounts; stored value is hashed and private',async()=>{
 assert.equal((await req(route(member.id),{body:{}})).status,401);
 assert.equal((await issue(member.id,memberLogin)).status,403);
 assert.equal((await issue(member.id,managerLogin)).status,403);
 assert.equal((await issue(inactive.id)).status,409);
 assert.equal((await issue(9999)).status,404);
 const issued=await issue(member.id);
 assert.equal(issued.status,201);
 assert.equal(issued.headers.get('cache-control'),'no-store');
 const user=await ds.findOne('users',u=>u.id===member.id);
 assert.match(user.resetLinkDigest,/^[0-9a-f]{64}$/);
 assert.notEqual(user.resetLinkDigest,issued.data.token);
 assert.equal(user.resetLinkExpiresAt,Date.parse(issued.data.expiresAt));
 const listed=(await req('/api/admin/users',{method:'GET',session:adminLogin})).data.find(u=>u.id===member.id);
 assert.equal(listed.resetLinkDigest,undefined);
 assert.equal(listed.resetLinkExpiresAt,undefined);
 assert.equal((await req('/api/auth/me',{method:'GET',session:memberLogin})).status,200);
});

test('replacement, expiry, invalid input and account status never set a password',async()=>{
 const first=(await issue(member.id)).data.token;
 const second=(await issue(member.id)).data.token;
 assert.equal((await redeem(first)).status,400);
 assert.equal((await redeem(second,'short')).status,400);
 assert.equal((await redeem(second,'long-enough-example','does-not-match')).status,400);
 await ds.update('users',member.id,{resetLinkExpiresAt:Date.now()-1});
 assert.deepEqual((await redeem(second)).data,(await redeem('1.'+'a'.repeat(43))).data);
 const third=(await issue(member.id)).data.token;
 await ds.update('users',member.id,{active:false});
 assert.equal((await redeem(third)).status,400);
 await ds.update('users',member.id,{active:true});
 assert.equal((await login(member.username)).status,200);
});

test('redeeming once under concurrency logs out only the affected account',async()=>{
 const issued=await issue(member.id);
 const responses=await Promise.all([redeem(issued.data.token),redeem(issued.data.token)]);
 assert.deepEqual(responses.map(r=>r.status).sort(),[200,400]);
 assert.equal(responses[0].headers.get('cache-control'),'no-store');
 const success=responses.find(r=>r.status===200).data;
 assert.equal(success.username,member.username);
 assert.equal(success.token,undefined);
 assert.equal((await req('/api/auth/me',{method:'GET',session:memberLogin})).status,401);
 assert.equal((await req('/api/auth/me',{method:'GET',session:adminLogin})).status,200);
 assert.equal((await login(member.username)).status,401);
 assert.equal((await login(member.username,'synthetic-new-passphrase')).status,200);
 assert.equal((await redeem(issued.data.token)).status,400);
 const entries=await ds.findAll('audit_logs');
 assert.ok(entries.some(row=>row.path==='/api/auth/password-reset'&&row.status===200&&row.userId===member.id));
 assert.ok(!JSON.stringify(entries).includes(issued.data.token));
});
