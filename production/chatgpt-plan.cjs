'use strict';
const http=require('node:http'),path=require('node:path');
function payload(messages,model){
 const system=messages.filter(m=>m.role==='system');
 const instructions=system.flatMap(m=>[m.content,m._runtimeContext]).filter(Boolean).join('\n');
 const input=messages.filter(m=>['user','assistant'].includes(m.role)).map(m=>({
  role:m.role,content:typeof m.content==='string'?m.content:m.content.map(block=>{
   if(block.type==='text')return {type:'input_text',text:block.text};
   if(block.type==='image_url'&&/^data:image\/(?:jpeg|png|gif|webp);base64,/.test(block.image_url?.url))return {type:'input_image',image_url:block.image_url.url};
   throw Error('该图片暂时无法传给 ChatGPT');
  })
 }));
 return {model,instructions,input,stream:true,store:false};
}
async function consume(response){
 if(!response.ok){await response.body?.cancel();throw Error(response.status===429?'ChatGPT 用量已达限制，请稍后再试。没有切换到付费 API。':response.status===401||response.status===403?'请重新检查 ChatGPT 订阅授权':'ChatGPT 请求失败，没有切换付费 API。')}
 const decoder=new TextDecoder();let buffer='',text='';
 for await(const chunk of response.body){
  buffer+=decoder.decode(chunk,{stream:true});let boundary;
  while((boundary=buffer.match(/\r?\n\r?\n/))){
   const raw=buffer.slice(0,boundary.index);buffer=buffer.slice(boundary.index+boundary[0].length);
   const data=raw.split(/\r?\n/).filter(line=>line.startsWith('data:')).map(line=>line.slice(5)).join('\n').trim();
   if(!data||data==='[DONE]')continue;
   const e=JSON.parse(data);
   if(e.type==='response.output_text.delta')text+=e.delta;
   if(e.type==='response.completed'){
    const final=e.response.output?.flatMap(item=>item.content||[]).filter(c=>c.type==='output_text').map(c=>c.text).join('');
    if(!(final||text).trim())throw Error('ChatGPT 没有返回正文');
    return {text:final||text,usage:e.response.usage};
   }
   if(['error','response.failed','response.incomplete'].includes(e.type))throw Error('ChatGPT 未完成本次回复，已停止，未调用备用 API。');
  }
 }
 throw Error('ChatGPT 连接中断，未重复请求');
}
function call(data){
 return new Promise((resolve,reject)=>{
  const unavailable=()=>reject(Error('ChatGPT 订阅尚未连接或已离线，未使用付费 API。'));
  const req=http.request({socketPath:path.join(require('node:os').homedir(),'.config','our-home-plan','plan.sock'),method:'POST',path:'/plan',headers:{'content-type':'application/json'},signal:AbortSignal.timeout(120000)},res=>{
   let raw='';res.setEncoding('utf8');res.on('data',x=>raw+=x);res.on('error',unavailable);
   res.on('end',()=>{try{const obj=JSON.parse(raw);if(obj.error)reject(Error(obj.error));else resolve(obj)}catch{unavailable()}});
  });
  req.on('error',unavailable);req.end(JSON.stringify(data));
 });
}
module.exports={payload,consume,call};

