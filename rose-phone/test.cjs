'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
process.env.ROSE_DATA=fs.mkdtempSync(path.join(os.tmpdir(),'rose-test-'));
process.env.ROSE_INVITE='local-test-invite-key-123456789';
const {server,db}=require('./server.cjs');
async function main(){
 await new Promise(ok=>server.listen(0,'127.0.0.1',ok));
 const base='http://127.0.0.1:'+server.address().port;
 async function call(route,method='GET',data,token){const r=await fetch(base+route,{method,headers:{'content-type':'application/json',...(token?{authorization:'Bearer '+token}:{})},body:data===undefined?undefined:JSON.stringify(data)});return {code:r.status,data:await r.json()}}
 try{
  const a=await call('/auth/register','POST',{username:'alice',password:'alice-password-123',invite:process.env.ROSE_INVITE});
  const b=await call('/auth/register','POST',{username:'bob_2',password:'bob-password-123',invite:process.env.ROSE_INVITE});
  assert.equal(a.code,200);assert.equal(b.code,200);
  const x=a.data.token,y=b.data.token;
  assert.notEqual(x,y);
  assert.equal((await call('/snapshot','PUT',{revision:0,data:{chat:['private-alice']}},x)).code,200);
  assert.deepEqual((await call('/snapshot','GET',undefined,y)).data,{revision:0,data:null});
  assert.equal((await call('/snapshot','PUT',{revision:0,data:{chat:['private-bob']}},y)).code,200);
  assert.equal((await call('/snapshot','PUT',{revision:0,data:{chat:['overwrite']}},x)).code,409);
  assert.equal((await call('/snapshot','GET',undefined,x)).data.data.chat[0],'private-alice');
  assert.equal((await call('/events','POST',{kind:'chat',payload:{text:'alice secret'}},x)).code,201);
  assert.equal((await call('/events','GET',undefined,y)).data.events.length,0);
  assert.equal((await call('/events','GET',undefined,x)).data.events[0].payload.text,'alice secret');
  assert.equal((await call('/quota','GET',undefined,x)).data.used,1);
  assert.equal((await call('/quota','GET',undefined,y)).data.used,0);
  db.prepare('UPDATE usage SET used=100 WHERE user_id=(SELECT id FROM accounts WHERE username=?)').run('alice');
  assert.equal((await call('/events','POST',{kind:'chat',payload:{text:'blocked'}},x)).code,429);
  assert.equal((await call('/events','POST',{kind:'chat',payload:{text:'bob allowed'}},y)).code,201);
  assert.equal((await call('/me','GET')).code,401);
  assert.equal((await call('/auth/register','POST',{username:'bad',password:'bad-password-123',invite:'wrong'})).code,400);
  const native=await fetch(base+'/health',{headers:{Origin:'https://appassets.androidplatform.net'}});
  assert.equal(native.headers.get('access-control-allow-origin'),'https://appassets.androidplatform.net');
  const foreign=await fetch(base+'/health',{headers:{Origin:'https://example.org'}});
  assert.equal(foreign.status,403);
  console.log('Rose account, auth, snapshot conflict and cross-user isolation passed');
 }finally{await new Promise(ok=>server.close(ok));db.close();fs.rmSync(process.env.ROSE_DATA,{recursive:true,force:true})}
}
main().catch(e=>{console.error(e);process.exitCode=1});
