const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname,'..');
const settingsPath = path.join(root,'data','.storage-settings.json');
const description = {local:'로컬 파일',postgres:'PostgreSQL / Neon',redis:'기존 Redis'};
function mode(env=process.env) {
 const explicit=env.DAILYNOTE_STORAGE;
 if(explicit!==undefined && !Object.hasOwn(description,explicit)) throw Error('저장소 설정은 local, postgres, redis 중 하나여야 합니다.');
 return explicit || (env.REDIS_URL||env.UPSTASH_REDIS_REST_URL?'redis':'local');
}
function url(env=process.env){return env.DAILYNOTE_POSTGRES_URL||env.DATABASE_URL||'';}
function validatePostgres(value){
 let parsed;
 try {parsed=new URL(value);} catch {throw Error('PostgreSQL 연결 주소를 확인해 주세요.');}
 if(!['postgres:','postgresql:'].includes(parsed.protocol)||!parsed.hostname||!parsed.username||!parsed.pathname.slice(1)||parsed.hash)throw Error('PostgreSQL 연결 주소를 확인해 주세요.');
 if([...parsed.searchParams.keys()].some(key=>!['sslmode','channel_binding','application_name'].includes(key)))throw Error('연결 주소에 지원하지 않는 옵션이 있습니다.');
 // Require certificate validation for Neon and avoid silently accepting an insecure option from a pasted URI.
 if(parsed.hostname.endsWith('.neon.tech')){
  if(!['require','verify-full'].includes(parsed.searchParams.get('sslmode')))throw Error('Neon 연결 주소에 sslmode=require 또는 verify-full이 필요합니다.');
  parsed.searchParams.set('sslmode','verify-full');
 }
 return parsed.toString();
}
function loadLocal(file=settingsPath) {
 try {
  const stat=fs.statSync(file);
  if(process.platform!=='win32' && (stat.mode&0o077)) throw Error('저장소 설정 파일은 소유자만 읽고 쓸 수 있어야 합니다.');
  const value=JSON.parse(fs.readFileSync(file,'utf8'));
  if(value.mode==='local')return {mode:'local'};
  if(value.mode==='postgres')return {mode:'postgres',url:validatePostgres(value.url)};
  throw Error('로컬 저장소 설정 파일을 확인해 주세요.');
 } catch(error){if(error.code==='ENOENT')return null;throw error;}
}
function saveLocal(value,file=settingsPath) {
 const record=value.mode==='local'?{mode:'local'}:value.mode==='postgres'?{mode:'postgres',url:validatePostgres(value.url)}:null;
 if(!record)throw Error('지원하지 않는 설치 저장소입니다.');
 const temp=file+'.'+require('node:crypto').randomUUID()+'.tmp';
 fs.mkdirSync(path.dirname(file),{recursive:true});
 try{fs.writeFileSync(temp,JSON.stringify(record),{flag:'wx',mode:0o600});fs.renameSync(temp,file);}
 finally{fs.rmSync(temp,{force:true});}
}
module.exports={mode,url,description,validatePostgres,loadLocal,saveLocal};
