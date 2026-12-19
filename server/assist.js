'use strict';
// AI action layer shared by every Fengniao service.
// Every service registers its operations as tools (app.tool) and its screens as pages (app.page).
//  - read tools: run immediately with the asking user's own permissions (same checks as the HTTP API);
//  - write tools: never run directly; the assistant drafts a work order that a person reviews and approves;
//  - pages: the assistant can open the matching screen (e.g. "我要拍照打卡" opens the check-in page).
// POST /assist answers "how do I…" and drafts work orders; POST /agent/today lists today's work as work orders.
const {now}=require('./db.js');
const SCHEMA=`CREATE TABLE IF NOT EXISTS workorders(id INTEGER PRIMARY KEY, project_id INTEGER, service TEXT NOT NULL, tool TEXT NOT NULL, args TEXT NOT NULL, title TEXT NOT NULL, reason TEXT NOT NULL DEFAULT '', priority TEXT NOT NULL DEFAULT 'normal', source TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'pending', created_by INTEGER, created_at TEXT NOT NULL, reviewed_by INTEGER, reviewed_at TEXT, review_note TEXT, result TEXT, error TEXT);
CREATE INDEX IF NOT EXISTS workorders_status ON workorders(status,created_at);`;
const SERVICES={plan:'活动方案',quote:'报价核算',print:'印刷文件',site:'现场打卡',progress:'进度看板',admin:'后台管理'};
const PRIORITY=['high','normal','low'];

module.exports=function assist(app){
 const {R,q,one,run,log,fail,db}=app;db.exec(SCHEMA);
 run("UPDATE workorders SET status='failed',error='服务重启，执行中断，请重新提交' WHERE status='running'");
 const tools=new Map(),pages=new Map(),briefs=[];
 // tool({name, service, title, kind:'read'|'write', perm, desc, args:{key:'说明'}, call:(u,args)=>…, project:(args)=>id})
 app.tool=t=>{if(!/^[a-z]+\.[a-zA-Z.]+$/.test(t.name)||!SERVICES[t.service]||!['read','write'].includes(t.kind))throw Error('bad tool '+t.name);tools.set(t.name,{perm:'',args:{},...t});};
 // page({key, service, title, path, perm, desc, params:{key:'说明'}})
 app.page=p=>pages.set(p.key,{perm:'',params:{},...p});
 // brief((u)=>[lines]) — each service contributes a short status snapshot for the "today" agent.
 app.brief=fn=>briefs.push(fn);
 app.tools=tools;app.pages=pages;
 const allowed=(u,x)=>!x.perm||u.perms.includes(x.perm);
 const gw=()=>app.fn?.gw||fail(503,'AI 接口未配置');
 const clean=(a,spec)=>{const o={};for(const k of Object.keys(spec||{}))if(a&&a[k]!==undefined&&a[k]!==null&&a[k]!=='')o[k]=typeof a[k]==='object'?a[k]:String(a[k]).slice(0,2000);return o;};
 const toolText=u=>[...tools.values()].filter(t=>allowed(u,t)).map(t=>`- ${t.name}｜${t.kind==='read'?'查询':'改动（需审核）'}｜${t.title}：${t.desc}${Object.keys(t.args).length?'｜参数 '+Object.entries(t.args).map(([k,v])=>k+'='+v).join('，'):''}`).join('\n');
 const pageText=u=>[...pages.values()].filter(p=>allowed(u,p)).map(p=>`- ${p.key}｜${SERVICES[p.service]}｜${p.title}：${p.desc}${Object.keys(p.params).length?'｜参数 '+Object.entries(p.params).map(([k,v])=>k+'='+v).join('，'):''}`).join('\n');
 const pageUrl=(key,params)=>{const p=pages.get(key);const qs=new URLSearchParams(clean(params,p.params)).toString();return app.ROOT+p.path+(qs?(p.path.includes('?')?'&':'?')+qs:'');};
 const woOut=r=>r&&{id:r.id,projectId:r.project_id,service:r.service,serviceName:SERVICES[r.service],tool:r.tool,toolTitle:tools.get(r.tool)?.title||r.tool,args:JSON.parse(r.args),title:r.title,reason:r.reason,priority:r.priority,source:r.source,status:r.status,
  createdBy:r.created_by,createdByName:r.cname||null,createdAt:r.created_at,reviewedBy:r.reviewed_by,reviewedByName:r.rname||null,reviewedAt:r.reviewed_at,reviewNote:r.review_note,result:r.result&&JSON.parse(r.result),error:r.error};
 function draft(u,d,source){const t=tools.get(String(d?.tool||''));if(!t||t.kind!=='write'||!allowed(u,t))return null;const args=clean(d.args,t.args);
  // Ids must point at real records; models sometimes invent ids (e.g. "FN261218-001-main"), which would only fail on approval.
  const TABLE={projectId:'projects',materialId:'materials',quoteId:'quotes',checkinId:'checkins',jobId:'print_jobs'};
  for(const [k,v] of Object.entries(args)){if(!/Id$/.test(k)||v===''||v==null)continue;if(!/^\d{1,9}$/.test(String(v)))return null;
   if(TABLE[k]&&!one('SELECT id FROM '+TABLE[k]+' WHERE id=?',+v))return null;}
  let pid=null;try{pid=t.project?t.project(args):(args.projectId?+args.projectId:null);}catch{}
  const title=String(d.title||t.title).slice(0,80),reason=String(d.reason||'').slice(0,400),pr=PRIORITY.includes(d.priority)?d.priority:'normal';
  const dup=one("SELECT id FROM workorders WHERE status='pending' AND tool=? AND args=? AND created_by=?",t.name,JSON.stringify(args),u.id);if(dup)return dup.id;
  const id=Number(run('INSERT INTO workorders(project_id,service,tool,args,title,reason,priority,source,status,created_by,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)',Number.isFinite(pid)?pid:null,t.service,t.name,JSON.stringify(args),title,reason,pr,source,'pending',u.id,now()).lastInsertRowid);
  log(u.id,'workorder.draft',String(id),{tool:t.name,source});return id;}
 async function read(u,calls){const out=[];for(const c of (Array.isArray(calls)?calls:[]).slice(0,3)){const t=tools.get(String(c?.tool||''));
   if(!t||t.kind!=='read'||!allowed(u,t)){out.push({tool:c?.tool,error:'不可用'});continue;}
   try{const r=await t.call(u,clean(c.args,t.args));out.push({tool:t.name,result:r});}catch(e){out.push({tool:t.name,error:e.message});}}
  return out;}
 // simple per-user rate limit for AI calls
 const hits=new Map();function limit(u){const t=Date.now(),a=(hits.get(u.id)||[]).filter(x=>t-x<600000);if(a.length>=40)fail(429,'AI 助手调用过于频繁，请稍后再试');a.push(t);hits.set(u.id,a);}
 const SYS='你是蜂鸟创意（活动布置与搭建公司）内部系统的 AI 助手。你只能使用下面列出的查询工具、改动工具和功能页面，不能编造数据或功能。改动类操作一律生成工作单交给人审核，绝不说“已完成”。回答用简体中文，简洁直接；reply 是纯文字，不用 Markdown 符号（如 **、#），可以分行；称呼项目用名称或编号（如 FN261218-001），不要写数据库 id。只输出 JSON。';
 const OUT='{"reply":"给用户的回答（怎么操作、或基于查询结果的结论；如生成了工作单，说明需审核）","open":{"page":"页面 key","params":{}} 或 null,"read":[{"tool":"查询工具名","args":{}}],"drafts":[{"tool":"改动工具名","args":{},"title":"工作单标题","reason":"为什么要做","priority":"high|normal|low"}]}';
 // app.today is an optional fixed date string (tests); otherwise use the Asia/Shanghai calendar date.
 const todayText=()=>app.today||new Date(Date.now()+8*3600e3).toISOString().slice(0,10);
 function ctxText(u,b){return `当前用户：${u.display}（角色：${app.ROLES[u.role]||u.role}）。当前页面：${String(b.page||'未知').slice(0,40)}${b.projectId?'；当前项目 id='+(+b.projectId):''}。今天：${todayText()}。`;}
 R('GET','/assist/catalog','',async({u})=>({tools:[...tools.values()].filter(t=>allowed(u,t)).map(t=>({name:t.name,service:t.service,serviceName:SERVICES[t.service],title:t.title,kind:t.kind,desc:t.desc,args:t.args})),
  pages:[...pages.values()].filter(p=>allowed(u,p)).map(p=>({key:p.key,service:p.service,title:p.title,path:app.ROOT+p.path,desc:p.desc})),ai:!!app.fn?.gw?.config().ready}));
 R('POST','/assist','',async({u,body})=>{const msg=String(body?.message||'').trim().slice(0,800);if(!msg)fail(400,'请输入问题');limit(u);const G=gw();
  const hist=(Array.isArray(body.history)?body.history:[]).slice(-6).map(h=>(h.role==='user'?'用户：':'助手：')+String(h.text||'').slice(0,300)).join('\n');
  const base=`${ctxText(u,body)}\n可用功能页面：\n${pageText(u)||'- 无'}\n查询工具（可直接执行）：\n${toolText(u)||'- 无'}\n${hist?'最近对话：\n'+hist+'\n':''}用户：${msg}\n`;
  const t0=Date.now();
  let r=(await G.chat({model:G.config().fast,system:SYS,user:base+`\n规则：用户想做某件事时，open 给出对应页面；需要数据才能回答时，在 read 里列出最多 3 个查询（此时 reply 可留空，系统会把结果再给你）；用户明确要求改动时，在 drafts 里生成工作单。只输出 JSON：${OUT}`,maxTokens:1500,timeout:90000})).data||{};
  let reads=[];
  if(Array.isArray(r.read)&&r.read.length){reads=await read(u,r.read);
   const data=JSON.stringify(reads).slice(0,12000);
   const r2=(await G.chat({model:G.config().fast,system:SYS,user:base+`\n查询结果：${data}\n请根据查询结果回答用户；如果用户要求改动，生成工作单；需要打开页面时给出 open。只输出 JSON：${OUT}`,maxTokens:1500,timeout:90000})).data||{};
   r={...r2,open:r2.open||r.open,drafts:[...(r.drafts||[]),...(r2.drafts||[])]};}
  const drafts=[];for(const d of (Array.isArray(r.drafts)?r.drafts:[]).slice(0,5)){const id=draft(u,d,'assist');if(id)drafts.push(woOut(one('SELECT * FROM workorders WHERE id=?',id)));}
  let open=null;const pk=r.open&&pages.get(String(r.open.page||''));if(pk&&allowed(u,pk))open={key:pk.key,title:pk.title,url:pageUrl(pk.key,r.open.params)};
  log(u.id,'assist.ask','',{page:String(body.page||'').slice(0,40),reads:reads.map(x=>x.tool),drafts:drafts.length,open:open?.key||null});
  return {reply:String(r.reply||(drafts.length?'已生成工作单，请审核。':open?'已为你打开「'+open.title+'」。':'我没理解，请换个说法。')).slice(0,1500),open,reads:reads.map(x=>({tool:x.tool,title:tools.get(x.tool)?.title||x.tool,ok:!x.error})),drafts,ms:Date.now()-t0};});
 // "今天要处理哪些工作": each service gives a snapshot; the agent drafts work orders for human review.
 R('POST','/agent/today','',async({u,body})=>{limit(u);const G=gw();
  const lines=[];for(const fn of briefs){try{lines.push(...(await fn(u))||[]);}catch(e){lines.push('（某服务状态读取失败：'+e.message+'）');}}
  const pend=q("SELECT title FROM workorders WHERE status='pending' ORDER BY id DESC LIMIT 20").map(r=>'- '+r.title);
  const t0=Date.now();
  const r=(await G.chat({model:G.config().text,system:SYS,user:`${ctxText(u,body||{})}\n各服务当前状态：\n${lines.join('\n')||'- 暂无数据'}\n已在待审核的工作单（不要重复）：\n${pend.join('\n')||'- 无'}\n可用改动工具（只能用这些生成工作单）：\n${[...tools.values()].filter(t=>t.kind==='write'&&allowed(u,t)).map(t=>`- ${t.name}｜${t.title}：${t.desc}｜参数 ${Object.entries(t.args).map(([k,v])=>k+'='+v).join('，')}`).join('\n')||'- 无'}\n
请以这个角色的视角，判断今天最该处理的工作（最多 6 项，按优先级），能用工具完成的就生成工作单（参数必须来自上面的状态，不要编造 id），不能用工具完成的写在 notes。只输出 JSON：{"summary":"今天的工作重点，2–3 句","drafts":[{"tool":"","args":{},"title":"","reason":"","priority":"high|normal|low"}],"notes":["需要人工处理、无法用工具完成的事项"]}`,maxTokens:2500,timeout:180000})).data||{};
  const drafts=[];for(const d of (Array.isArray(r.drafts)?r.drafts:[]).slice(0,6)){const id=draft(u,d,'today');if(id)drafts.push(woOut(one('SELECT * FROM workorders WHERE id=?',id)));}
  log(u.id,'agent.today','',{drafts:drafts.length});
  return {summary:String(r.summary||'').slice(0,600),drafts,notes:(Array.isArray(r.notes)?r.notes:[]).slice(0,6).map(x=>String(x).slice(0,200)),snapshot:lines,ms:Date.now()-t0};});
 const SEL='SELECT w.*,a.display cname,b.display rname FROM workorders w LEFT JOIN users a ON a.id=w.created_by LEFT JOIN users b ON b.id=w.reviewed_by';
 const visible=(u,r)=>r.created_by===u.id||allowed(u,tools.get(r.tool)||{perm:'users.manage'})||u.perms.includes('projects.all');
 R('GET','/workorders','',async({u,url})=>{const st=url.searchParams.get('status');const rows=st?q(SEL+' WHERE w.status=? ORDER BY w.id DESC LIMIT 200',st):q(SEL+' ORDER BY w.id DESC LIMIT 200');
  return {workorders:rows.filter(r=>visible(u,r)).map(woOut)};});
 R('POST','/workorders','',async({u,body})=>{const id=draft(u,body,'manual');if(!id)fail(400,'工具不存在或当前角色无权使用');return woOut(one(SEL+' WHERE w.id=?',id));});
 R('POST','/workorders/:id/approve','',async({u,p,body})=>{const r=one(SEL+' WHERE w.id=?',+p.id)||fail(404,'工作单不存在');if(r.status!=='pending')fail(409,'工作单已处理');
  const t=tools.get(r.tool)||fail(400,'工具已下线');if(!allowed(u,t))fail(403,'当前角色无权审核此工作单');
  run("UPDATE workorders SET status='running',reviewed_by=?,reviewed_at=?,review_note=? WHERE id=? AND status='pending'",u.id,now(),String(body?.note||'').slice(0,200),r.id);
  try{const out=await t.call(u,JSON.parse(r.args));run("UPDATE workorders SET status='done',result=? WHERE id=?",JSON.stringify(out??null).slice(0,20000),r.id);log(u.id,'workorder.approve',String(r.id),{tool:r.tool});}
  catch(e){
   // A reviewer without the underlying permission must not consume the order: put it back and report 403.
   if(e.status===403){run("UPDATE workorders SET status='pending',reviewed_by=NULL,reviewed_at=NULL,review_note='' WHERE id=?",r.id);fail(403,'当前角色无权执行此工作单：'+e.message);}
   run("UPDATE workorders SET status='failed',error=? WHERE id=?",String(e.message).slice(0,300),r.id);log(u.id,'workorder.fail',String(r.id),{tool:r.tool});}
  return woOut(one(SEL+' WHERE w.id=?',r.id));});
 R('POST','/workorders/:id/reject','',async({u,p,body})=>{const r=one('SELECT * FROM workorders WHERE id=?',+p.id)||fail(404,'工作单不存在');if(r.status!=='pending')fail(409,'工作单已处理');
  const t=tools.get(r.tool);if(r.created_by!==u.id&&!(t&&allowed(u,t)))fail(403,'当前角色无权处理此工作单');
  run("UPDATE workorders SET status='rejected',reviewed_by=?,reviewed_at=?,review_note=? WHERE id=?",u.id,now(),String(body?.note||'').slice(0,200),r.id);log(u.id,'workorder.reject',String(r.id),{});return woOut(one(SEL+' WHERE w.id=?',r.id));});

 // ---------- #27 quote tools and pages (core service) ----------
 const I=(u,m,p,b)=>app.invoke(u,m,p,b);
 app.page({key:'quote',service:'quote',title:'报价核算',path:'/material-quote-audit/app/',desc:'查看和修改报价单、按面积测算物料、物料价格库、AI 价格参考'});
 app.page({key:'workorders',service:'admin',title:'工作单审核',path:'/workbench/#workorders',desc:'查看 AI 生成的工作单，审核通过后才执行'});
 app.tool({name:'quote.list',service:'quote',title:'查看报价单列表',kind:'read',desc:'列出可见的报价单（名称、客户、版本）',call:async u=>(await I(u,'GET','/quotes')).slice(0,30).map(x=>({id:x.id,title:x.title,client:x.client,version:x.version,total:x.total,issues:x.issues,updatedAt:x.updatedAt}))});
 app.tool({name:'quote.get',service:'quote',title:'查看报价单核对结果',kind:'read',desc:'某报价单最新版本的合计与核对差异',args:{quoteId:'报价单 id'},call:async(u,a)=>{const r=await I(u,'GET','/quotes/'+(+a.quoteId));const v=r.versions[0];const d=await I(u,'GET','/quotes/'+r.id+'/versions/'+v.version);return {id:r.id,title:r.title,client:r.client,version:v.version,net:v.net,tax:v.tax,total:v.total,issues:(d.result.issues||[]).slice(0,10).map(i=>i.message||i.msg||JSON.stringify(i).slice(0,160))};}});
 app.tool({name:'quote.materials',service:'quote',title:'查看物料价格库',kind:'read',desc:'物料名称、单位、单价（模拟价格）',call:async u=>(await I(u,'GET','/materials')).items.map(m=>({id:m.id,name:m.name,unit:m.unit,price:m.price}))});
 app.tool({name:'quote.priceRef',service:'quote',title:'AI 查询物料参考价',kind:'write',perm:'ai.run',desc:'对某物料联网检索参考价（结果待人工采纳）',args:{materialId:'物料 id'},call:(u,a)=>I(u,'POST','/materials/'+(+a.materialId)+'/price-refs',{})});
 app.brief(async u=>{const qs=await I(u,'GET','/quotes');const refs=u.perms.includes('ai.decide')?(await I(u,'GET','/price-refs')).filter(r=>r.status==='pending'):[];
  return ['【报价核算】可见报价单 '+qs.length+' 份：'+qs.slice(0,8).map(x=>'#'+x.id+' '+x.title+' 合计 '+x.total+' 元，差异 '+x.issues+' 项').join('；')+(refs.length?'；待确认的 AI 参考价 '+refs.length+' 条（物料 '+refs.map(r=>r.material).join('、')+'）':'')];});
};
