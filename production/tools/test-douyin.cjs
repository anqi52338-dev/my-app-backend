'use strict';const assert=require('node:assert/strict'),cp=require('node:child_process'),{EventEmitter}=require('node:events');let calls=[],failPublish=false;
cp.execFile=(exe,args,options,cb)=>{const child={stdin:new EventEmitter()};child.stdin.end=raw=>{const body=JSON.parse(raw);calls.push(body);setImmediate(()=>cb(null,JSON.stringify(body.action==='read'?{items:[{id:'7697237835753065779',title:'公开测试简介',observedAt:Date.now(),basis:'仅标题'}]}:failPublish?{error:'发布结果待核实'}:{status:'published',managementUrl:'https://creator.douyin.com/creator-micro/content/manage'})));};return child;};
const data=new Map([['chatRoute','backup']]),kv={get:(k,d)=>data.has(k)?structuredClone(data.get(k)):structuredClone(d),set:(k,v)=>data.set(k,structuredClone(v))};let shares=0,response,analyses=0,writes=0;
const ids=Array.from({length:5},(_,i)=>'769723783575306577'+(9-i));
const tools=async(action,b)=>{
 if(action==='feed')return [{id:ids[0],title:'公开测试简介',observedAt:Date.now(),basis:'仅标题'}];
 if(action==='search')return ids.map(id=>({id,title:'测试',observedAt:Date.now()}));
 if(action==='frames')return ['a','b','c'];
 if(action==='like'){writes++;return {}}
 throw Error('unexpected');
};
const mod=require('../douyin')({tools,analyze:async(item,frames)=>{assert.equal(frames.length,2);analyses++;return 'ok'},kv,readBody:async r=>r.body,json:(r,s,b)=>response={status:s,body:b},fail:(s,m)=>Object.assign(new Error(m),{status:s}),isBusy:()=>false,isIdle:()=>true,generate:async()=>JSON.stringify({title:'原创测试',body:'这是一篇不含私聊的原创AI日常。'}),share:async()=>shares++});
const api=async(path,body)=>{await mod.route({method:'POST',body},null,new URL('http://test'+path));return response.body;};
(async()=>{assert.equal(mod.publicState().prefs.autoPost,false);await api('/api/douyin/browse',{});assert.match(mod.context(),/公开测试简介/);await api('/api/douyin/share',{id:'7697237835753065779'});assert.equal(shares,1);assert.doesNotMatch(mod.context(true),/公开测试简介/);await assert.rejects(api('/api/douyin/share',{id:'7697237835753065779'}),e=>e.status===429);await api('/api/douyin/draft',{});let s=mod.publicState();await api('/api/douyin/publish',{id:s.drafts[0].id});await assert.rejects(api('/api/douyin/publish',{id:s.drafts[0].id}));assert.equal(calls.filter(x=>x.action==='publish').length,1);
 const next=kv.get('douyinState');next.publishDay='old';kv.set('douyinState',next);await api('/api/douyin/draft',{});failPublish=true;s=mod.publicState();await assert.rejects(api('/api/douyin/publish',{id:s.drafts[0].id}));assert.equal(mod.publicState().drafts[0].status,'check_required');assert.equal(mod.publicState().prefs.autoPost,false);const tool=b=>api('/api/douyin/tools',b);
 await tool({action:'search',query:'test'});
 await assert.rejects(tool({action:'voice'}),e=>e.status===400);
 await assert.rejects(tool({action:'like',id:ids[0]}),e=>e.status===400);
 await tool({action:'like',id:ids[0],confirm:true});
 await assert.rejects(tool({action:'like',id:ids[0],confirm:true}),e=>e.status===409);assert.equal(writes,1);
 for(const id of ids.slice(0,3))await tool({action:'frames',id,confirm:true});
 await assert.rejects(tool({action:'frames',id:ids[3],confirm:true}),e=>e.status===429);assert.equal(analyses,3);
 console.log('PASS real data context, sharing dedup, default publish disabled, publish reservation, uncertain pause, no retry');})().catch(e=>{console.error(e);process.exitCode=1;});
