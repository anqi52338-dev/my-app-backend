'use strict';
// Independent Rose Phone service. It never opens the private app's home.db.
const http=require('node:http');
const fs=require('node:fs');
const path=require('node:path');
const crypto=require('node:crypto');
const {DatabaseSync}=require('node:sqlite');
const port=Number(process.env.ROSE_PORT||3101);
const dataDir=process.env.ROSE_DATA||path.join(__dirname,'data');
const origins=new Set([process.env.ROSE_ORIGIN||'https://anqi52338-dev.github.io','https://appassets.androidplatform.net']);
const invite=process.env.ROSE_INVITE||'';
if(!invite||invite.length<24)throw Error('ROSE_INVITE must be configured');
fs.mkdirSync(dataDir,{recursive:true,mode:0o700});
const db=new DatabaseSync(path.join(dataDir,'rose.db'));
db.exec(`PRAGMA journal_mode=WAL;
CREATE TABLE IF NOT EXISTS accounts(id INTEGER PRIMARY KEY,username TEXT NOT NULL UNIQUE,salt TEXT NOT NULL,hash TEXT NOT NULL,created INTEGER NOT NULL,daily_limit INTEGER NOT NULL DEFAULT 100);
CREATE TABLE IF NOT EXISTS sessions(hash TEXT PRIMARY KEY,user_id INTEGER NOT NULL,expires INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS snapshots(user_id INTEGER PRIMARY KEY,revision INTEGER NOT NULL,payload TEXT NOT NULL,updated INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS events(id INTEGER PRIMARY KEY AUTOINCREMENT,user_id INTEGER NOT NULL,kind TEXT NOT NULL,payload TEXT NOT NULL,created INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS usage(user_id INTEGER NOT NULL,day TEXT NOT NULL,used INTEGER NOT NULL,PRIMARY KEY(user_id,day));
CREATE INDEX IF NOT EXISTS events_user_id ON events(user_id,id);`);
const fail=(code,message)=>Object.assign(Error(message),{code});
const digest=x=>crypto.createHash('sha256').update(x).digest('hex');
const equal=(a,b)=>{const x=Buffer.from(a),y=Buffer.from(b);return x.length===y.length&&crypto.timingSafeEqual(x,y)};
const attempts=new Map();
function throttle(req){const ip=req.socket.remoteAddress||'unknown',now=Date.now(),recent=(attempts.get(ip)||[]).filter(t=>t>now-600000);if(recent.length>=12)throw fail(429,'尝试过于频繁');recent.push(now);attempts.set(ip,recent)}
function headers(req){return {'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','Access-Control-Allow-Origin':req.headers.origin&&origins.has(req.headers.origin)?req.headers.origin:'null','Vary':'Origin','Access-Control-Allow-Headers':'Authorization, Content-Type','Access-Control-Allow-Methods':'GET, POST, PUT, OPTIONS'};}
function json(req,res,code,obj){res.writeHead(code,headers(req));res.end(JSON.stringify(obj));}
function body(req){return new Promise((resolve,reject)=>{let size=0,parts=[];req.on('data',c=>{size+=c.length;if(size>2_000_000){reject(fail(413,'数据过大'));req.destroy()}else parts.push(c)});req.on('end',()=>{try{resolve(JSON.parse(Buffer.concat(parts).toString('utf8')))}catch{reject(fail(400,'JSON 格式错误'))}});req.on('error',reject)})}
function auth(req){const token=/^Bearer ([a-f0-9]{64})$/.exec(req.headers.authorization||'')?.[1];if(!token)throw fail(401,'请登录');const row=db.prepare('SELECT user_id FROM sessions WHERE hash=? AND expires>?').get(digest(token),Date.now());if(!row)throw fail(401,'登录已过期');return row.user_id}
function session(req,res,id){const token=crypto.randomBytes(32).toString('hex');db.prepare('INSERT INTO sessions VALUES(?,?,?)').run(digest(token),id,Date.now()+30*86400000);json(req,res,200,{token})}
async function route(req,res){
 if(req.headers.origin&&!origins.has(req.headers.origin))throw fail(403,'来源不允许');
 if(req.method==='OPTIONS'){res.writeHead(204,headers(req));return res.end()}
 const pathname=new URL(req.url,'http://127.0.0.1').pathname;
 if(pathname==='/health'&&req.method==='GET')return json(req,res,200,{ok:true});
 if(pathname==='/auth/register'&&req.method==='POST'){
  throttle(req);
  const x=await body(req);if(typeof x.username!=='string'||!/^[a-zA-Z0-9_]{3,32}$/.test(x.username)||typeof x.password!=='string'||x.password.length<12||x.password.length>128||!equal(String(x.invite||''),invite))throw fail(400,'注册信息无效');
  const salt=crypto.randomBytes(16).toString('hex'),hash=crypto.scryptSync(x.password,salt,64).toString('hex');
  try{const out=db.prepare('INSERT INTO accounts(username,salt,hash,created) VALUES(?,?,?,?)').run(x.username,salt,hash,Date.now());return session(req,res,Number(out.lastInsertRowid))}catch(e){if(String(e).includes('UNIQUE'))throw fail(409,'账号已存在');throw e}
 }
 if(pathname==='/auth/login'&&req.method==='POST'){
  throttle(req);
  const x=await body(req),row=typeof x.username==='string'?db.prepare('SELECT * FROM accounts WHERE username=?').get(x.username):null;
  if(!row||typeof x.password!=='string'||!equal(crypto.scryptSync(x.password,row.salt,64).toString('hex'),row.hash))throw fail(401,'账号或密码错误');
  return session(req,res,row.id);
 }
 const user=auth(req);
 if(pathname==='/me'&&req.method==='GET'){const row=db.prepare('SELECT id,username,created FROM accounts WHERE id=?').get(user);return json(req,res,200,row)}
 if(pathname==='/quota'&&req.method==='GET'){const day=new Date().toISOString().slice(0,10),limit=db.prepare('SELECT daily_limit FROM accounts WHERE id=?').get(user).daily_limit,used=db.prepare('SELECT used FROM usage WHERE user_id=? AND day=?').get(user,day)?.used||0;return json(req,res,200,{day,limit,used,remaining:Math.max(0,limit-used)})}
 if(pathname==='/snapshot'&&req.method==='GET'){const row=db.prepare('SELECT revision,payload,updated FROM snapshots WHERE user_id=?').get(user);return json(req,res,200,row?{revision:row.revision,data:JSON.parse(row.payload),updated:row.updated}:{revision:0,data:null})}
 if(pathname==='/snapshot'&&req.method==='PUT'){
  const x=await body(req);if(!Number.isSafeInteger(x.revision)||x.revision<0||!x.data||typeof x.data!=='object')throw fail(400,'存档格式错误');
  const row=db.prepare('SELECT revision FROM snapshots WHERE user_id=?').get(user),revision=row?.revision||0;
  if(x.revision!==revision)throw fail(409,'存档已在其他设备更改');
  const next=revision+1,now=Date.now();db.prepare('INSERT INTO snapshots(user_id,revision,payload,updated) VALUES(?,?,?,?) ON CONFLICT(user_id) DO UPDATE SET revision=excluded.revision,payload=excluded.payload,updated=excluded.updated').run(user,next,JSON.stringify(x.data),now);
  return json(req,res,200,{revision:next,updated:now});
 }
 if(pathname==='/events'&&req.method==='GET'){const after=Math.max(0,Number(new URL(req.url,'http://x').searchParams.get('after'))||0);if(!Number.isSafeInteger(after))throw fail(400,'游标无效');const events=db.prepare('SELECT id,kind,payload,created FROM events WHERE user_id=? AND id>? ORDER BY id LIMIT 100').all(user,after).map(e=>({...e,payload:JSON.parse(e.payload)}));return json(req,res,200,{events})}
 if(pathname==='/events'&&req.method==='POST'){
  const x=await body(req);if(!['chat','system'].includes(x.kind)||typeof x.payload!=='object'||!x.payload)throw fail(400,'消息格式错误');
  const day=new Date().toISOString().slice(0,10),limit=db.prepare('SELECT daily_limit FROM accounts WHERE id=?').get(user).daily_limit,used=db.prepare('SELECT used FROM usage WHERE user_id=? AND day=?').get(user,day)?.used||0;
  if(x.kind==='chat'&&used>=limit)throw fail(429,'今日使用额度已用完');
  if(x.kind==='chat')db.prepare('INSERT INTO usage(user_id,day,used) VALUES(?,?,1) ON CONFLICT(user_id,day) DO UPDATE SET used=used+1').run(user,day);
  const out=db.prepare('INSERT INTO events(user_id,kind,payload,created) VALUES(?,?,?,?)').run(user,x.kind,JSON.stringify(x.payload),Date.now());return json(req,res,201,{id:Number(out.lastInsertRowid)});
 }
 throw fail(404,'没有这个地址');
}
const server=http.createServer((req,res)=>route(req,res).catch(e=>{if(!res.headersSent)json(req,res,e.code||500,{error:e.code?e.message:'服务暂时不可用'});else res.end()}));
if(require.main===module)server.listen(port,'127.0.0.1',()=>console.log('rose-phone listening on 127.0.0.1:'+port));
module.exports={server,db};
