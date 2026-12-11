const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const cfg=require('../src/storage-config');
test('defaults to offline JSON, retains explicit Redis, and never chooses an unrelated DATABASE_URL',()=>{
 assert.equal(cfg.mode({}),'local');
 assert.equal(cfg.mode({DATABASE_URL:'unused'}),'local');
 assert.equal(cfg.mode({REDIS_URL:'legacy'}),'redis');
 assert.equal(cfg.mode({DAILYNOTE_STORAGE:'postgres',REDIS_URL:'legacy'}),'postgres');
 assert.equal(cfg.mode({DAILYNOTE_STORAGE:'local',REDIS_URL:'legacy'}),'local');
 assert.throws(()=>cfg.mode({DAILYNOTE_STORAGE:'unknown'}),/저장소 설정/);
});
test('validates PostgreSQL and requires encrypted Neon connections',()=>{
 assert.throws(()=>cfg.validatePostgres('https://example.test'));
 assert.throws(()=>cfg.validatePostgres('postgresql://user@demo.neon.tech/db?sslmode=disable'));
 assert.doesNotThrow(()=>cfg.validatePostgres('postgresql://user@demo.neon.tech/db?sslmode=require'));
 assert.doesNotThrow(()=>cfg.validatePostgres('postgresql://user@127.0.0.1:5432/db'));
 assert.throws(()=>cfg.validatePostgres('postgresql://user@127.0.0.1:5432/db?sslkey=/private/key'));
});
test('portable preferences change only an owner-only settings file, leaving data untouched',()=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'dailynote-storage-config-'));
 try{
  const data=path.join(root,'users.json'),settings=path.join(root,'.settings.json');
  fs.writeFileSync(data,'[{"id":1,"username":"sample"}]');
  assert.equal(cfg.loadLocal(settings),null);
  assert.throws(()=>cfg.saveLocal({mode:'postgres',url:'invalid'},settings));
  cfg.saveLocal({mode:'local'},settings);
  assert.deepEqual(cfg.loadLocal(settings),{mode:'local'});
  cfg.saveLocal({mode:'postgres',url:'postgresql://sample:sample@localhost/example'},settings);
  assert.equal(cfg.loadLocal(settings).mode,'postgres');
  if(process.platform!=='win32')assert.equal(fs.statSync(settings).mode&0o777,0o600);
  cfg.saveLocal({mode:'local'},settings);
  assert.deepEqual(cfg.loadLocal(settings),{mode:'local'});
  assert.equal(fs.readFileSync(data,'utf8'),'[{"id":1,"username":"sample"}]');
 }finally{fs.rmSync(root,{recursive:true,force:true});}
});

test('explicit portable recovery skips unreadable saved settings; ordinary startup fails closed',async()=>{
 const {configure}=require('../scripts/setup-storage.cjs');
 const {spawnSync}=require('node:child_process');
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'dailynote-storage-recovery-'));
 const file=path.join(root,'.storage-settings.json');
 const cases=[['malformed JSON','{broken',0o600,/SyntaxError/],
  ['invalid URL','{"mode":"postgres","url":"not-a-url"}',0o600,/PostgreSQL 연결 주소/]];
 if(process.platform!=='win32')cases.push(['broad permissions','{"mode":"local"}',0o644,/소유자만/]);
 try{
  fs.writeFileSync(path.join(root,'users.json'),'[{"id":1}]');
  for(const [name,value,mode,error] of cases){
   fs.writeFileSync(file,value);fs.chmodSync(file,mode);
   await assert.rejects(configure(root,{file}),error,name);
   const result=spawnSync(process.execPath,['-e',`
    const {configure}=require('./scripts/setup-storage.cjs');
    configure(process.argv[1],{force:true,file:process.argv[2]}).catch(error=>{
     console.log(error.message);process.exitCode=1;
    });
   `,root,file],{cwd:path.join(__dirname,'..'),stdio:['ignore','pipe','pipe'],encoding:'utf8',timeout:5000});
   assert.ifError(result.error);
   assert.equal(result.status,1,name);
   assert.match(result.stdout,/터미널에서 저장소 설정을 열어 주세요/,name);
   assert.equal(fs.readFileSync(file,'utf8'),value,name);
  }
  assert.equal(fs.readFileSync(path.join(root,'users.json'),'utf8'),'[{"id":1}]');
 }finally{fs.rmSync(root,{recursive:true,force:true});}
});
