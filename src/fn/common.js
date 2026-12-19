// Shared front-end core for the Fengniao services (workbench, event plan, print files, progress board).
// Plain browser JS, no dependencies. Each page defines window.FN_PAGE = {key, title, start(me)} before this file runs.
'use strict';
const $=id=>document.getElementById(id);
const ROOT=location.pathname.replace(/\/(workbench|event-plan|print-files|site-progress|site-checkin)(\/.*)?$/,'');
const API=ROOT+'/api';
const S={me:null,perms:[],csrf:null,roles:{}};
function h(tag,attrs,...kids){const el=document.createElement(tag);
 for(const [k,v] of Object.entries(attrs||{})){if(v==null||v===false)continue;if(k==='class')el.className=v;else if(k==='style')el.style.cssText=v;else if(k.startsWith('on'))el[k]=v;else if(k in el&&k!=='list'&&k!=='form')el[k]=v;else el.setAttribute(k,v===true?'':v);}
 for(const c of kids.flat(Infinity))if(c!=null&&c!==false)el.append(c instanceof Node?c:String(c));return el;}
const put=(el,...kids)=>{el.replaceChildren(...kids.flat(Infinity).filter(x=>x!=null&&x!==false));return el;};
const can=p=>S.perms.includes(p);
const fmtTime=t=>t?new Date(t).toLocaleString('zh-CN',{hour12:false,month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit'}):'';
const money=v=>v==null||v===''?'—':Number(v).toLocaleString('zh-CN',{minimumFractionDigits:2,maximumFractionDigits:2});
const fileUrl=(id,download)=>API+'/files/'+id+(download?'/download':'');
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
function note(text,kind){const n=$('fn-status');if(!n)return;n.textContent=text||'';n.className='fn-status'+(kind?' '+kind:'');n.hidden=!text;
 clearTimeout(note.t);if(text&&kind!=='error'&&kind!=='busy')note.t=setTimeout(()=>{n.hidden=true;},6000);}
async function api(method,path,body){
 let res;try{res=await fetch(API+path,{method,credentials:'same-origin',headers:{...(body!==undefined?{'Content-Type':'application/json'}:{}),...(method!=='GET'&&S.csrf?{'X-CSRF-Token':S.csrf}:{})},body:body!==undefined?JSON.stringify(body):undefined});}
 catch{throw Error('网络连接失败，请稍后重试');}
 let j=null;try{j=await res.json();}catch{}
 if(res.status===401&&path!=='/login'){showLogin('登录已过期，请重新登录。');throw Error('请先登录');}
 if(!res.ok)throw Object.assign(Error(j?.error||('请求失败（'+res.status+'）')),{status:res.status});return j;}
// Run an async action with a busy message; errors are shown, never thrown to the console.
async function act(busy,fn,done){note(busy,'busy');try{const r=await fn();note(done||'',done?'ok':'');return r;}catch(e){note(e.message,'error');return undefined;}}

// ---------- services and navigation ----------
const SERVICES=[
 {key:'workbench',title:'工作台',path:'/workbench/',show:()=>true},
 {key:'plan',title:'活动方案',path:'/event-plan/',show:()=>can('projects.edit')||can('projects.demo')||can('projects.all')},
 {key:'quote',title:'报价核算',path:'/material-quote-audit/app/',show:()=>can('quotes.edit')||can('quotes.all')},
 {key:'print',title:'印刷文件',path:'/print-files/',show:()=>can('print.run')||can('projects.demo')},
 {key:'progress',title:'进度看板',path:'/site-progress/',show:()=>can('site.manage')||can('projects.demo')||can('projects.all')},
 {key:'checkin',title:'拍照打卡',path:'/site-checkin/',show:()=>can('site.checkin')||can('site.manage')||can('projects.demo')}];
const go=(path,params)=>{const u=new URL(ROOT+path,location.origin);for(const [k,v] of Object.entries(params||{}))if(v!=null&&v!=='')u.searchParams.set(k,v);location.href=u.pathname+u.search+u.hash;};
const param=k=>new URLSearchParams(location.search).get(k);
function drawHeader(){const P=window.FN_PAGE;
 put($('fn-header'),h('div',{class:'brand'},h('strong',{},'蜂鸟创意 · 活动制作平台'),h('span',{class:'muted'},'方案 → 报价 → 印刷 → 施工')),
  h('nav',{},SERVICES.filter(s=>s.show()).map(s=>h('a',{href:ROOT+s.path,class:s.key===P.key?'active':''},s.title))),
  h('div',{class:'who'},h('span',{},S.me.display+' · '+(S.roles[S.me.role]||S.me.role)),h('button',{class:'link',onclick:logout},'退出')));
 $('fn-header').hidden=false;}
function showLogin(msg){S.me=null;$('fn-header').hidden=true;$('fn-main').hidden=true;$('fn-assist-btn').hidden=true;$('fn-assist').hidden=true;
 const box=$('fn-login');box.hidden=false;const u=h('input',{id:'login-user',autocomplete:'username',required:true}),p=h('input',{id:'login-pass',type:'password',autocomplete:'current-password',required:true}),m=h('p',{class:'error',role:'alert'},msg||'');
 put(box,h('form',{class:'login-card',onsubmit:async e=>{e.preventDefault();m.textContent='';try{await api('POST','/login',{username:u.value.trim(),password:p.value});p.value='';await boot();}catch(err){m.textContent=err.message;}}},
  h('h2',{},window.FN_PAGE.title),h('p',{class:'muted'},'蜂鸟创意活动制作平台 · 使用公司账号登录'),h('label',{},'账号',u),h('label',{},'密码',p),h('button',{class:'primary'},'登录'),m));u.focus();}
async function logout(){try{await api('POST','/logout',{});}catch{}showLogin('已退出。');}
async function boot(){let me;try{me=await api('GET','/me');}catch(e){if(e.status!==401&&e.message!=='请先登录')showLogin(e.message);return;}
 S.me=me.user;S.perms=me.perms||[];S.csrf=me.csrf;S.roles=me.roles||{};$('fn-login').hidden=true;$('fn-main').hidden=false;drawHeader();
 $('fn-assist-btn').hidden=false;await window.FN_PAGE.start(me);}

// ---------- files ----------
const b64=buf=>{let s='';const a=new Uint8Array(buf);for(let i=0;i<a.length;i+=0x8000)s+=String.fromCharCode.apply(null,a.subarray(i,i+0x8000));return btoa(s);};
async function fileB64(file){return b64(await file.arrayBuffer());}
// Downscale a photo to JPEG (longest side maxPx) before upload; keeps uploads small on phones and slow networks.
async function compressImage(file,maxPx=1600,quality=0.82){
 const url=URL.createObjectURL(file);try{const img=await new Promise((ok,bad)=>{const i=new Image();i.onload=()=>ok(i);i.onerror=()=>bad(Error('无法读取图片：'+file.name));i.src=url;});
  const k=Math.min(1,maxPx/Math.max(img.naturalWidth,img.naturalHeight));const c=document.createElement('canvas');c.width=Math.round(img.naturalWidth*k);c.height=Math.round(img.naturalHeight*k);
  c.getContext('2d').drawImage(img,0,0,c.width,c.height);const blob=await new Promise(r=>c.toBlob(r,'image/jpeg',quality));
  return {name:file.name.replace(/\.[^.]+$/,'')+'.jpg',type:'image/jpeg',data:b64(await blob.arrayBuffer()),size:blob.size};}
 finally{URL.revokeObjectURL(url);}}

// ---------- AI assistant (every page) ----------
const AS={history:[],busy:false};
function assistInit(){const btn=$('fn-assist-btn'),box=$('fn-assist');
 btn.onclick=()=>{box.hidden=!box.hidden;if(!box.hidden){if(!AS.history.length)assistSay('assistant',{reply:'你好，我是平台助手。可以问我“怎么拍照打卡”“这个项目报价多少”“帮我出印刷文件”。查询我直接回答；需要改动数据的，我会生成工作单，审核通过后才执行。'});$('fn-assist-input').focus();}};
 put(box,h('div',{class:'assist-head'},h('strong',{},'AI 助手'),h('button',{class:'link',onclick:()=>{box.hidden=true;}},'收起')),h('div',{id:'fn-assist-log',class:'assist-log'}),
  h('form',{class:'assist-form',onsubmit:e=>{e.preventDefault();assistSend();}},h('input',{id:'fn-assist-input',placeholder:'想做什么？例如：我要拍照打卡',maxLength:400,autocomplete:'off'}),h('button',{class:'primary',id:'fn-assist-send'},'发送')));}
function assistSay(role,d){const log=$('fn-assist-log');const kids=[];
 if(role==='user')kids.push(h('p',{},d));
 else{if(d.reply)kids.push(h('p',{},String(d.reply).replace(/\*\*|^#+\s*/gm,'')));
  if(d.open&&d.open.url)kids.push(h('button',{class:'primary small',onclick:()=>{location.href=d.open.url;}},'打开：'+d.open.title));
  if(d.reads&&d.reads.length)kids.push(h('p',{class:'muted small'},'已查询：'+d.reads.map(r=>r.title||r.tool).join('、')));
  for(const w of d.drafts||[])kids.push(h('div',{class:'assist-wo'},h('strong',{},'已生成工作单 #'+w.id),h('span',{},w.title),h('a',{href:ROOT+'/workbench/#workorders'},'去审核')));
  if(d.error)kids.push(h('p',{class:'error'},d.error));}
 log.append(h('div',{class:'msg '+role},kids));log.scrollTop=log.scrollHeight;}
async function assistSend(){const inp=$('fn-assist-input');const msg=inp.value.trim();if(!msg||AS.busy)return;inp.value='';AS.busy=true;$('fn-assist-send').disabled=true;
 assistSay('user',msg);const wait=h('div',{class:'msg assistant muted'},'思考中…');$('fn-assist-log').append(wait);
 try{const ctx=window.FN_PAGE.context?window.FN_PAGE.context():{};const d=await api('POST','/assist',{message:msg,history:AS.history.slice(-6),page:window.FN_PAGE.title,...ctx});
  wait.remove();assistSay('assistant',d);AS.history.push({role:'user',text:msg},{role:'assistant',text:d.reply||''});}
 catch(e){wait.remove();assistSay('assistant',{error:e.message});}
 finally{AS.busy=false;$('fn-assist-send').disabled=false;inp.focus();}}

// ---------- small widgets ----------
function table(headers,rows,opts={}){return h('div',{class:'scroll'},h('table',{class:'fn-table'+(opts.cls?' '+opts.cls:'')},h('thead',{},h('tr',{},headers.map(x=>h('th',{},x)))),h('tbody',{},rows.length?rows:h('tr',{},h('td',{colspan:headers.length,class:'muted'},opts.empty||'暂无数据')))));}
const chip=(status,text)=>h('span',{class:'chip '+status},text);
async function projectPicker(current,onPick,opts={}){const list=await api('GET','/projects');const sel=h('select',{onchange:()=>onPick(+sel.value)},
 list.length?list.map(p=>h('option',{value:p.id,selected:p.id===current},p.code+' · '+p.name+(p.demo?'（演示）':''))):h('option',{value:''},'还没有项目'));
 return {el:h('label',{class:'picker'},opts.label||'项目',sel),list};}

document.addEventListener('DOMContentLoaded',()=>{assistInit();boot();});
