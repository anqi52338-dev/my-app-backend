'use strict';
const http=require('node:http'),crypto=require('node:crypto'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),cp=require('node:child_process');
const {consume}=require('./chatgpt-plan.cjs');
const auth='https://auth.openai.com',resource='https://api.openai.com/v1';
const dir=path.join(os.homedir(),'.config','our-home-plan');fs.mkdirSync(dir,{recursive:true,mode:0o700});
// Match the existing Windows loopback proxy without changing system settings.
if(process.platform==='win32'&&!process.env.HTTPS_PROXY){
 const probe=cp.spawnSync('C:/Windows/System32/WindowsPowerShell/v1.0/powershell.exe',['-NoProfile','-NonInteractive','-Command',"$uri=[Uri]'https://auth.openai.com/.well-known/jwks.json'; $networkRoute=[Net.WebRequest]::GetSystemWebProxy().GetProxy($uri); if($networkRoute.IsLoopback -and $networkRoute.Scheme -eq 'http'){Write-Output $networkRoute.Port}"],{encoding:'utf8',windowsHide:true,timeout:8000});
 const port=Number(probe.stdout?.trim());
 if(Number.isInteger(port)&&port>0&&port<65536){
  process.env.HTTPS_PROXY='http://127.0.0.1:'+port;
  if(typeof http.setGlobalProxyFromEnv==='function')http.setGlobalProxyFromEnv();
  else if(!process.env.PLAN_REEXEC)process.exit(cp.spawnSync(process.execPath,['--use-system-ca','--use-env-proxy',...process.argv.slice(1)],{env:{...process.env,PLAN_REEXEC:'1'},stdio:'inherit',windowsHide:true}).status??1);
 }
}
const statusFile=path.join(dir,'connection-status.json');
function status(stage,detail=''){
 fs.writeFileSync(statusFile,JSON.stringify({time:new Date().toISOString(),stage,detail}),{mode:0o600});
}
function safeCode(code){
 return ['access_denied','invalid_grant','invalid_client','invalid_scope','invalid_request','unauthorized_client','subscription_sharing_user_not_eligible','chatpass_v2_scope_not_authorized','chatpass_v2_invalid_authorization_context','UND_ERR_CONNECT_TIMEOUT','ECONNREFUSED','ECONNRESET','ENOTFOUND','ETIMEDOUT','TimeoutError','CERT_HAS_EXPIRED'].includes(code)?code:'';
}
function problem(reason){return Object.assign(new Error(reason),{safe:true})}
async function readJson(r){
 const data=await r.json().catch(()=>null);
 if(!r.ok||!data)throw problem('HTTP '+r.status+' '+(safeCode(data?.error?.code||data?.error)||(data?'请求未通过':'没有收到有效 JSON')));
 return data;
}
if(process.argv.includes('--check-network')){
 (async()=>{
  const opt={redirect:'error',signal:AbortSignal.timeout(15000)};
  const jwks=await readJson(await fetch(auth+'/.well-known/jwks.json',opt));
  if(!jwks.keys?.some(k=>k.alg==='RS256'))throw Error();
  const r=await fetch(resource+'/models',opt);
  console.log('JWKS OK, unauthenticated catalog HTTP',r.status);
  if(r.status!==401)process.exitCode=1;
 })().catch(e=>{console.log('Network check failed',safeCode(e.cause?.code||e.name),e.safe?e.message:'');process.exitCode=1});
 return;
}
const profile=path.join(dir,'registration.json');
const reg=fs.existsSync(profile)?JSON.parse(fs.readFileSync(profile)):{host:'urn:uuid:'+crypto.randomUUID()};
const save=()=>fs.writeFileSync(profile,JSON.stringify(reg),{mode:0o600});save();
const random=()=>crypto.randomBytes(32).toString('base64url');
const state=random(),nonce=random(),verifier=random();
let tokens,expires,refresh,relay,redirect,modelList=[];
async function grant(fields){
 const response=await fetch(auth+'/api/accounts/oauth/token',{method:'POST',body:new URLSearchParams({...fields,resource}),redirect:'error',signal:AbortSignal.timeout(20000)});
 const t=await readJson(response);
 if(!t.access_token)throw problem('缺少登录凭据');
 if(fields.grant_type==='refresh_token'&&!(t.scope??tokens?.scope??'').split(' ').includes('chatgpt.tokens.use.direct'))throw problem('未授予套餐使用权限');
 return t;
}
async function verify(id,client){
 const [h,p,s]=id.split('.'),header=JSON.parse(Buffer.from(h,'base64url')),claims=JSON.parse(Buffer.from(p,'base64url'));
 const jwks=await readJson(await fetch(auth+'/.well-known/jwks.json',{redirect:'error',signal:AbortSignal.timeout(15000)}));
 const key=jwks.keys.find(k=>k.kid===header.kid&&k.kty==='RSA');
 if(header.alg!=='RS256'||!key||!crypto.verify('RSA-SHA256',Buffer.from(h+'.'+p),crypto.createPublicKey({key,format:'jwk'}),Buffer.from(s,'base64url'))||
 claims.iss!==auth||![claims.aud].flat().includes(client)||!(claims.exp>Date.now()/1000)||claims.nonce!==nonce||!claims.sub||reg.sub&&reg.sub!==claims.sub)throw problem('身份校验失败，未连接');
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
 const r=await api('/models');const data=await readJson(r);
 if(!Array.isArray(data.models))throw problem('订阅模型目录格式不匹配');
 modelList=data.models.filter(x=>x.visibility==='list').map(({slug,display_name})=>({slug,display_name:display_name||slug}));
 if(!modelList.length)throw problem('该账号未返回可用模型');return {models:modelList};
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
function connect(){return new Promise((resolve,reject)=>{
 const timer=setTimeout(()=>{reject(problem('连接腾讯云超时'));relay.kill()},25000);
 relay=cp.spawn('C:/Windows/System32/OpenSSH/ssh.exe',['-T','-o','BatchMode=yes','-o','ServerAliveInterval=20','ubuntu@43.155.141.249','/home/ubuntu/.nvm/versions/node/v22.23.2/bin/node /home/ubuntu/our-home/plan-relay.cjs'],{windowsHide:true,stdio:['pipe','pipe','inherit']});
 relay.on('error',()=>{clearTimeout(timer);reject(problem('无法启动 SSH'))});
 relay.on('exit',()=>{clearTimeout(timer);reject(problem('SSH 连接已断开'));process.exitCode=1});
 require('node:readline').createInterface({input:relay.stdout}).on('line',line=>{const msg=JSON.parse(line);if(msg.online){clearTimeout(timer);resolve()}processRequest(msg)});
})}
let used=false;
const server=http.createServer(async(req,res)=>{
 res.setHeader('Content-Type','text/plain; charset=utf-8');res.setHeader('Cache-Control','no-store');res.setHeader('Referrer-Policy','no-referrer');
 const u=new URL(req.url,redirect),q=u.searchParams;
 if(used||req.method!=='GET'||req.headers.host!==new URL(redirect).host||u.pathname!=='/auth/callback'||q.get('state')!==state)return res.writeHead(400).end('授权请求不匹配');
 used=true;server.close();let stage='官方登录回调';
 try{
  const client=reg.client||q.get('client_id');
  if(q.has('error'))throw problem(safeCode(q.get('error'))||'官方未批准本次授权');
  if(!client||client==='dynamic_agent_client'||!q.get('code'))throw problem('未收到完整的注册结果');
  if(reg.client&&q.has('client_id')&&q.get('client_id')!==reg.client)throw problem('应用注册信息不一致');
  stage='交换授权码';
  const t=await grant({grant_type:'authorization_code',client_id:client,code:q.get('code'),code_verifier:verifier,redirect_uri:redirect});
  stage='验证账号身份';reg.sub=await verify(t.id_token,client);reg.client=client;save();
  stage='检查订阅权限';if(!t.scope?.split(' ').includes('chatgpt.tokens.use.direct'))throw problem('已登录，但未授予 ChatGPT 套餐使用权限');
  tokens=t;expires=Date.now()+(t.expires_in-90)*1000;
  stage='读取模型目录';await catalog();stage='连接小手机';await connect();status('已连接');res.end('已完成授权。请回到小手机「设置 → 当前聊天线路」，选择 ChatGPT 订阅和模型。关闭本机连接程序后将暂停。');
 }catch(e){const detail=e.safe?e.message:safeCode(e.cause?.code||e.name)||'未能完成请求';status(stage,detail);res.end(stage+'失败 · '+detail+'。原聊天线路未切换。');process.exitCode=1}
});
server.listen(0,'127.0.0.1',()=>{
 redirect='http://127.0.0.1:'+server.address().port+'/auth/callback';
 const q=new URLSearchParams({client_id:reg.client||'dynamic_agent_client',...(!reg.client?{agent_name_hint:'我们的家'}:{}),ext_agent_host_id:reg.host,response_type:'code',redirect_uri:redirect,scope:'openid profile email offline_access resource.invoke chatgpt.tokens.use.direct',resource,state,nonce,code_challenge_method:'S256',code_challenge:crypto.createHash('sha256').update(verifier).digest('base64url')});
 cp.spawn('C:/Windows/System32/rundll32.exe',['url.dll,FileProtocolHandler',auth+'/api/accounts/authorize?'+q],{windowsHide:true,stdio:'ignore'});
 status('等待浏览器授权');console.log('请在官方页面完成授权，10 分钟内有效。');setTimeout(()=>{if(!used)server.close()},600000).unref();
});

