'use strict';
const {pathToFileURL}=require('node:url'),path=require('node:path');
const vendor=path.join(__dirname,'vendor/dy-9df0d2c');
function cards(rows){
 const result=new Map();
 for(const row of rows){
  const id=String(row.url||'').match(/^https:\/\/www\.douyin\.com\/video\/(\d{15,25})(?:[?#/]|$)/)?.[1];
  if(id)result.set(id,{id,title:String(row.text||row.visibleText?.join(' ')||row.author||'抖音视频').slice(0,350),basis:'标题和简介',observedAt:Date.now()});
 }
 return [...result.values()].slice(0,6);
}
async function operate(action,b={}){
 const {DouyinInteractions}=await import(pathToFileURL(path.join(vendor,'interactions.mjs')).href);
 const {default:pp}=await import(pathToFileURL(path.join(vendor,'node_modules/puppeteer-core/lib/puppeteer/puppeteer-core.js')).href);
 const browser=await pp.connect({browserURL:'http://127.0.0.1:3199',defaultViewport:null,protocolTimeout:30000});
 const api=new DouyinInteractions();let page;
 try{
  page=await browser.newPage();
  api.withAuthenticatedPage=async(_,fn)=>fn(page);
  const navigate=api.navigate.bind(api);
  api.navigate=async(p,url)=>{
   await navigate(p,url);
   if(await p.evaluate(()=>/验证码|安全验证/.test(document.title)||[...document.querySelectorAll('[id^=login-full-panel],[id^=login-full-panel] > *')].some(e=>e.offsetWidth&&e.offsetHeight)))throw Error('需要登录或人工验证');
  };
  if(action==='feed'){
   try{const items=cards((await api.browseRecommendedFeed(5,3,true,false)).items);if(items.length)return items}
   catch(e){if(/login|验证|登录|captcha|challenge/i.test(e.message))throw e}
   await api.sleep(3500);
   if(!page.url().startsWith('https://www.douyin.com/'))throw Error('需要登录或人工验证');
   return cards(await page.evaluate(()=>{
    if(/验证码|安全验证/.test(document.title)||[...document.querySelectorAll('[id^=login-full-panel],[id^=login-full-panel] > *')].some(e=>e.offsetWidth&&e.offsetHeight))throw Error('需要登录或人工验证');
    return [...document.querySelectorAll('[data-aweme-id],[data-item-id],[data-id],a[href*="/video/"]')].map(e=>({url:e.href||'https://www.douyin.com/video/'+(e.dataset.awemeId||e.dataset.itemId||e.dataset.id),text:(e.innerText||e.title||'').trim().slice(0,300)})).filter(r=>r.text.length>5)
   }));
  }
  if(action==='search')return cards(await api.searchWorks(b.keyword,6));
  if(action==='profile')return cards((await api.getUserProfile(b.profile,6)).works);
  if(['voice','sharedWork','sharedComment'].includes(action)){
   // Never accept a nickname alone as proof of the conversation.
   const select=api.selectConversation.bind(api);
   api.selectConversation=async(p,name)=>{
    await select(p,name);await api.sleep(1200);
    const header=await p.$('[data-e2e="im-dialog"] [class*=StackChatHeaderuser]');
    if(!header)throw Error('未确认会话');
    const popup=new Promise(resolve=>p.once('popup',resolve));
    await header.click();const profile=await Promise.race([popup,api.sleep(5000)]);
    if(!profile)throw Error('未确认会话');
    try{await profile.waitForFunction(expected=>location.origin==='https://www.douyin.com'&&location.pathname.replace(/\/$/,'')==='/user/'+expected,{timeout:7000},b.secUid)}
    finally{await profile.close()}
   };
   if(action==='voice'){
    const r=await api.transcribeVoiceFromConversation(b.nickname,'received',1,true);
    if(!r.transcribed||!r.transcript)throw Error('没有转写结果');
    return {text:r.transcript.slice(0,1200)};
   }
   if(action==='sharedComment'){
    const r=await api.readSharedCommentFromConversation(b.nickname,'received',1,false,true);
    return {text:String(r.commentText||r.cardText||'').slice(0,700)};
   }
   const r=await api.readSharedWorkFromConversation(b.nickname,'received',1,false,true);
   return cards([{url:r.workUrl,text:r.description||r.cardText}]);
  }
  if(!/^\d{15,25}$/.test(b.id))throw Error('视频编号无效');
  const url='https://www.douyin.com/video/'+b.id;
  if(action==='comments')return (await api.listComments(url,8)).map(c=>c.text.slice(0,240));
  if(action==='frames'){
   await api.openWork(page,url);
   const frames=[];
   for(let i=0;i<2;i++){
    await api.sleep(1600);
    const data=await page.evaluate(()=>{const v=[...document.querySelectorAll('video')].find(v=>v.videoWidth&&v.readyState>=2&&!v.paused&&v.getBoundingClientRect().width>100);
     if(!v)return '';const c=document.createElement('canvas'),scale=Math.min(1,448/Math.max(v.videoWidth,v.videoHeight));c.width=v.videoWidth*scale;c.height=v.videoHeight*scale;c.getContext('2d').drawImage(v,0,0,c.width,c.height);return c.toDataURL('image/jpeg',.65)});
    if(data&&!frames.includes(data))frames.push(data);
   }
   if(!frames.length)throw Error('未读取到画面');return frames;
  }
  if(!b.confirm)throw Error('需要确认');
  if(action==='like')return await api.setLike(url,'liked').then(r=>({changed:r.changed}));
  if(action==='favorite')return await api.setFavorite(url,'favorited').then(r=>({changed:r.changed}));
  if(action==='comment')return await api.publishComment(url,b.text).then(r=>({verified:!!r.verified}));
  if(action==='card'){
   // Only a share row with the bound profile link can authorize a click.
   await api.openWork(page,url);await api.openNativeSharePanel(page,b.nickname);
   const clicked=await page.evaluate(uid=>{
    const rows=[...document.querySelectorAll('a[href]')].filter(a=>a.origin===location.origin&&a.pathname==='/user/'+uid&&a.offsetWidth&&a.offsetHeight);
    const buttons=new Set();
    for(const a of rows){let r=a;for(let i=0;i<5&&r;i++,r=r.parentElement){
     if(r.querySelectorAll('a[href*="/user/"]').length!==1||r.offsetHeight>145)continue;
     for(const btn of r.querySelectorAll('button,[role=button]'))if(btn.innerText.trim()==='发送'&&btn.offsetWidth)buttons.add(btn);
    }}
    if(buttons.size!==1)return false;[...buttons][0].click();return true;
   },b.secUid);
   if(!clicked)return {notSent:true};
   if(!(await api.readNativeShareSubmissionState(page,b.nickname,5000)).verified)throw Error('待核实');
   return {status:'sent',recipientVerified:true};
  }
  throw Error('未知操作');
 }finally{if(page)await page.close().catch(()=>{});browser.disconnect()}
}
module.exports={operate,cards};

