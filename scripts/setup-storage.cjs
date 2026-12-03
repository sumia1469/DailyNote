const fs=require('node:fs'),path=require('node:path');
const cfg=require('../src/storage-config');
const {createStore,storageError}=require('../src/postgres-store');
async function prompts(work){
 const readline=require('node:readline/promises'),{Writable}=require('node:stream');
 let hidden=false;
 const output=new Writable({write(chunk,encoding,done){if(!hidden)process.stdout.write(chunk);done();}});
 const rl=readline.createInterface({input:process.stdin,output,terminal:process.stdin.isTTY});
 let closed=false;rl.on('close',()=>{closed=true;});
 const ask=label=>{if(closed)throw Error('저장소 설정이 취소되었습니다.');return rl.question(label);};
 const secret=async label=>{process.stdout.write(label);hidden=true;try{return await ask('');}finally{hidden=false;process.stdout.write('\n');}};
 try{return await work(ask,secret);}finally{rl.close();}
}
async function configure(dataDir,{force=false,file}={}){
 // Explicit recovery must work even if the saved settings cannot be read or validated.
 if(!force){
  const saved=cfg.loadLocal(file);
  if(saved)return saved;
  if(fs.existsSync(path.join(dataDir,'users.json'))||!process.stdin.isTTY)return {mode:'local'};
 }
 if(!process.stdin.isTTY)throw Error('터미널에서 저장소 설정을 열어 주세요.');
 return prompts(async(ask,secret)=>{
  console.log('\nDailyNote 저장소 설정\n1. 로컬 파일 (기본값, 인터넷·DB 불필요)\n2. PostgreSQL / Neon 연결');
  console.log('저장소를 바꿔도 기존 데이터는 옮기거나 삭제하지 않습니다.');
  while(true){
   const pick=(await ask('선택 [1/2, 기본 1]: ')).trim();
   if(!pick||pick==='1'){const v={mode:'local'};cfg.saveLocal(v,file);return v;}
   if(pick!=='2')continue;
   const address=(await secret('PostgreSQL 연결 주소 (입력 숨김, 비우면 선택으로 돌아가기): ')).trim();
   if(!address)continue;
   let store;
   try{
    const url=cfg.validatePostgres(address);
    store=createStore(url);await store.prepare();
    console.log('DB 연결 및 스키마 설치 완료.');
    const v={mode:'postgres',url};cfg.saveLocal(v,file);return v;
   }catch(error){console.error(store?storageError(error).message:'PostgreSQL URL 및 SSL 설정을 확인해 주세요.');}
   finally{await store?.close().catch(()=>{});}
  }
 });
}
async function postgresAdmin(store){
 await store.prepare();
 if(await store.userCount())return;
 if(!process.stdin.isTTY)throw Error('DB가 비어 있습니다. 터미널에서 관리자 계정을 먼저 만들어 주세요.');
 await prompts(async(ask,secret)=>{
  console.log('새 DB에 아직 사용자가 없습니다. 이전 데이터를 이어 쓰려면 먼저 백업을 확보하세요.');
  if((await ask('이 DB에 최초 관리자 계정을 만들까요? [y/N]: ')).trim().toLowerCase()!=='y')throw Error('최초 계정 등록을 취소했습니다.');
  let username;do{username=(await ask('관리자 아이디 (2~40자): ')).trim();}while(!/^[a-zA-Z0-9가-힣._-]{2,40}$/.test(username));
  for(;;){
   const password=await secret('비밀번호 (8~128자): '),confirmation=await secret('비밀번호 확인: ');
   if(password.length>=8&&password.length<=128&&password===confirmation){
    await store.initializeAdmin({username,password,permitEmpty:true});console.log('관리자 계정 등록 완료.');return;
   }
   console.log('길이 또는 비밀번호 확인이 일치하지 않습니다.');
  }
 });
}
async function schemaOnly(){
 if(cfg.mode()!=='postgres')throw Error('DAILYNOTE_STORAGE=postgres를 설정한 뒤 실행하세요.');
 const store=createStore(cfg.url());
 try{await store.prepare();console.log('DailyNote DB 연결, 스키마·테이블·컬럼 준비 완료. 기존 행은 변경하지 않았습니다.');}
 finally{await store.close();}
}
if(require.main===module)schemaOnly().catch(error=>{console.error(error.message);process.exitCode=1;});
module.exports={configure,postgresAdmin,schemaOnly};
