'use strict';
// #27 quote service: login, roles, company parameters, material library, area estimation, quote history, AI price references.
// Node 24 standard library only. Usage: node server/app.js  (env: see server/README.md)
const http=require('node:http'),crypto=require('node:crypto'),fs=require('node:fs'),path=require('node:path');
const {open,now}=require('./db.js');const AI=require('./ai.js');
const M=require('../src/model.js'),E=require('../src/estimate.js');
const BASE=(process.env.SAIG27_BASE||'/jiangan-fengniao/material-quote-audit').replace(/\/+$/,'');
const API=BASE+'/api';
// Shared company root: every service (plan, quote, print, site) lives under ROOT and shares one session cookie.
const ROOT=(process.env.FN_ROOT||'/jiangan-fengniao').replace(/\/+$/,'');const APIS=[API,ROOT+'/api'];
const SECURE=process.env.SAIG27_INSECURE_COOKIE!=='1';
const SESSION_MS=12*3600e3,MAX_BODY=1_500_000,MAX_UPLOAD=16_000_000;
const ROLES={admin:'系统管理员',manager:'报价主管',designer:'方案设计师',estimator:'报价员',producer:'印刷制作',site_lead:'现场负责人',worker:'施工师傅',viewer:'评审'};
// projects.demo: may create and work inside demonstration projects only (sandbox for judges).
const PERMS={
 admin:['users.manage','params.edit','materials.edit','ai.run','ai.decide','quotes.edit','quotes.all','audit.read','projects.edit','projects.all','print.run','site.manage','site.checkin'],
 manager:['params.edit','materials.edit','ai.run','ai.decide','quotes.edit','quotes.all','audit.read','projects.edit','projects.all','print.run','site.manage'],
 designer:['quotes.edit','quotes.all','projects.edit','projects.all','print.run'],
 estimator:['quotes.edit'],
 producer:['projects.all','print.run'],
 site_lead:['projects.all','site.manage','site.checkin'],
 worker:['site.checkin'],
 viewer:['quotes.all','audit.read','projects.all','projects.demo']};
const PARAM_FIELDS={companyName:{label:'公司名称',type:'text'},taxMode:{label:'计税口径',type:'enum',values:['exclusive','inclusive']},taxRate:{label:'税点 %',type:'dec',d:2,max:'100'},defaultLoss:{label:'默认损耗率 %',type:'dec',d:2,max:'100'},serviceFeeRate:{label:'安装搭建服务费率 %',type:'dec',d:2,max:'100'},serviceFeeName:{label:'服务费名称',type:'text'},transportFee:{label:'运输费（元/单）',type:'dec',d:2,max:'1000000'},transportFeeName:{label:'运输费名称',type:'text'},validDays:{label:'报价有效期（天）',type:'dec',d:0,max:'365'}};
const RULE_TYPES=Object.keys(E.RULES);
const hashToken=t=>crypto.createHash('sha256').update(t).digest('hex');
function hashPassword(pw,salt=crypto.randomBytes(16).toString('hex')){return {salt,hash:crypto.scryptSync(pw,salt,32,{N:16384,r:8,p:1}).toString('hex')};}
function verifyPassword(pw,salt,hash){const h=crypto.scryptSync(pw,salt,32,{N:16384,r:8,p:1});return crypto.timingSafeEqual(h,Buffer.from(hash,'hex'));}
class HttpError extends Error{constructor(status,msg){super(msg);this.status=status;}}
const fail=(s,m)=>{throw new HttpError(s,m);};

function createApp({dbFile,staticRoot=null,fetchImpl=fetch,checkLinks=true,today,lookup,plugins=[],dataDir=null,render=null,ai=null}={}){
 const db=open(dbFile);
 const q=(sql,...a)=>db.prepare(sql).all(...a),one=(sql,...a)=>db.prepare(sql).get(...a),run=(sql,...a)=>db.prepare(sql).run(...a);
 const log=(uid,action,target,detail)=>run('INSERT INTO audit_log(user_id,action,target,detail,created_at) VALUES(?,?,?,?,?)',uid??null,action,target??null,detail?JSON.stringify(detail):null,now());
 const failures=new Map();
 const params=()=>{const r=one('SELECT id,data,created_at FROM params_versions ORDER BY id DESC LIMIT 1');return r?{version:r.id,data:JSON.parse(r.data),updatedAt:r.created_at}:null;};
 const matRow=r=>r&&{id:r.id,name:r.name,unit:r.unit,price:r.price,category:r.category,spec:r.spec,specWidth:r.spec_width,specHeight:r.spec_height,rule:JSON.parse(r.rule),active:!!r.active,source:r.source,updatedAt:r.updated_at};
 const library=()=>q('SELECT * FROM materials WHERE active=1 ORDER BY category,name').map(matRow);
 const userOut=u=>({id:u.id,username:u.username,display:u.display,role:u.role,roleName:ROLES[u.role],active:!!u.active});

 function validateParams(data){
  const out={};for(const [k,f] of Object.entries(PARAM_FIELDS)){let v=String(data?.[k]??'').trim();
   if(f.type==='enum'){if(!f.values.includes(v))fail(400,f.label+'无效');}
   else if(f.type==='dec'){try{const n=E.dec(v,f.d,f.label);if(n>E.dec(f.max,f.d,f.label))fail(400,f.label+'超出范围');}catch(e){if(e instanceof HttpError)throw e;fail(400,e.message);}}
   else{if(v.length>60)fail(400,f.label+'过长');}
   out[k]=v;}
  return out;}
 function validateMaterial(b){
  const name=String(b?.name||'').trim();if(!name||name.length>40)fail(400,'物料名称须为 1–40 字');
  if(!['㎡','件'].includes(b.unit))fail(400,'计价单位只能是㎡或件');
  const price=String(b.price??'').trim();try{E.dec(price,2,'单价');}catch(e){fail(400,e.message);}
  const rule={...(b.rule||{type:'manual'})};if(!RULE_TYPES.includes(rule.type))fail(400,'测算规则无效');
  const clean={type:rule.type};
  const decs={cover:[['loss',2],['rollWidth',3]],per_area:[['coverage',2],['min',0]],perimeter:[['spacing',3],['height',3],['min',0]],fixed:[['qty',0]],manual:[]}[rule.type];
  for(const [k,d] of decs){const v=String(rule[k]??'').trim();if(v===''){continue;}try{E.dec(v,d,k);}catch(e){fail(400,'测算参数：'+e.message);}clean[k]=v;}
  if(rule.type==='cover'&&b.unit!=='㎡')fail(400,'按面积铺设只适用于㎡物料');
  if(rule.type==='per_area'&&!clean.coverage)fail(400,'按面积配置须填写每件覆盖面积');
  if(rule.type==='perimeter'&&b.unit==='件'&&!clean.spacing)fail(400,'按周长配置须填写间距');
  if(rule.type==='perimeter'&&b.unit==='㎡'&&!clean.height)fail(400,'按周长配置的㎡物料须填写高度');
  for(const k of ['specWidth','specHeight']){const v=String(b[k]??'').trim();if(v){try{E.dec(v,3,'规格尺寸');}catch(e){fail(400,e.message);}}}
  return {name,unit:b.unit,price,category:String(b.category||'').slice(0,20),spec:String(b.spec||'').slice(0,80),specWidth:String(b.specWidth||'').trim(),specHeight:String(b.specHeight||'').trim(),rule:clean};}
 function docIn(d){if(!d||typeof d!=='object')fail(400,'缺少报价内容');const s=JSON.stringify(d);if(s.length>1_000_000)fail(413,'报价内容过大');
  let doc;try{doc=M.normalize(structuredClone(d));}catch(e){fail(400,'报价格式无效：'+e.message);}
  for(const k of ['prices','points','items'])if(doc[k].length>500)fail(400,'每张表最多 500 行');return doc;}
 const summary=(doc,result)=>({net:result.totals?.net??null,tax:result.totals?.tax??null,total:result.totals?.total??null,issues:result.issues.length,lines:doc.items.length});
 function canSeeQuote(u,qr){return qr.owner_id===u.id||u.perms.includes('quotes.all');}
 function canEditQuote(u,qr){return u.perms.includes('quotes.edit')&&(qr.owner_id===u.id||u.perms.includes('quotes.all'));}
 function saveVersion(qid,u,doc,zones,note){
  const result=M.analyze(structuredClone(doc));const v=(one('SELECT MAX(version) v FROM quote_versions WHERE quote_id=?',qid).v||0)+1;
  run('INSERT INTO quote_versions(quote_id,version,doc,result,params_version,zones,note,user_id,created_at) VALUES(?,?,?,?,?,?,?,?,?)',qid,v,JSON.stringify(doc),JSON.stringify(result),params()?.version??null,zones?JSON.stringify(zones):null,String(note||'').slice(0,200),u.id,now());
  run('UPDATE quotes SET updated_at=? WHERE id=?',now(),qid);return {version:v,result};}

 const routes=[];const R=(method,pattern,perm,fn,opt={})=>routes.push({method,re:new RegExp('^'+pattern.replace(/:(\w+)/g,'(?<$1>\\d+)').replace(/\*(\w+)/g,'(?<$1>[A-Za-z0-9_-]+)')+'$'),perm,fn,maxBody:opt.maxBody||MAX_BODY,raw:!!opt.raw});
 R('POST','/login',null,async({body,ip,res})=>{
  const username=String(body?.username||'').trim().toLowerCase(),pw=String(body?.password||'');const key=ip+'|'+username;const f=failures.get(key);
  if(f&&f.n>=5&&Date.now()-f.t<10*60e3)fail(429,'尝试次数过多，请 10 分钟后再试');
  const u=one('SELECT * FROM users WHERE username=?',username);
  if(!u||!u.active||!verifyPassword(pw,u.salt,u.hash)){failures.set(key,{n:(f&&Date.now()-f.t<10*60e3?f.n:0)+1,t:Date.now()});log(u?.id,'login.fail',username);fail(401,'账号或密码不正确');}
  failures.delete(key);const token=crypto.randomBytes(32).toString('base64url'),csrf=crypto.randomBytes(24).toString('base64url');
  run('DELETE FROM sessions WHERE expires_at<?',Date.now());run('INSERT INTO sessions(token_hash,user_id,csrf,expires_at) VALUES(?,?,?,?)',hashToken(token),u.id,csrf,Date.now()+SESSION_MS);
  res.setHeader('Set-Cookie',`q27=${token}; Path=${ROOT}/; HttpOnly; SameSite=Strict; Max-Age=${SESSION_MS/1000}`+(SECURE?'; Secure':''));log(u.id,'login');
  return {user:userOut(u),perms:PERMS[u.role],csrf};});
 R('POST','/logout','',async({u,res,token})=>{run('DELETE FROM sessions WHERE token_hash=?',hashToken(token));res.setHeader('Set-Cookie',[ROOT,BASE].map(p=>`q27=; Path=${p}/; HttpOnly; SameSite=Strict; Max-Age=0`+(SECURE?'; Secure':'')));log(u.id,'logout');return {ok:true};});
 R('GET','/me','',async({u,session})=>({user:userOut(u),perms:u.perms,csrf:session.csrf,roles:ROLES,matrix:PERMS,ai:{ready:AI.config().ready,model:AI.config().ready?AI.config().model:null,mode:AI.config().mode}}));
 R('GET','/params','',async()=>({...params(),fields:PARAM_FIELDS}));
 R('GET','/params/history','',async()=>q('SELECT p.id,p.data,p.created_at,p.note,u.display FROM params_versions p LEFT JOIN users u ON u.id=p.user_id ORDER BY p.id DESC LIMIT 50').map(r=>({version:r.id,data:JSON.parse(r.data),at:r.created_at,by:r.display,note:r.note})));
 R('PUT','/params','params.edit',async({u,body})=>{const data=validateParams(body?.data);const before=params();const r=run('INSERT INTO params_versions(data,user_id,created_at,note) VALUES(?,?,?,?)',JSON.stringify(data),u.id,now(),String(body?.note||'').slice(0,200));log(u.id,'params.update','v'+r.lastInsertRowid,{before:before?.data,after:data});return params();});
 R('GET','/materials','',async()=>({items:q('SELECT * FROM materials ORDER BY active DESC,category,name').map(matRow),rules:E.RULES}));
 R('POST','/materials','materials.edit',async({u,body})=>{const m=validateMaterial(body);if(one('SELECT id FROM materials WHERE name=?',m.name))fail(409,'物料名称已存在');
  const r=run('INSERT INTO materials(name,unit,price,category,spec,spec_width,spec_height,rule,source,updated_by,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)',m.name,m.unit,m.price,m.category,m.spec,m.specWidth,m.specHeight,JSON.stringify(m.rule),'人工录入',u.id,now());
  run('INSERT INTO material_history(material_id,before,after,user_id,reason,created_at) VALUES(?,?,?,?,?,?)',r.lastInsertRowid,null,JSON.stringify(m),u.id,'新增',now());log(u.id,'material.create',m.name);return matRow(one('SELECT * FROM materials WHERE id=?',r.lastInsertRowid));});
 R('PUT','/materials/:id','materials.edit',async({u,body,p})=>{const old=one('SELECT * FROM materials WHERE id=?',+p.id)||fail(404,'物料不存在');const m=validateMaterial(body);
  if(m.name!==old.name&&one('SELECT id FROM materials WHERE name=?',m.name))fail(409,'物料名称已存在');const active=body.active===false?0:1;
  run('UPDATE materials SET name=?,unit=?,price=?,category=?,spec=?,spec_width=?,spec_height=?,rule=?,active=?,source=?,updated_by=?,updated_at=? WHERE id=?',m.name,m.unit,m.price,m.category,m.spec,m.specWidth,m.specHeight,JSON.stringify(m.rule),active,'人工修改',u.id,now(),old.id);
  run('INSERT INTO material_history(material_id,before,after,user_id,reason,created_at) VALUES(?,?,?,?,?,?)',old.id,JSON.stringify(matRow(old)),JSON.stringify({...m,active:!!active}),u.id,String(body.reason||'人工修改').slice(0,200),now());log(u.id,'material.update',m.name,{price:[old.price,m.price]});
  return matRow(one('SELECT * FROM materials WHERE id=?',old.id));});
 R('GET','/materials/:id/history','',async({p})=>q('SELECT h.*,u.display FROM material_history h LEFT JOIN users u ON u.id=h.user_id WHERE material_id=? ORDER BY h.id DESC',+p.id).map(r=>({at:r.created_at,by:r.display,reason:r.reason,before:r.before&&JSON.parse(r.before),after:JSON.parse(r.after)})));
 R('POST','/estimate','',async({body})=>{const zones=Array.isArray(body?.zones)?body.zones.slice(0,50):fail(400,'缺少区域');const pr=params()||fail(503,'尚未设定公司参数');
  const lib=library();const e=E.estimate(lib,pr.data,zones);let quote=null;
  if(e.points.length){try{quote=E.buildQuote(lib,pr.data,e.points,{name:String(body?.name||'面积测算报价').slice(0,80)});}catch(err){e.errors.push(err.message);}}
  return {...e,quote,paramsVersion:pr.version};});
 R('GET','/quotes','',async({u})=>{const rows=u.perms.includes('quotes.all')?q('SELECT q.*,u.display owner FROM quotes q JOIN users u ON u.id=q.owner_id ORDER BY q.updated_at DESC'):q('SELECT q.*,u.display owner FROM quotes q JOIN users u ON u.id=q.owner_id WHERE owner_id=? ORDER BY q.updated_at DESC',u.id);
  return rows.map(r=>{const v=one('SELECT version,result,doc,created_at FROM quote_versions WHERE quote_id=? ORDER BY version DESC LIMIT 1',r.id);return {id:r.id,title:r.title,client:r.client,owner:r.owner,status:r.status,updatedAt:r.updated_at,version:v?.version,...(v?summary(JSON.parse(v.doc),JSON.parse(v.result)):{})};});});
 R('POST','/quotes','quotes.edit',async({u,body})=>{const title=String(body?.title||'').trim().slice(0,80)||fail(400,'请填写报价标题');const doc=docIn(body.doc);
  const r=run('INSERT INTO quotes(title,client,owner_id,created_at,updated_at) VALUES(?,?,?,?,?)',title,String(body.client||'').slice(0,80),u.id,now(),now());const s=saveVersion(r.lastInsertRowid,u,doc,body.zones,body.note||'新建');
  log(u.id,'quote.create','#'+r.lastInsertRowid,{title});return {id:Number(r.lastInsertRowid),version:s.version,summary:summary(doc,s.result)};});
 R('GET','/quotes/:id','',async({u,p})=>{const qr=one('SELECT q.*,u.display owner FROM quotes q JOIN users u ON u.id=q.owner_id WHERE q.id=?',+p.id)||fail(404,'报价不存在');if(!canSeeQuote(u,qr))fail(403,'无权查看此报价');
  const versions=q('SELECT v.version,v.doc,v.result,v.note,v.created_at,v.params_version,u.display FROM quote_versions v JOIN users u ON u.id=v.user_id WHERE quote_id=? ORDER BY version DESC',qr.id).map(v=>({version:v.version,note:v.note,at:v.created_at,by:v.display,paramsVersion:v.params_version,...summary(JSON.parse(v.doc),JSON.parse(v.result))}));
  return {id:qr.id,title:qr.title,client:qr.client,owner:qr.owner,status:qr.status,canEdit:canEditQuote(u,qr),versions};});
 R('GET','/quotes/:id/versions/:v','',async({u,p})=>{const qr=one('SELECT * FROM quotes WHERE id=?',+p.id)||fail(404,'报价不存在');if(!canSeeQuote(u,qr))fail(403,'无权查看此报价');
  const v=one('SELECT * FROM quote_versions WHERE quote_id=? AND version=?',qr.id,+p.v)||fail(404,'版本不存在');return {quoteId:qr.id,title:qr.title,version:v.version,doc:JSON.parse(v.doc),result:JSON.parse(v.result),zones:v.zones&&JSON.parse(v.zones),note:v.note,at:v.created_at};});
 R('POST','/quotes/:id/versions','quotes.edit',async({u,p,body})=>{const qr=one('SELECT * FROM quotes WHERE id=?',+p.id)||fail(404,'报价不存在');if(!canEditQuote(u,qr))fail(403,'无权修改此报价');
  const doc=docIn(body?.doc);const s=saveVersion(qr.id,u,doc,body.zones,body.note||'修改');log(u.id,'quote.version','#'+qr.id+' v'+s.version);return {id:qr.id,version:s.version,summary:summary(doc,s.result)};});
 R('POST','/materials/:id/price-refs','ai.run',async({u,p,body})=>{const m=matRow(one('SELECT * FROM materials WHERE id=?',+p.id))||fail(404,'物料不存在');
  const urls=Array.isArray(body?.urls)?body.urls.map(String).filter(x=>x.trim()):[];let r;try{r=(AI.config().mode==='search'&&!urls.length)?await AI.lookup(m,{fetchImpl,checkLinks,today,lookup}):await AI.extract(m,urls,{fetchImpl,today,lookup});}catch(e){log(u.id,'ai.fail',m.name,{message:e.message});fail(e.status||502,e.message);}
  const ins=run('INSERT INTO price_refs(material_id,status,model,query,items,rejected,summary,user_id,created_at) VALUES(?,?,?,?,?,?,?,?,?)',m.id,'pending',r.model,r.mode==='extract'?'网页：'+urls.join(' '):'联网检索：'+r.query,JSON.stringify(r.items),JSON.stringify(r.rejected),r.summary,u.id,now());
  log(u.id,'ai.lookup',m.name,{kept:r.items.length,rejected:r.rejected.length});return {id:Number(ins.lastInsertRowid),...r};});
 R('GET','/price-refs','',async({url})=>{const mid=+url.searchParams.get('material')||null;return q('SELECT r.*,m.name material,m.unit,m.price current,u.display FROM price_refs r JOIN materials m ON m.id=r.material_id LEFT JOIN users u ON u.id=r.user_id'+(mid?' WHERE material_id=?':'')+' ORDER BY r.id DESC LIMIT 100',...(mid?[mid]:[])).map(r=>({id:r.id,materialId:r.material_id,material:r.material,unit:r.unit,currentPrice:r.current,status:r.status,model:r.model,query:r.query,items:JSON.parse(r.items),rejected:JSON.parse(r.rejected),summary:r.summary,by:r.display,at:r.created_at,decidedAt:r.decided_at}));});
 R('POST','/price-refs/:id/adopt','ai.decide',async({u,p,body})=>{const r=one('SELECT * FROM price_refs WHERE id=?',+p.id)||fail(404,'参考不存在');if(r.status!=='pending')fail(409,'此参考已处理');
  const price=String(body?.price??'').trim();try{if(E.dec(price,2,'采纳单价')<=0n)fail(400,'采纳单价须大于 0');}catch(e){if(e instanceof HttpError)throw e;fail(400,e.message);}
  const old=one('SELECT * FROM materials WHERE id=?',r.material_id);const reason='参考 AI 检索 #'+r.id+' 人工确认采纳'+(body.reason?'：'+String(body.reason).slice(0,120):'');
  run('UPDATE materials SET price=?,source=?,updated_by=?,updated_at=? WHERE id=?',price,'AI 参考 #'+r.id+' 人工采纳',u.id,now(),old.id);
  run('INSERT INTO material_history(material_id,before,after,user_id,reason,created_at) VALUES(?,?,?,?,?,?)',old.id,JSON.stringify(matRow(old)),JSON.stringify({...matRow(old),price}),u.id,reason,now());
  run('UPDATE price_refs SET status=?,decided_by=?,decided_at=? WHERE id=?','adopted',u.id,now(),r.id);log(u.id,'ai.adopt',old.name,{from:old.price,to:price,ref:r.id});return {ok:true,material:matRow(one('SELECT * FROM materials WHERE id=?',old.id))};});
 R('POST','/price-refs/:id/reject','ai.decide',async({u,p})=>{const r=one('SELECT * FROM price_refs WHERE id=?',+p.id)||fail(404,'参考不存在');if(r.status!=='pending')fail(409,'此参考已处理');run('UPDATE price_refs SET status=?,decided_by=?,decided_at=? WHERE id=?','rejected',u.id,now(),r.id);log(u.id,'ai.reject','#'+r.id);return {ok:true};});
 R('GET','/users','users.manage',async()=>q('SELECT * FROM users ORDER BY id').map(userOut));
 R('POST','/users','users.manage',async({u,body})=>{const username=String(body?.username||'').trim().toLowerCase();if(!/^[a-z0-9_.-]{3,32}$/.test(username))fail(400,'账号须为 3–32 位小写字母、数字或 _.-');if(!ROLES[body.role])fail(400,'角色无效');
  const pw=String(body.password||'');if(pw.length<10)fail(400,'密码至少 10 位');if(one('SELECT id FROM users WHERE username=?',username))fail(409,'账号已存在');
  const h=hashPassword(pw);const r=run('INSERT INTO users(username,display,role,salt,hash,created_at) VALUES(?,?,?,?,?,?)',username,String(body.display||username).slice(0,30),body.role,h.salt,h.hash,now());log(u.id,'user.create',username,{role:body.role});return userOut(one('SELECT * FROM users WHERE id=?',r.lastInsertRowid));});
 R('PUT','/users/:id','users.manage',async({u,p,body})=>{const t=one('SELECT * FROM users WHERE id=?',+p.id)||fail(404,'账号不存在');const role=body.role??t.role;if(!ROLES[role])fail(400,'角色无效');const active=body.active===false?0:1;
  if(t.id===u.id&&(role!=='admin'||!active))fail(400,'不能降低或停用自己的管理员账号');
  run('UPDATE users SET role=?,active=?,display=? WHERE id=?',role,active,String(body.display||t.display).slice(0,30),t.id);
  if(body.password){if(String(body.password).length<10)fail(400,'密码至少 10 位');const h=hashPassword(String(body.password));run('UPDATE users SET salt=?,hash=? WHERE id=?',h.salt,h.hash,t.id);run('DELETE FROM sessions WHERE user_id=?',t.id);}
  if(!active)run('DELETE FROM sessions WHERE user_id=?',t.id);log(u.id,'user.update',t.username,{role,active:!!active,password:!!body.password});return userOut(one('SELECT * FROM users WHERE id=?',t.id));});
 R('GET','/audit','audit.read',async()=>q('SELECT a.*,u.display FROM audit_log a LEFT JOIN users u ON u.id=a.user_id ORDER BY a.id DESC LIMIT 200').map(r=>({at:r.created_at,by:r.display,action:r.action,target:r.target,detail:r.detail&&JSON.parse(r.detail)})));

 function session(req){const m=/(?:^|;\s*)q27=([A-Za-z0-9_-]+)/.exec(req.headers.cookie||'');if(!m)return null;const s=one('SELECT * FROM sessions WHERE token_hash=?',hashToken(m[1]));if(!s||s.expires_at<Date.now())return null;
  const u=one('SELECT * FROM users WHERE id=? AND active=1',s.user_id);return u?{s,u:{...u,perms:PERMS[u.role]},token:m[1]}:null;}
 function readBody(req,max=MAX_BODY){return new Promise((ok,no)=>{let n=0;const parts=[];req.on('data',c=>{n+=c.length;if(n>max){no(new HttpError(413,'请求过大'));req.destroy();}else parts.push(c);});req.on('end',()=>{if(!n)return ok(null);try{ok(JSON.parse(Buffer.concat(parts).toString('utf8')));}catch{no(new HttpError(400,'JSON 格式错误'));}});req.on('error',no);});}
 const send=(res,status,obj)=>{res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});res.end(JSON.stringify(obj));};
 async function handle(req,res){
  const url=new URL(req.url,'http://x');
  const apiBase=APIS.find(a=>url.pathname.startsWith(a+'/'));
  if(!apiBase){
   if(staticRoot&&req.method==='GET'&&url.pathname.startsWith(ROOT+'/')){const rel=url.pathname.slice(ROOT.length+1);const f=path.join(staticRoot,rel.endsWith('/')||!rel?rel+'index.html':rel);
    if(f.startsWith(staticRoot)&&fs.existsSync(f)&&fs.statSync(f).isFile()){res.writeHead(200,{'Content-Type':f.endsWith('.html')?'text/html; charset=utf-8':f.endsWith('.svg')?'image/svg+xml':f.endsWith('.png')?'image/png':f.endsWith('.jpg')?'image/jpeg':'application/octet-stream','Cache-Control':'no-store','Content-Security-Policy':"default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob: 'self'; media-src blob:; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'"});return res.end(fs.readFileSync(f));}}
   return send(res,404,{error:'未找到'});}
  const sub=url.pathname.slice(apiBase.length);
  try{
   const route=routes.find(r=>r.method===req.method&&r.re.test(sub));if(!route)fail(404,'接口不存在');
   const ctx={req,res,url,p:route.re.exec(sub).groups||{},ip:req.headers['x-real-ip']||req.socket.remoteAddress};
   if(route.perm!==null){const s=session(req);if(!s)fail(401,'请先登录');ctx.u=s.u;ctx.session=s.s;ctx.token=s.token;
    if(req.method!=='GET'&&req.headers['x-csrf-token']!==s.s.csrf)fail(403,'页面已过期，请重新登录');
    if(route.perm&&!s.u.perms.includes(route.perm))fail(403,'当前角色没有此权限');}
   if(req.method!=='GET'&&req.method!=='DELETE'){if(!/^application\/json\b/.test(req.headers['content-type']||''))fail(415,'只接受 JSON');ctx.body=await readBody(req,route.maxBody);}
   const out=await route.fn(ctx);if(route.raw&&out&&out.buffer){res.writeHead(200,{'Content-Type':out.type,'Content-Length':out.buffer.length,'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff','Content-Disposition':(out.download?'attachment':'inline')+"; filename*=UTF-8''"+encodeURIComponent(out.name||'file')});return res.end(out.buffer);}
   send(res,200,out);
  }catch(e){if(e instanceof HttpError)send(res,e.status,{error:e.message});else{console.error('internal error',e&&e.stack?e.stack.split('\n')[0]:e);send(res,500,{error:'服务器内部错误'});}}
 }
 // Internal call of an API route as user u, with the same permission rules as HTTP (used by the AI action layer).
 async function invoke(u,method,pathq,body=null){const url=new URL(pathq,'http://x');const sub=url.pathname;
  const route=routes.find(r=>r.method===method&&r.re.test(sub));if(!route)fail(404,'接口不存在：'+method+' '+sub);
  if(route.perm&&!u.perms.includes(route.perm))fail(403,'当前角色没有此权限');
  const out=await route.fn({u,url,p:route.re.exec(sub).groups||{},body,ip:'assistant',session:{csrf:''},internal:true});
  return route.raw&&out&&out.buffer?{file:out.name,type:out.type,size:out.buffer.length}:out;}
 const app={dataDir,render,ai,db,handle,invoke,hashPassword,params,library,PERMS,ROLES,BASE,API,ROOT};
 Object.assign(app,{R,q,one,run,log,fail,HttpError,matRow,fetchImpl,today,lookup,MAX_UPLOAD});
 for(const plug of plugins)plug(app);
 return app;
}
module.exports={createApp,hashPassword,PERMS,ROLES};
if(require.main===module){
 const {seed}=require('./seed.js');
 const dbFile=process.env.SAIG27_DB||path.join(__dirname,'../data/quote27.db');fs.mkdirSync(path.dirname(dbFile),{recursive:true});
 const app=createApp({dbFile,dataDir:path.dirname(dbFile),plugins:[require('./assist.js'),require('./fengniao.js')],staticRoot:process.env.SAIG27_STATIC?path.resolve(process.env.SAIG27_STATIC):null});seed(app);
 const port=+process.env.PORT||8787,host=process.env.HOST||'127.0.0.1';
 http.createServer(app.handle).listen(port,host,()=>console.log('quote27 api on http://'+host+':'+port+app.API+'  ai='+(AI.config().ready?'configured':'not configured')));
}
