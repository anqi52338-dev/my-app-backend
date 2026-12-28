'use strict';
// Run only as a child of the owner's SSH connection. No public listener.
const fs=require('node:fs'),http=require('node:http'),path=require('node:path'),os=require('node:os');
const dir=path.join(os.homedir(),'.config','our-home-plan'),socket=path.join(dir,'plan.sock');
process.umask(0o077);fs.mkdirSync(dir,{recursive:true,mode:0o700});fs.chmodSync(dir,0o700);
const clients=new Map();let sequence=0;
const server=http.createServer(async(req,res)=>{
 if(req.method!=='POST'||req.url!=='/plan'){res.writeHead(404).end();return}
 const id=++sequence;let body='';
 try{for await(const chunk of req.setEncoding('utf8')){body+=chunk;if(body.length>24000000)throw Error()}
 const request=JSON.parse(body);
 const timer=setTimeout(()=>res.end('{"error":"ChatGPT 请求已超时"}'),115000);
 clients.set(id,res);res.on('close',()=>{clients.delete(id);clearTimeout(timer)});
 process.stdout.write(JSON.stringify({id,request})+'\n');
 }catch{res.writeHead(400).end()}
});
require('node:readline').createInterface({input:process.stdin}).on('line',line=>{
 try{const {id,result}=JSON.parse(line);clients.get(id)?.end(JSON.stringify(result))}catch{}
}).on('close',()=>{server.close();process.exit()});
server.listen(socket,()=>process.stdout.write('{"online":true}\n'));

