const cfg=require('./storage-config');
const {parseJsonBody,sendJson}=require('./utils');
const {createStore,storageError}=require('./postgres-store');
function portable(req) {
 return !process.env.VERCEL && process.env.DAILYNOTE_PORTABLE==='1'
   && req.socket?.remoteAddress==='127.0.0.1' && /^127\.0\.0\.1(?::\d+)?$/.test(req.headers.host||'');
}
async function router(req,res,auth) {
 res.setHeader?.('Cache-Control','no-store');
 if(auth.role!=='admin')return sendJson(res,403,{message:'저장소 설정은 관리자만 사용할 수 있습니다.'});
 const canConfigure=portable(req);
 if(req.method==='GET'){
  const saved=canConfigure?cfg.loadLocal():null;
  const current=cfg.mode();
  return sendJson(res,200,{mode:current,active:cfg.description[current],pending:saved?.mode||null,canConfigure});
 }
 if(req.method!=='POST')return sendJson(res,405,{message:'지원하지 않는 요청입니다.'});
 if(!canConfigure)return sendJson(res,403,{message:'운영 서버의 DB 접속 정보는 배포 환경에서만 설정할 수 있습니다.'});
 const body=await parseJsonBody(req)||{};
 if(!['test','save'].includes(body.action)||!['local','postgres'].includes(body.mode))return sendJson(res,400,{message:'저장소 종류와 작업을 확인해 주세요.'});
 if(body.mode==='local'){
  if(body.action!=='save'||body.confirm!==true)return sendJson(res,400,{message:'저장 위치 변경을 확인해 주세요.'});
  cfg.saveLocal({mode:'local'});
  return sendJson(res,200,{message:'다음 실행에 로컬 저장소를 사용합니다. 자료는 이동하지 않았습니다.'});
 }
 let store;
 try{
  if(typeof body.url!=='string'||body.url.length>4096)return sendJson(res,400,{message:'DB 연결 주소를 입력해 주세요.'});
  const url=cfg.validatePostgres(body.url);
  if(body.action==='save'&&body.confirm!==true)return sendJson(res,400,{message:'저장 위치 변경을 확인해 주세요.'});
  store=createStore(url);
  await store.prepare();
  const hasUsers=(await store.userCount())>0;
  // Keep the current store in service. Only the next local launch uses this choice.
  if(body.action==='save')cfg.saveLocal({mode:'postgres',url});
  return sendJson(res,200,{hasUsers,message:body.action==='test'
   ?'DB 연결과 스키마 준비를 확인했습니다.'
   :'다음 실행에 이 DB를 사용합니다. 기존 자료는 자동으로 이동하지 않습니다.'});
 }catch(error){
  return sendJson(res,400,{message:store?storageError(error).message:'PostgreSQL 연결 주소와 SSL 설정을 확인해 주세요.'});
 }finally{await store?.close().catch(()=>{});}
}
module.exports={router};
