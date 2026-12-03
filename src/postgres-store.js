const fs=require('node:fs');
const path=require('node:path');
const crypto=require('node:crypto');
const {isDeepStrictEqual}=require('node:util');
const cfg=require('./storage-config');
const schema=fs.readFileSync(path.join(__dirname,'postgres-schema.sql'),'utf8');
const specs={
 schema_migrations:'version,installed_at',records:'collection,id,payload',
 counters:'collection,last_id',deliveries:'collection,delivery_key',backup_receipts:'receipt_key,payload',
 sessions:'token,expires_at,payload',file_chunks:'name,content',oauth_state:'state_key,expires_at,payload'
};
function storageError(original) {
 const error=new Error('PostgreSQL 저장소에 연결하거나 설치하지 못했습니다. 연결 주소, SSL, 데이터베이스 권한을 확인해 주세요.');
 if(original?.code==='DAILYNOTE_EMPTY_DB'||original?.code==='DAILYNOTE_SCHEMA_VERSION')return original;
 error.code='DAILYNOTE_STORAGE_UNAVAILABLE';
 return error;
}
function createStore(connection, poolOverride) {
 const pool=poolOverride || new (require('pg').Pool)({connectionString:cfg.validatePostgres(connection),max:3,connectionTimeoutMillis:6500,idleTimeoutMillis:7000});
 pool.on?.('error',()=>console.error('DailyNote PostgreSQL idle connection error'));
 let schemaReady, ready,lastCleanup=0;
 const read=(query,values=[])=>pool.query(query,values);
 const one=async(db,query,values=[]) => (await db.query(query,values)).rows[0];
 const write=async action=>{
  const db=await pool.connect();
  try{
   await db.query('BEGIN');
   // Serialize mutations across Vercel instances, matching the Redis/JSON seat and reset guarantees.
   await db.query('SELECT pg_advisory_xact_lock(174981213,1)');
   const result=await action(db);
   await db.query('COMMIT');return result;
  }catch(e){await db.query('ROLLBACK').catch(()=>{});throw e;}
  finally{db.release();}
 };
 const rows=async(db,name)=>(await db.query('SELECT payload FROM dailynote.records WHERE collection=$1 ORDER BY id',[name])).rows.map(x=>x.payload);
 const readById=async(db,name,id)=>(await one(db,'SELECT payload FROM dailynote.records WHERE collection=$1 AND id=$2',[name,id]))?.payload||null;
 const put=async(db,name,record)=>{
  await db.query('INSERT INTO dailynote.records(collection,id,payload) VALUES ($1,$2,$3) ON CONFLICT (collection,id) DO UPDATE SET payload=excluded.payload',[name,record.id,JSON.stringify(record)]);
  return record;
 };
 const ids=async(db,name,count)=>{
  if(!Number.isSafeInteger(count)||count<0)throw Error('Invalid record count');
  if(!count)return [];
  const v=await one(db,`INSERT INTO dailynote.counters(collection,last_id)
    VALUES ($1, (SELECT COALESCE(MAX(id),0) FROM dailynote.records WHERE collection=$1)+$2::bigint)
    ON CONFLICT(collection) DO UPDATE SET last_id=GREATEST(dailynote.counters.last_id, (SELECT COALESCE(MAX(id),0) FROM dailynote.records WHERE collection=$1))+$2::bigint
    RETURNING last_id`,[name,count]);
  const end=Number(v.last_id);
  if(!Number.isSafeInteger(end))throw Error('Record IDs exhausted');
  return Array.from({length:count},(_,i)=>end-count+i+1);
 };
 const prepare=()=>schemaReady ||= write(async db=>{
  const exists=await one(db,"SELECT to_regclass('dailynote.schema_migrations') AS existing");
  const version=exists.existing?(await one(db,'SELECT MAX(version) AS version FROM dailynote.schema_migrations')).version:null;
  if(version!==null && version!==1)throw Object.assign(Error('이 DB는 다른 버전의 DailyNote에서 설치되었습니다.'),{code:'DAILYNOTE_SCHEMA_VERSION'});
  if(version===null)await db.query(schema);
  for(const [table,columns] of Object.entries(specs))await db.query(`SELECT ${columns} FROM dailynote.${table} LIMIT 0`);
  if(version===null)await db.query('INSERT INTO dailynote.schema_migrations (version) VALUES (1)');
 }).catch(error=>{schemaReady=null;throw storageError(error);});
 const initializeAdmin=async({username,password,permitEmpty=false}={})=>{
  await prepare();
  return write(async db=>{
   if(await one(db,"SELECT id FROM dailynote.records WHERE collection='users' LIMIT 1"))return false;
   if(!permitEmpty||!(/^[a-zA-Z0-9가-힣._-]{2,40}$/.test(username||''))||typeof password!=='string'||password.length<8||password.length>128){
    throw Object.assign(Error('기존 사용자가 없는 DB입니다. 처음 설치 또는 백업 복원을 먼저 진행해 주세요.'),{code:'DAILYNOTE_EMPTY_DB'});
   }
   const record={...require('./auth').makeUserRecord(username,password),role:'admin',active:true,approval:'approved',createdAt:new Date().toISOString()};
   await put(db,'users',{...record,id:(await ids(db,'users',1))[0]});
   return true;
  });
 };
 const add=async(db,name,record)=>{
  const item={...record,id:(await ids(db,name,1))[0]};
  if(name==='users'){
   const existing=await rows(db,'users');
   if(existing.some(u=>u.username===item.username))throw Object.assign(Error('이미 사용 중인 아이디입니다.'),{code:'DAILYNOTE_DUPLICATE_USER'});
   require('./license').assertSeatChange(existing,null,item);
  }
  return put(db,name,item);
 };
 const update=async(name,id,updates,expected={},validUntil=null)=>write(async db=>{
  const before=await readById(db,name,id);
  if(!before||Object.entries(expected).some(([key,v])=>(before[key]??null)!==v)||(validUntil!==null&&Date.now()>=validUntil))return null;
  const next={...before,...updates,id};
  if(name==='users'){
   const existing=await rows(db,name);
   if(existing.some(u=>u.id!==id&&u.username===next.username))throw Object.assign(Error('이미 사용 중인 아이디입니다.'),{code:'DAILYNOTE_DUPLICATE_USER'});
   require('./license').assertSeatChange(existing,before,next);
  }
  return put(db,name,next);
 });
 const mark=async(db,name,key)=>Boolean((await db.query('INSERT INTO dailynote.deliveries(collection,delivery_key) VALUES($1,$2) ON CONFLICT DO NOTHING',[name,key])).rowCount);
 return {
  close:()=>pool.end(), prepare, initializeAdmin,
  initialize:()=>ready ||= initializeAdmin({username:process.env.ADMIN_USERNAME,password:process.env.ADMIN_PASSWORD,permitEmpty:process.env.DAILYNOTE_ALLOW_EMPTY_DB==='1'}).catch(error=>{ready=null;throw storageError(error);}),
  userCount:async()=>Number((await read("SELECT count(*) AS n FROM dailynote.records WHERE collection='users'")).rows[0].n),
  findAll:name=>rows(pool,name),findOne:async(name,predicate)=>(await rows(pool,name)).find(predicate),
  insert:(name,record)=>write(db=>add(db,name,record)), update,
  remove:async(name,id)=>write(async db=>Boolean((await db.query('DELETE FROM dailynote.records WHERE collection=$1 AND id=$2',[name,id])).rowCount)),
  updateUserIfCurrent:(id,changes,expected,deadline)=>update('users',id,changes,expected,deadline),
  reserveIds:(name,count)=>write(db=>ids(db,name,count)),
  hasAnyDelivery:async(name,keys)=>keys.length>0&&Boolean((await read('SELECT 1 FROM dailynote.deliveries WHERE collection=$1 AND delivery_key=ANY($2::text[]) LIMIT 1',[name,keys])).rowCount),
  insertOnce:(name,key,record)=>write(async db=>{
   if(!await mark(db,name,key))return null;
   return add(db,name,record);
  }),
  notificationHistory:async()=>(await read("SELECT delivery_key FROM dailynote.deliveries WHERE collection='notifications' ORDER BY delivery_key")).rows.map(({delivery_key:key})=>{
   const split=key.lastIndexOf(':');return{id:Number.parseInt(crypto.createHash('sha256').update(key).digest('hex').slice(0,13),16),releaseId:key.slice(0,split),userId:key.slice(split+1)==='shared'?0:Number(key.slice(split+1))};
  }),
  commitBackup:(entries,receipt,settings,deliveries,expectedUsers)=>write(async db=>{
   const claimed=await db.query('INSERT INTO dailynote.backup_receipts VALUES ($1,$2) ON CONFLICT DO NOTHING',[receipt.key,JSON.stringify(receipt)]);
   if(!claimed.rowCount)return false;
   if(expectedUsers&&!isDeepStrictEqual(await rows(db,'users'),[...expectedUsers].sort((a,b)=>a.id-b.id)))throw Error('사용자 정보가 변경되었습니다. 다시 시도하세요.');
   for(const [name,data] of Object.entries(entries))for(const item of data)await put(db,name,item);
   if(settings)await put(db,'site_settings',{...settings,id:1});
   for(const entry of deliveries)await mark(db,'notifications',entry.key);
   return true;
  }),
  appendAudit:(entry,limit,days)=>write(async db=>{
   await add(db,'audit_logs',entry);
   await db.query("DELETE FROM dailynote.records WHERE collection='audit_logs' AND payload->>'at' < $1",[new Date(Date.now()-days*86400000).toISOString()]);
   await db.query("DELETE FROM dailynote.records WHERE collection='audit_logs' AND id IN(SELECT id FROM dailynote.records WHERE collection='audit_logs' ORDER BY id DESC OFFSET $1)",[limit]);
  }),
  insertSession:async record=>{await read('INSERT INTO dailynote.sessions VALUES($1,$2,$3)',[crypto.createHash('sha256').update(record.token).digest('hex'),record.expiresAt,JSON.stringify({...record,token:undefined})]);return record;},
  findSessionByToken:async token=>(await one(pool,'SELECT payload FROM dailynote.sessions WHERE token=$1 AND expires_at>now()',[crypto.createHash('sha256').update(token).digest('hex')]))?.payload,
  deleteExpiredSessions:async()=>{if(Date.now()-lastCleanup>=300000){lastCleanup=Date.now();await read('DELETE FROM dailynote.sessions WHERE expires_at<=now()');await read('DELETE FROM dailynote.oauth_state WHERE expires_at<=now()');}},
  writeFile:async(name,buffer)=>{await read('INSERT INTO dailynote.file_chunks VALUES($1,$2) ON CONFLICT(name) DO UPDATE SET content=excluded.content',[name,buffer]);},
  readFile:async name=>(await one(pool,'SELECT content FROM dailynote.file_chunks WHERE name=$1',[name]))?.content||null,
  removeFile:async name=>{await read('DELETE FROM dailynote.file_chunks WHERE name=$1',[name]);},
  putOAuthCode:(key,value)=>read('INSERT INTO dailynote.oauth_state VALUES($1,$2,$3)',[key,new Date(value.expiresAt),JSON.stringify(value)]),
  consumeOAuthCode:async key=>(await one(pool,'DELETE FROM dailynote.oauth_state WHERE state_key=$1 AND expires_at>now() RETURNING payload',[key]))?.payload||null,
  incrementOAuthAttempts:async key=>Number((await one(pool,`INSERT INTO dailynote.oauth_state VALUES ($1,now()+interval '10 minutes','1'::jsonb)
   ON CONFLICT (state_key) DO UPDATE SET payload=CASE WHEN dailynote.oauth_state.expires_at<=now() THEN '1'::jsonb ELSE to_jsonb((dailynote.oauth_state.payload::text)::integer+1) END,
   expires_at=CASE WHEN dailynote.oauth_state.expires_at<=now() THEN now()+interval '10 minutes' ELSE dailynote.oauth_state.expires_at END RETURNING payload`,[key])).payload)
 };
}
let instance;
module.exports={createStore,getStore:()=>instance ||= createStore(cfg.url()),storageError};
