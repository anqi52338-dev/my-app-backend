'use strict';
const http=require('node:http'),crypto=require('node:crypto'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),cp=require('node:child_process');
const {consume}=require('./chatgpt-plan.cjs');
const auth='https://auth.openai.com',resource='https://api.openai.com/v1';
const dir=path.join(os.homedir(),'.config','our-home-plan');fs.mkdirSync(dir,{recursive:true,mode:0o700});
const profile=path.join(dir,'registration.json');
const reg=fs.existsSync(profile)?JSON.parse(fs.readFileSync(profile)):{host:'urn:uuid:'+crypto.randomUUID()};
const save=()=>fs.writeFileSync(profile,JSON.stringify(reg),{mode:0o600});save();
const random=()=>crypto.randomBytes(32).toString('base64url');
const state=random(),nonce=random(),verifier=random();
let tokens,expires,refresh,relay,redirect,modelList=[];
async function grant(fields){
 const response=await fetch(auth+'/api/accounts/oauth/token',{method:'POST',body:new URLSearchParams({...fields,resource}),redirect:'error',signal:AbortSignal.timeout(20000)});
 if(!response.ok)throw Error('授权未完成，请重新登录');
 const t=await response.json();
 if(!t.access_token||!(t.scope??tokens?.scope??'').split(' ').includes('chatgpt.tokens.use.direct'))throw Error('未授予套餐使用权限');
 return t;
}
async function verify(id,client){
 const [h,p,s]=id.split('.'),header=JSON.parse(Buffer.from(h,'base64url')),claims=JSON.parse(Buffer.from(p,'base64url'));
 const jwks=await (await fetch(auth+'/.well-known/jwks.json',{redirect:'error',signal:AbortSignal.timeout(15000)})).json();
 const key=jwks.keys.find(k=>k.kid===header.kid&&k.kty==='RSA');
 if(header.alg!=='RS256'||!key||!crypto.verify('RSA-SHA256',Buffer.from(h+'.'+p),crypto.createPublicKey({key,format:'jwk'}),Buffer.from(s,'base64url'))||
 claims.iss!==auth||![claims.aud].flat().includes(client)||!(claims.exp>Date.now()/1000)||claims.nonce!==nonce||!claims.sub||reg.sub&&reg.sub!==claims.sub)throw Error('身份校验失败');
 return claims.sub;
}
async function api(route,body){
 if(Date.now()>expires){
  refresh??=grant({grant_type:'refresh_token',client_id:reg.client,refresh_token:tokens.refresh_token}).then(t=>{
   tokens={...tokens,...t};expires=Date.now()+(t.expires_in-90)*1000;
  }).finally(()=>refresh=null);
  await refresh;
 }
 return fetch(resource+route,{method:body?'POST':'GET',headers:{authorization:'Bearer '+tokens.access_token,'content-type':'application/json'},body:body?JSON.stringify(body):undefined,redirect:'error',signal:AbortSignal.timeout(105000)});
}
async function catalog(){
 const r=await api('/models');if(!r.ok)throw Error();
 modelList=(await r.json()).models.filter(x=>x.visibility==='list').map(({slug,display_name})=>({slug,display_name:display_name||slug}));
 if(!modelList.length)throw Error();return {models:modelList};
}
async function processRequest({id,request,online}){
 if(online){console.log('ChatGPT 已连接，请在小手机设置里选择模型。');return}
 let result;
 try{
  if(request.action==='models')result=await catalog();
  else{
   const {model,instructions,input}=request.request;
   if(request.action!=='respond'||!modelList.some(x=>x.slug===model))throw Error();
   const r=await api('/responses',{model,instructions,input,stream:true,store:false});
   result=await consume(r);
  }
 }catch(e){result={error:e.message.startsWith('ChatGPT')?e.message:'ChatGPT 暂不可用，未调用付费 API。'}}
 relay.stdin.write(JSON.stringify({id,result})+'\n');
}
function connect(){
 relay=cp.spawn('C:/Windows/System32/OpenSSH/ssh.exe',['-T','-o','BatchMode=yes','-o','ServerAliveInterval=20','ubuntu@43.155.141.249','/home/ubuntu/.nvm/versions/node/v22.23.2/bin/node /home/ubuntu/our-home/plan-relay.cjs'],{windowsHide:true,stdio:['pipe','pipe','inherit']});
 relay.on('exit',()=>process.exit(1));
 require('node:readline').createInterface({input:relay.stdout}).on('line',line=>processRequest(JSON.parse(line)));
}
let used=false;
const server=http.createServer(async(req,res)=>{
 res.setHeader('Content-Type','text/plain; charset=utf-8');res.setHeader('Cache-Control','no-store');res.setHeader('Referrer-Policy','no-referrer');
 const u=new URL(req.url,redirect),q=u.searchParams;
 if(used||req.method!=='GET'||req.headers.host!==new URL(redirect).host||u.pathname!=='/auth/callback'||q.get('state')!==state)return res.writeHead(400).end('授权请求不匹配');
 used=true;server.close();
 try{
  const client=reg.client||q.get('client_id');
  if(q.has('error')||!client||client==='dynamic_agent_client'||!q.get('code'))throw Error();
  const t=await grant({grant_type:'authorization_code',client_id:client,code:q.get('code'),code_verifier:verifier,redirect_uri:redirect});
  reg.sub=await verify(t.id_token,client);reg.client=client;save();
  tokens=t;expires=Date.now()+(t.expires_in-90)*1000;
  await catalog();connect();res.end('已完成授权。请回到小手机「设置 → 当前聊天线路」，选择 ChatGPT 订阅和模型。关闭本机连接程序后将暂停。');
 }catch{res.end('未能完成订阅授权或获取模型。原聊天线路未切换。');process.exitCode=1}
});
server.listen(0,'127.0.0.1',()=>{
 redirect='http://127.0.0.1:'+server.address().port+'/auth/callback';
 const q=new URLSearchParams({client_id:reg.client||'dynamic_agent_client',...(!reg.client?{agent_name_hint:'我们的家'}:{}),ext_agent_host_id:reg.host,response_type:'code',redirect_uri:redirect,scope:'openid profile email offline_access resource.invoke chatgpt.tokens.use.direct',resource,state,nonce,code_challenge_method:'S256',code_challenge:crypto.createHash('sha256').update(verifier).digest('base64url')});
 cp.spawn('C:/Windows/System32/rundll32.exe',['url.dll,FileProtocolHandler',auth+'/api/accounts/authorize?'+q],{windowsHide:true,stdio:'ignore'});
 console.log('请在官方页面完成授权，10 分钟内有效。');setTimeout(()=>{if(!used)server.close()},600000).unref();
});

