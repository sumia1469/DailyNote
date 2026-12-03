const fs = require('fs').promises;
const path = require('path');
const cfg = require('./storage-config');
const dir = process.env.UPLOAD_DIR || path.join(__dirname,'../uploads');
module.exports = {
 async write(name,buffer) { if(cfg.mode()==='postgres') return require('./postgres-store').getStore().writeFile(name,buffer); if((cfg.mode()==='redis')) return require('./redis-store').command('SET','dailyNote:file:'+name,buffer.toString('base64')); await fs.mkdir(dir,{recursive:true});await fs.writeFile(path.join(dir,name),buffer); },
 async read(name) { if(cfg.mode()==='postgres') return require('./postgres-store').getStore().readFile(name); if((cfg.mode()==='redis')) {const v=await require('./redis-store').command('GET','dailyNote:file:'+name);if(v===null) return null;return Buffer.from(v,'base64');}try{return await fs.readFile(path.join(dir,name));}catch(e){if(e.code==='ENOENT')return null;throw e;} },
 async remove(name) { if(cfg.mode()==='postgres') return require('./postgres-store').getStore().removeFile(name); if((cfg.mode()==='redis')) return require('./redis-store').command('DEL','dailyNote:file:'+name);await fs.unlink(path.join(dir,name)).catch(e=>{if(e.code!=='ENOENT')throw e;}); }
};
