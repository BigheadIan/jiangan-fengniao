'use strict';
// AI gateway for the Fengniao services (#26 plan agent, #28 photo check). OpenAI-compatible endpoint provided by the
// organiser; configured only through environment variables. The key never leaves the server and is never logged.
// The organiser gateway ignores enable_thinking; reasoning_effort:"none" is what turns thinking off (otherwise the whole
// max_tokens budget goes to reasoning and content comes back empty). It also answers 429 above ~4 parallel calls, so
// calls are queued through a small semaphore (FN_AI_CONCURRENCY, default 3).
// FN_AI_BASE_URL, FN_AI_KEY, FN_TEXT_MODEL (layout), FN_FAST_MODEL, FN_VISION_MODEL, FN_IMAGE_MODEL, FN_IMAGE_SIZE.
const net=require('node:net');
net.setDefaultAutoSelectFamilyAttemptTimeout?.(2000);
const {extractJson,assertPublic}=require('./ai.js');
const err=(status,msg)=>Object.assign(Error(msg),{status});
function config(){
 const e=process.env;
 const c={base:(e.FN_AI_BASE_URL||'').replace(/\/+$/,''),key:e.FN_AI_KEY||'',text:e.FN_TEXT_MODEL||'qwen3.8-max',fast:e.FN_FAST_MODEL||'qwen3.8-flash',
  vision:e.FN_VISION_MODEL||'qwen3.8-flash',image:e.FN_IMAGE_MODEL||'wan2.7-image',imageSize:e.FN_IMAGE_SIZE||'1536x864',extra:(()=>{try{return JSON.parse(e.FN_AI_EXTRA||'{"reasoning_effort":"none"}');}catch{return {};}})()};
 c.ready=!!(c.base&&c.key);return c;
}
let active=0;const waiting=[];
async function slot(fn){const max=Math.max(1,+process.env.FN_AI_CONCURRENCY||3);
 if(active>=max)await new Promise(r=>waiting.push(r));active++;
 try{return await fn();}finally{active--;waiting.shift()?.();}}
function create({fetchImpl=fetch,lookup}={}){
 function call(path,body,timeout){return slot(()=>callNow(path,body,timeout));}
 async function callNow(path,body,timeout){
  const c=config();if(!c.ready)throw err(503,'AI 接口未配置');let res;
  try{res=await fetchImpl(c.base+path,{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+c.key},body:JSON.stringify(body),signal:AbortSignal.timeout(timeout)});}
  catch(e){throw err(502,'AI 接口连接失败或超时');}
  if(!res.ok){const t=await res.text().catch(()=>'');throw err(res.status===429?429:502,res.status===429?'AI 接口繁忙或额度不足，请稍后再试':'AI 接口返回 '+res.status+(t?'：'+t.replace(/\s+/g,' ').slice(0,120):''));}
  return res.json();
 }
 // messages: [{role, content}] where content may include {type:'image_url'} parts (data URLs).
 async function chat({model,system,user,images=[],json=true,maxTokens=4000,timeout=180000}){
  const c=config();const content=images.length?[...images.map(u=>({type:'image_url',image_url:{url:u}})),{type:'text',text:user}]:user;
  const messages=[...(system?[{role:'system',content:system}]:[]),{role:'user',content}];
  const t=Date.now();const data=await call('/chat/completions',{model:model||c.text,temperature:0.2,max_tokens:maxTokens,messages,...c.extra},timeout);
  const ch=data?.choices?.[0]||{};const text=ch.message?.content||'';
  if(!text.trim()&&ch.finish_reason==='length')throw err(502,'AI 输出超出长度上限，没有给出结果');
  if(!json)return {text,model:model||c.text,ms:Date.now()-t,usage:data?.usage||null};
  const parsed=extractJson(text);if(!parsed)throw err(502,'AI 没有返回可读的 JSON');
  return {data:parsed,model:model||c.text,ms:Date.now()-t,usage:data?.usage||null};
 }
 // Returns {buffer,type,model,ms}. The image is fetched by the server (public addresses only) and never exposed by URL.
 async function image({prompt,size,model,timeout=240000}){
  const c=config();const t=Date.now();
  const data=await call('/images/generations',{model:model||c.image,prompt,size:size||c.imageSize,n:1},timeout);
  const d=data?.data?.[0]||{};let buffer;
  if(d.b64_json)buffer=Buffer.from(d.b64_json,'base64');
  else if(d.url){await assertPublic(d.url,lookup);const r=await fetchImpl(d.url,{signal:AbortSignal.timeout(60000)}).catch(()=>null);if(!r||!r.ok)throw err(502,'效果图下载失败');buffer=Buffer.from(await r.arrayBuffer());}
  else throw err(502,'AI 没有返回图片');
  if(buffer.length>20e6)throw err(502,'效果图过大');
  const type=buffer[0]===0x89?'image/png':buffer[0]===0xff?'image/jpeg':'image/webp';
  return {buffer,type,model:model||c.image,ms:Date.now()-t};
 }
 return {config,chat,image};
}
module.exports={create,config};
