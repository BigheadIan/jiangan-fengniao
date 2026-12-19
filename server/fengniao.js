'use strict';
// Fengniao company services on top of the #27 core: projects, venues, private files, #26 plan agent, #29 print jobs,
// #28 site check-in. Registered as a plugin of createApp (same database, same login and roles).
const crypto=require('node:crypto'),fs=require('node:fs'),path=require('node:path');
const {now}=require('./db.js');const E=require('../src/estimate.js'),M=require('../src/model.js'),Lay=require('../src/layout.js');
const GW=require('./gw.js');
const SCHEMA=`
CREATE TABLE IF NOT EXISTS projects(id INTEGER PRIMARY KEY, code TEXT UNIQUE NOT NULL, name TEXT NOT NULL, client TEXT NOT NULL DEFAULT '', event_type TEXT NOT NULL DEFAULT '', event_date TEXT NOT NULL DEFAULT '', guests INTEGER, style TEXT NOT NULL DEFAULT '', budget TEXT NOT NULL DEFAULT '', brief TEXT NOT NULL DEFAULT '', demo INTEGER NOT NULL DEFAULT 0, owner_id INTEGER NOT NULL, checkin_token TEXT NOT NULL, current_plan INTEGER, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS venues(project_id INTEGER PRIMARY KEY REFERENCES projects(id), name TEXT NOT NULL DEFAULT '', width REAL NOT NULL, length REAL NOT NULL, height REAL, objects TEXT NOT NULL DEFAULT '[]', analysis TEXT, updated_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS files(id INTEGER PRIMARY KEY, project_id INTEGER, kind TEXT NOT NULL, name TEXT NOT NULL, mime TEXT NOT NULL, size INTEGER NOT NULL, sha TEXT NOT NULL, rel TEXT NOT NULL, meta TEXT, user_id INTEGER, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS plans(id INTEGER PRIMARY KEY, project_id INTEGER NOT NULL REFERENCES projects(id), version INTEGER NOT NULL, status TEXT NOT NULL, steps TEXT NOT NULL DEFAULT '[]', layout TEXT, issues TEXT, concept TEXT, renders TEXT NOT NULL DEFAULT '[]', quote_id INTEGER, user_id INTEGER, note TEXT, started_at TEXT NOT NULL, finished_at TEXT, duration_ms INTEGER, UNIQUE(project_id,version));
CREATE TABLE IF NOT EXISTS print_jobs(id INTEGER PRIMARY KEY, project_id INTEGER, status TEXT NOT NULL, rows TEXT NOT NULL, report TEXT, zip_file INTEGER, user_id INTEGER, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS checkins(id INTEGER PRIMARY KEY, project_id INTEGER NOT NULL, point_id TEXT NOT NULL, worker TEXT NOT NULL, photo_file INTEGER NOT NULL, verdict TEXT NOT NULL, reason TEXT, model TEXT, override TEXT, override_by INTEGER, override_note TEXT, created_at TEXT NOT NULL, decided_at TEXT);
`;
const MIME={'image/jpeg':'.jpg','image/png':'.png','image/webp':'.webp','application/pdf':'.pdf','application/zip':'.zip','image/svg+xml':'.svg'};
const STEPS=[['photos','读取场地照片'],['layout','生成布置方案与点位'],['check','核对点位与平面图'],['map','绘制点位图'],['renders','生成效果图（示意）'],['materials','整理物料清单'],['quote','按价格表出报价单']];

module.exports=function fengniao(app){
 const {R,q,one,run,log,fail,db}=app;db.exec(SCHEMA);
 // Additive migrations (idempotent): setup deadline for #28, manual print items for #29.
 const cols=new Set(db.prepare('PRAGMA table_info(projects)').all().map(c=>c.name));
 if(!cols.has('setup_deadline'))db.exec("ALTER TABLE projects ADD COLUMN setup_deadline TEXT NOT NULL DEFAULT ''");
 if(!cols.has('print_extra'))db.exec("ALTER TABLE projects ADD COLUMN print_extra TEXT NOT NULL DEFAULT '[]'");
 // floor-plan underlay for the venue editor: {fileId,x,y,w,h} in metres relative to the venue origin
 if(!new Set(db.prepare('PRAGMA table_info(venues)').all().map(c=>c.name)).has('underlay'))db.exec('ALTER TABLE venues ADD COLUMN underlay TEXT');
 // Work running in this process cannot survive a restart; mark it interrupted so it can be started again.
 run("UPDATE plans SET status='failed',note='服务重启，生成中断，请重新生成',finished_at=? WHERE status='running'",now());
 run("UPDATE print_jobs SET status='failed',report=? WHERE status='running'",JSON.stringify({done:0,missing:0,blocked:0,error:'服务重启，生成中断，请重新生成'}));
 const dataDir=app.dataDir||path.join(__dirname,'../data');const fileDir=path.join(dataDir,'files');fs.mkdirSync(fileDir,{recursive:true,mode:0o700});
 const gw=app.ai||GW.create({fetchImpl:app.fetchImpl,lookup:app.lookup});
 const render=app.render||makeRender();
 const can=(u,p)=>u.perms.includes(p);
 // ---------- projects ----------
 // Setup deadline: local time (Asia/Shanghai) 'YYYY-MM-DDTHH:MM'. When not set, the eve of the event at 22:00.
 const DL_RE=/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/;
 function deadlineOf(r){if(DL_RE.test(r.setup_deadline||''))return {at:r.setup_deadline,set:true};
  if(/^\d{4}-\d{2}-\d{2}$/.test(r.event_date||'')){const d=new Date(r.event_date+'T00:00:00Z');d.setUTCDate(d.getUTCDate()-1);return {at:d.toISOString().slice(0,10)+'T22:00',set:false};}return null;}
 const deadlineMs=dl=>dl?Date.parse(dl.at+':00+08:00'):null;
 const projOut=r=>r&&{setupDeadline:r.setup_deadline||'',deadline:deadlineOf(r),id:r.id,code:r.code,name:r.name,client:r.client,eventType:r.event_type,eventDate:r.event_date,guests:r.guests,style:r.style,budget:r.budget,brief:r.brief,demo:!!r.demo,currentPlan:r.current_plan,createdAt:r.created_at,updatedAt:r.updated_at};
 function project(u,id,{write=false}={}){const r=one('SELECT * FROM projects WHERE id=?',+id)||fail(404,'项目不存在');
  if(!(can(u,'projects.all')||r.owner_id===u.id))fail(403,'无权查看此项目');
  if(write&&!(can(u,'projects.edit')||(can(u,'projects.demo')&&r.demo)))fail(403,'当前角色只能在演示项目中操作');return r;}
 const canCreate=u=>can(u,'projects.edit')||can(u,'projects.demo');
 function projectIn(b){const name=String(b?.name||'').trim().slice(0,60)||fail(400,'请填写项目名称');
  const guests=b.guests===''||b.guests==null?null:Number(b.guests);if(guests!==null&&!(Number.isInteger(guests)&&guests>0&&guests<100000))fail(400,'人数须为正整数');
  return {name,client:String(b.client||'').slice(0,60),event_type:String(b.eventType||'').slice(0,30),event_date:String(b.eventDate||'').slice(0,20),guests,style:String(b.style||'').slice(0,60),budget:String(b.budget||'').slice(0,30),brief:String(b.brief||'').slice(0,2000),setup_deadline:dlIn(b.setupDeadline)};}
 const dlIn=v=>{v=String(v||'').trim().slice(0,16);if(v&&!DL_RE.test(v))fail(400,'搭建完成时间格式应为 YYYY-MM-DDTHH:MM');return v;};
 function venueIn(b){const W=Number(b?.width),L=Number(b?.length),H=b?.height===''||b?.height==null?null:Number(b.height);
  if(!(W>=2&&W<=300&&L>=2&&L<=300))fail(400,'场地长宽须在 2–300 米之间');if(H!==null&&!(H>=2&&H<=50))fail(400,'层高须在 2–50 米之间');
  const objects=(Array.isArray(b.objects)?b.objects:[]).slice(0,120).map(o=>{const t=String(o.type);if(!['door','stage','pillar','window','power','fixed','table'].includes(t))fail(400,'平面图对象类型无效');
   const v={type:t,label:String(o.label||'').slice(0,16),x:Lay.r2(o.x),y:Lay.r2(o.y),w:Lay.r2(o.w),d:Lay.r2(o.d)};
   if(![v.x,v.y,v.w,v.d].every(Number.isFinite)||v.w<=0||v.d<=0||v.x<0||v.y<0||v.x+v.w>W+0.01||v.y+v.d>L+0.01)fail(400,(v.label||t)+' 的位置或尺寸超出场地');return v;});
  return {name:String(b.name||'').slice(0,40),width:Lay.r2(W),length:Lay.r2(L),height:H&&Lay.r2(H),objects};}
 const venueOut=v=>v&&{name:v.name,width:v.width,length:v.length,height:v.height,objects:JSON.parse(v.objects),underlay:v.underlay?JSON.parse(v.underlay):null,analysis:v.analysis&&JSON.parse(v.analysis),updatedAt:v.updated_at};
 R('GET','/fn/status','',async({u})=>({ai:{ready:gw.config().ready,text:gw.config().text,vision:gw.config().vision,image:gw.config().image},render:!!render.ready(),canCreate:canCreate(u),steps:STEPS.map(([k,t])=>({key:k,title:t}))}));
 R('GET','/projects','',async({u})=>q(can(u,'projects.all')?'SELECT * FROM projects ORDER BY updated_at DESC':'SELECT * FROM projects WHERE owner_id=? ORDER BY updated_at DESC',...(can(u,'projects.all')?[]:[u.id])).map(r=>{
  const p=r.current_plan&&one('SELECT version,status,quote_id,duration_ms FROM plans WHERE id=?',r.current_plan);const done=one('SELECT COUNT(DISTINCT point_id) n FROM checkins WHERE project_id=?',r.id).n;
  return {...projOut(r),plan:p?{version:p.version,status:p.status,quoteId:p.quote_id,durationMs:p.duration_ms}:null,checkedPoints:done,canWrite:can(u,'projects.edit')||(can(u,'projects.demo')&&!!r.demo)};}));
 R('POST','/projects','',async({u,body})=>{if(!canCreate(u))fail(403,'当前角色不能新建项目');const p=projectIn(body);const demo=can(u,'projects.edit')?(body.demo?1:0):1;
  const n=(one('SELECT MAX(id) n FROM projects').n||0)+1;const code='FN'+new Date().toISOString().slice(2,10).replace(/-/g,'')+'-'+String(n).padStart(3,'0');
  const r=run('INSERT INTO projects(code,name,client,event_type,event_date,guests,style,budget,brief,setup_deadline,demo,owner_id,checkin_token,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)',code,p.name,p.client,p.event_type,p.event_date,p.guests,p.style,p.budget,p.brief,p.setup_deadline,demo,u.id,crypto.randomBytes(18).toString('base64url'),now(),now());
  log(u.id,'project.create',code,{name:p.name,demo:!!demo});return projOut(one('SELECT * FROM projects WHERE id=?',r.lastInsertRowid));});
 R('GET','/projects/:id','',async({u,p})=>{const r=project(u,p.id);const v=one('SELECT * FROM venues WHERE project_id=?',r.id);
  const photos=q("SELECT id,name,mime,size,meta,created_at FROM files WHERE project_id=? AND kind='photo' ORDER BY id",r.id).map(f=>({id:f.id,name:f.name,size:f.size,meta:f.meta&&JSON.parse(f.meta)}));
  const plans=q('SELECT id,version,status,quote_id,duration_ms,started_at,note FROM plans WHERE project_id=? ORDER BY version DESC',r.id).map(x=>({id:x.id,version:x.version,status:x.status,quoteId:x.quote_id,durationMs:x.duration_ms,startedAt:x.started_at,note:x.note}));
  const canWrite=can(u,'projects.edit')||(can(u,'projects.demo')&&!!r.demo);
  return {...projOut(r),venue:venueOut(v),photos,plans,canWrite,checkinToken:(can(u,'site.manage')||canWrite)?r.checkin_token:undefined};});
 R('PUT','/projects/:id','',async({u,p,body})=>{const r=project(u,p.id,{write:true});const x=projectIn(body);
  run('UPDATE projects SET name=?,client=?,event_type=?,event_date=?,guests=?,style=?,budget=?,brief=?,setup_deadline=?,updated_at=? WHERE id=?',x.name,x.client,x.event_type,x.event_date,x.guests,x.style,x.budget,x.brief,x.setup_deadline,now(),r.id);log(u.id,'project.update',r.code);return projOut(one('SELECT * FROM projects WHERE id=?',r.id));});
 R('PUT','/projects/:id/schedule','',async({u,p,body})=>{const r=project(u,p.id);if(!(can(u,'site.manage')||can(u,'projects.edit')||(can(u,'projects.demo')&&r.demo)))fail(403,'当前角色不能修改搭建时间');
  const v=dlIn(body?.setupDeadline);run('UPDATE projects SET setup_deadline=?,updated_at=? WHERE id=?',v,now(),r.id);log(u.id,'project.schedule',r.code,{setupDeadline:v});return projOut(one('SELECT * FROM projects WHERE id=?',r.id));});
 function underlayIn(r,b){if(!b)return null;const f=one("SELECT id FROM files WHERE id=? AND project_id=? AND kind='floorplan'",+b.fileId,r.id);if(!f)fail(400,'平面图底图不存在，请重新上传');
  const n=k=>{const x=Number(b[k]);if(!Number.isFinite(x)||Math.abs(x)>2000)fail(400,'平面图底图位置无效');return Math.round(x*1000)/1000;};const v={fileId:f.id,x:n('x'),y:n('y'),w:n('w'),h:n('h')};if(!(v.w>0&&v.h>0))fail(400,'平面图底图尺寸无效');return v;}
 R('PUT','/projects/:id/venue','',async({u,p,body})=>{const r=project(u,p.id,{write:true});const v=venueIn(body);const ul=underlayIn(r,body?.underlay);
  run('INSERT INTO venues(project_id,name,width,length,height,objects,underlay,updated_at) VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(project_id) DO UPDATE SET name=excluded.name,width=excluded.width,length=excluded.length,height=excluded.height,objects=excluded.objects,underlay=excluded.underlay,updated_at=excluded.updated_at',r.id,v.name,v.width,v.length,v.height,JSON.stringify(v.objects),ul&&JSON.stringify(ul),now());
  run('UPDATE projects SET updated_at=? WHERE id=?',now(),r.id);log(u.id,'venue.update',r.code,{width:v.width,length:v.length,objects:v.objects.length});return venueOut(one('SELECT * FROM venues WHERE project_id=?',r.id));});
 // ---------- private files ----------
 function saveFile({projectId,kind,name,mime,buffer,meta,uid}){if(!MIME[mime])fail(415,'不支持的文件类型');
  const sha=crypto.createHash('sha256').update(buffer).digest('hex');const rel=crypto.randomBytes(12).toString('hex')+MIME[mime];
  fs.writeFileSync(path.join(fileDir,rel),buffer,{mode:0o600});
  const r=run('INSERT INTO files(project_id,kind,name,mime,size,sha,rel,meta,user_id,created_at) VALUES(?,?,?,?,?,?,?,?,?,?)',projectId??null,kind,String(name).slice(0,120),mime,buffer.length,sha,rel,meta?JSON.stringify(meta):null,uid??null,now());return Number(r.lastInsertRowid);}
 const readFile=f=>fs.readFileSync(path.join(fileDir,f.rel));
 function decodeUpload(b,allowed){const mime=String(b?.type||'');if(!allowed.includes(mime))fail(415,'只支持 '+allowed.map(x=>MIME[x]).join('、')+' 文件');
  const buf=Buffer.from(String(b.data||''),'base64');if(!buf.length)fail(400,'文件是空的');
  const magic=buf.subarray(0,4).toString('hex');const ok=mime==='image/jpeg'?magic.startsWith('ffd8'):mime==='image/png'?magic==='89504e47':mime==='application/pdf'?buf.subarray(0,4).toString()==='%PDF':mime==='image/webp'?buf.subarray(8,12).toString()==='WEBP':false;
  if(!ok)fail(400,'文件内容与类型不符');return buf;}
 R('POST','/projects/:id/photos','',async({u,p,body})=>{const r=project(u,p.id,{write:true});if(one("SELECT COUNT(*) n FROM files WHERE project_id=? AND kind='photo'",r.id).n>=12)fail(400,'每个项目最多 12 张场地照片');
  const buf=decodeUpload(body,['image/jpeg','image/png','image/webp']);const id=saveFile({projectId:r.id,kind:'photo',name:body.name||'场地照片',mime:body.type,buffer:buf,meta:{caption:String(body.caption||'').slice(0,40)},uid:u.id});
  log(u.id,'photo.upload',r.code,{file:id,size:buf.length});return {id};},{maxBody:app.MAX_UPLOAD});
 // Floor plan (image or PDF; PDF page 1 is rasterised by the render service). Only used as the editor underlay, never sent to AI.
 R('POST','/projects/:id/floorplan','',async({u,p,body})=>{const r=project(u,p.id,{write:true});let buf=decodeUpload(body,['image/jpeg','image/png','application/pdf']);let mime=body.type;
  if(mime==='application/pdf'){if(!render.ready())fail(503,'PDF 平面图需要渲染服务，请改传图片');const j=await render.call('/raster',{data:buf.toString('base64')});buf=Buffer.from(j.png,'base64');mime='image/png';}
  const id=saveFile({projectId:r.id,kind:'floorplan',name:String(body.name||'平面图').slice(0,80),mime,buffer:buf,meta:{},uid:u.id});log(u.id,'floorplan.upload',r.code,{file:id,size:buf.length});return {id};},{maxBody:app.MAX_UPLOAD});
 R('DELETE','/projects/:id/photos/:fid','',async({u,p})=>{const r=project(u,p.id,{write:true});const f=one("SELECT * FROM files WHERE id=? AND project_id=? AND kind='photo'",+p.fid,r.id)||fail(404,'照片不存在');
  run('DELETE FROM files WHERE id=?',f.id);fs.rmSync(path.join(fileDir,f.rel),{force:true});log(u.id,'photo.delete',r.code,{file:f.id});return {ok:true};});
 R('GET','/files/:fid','',async({u,p})=>{const f=one('SELECT * FROM files WHERE id=?',+p.fid)||fail(404,'文件不存在');if(f.project_id)project(u,f.project_id);else if(f.user_id!==u.id&&!can(u,'projects.all'))fail(403,'无权查看');
  return {buffer:readFile(f),type:f.mime,name:f.name};},{raw:true});
 R('GET','/files/:fid/download','',async({u,p})=>{const f=one('SELECT * FROM files WHERE id=?',+p.fid)||fail(404,'文件不存在');if(f.project_id)project(u,f.project_id);else if(f.user_id!==u.id&&!can(u,'projects.all'))fail(403,'无权下载');
  log(u.id,'file.download',f.name,{file:f.id});return {buffer:readFile(f),type:f.mime,name:f.name,download:true};},{raw:true});
 // ---------- #26 plan agent ----------
 const planOut=x=>x&&{id:x.id,projectId:x.project_id,version:x.version,status:x.status,steps:JSON.parse(x.steps),layout:x.layout&&JSON.parse(x.layout),issues:x.issues&&JSON.parse(x.issues),concept:x.concept&&JSON.parse(x.concept),renders:JSON.parse(x.renders),quoteId:x.quote_id,note:x.note,startedAt:x.started_at,finishedAt:x.finished_at,durationMs:x.duration_ms};
 function setStep(planId,key,patch){const x=one('SELECT steps FROM plans WHERE id=?',planId);const steps=JSON.parse(x.steps);const s=steps.find(s=>s.key===key);Object.assign(s,patch);run('UPDATE plans SET steps=? WHERE id=?',JSON.stringify(steps),planId);}
 const running=new Set();
 R('POST','/projects/:id/plans','',async({u,p,body})=>{const r=project(u,p.id,{write:true});const v=one('SELECT * FROM venues WHERE project_id=?',r.id)||fail(400,'请先填写场地尺寸和平面图');
  if(running.has(r.id))fail(409,'此项目正在生成方案');if(!gw.config().ready)fail(503,'AI 接口未配置');
  const ver=(one('SELECT MAX(version) n FROM plans WHERE project_id=?',r.id).n||0)+1;
  const ins=run('INSERT INTO plans(project_id,version,status,steps,user_id,note,started_at) VALUES(?,?,?,?,?,?,?)',r.id,ver,'running',JSON.stringify(STEPS.map(([key,title])=>({key,title,status:'waiting'}))),u.id,String(body?.note||'智能体生成').slice(0,80),now());
  const planId=Number(ins.lastInsertRowid);running.add(r.id);log(u.id,'plan.start',r.code,{version:ver});
  runAgent(planId,r,venueOut(v),u,{renders:body?.renders!==false}).catch(e=>{run("UPDATE plans SET status='failed',note=?,finished_at=? WHERE id=?",String(e.message).slice(0,200),now(),planId);log(u.id,'plan.fail',r.code,{message:e.message});}).finally(()=>running.delete(r.id));
  return {id:planId,version:ver,status:'running'};});
 R('GET','/projects/:id/plans/:v','',async({u,p})=>{const r=project(u,p.id);return planOut(one('SELECT * FROM plans WHERE project_id=? AND version=?',r.id,+p.v)||fail(404,'方案版本不存在'));});
 // Designer edit: save edited layout as a new version (positions/sizes/materials), re-validated and re-quoted.
 R('POST','/projects/:id/plans/:v/edit','',async({u,p,body})=>{const r=project(u,p.id,{write:true});const base=one('SELECT * FROM plans WHERE project_id=? AND version=?',r.id,+p.v)||fail(404,'方案版本不存在');
  if(base.status!=='done')fail(409,'该版本尚未完成');const out=await saveEdited(u,r,base,Array.isArray(body?.points)?body.points.slice(0,300):fail(400,'缺少点位'),String(body?.note||'设计师修改第 '+base.version+' 版'));
  log(u.id,'plan.edit',r.code,{from:base.version,to:out.version});return out;});
 R('GET','/projects/:id/points','',async({u,p})=>{const r=project(u,p.id);const pl=r.current_plan&&one('SELECT * FROM plans WHERE id=?',r.current_plan);if(!pl)return {version:null,points:[]};
  return {version:pl.version,points:JSON.parse(pl.layout).points,venue:venueOut(one('SELECT * FROM venues WHERE project_id=?',r.id)),renders:JSON.parse(pl.renders)};});
 function makeQuote(r,layout,u,ver,note){const lib=app.library();const pr=app.params();
  const b=E.buildQuote(lib,pr.data,Lay.quotePoints(layout),{name:r.name+' · 方案第 '+ver+' 版报价'});
  const doc=M.normalize(structuredClone(b.doc));const res=M.analyze(structuredClone(doc));
  let qid=one('SELECT id FROM quotes WHERE title=?',r.code+' '+r.name)?.id;
  if(!qid)qid=Number(run('INSERT INTO quotes(title,client,owner_id,created_at,updated_at) VALUES(?,?,?,?,?)',r.code+' '+r.name,r.client,u.id,now(),now()).lastInsertRowid);
  const qv=(one('SELECT MAX(version) v FROM quote_versions WHERE quote_id=?',qid).v||0)+1;
  run('INSERT INTO quote_versions(quote_id,version,doc,result,params_version,zones,note,user_id,created_at) VALUES(?,?,?,?,?,?,?,?,?)',qid,qv,JSON.stringify(doc),JSON.stringify(res),pr.version,null,note+'（方案第 '+ver+' 版）',u.id,now());
  run('UPDATE quotes SET updated_at=? WHERE id=?',now(),qid);return qid;}
 async function runAgent(planId,r,venue,u,{renders=true}={}){
  const t0=Date.now();const lib=app.library();const pr=app.params();
  const step=async(key,fn)=>{const s=Date.now();setStep(planId,key,{status:'running',startedAt:now()});try{const out=await fn();setStep(planId,key,{status:'done',ms:Date.now()-s,detail:out?.detail||''});return out;}catch(e){setStep(planId,key,{status:'failed',ms:Date.now()-s,detail:e.message});throw e;}};
  // 1 photos
  const photos=q("SELECT * FROM files WHERE project_id=? AND kind='photo' ORDER BY id LIMIT 6",r.id);
  const analysis=await step('photos',async()=>{if(!photos.length)return {detail:'未上传照片，按平面图与需求生成',data:null};
   const imgs=photos.map(f=>'data:'+f.mime+';base64,'+readFile(f).toString('base64'));
   const res=await gw.chat({model:gw.config().vision,user:PHOTO_PROMPT(venue),images:imgs,maxTokens:3000,timeout:150000});
   run('UPDATE venues SET analysis=? WHERE project_id=?',JSON.stringify(res.data),r.id);return {detail:'已读取 '+photos.length+' 张照片：'+String(res.data.summary||'').slice(0,80),data:res.data};});
  // 2 layout
  const raw=await step('layout',async()=>{const res=await gw.chat({model:gw.config().text,system:LAYOUT_SYSTEM,user:LAYOUT_PROMPT(r,venue,analysis?.data,lib,pr.data),maxTokens:9000,timeout:300000});
   const d=res.data;if(!Array.isArray(d.points)||!d.points.length)throw Object.assign(Error('AI 没有给出点位'),{status:502});return {detail:'分区 '+(d.zones||[]).length+' 个、点位 '+d.points.length+' 个',data:d};});
  // 3 check
  const checked=await step('check',async()=>{const v=Lay.validate(venue,raw.data,lib);const errs=v.issues.filter(i=>i.level==='error').length,fixes=v.issues.filter(i=>i.level==='fix').length,warns=v.issues.filter(i=>i.level==='warn').length;
   return {detail:'自动修正 '+fixes+' 处，需人工确认 '+warns+' 处'+(errs?'，移除 '+errs+' 个无效点位':''),...v};});
  const layout=checked.layout;
  run('UPDATE plans SET layout=?,issues=?,concept=? WHERE id=?',JSON.stringify(layout),JSON.stringify(checked.issues),JSON.stringify({title:String(raw.data.title||'').slice(0,60),concept:String(raw.data.concept||'').slice(0,800),zonesNote:(raw.data.zones||[]).map(z=>({code:z.code,name:z.name,purpose:z.purpose}))}),planId);
  await step('map',async()=>({detail:'按 1:'+Math.round(100/Math.min(900/venue.width,620/venue.length))+' 比例绘制，点位 '+layout.points.filter(p=>p.x!=null).length+' 个'}));
  // 5 renders
  await step('renders',async()=>{if(!renders)return {detail:'本次未生成效果图'};const views=RENDER_VIEWS(r,venue,analysis?.data,layout,raw.data);const out=[];const fails=[];
   const results=await Promise.allSettled(views.map(async v=>{const img=await gw.image({prompt:v.prompt});const marked=await render.watermark({image:img.buffer,text:'示意图，非实景 · '+r.name,sub:v.title});
    const fid=saveFile({projectId:r.id,kind:'render',name:r.code+'-'+v.key+'.jpg',mime:'image/jpeg',buffer:marked,meta:{view:v.title,model:img.model,prompt:v.prompt.slice(0,600)},uid:u.id});return {fileId:fid,view:v.title,model:img.model};}));
   results.forEach((x,i)=>x.status==='fulfilled'?out.push(x.value):fails.push(views[i].title+'：'+x.reason.message));
   run('UPDATE plans SET renders=? WHERE id=?',JSON.stringify(out),planId);if(!out.length)throw Object.assign(Error('效果图生成失败：'+fails.join('；')),{status:502});
   return {detail:'生成 '+out.length+' 张，均已加“示意图，非实景”水印'+(fails.length?'；失败 '+fails.length+' 张':'')};});
  await step('materials',async()=>{const rows=Lay.materialList(layout);return {detail:rows.length+' 种物料，共 '+rows.reduce((s,x)=>s+x.qty,0)+' 件／项'};});
  const quoteId=await step('quote',async()=>{const id=makeQuote(r,layout,u,one('SELECT version FROM plans WHERE id=?',planId).version,'智能体生成');
   const v=one('SELECT result FROM quote_versions WHERE quote_id=? ORDER BY version DESC LIMIT 1',id);const res=JSON.parse(v.result);
   const cap=budgetYuan(r.budget),total=Number(res.totals.total);let extra='';
   if(cap&&total>cap){const iss=JSON.parse(one('SELECT issues FROM plans WHERE id=?',planId).issues||'[]');
    iss.push({level:'warn',id:'预算',msg:'价税合计 '+res.totals.total+' 元，超出预算 '+cap+' 元（约 '+Math.round((total-cap)/cap*100)+'%），请调整点位或与客户确认'});
    run('UPDATE plans SET issues=? WHERE id=?',JSON.stringify(iss),planId);extra='，超出预算 '+cap+' 元';}
   else if(cap)extra='，在预算 '+cap+' 元以内';
   return {detail:'价税合计 '+res.totals.total+' 元，核对差异 '+res.issues.length+' 项'+extra,id};});
  run("UPDATE plans SET status='done',quote_id=?,finished_at=?,duration_ms=? WHERE id=?",quoteId.id,now(),Date.now()-t0,planId);
  run('UPDATE projects SET current_plan=?,updated_at=? WHERE id=?',planId,now(),r.id);log(u.id,'plan.done',r.code,{ms:Date.now()-t0});
 }
 // AI revision: designer describes a change in words; the model edits the points, then the same validation and quote run.
 async function saveEdited(u,r,base,points,note){const v=venueOut(one('SELECT * FROM venues WHERE project_id=?',r.id));
  const {layout,issues}=Lay.validate(v,{zones:JSON.parse(base.layout).zones,points},app.library());const errs=issues.filter(i=>i.level==='error');if(errs.length)fail(400,errs.map(i=>i.id+'：'+i.msg).join('；'));
  const ver=(one('SELECT MAX(version) n FROM plans WHERE project_id=?',r.id).n||0)+1;const quoteId=makeQuote(r,layout,u,ver,note);
  const cap=budgetYuan(r.budget);if(cap){const tot=Number(JSON.parse(one('SELECT result FROM quote_versions WHERE quote_id=? ORDER BY version DESC LIMIT 1',quoteId).result).totals.total);
   if(tot>cap)issues.push({level:'warn',id:'预算',msg:'价税合计 '+tot.toFixed(2)+' 元，超出预算 '+cap+' 元（约 '+Math.round((tot-cap)/cap*100)+'%），请调整点位或与客户确认'});}
  const ins=run('INSERT INTO plans(project_id,version,status,steps,layout,issues,concept,renders,quote_id,user_id,note,started_at,finished_at,duration_ms) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)',r.id,ver,'done',base.steps,JSON.stringify(layout),JSON.stringify(issues),base.concept,base.renders,quoteId,u.id,String(note).slice(0,80),now(),now(),0);
  run('UPDATE projects SET current_plan=?,updated_at=? WHERE id=?',ins.lastInsertRowid,now(),r.id);return planOut(one('SELECT * FROM plans WHERE id=?',ins.lastInsertRowid));}
 R('POST','/projects/:id/plans/:v/revise','',async({u,p,body})=>{const r=project(u,p.id,{write:true});const base=one('SELECT * FROM plans WHERE project_id=? AND version=?',r.id,+p.v)||fail(404,'方案版本不存在');
  if(base.status!=='done')fail(409,'该版本尚未完成');const ins=String(body?.instruction||'').trim().slice(0,500)||fail(400,'请说明要怎么改');
  const v=venueOut(one('SELECT * FROM venues WHERE project_id=?',r.id));const L=JSON.parse(base.layout);
  const res=await gw.chat({model:gw.config().text,system:LAYOUT_SYSTEM,user:`场地 ${v.width}×${v.length} 米。固定对象：${JSON.stringify(v.objects)}\n分区：${JSON.stringify(L.zones)}\n当前点位：${JSON.stringify(L.points.map(({kind,...x})=>x))}\n物料库名称：${app.library().map(m=>m.name).join('、')}\n修改要求：${ins}\n只按要求改动相关点位，其余保持不变。只输出 JSON：{"points":[…全部点位…],"changes":["改了什么，一句一条"]}`,maxTokens:6000,timeout:240000});
  if(!Array.isArray(res.data.points)||!res.data.points.length)fail(502,'AI 没有给出点位');
  const out=await saveEdited(u,r,base,res.data.points.slice(0,300),'AI 修改：'+ins);log(u.id,'plan.revise',r.code,{from:base.version,to:out.version});
  return {...out,changes:(res.data.changes||[]).slice(0,10).map(String)};});
 // ---------- AI tools and pages for #26 ----------
 const I=(u,m,pq,b)=>app.invoke(u,m,pq,b);
 app.page({key:'plan',service:'plan',title:'活动方案',path:'/event-plan/',desc:'新建项目、上传场地照片、画平面图、一键生成布置方案、点位图、效果图、物料清单和报价'});
 app.page({key:'plan.project',service:'plan',title:'打开某个项目的方案',path:'/event-plan/',desc:'直接打开指定项目',params:{project:'项目 id'}});
 app.page({key:'home',service:'admin',title:'工作台首页',path:'/workbench/',desc:'各服务入口、今天的工作、待审核工作单'});
 app.tool({name:'plan.projects',service:'plan',title:'查看项目列表',kind:'read',desc:'项目编号、名称、日期、方案状态、已打卡点位数',call:async u=>(await I(u,'GET','/projects')).map(x=>({id:x.id,code:x.code,name:x.name,eventDate:x.eventDate,demo:x.demo,plan:x.plan,checkedPoints:x.checkedPoints}))});
 app.tool({name:'plan.project',service:'plan',title:'查看项目详情',kind:'read',desc:'项目需求、场地尺寸、照片数、方案版本',args:{projectId:'项目 id'},call:async(u,a)=>{const x=await I(u,'GET','/projects/'+(+a.projectId));return {...x,checkinToken:undefined,photos:x.photos.length};}});
 app.tool({name:'plan.points',service:'plan',title:'查看点位清单',kind:'read',desc:'当前方案的点位编号、物料、位置和尺寸',args:{projectId:'项目 id'},call:async(u,a)=>{const x=await I(u,'GET','/projects/'+(+a.projectId)+'/points');return {version:x.version,points:x.points.map(p=>({id:p.id,material:p.material,x:p.x,y:p.y,w:p.w,d:p.d,h:p.h,qty:p.qty}))};}});
 app.tool({name:'plan.create',service:'plan',title:'新建活动项目',kind:'write',desc:'新建项目（评审账号只能建演示项目）',args:{name:'项目名称',client:'客户',eventType:'活动类型',eventDate:'日期',guests:'人数',style:'风格',budget:'预算',brief:'客户需求原文'},call:(u,a)=>I(u,'POST','/projects',{...a,demo:true})});
 app.tool({name:'plan.venue',service:'plan',title:'设置场地尺寸与平面图',kind:'write',desc:'设置场地宽、长、层高和固定对象（门、舞台、柱子、宴会圆桌 table）',args:{projectId:'项目 id',width:'宽（米）',length:'长（米）',height:'层高（米）',objects:'固定对象数组 [{type:door|stage|pillar|window|power|fixed,label,x,y,w,d}]'},project:a=>+a.projectId,
  call:async(u,a)=>{let objs=a.objects;if(typeof objs==='string'){try{objs=JSON.parse(objs);}catch{objs=[];}}return I(u,'PUT','/projects/'+(+a.projectId)+'/venue',{width:a.width,length:a.length,height:a.height,objects:objs});}});
 app.tool({name:'plan.run',service:'plan',title:'运行方案智能体',kind:'write',desc:'按照片、平面图和需求生成方案、点位图、效果图、物料清单和报价（约 2–5 分钟）',args:{projectId:'项目 id'},project:a=>+a.projectId,call:(u,a)=>I(u,'POST','/projects/'+(+a.projectId)+'/plans',{note:'AI 工作单'})});
 app.tool({name:'plan.revise',service:'plan',title:'按文字要求修改方案',kind:'write',desc:'用一句话说明怎么改（如“把签到台挪到入口右侧”），生成新版本并重新报价',args:{projectId:'项目 id',version:'方案版本号',instruction:'修改要求'},project:a=>+a.projectId,call:(u,a)=>I(u,'POST','/projects/'+(+a.projectId)+'/plans/'+(+a.version)+'/revise',{instruction:a.instruction})});
 app.brief(async u=>{const ps=await I(u,'GET','/projects');return ['【活动方案】项目 '+ps.length+' 个：'+ps.slice(0,10).map(x=>`id=${x.id} ${x.code} ${x.name}（${x.eventDate||'日期未定'}）方案${x.plan?'第 '+x.plan.version+' 版 '+x.plan.status:'未生成'}`).join('；')];});
 app.fn={saveFile,readFile,project,gw,render,makeQuote,saveEdited,STEPS,can,deadlineOf,deadlineMs};
 require('./print.js')(app);require('./site.js')(app);
};
// ---------- prompts ----------
const PHOTO_PROMPT=v=>`这些是活动场地的现场照片。场地平面尺寸约 ${v.width}×${v.length} 米${v.height?'，层高约 '+v.height+' 米':''}。
请客观描述布置时需要知道的场地条件，只写照片里看得到的，看不清就写“无法判断”。每个字段不超过 40 字，数组最多 6 项。只输出 JSON：
{"summary":"一句话概括场地","space":"室内/室外及空间类型","floor":"地面材质与颜色","walls":"墙面材质与颜色","ceiling":"天花与吊顶、可否吊挂","lighting":"自然光与灯光","existing":["已有设施，如屏幕、柱子、门、窗、插座"],"colors":["主要颜色"],"constraints":["布置限制，如不能打孔、通道狭窄"]}`;
const LAYOUT_SYSTEM='你是活动布置方案设计师，为活动搭建公司出布置方案。你只用公司物料库里的物料，所有尺寸以米为单位，坐标以平面图左上角为原点（x 向右，y 向下）。只输出 JSON，不要其他文字。';
function LAYOUT_PROMPT(r,v,an,lib,pr){
 const libText=lib.map(m=>{const inf=Lay.info(m.name);return `- ${m.name}｜${m.unit}｜${m.price}元｜${inf.kind}｜${m.unit==='件'&&m.specWidth?'规格 '+m.specWidth+'×'+m.specHeight+' 米':'尺寸按需'}｜${inf.finish}`;}).join('\n');
 const tb=(v.objects||[]).filter(o=>o.type==='table');const tbx=tb.length&&{x0:Math.min(...tb.map(o=>o.x)),y0:Math.min(...tb.map(o=>o.y)),x1:Math.max(...tb.map(o=>o.x+o.w)),y1:Math.max(...tb.map(o=>o.y+o.d))};
 const objs=[...(v.objects||[]).filter(o=>o.type!=='table').map(o=>`- ${o.type}${o.label?'（'+o.label+'）':''}：x=${o.x}, y=${o.y}, 宽 ${o.w}, 深 ${o.d}`),
  ...(tb.length?[`- table（宴会圆桌，场地提供，不计入报价）：共 ${tb.length} 张，直径 ${tb[0].w} 米，分布在 x ${Lay.r2(tbx.x0)}–${Lay.r2(tbx.x1)}、y ${Lay.r2(tbx.y0)}–${Lay.r2(tbx.y1)} 范围；桌间是宾客与上菜通道，不要在这个范围里放落地物料；桌号牌、菜单等桌面物料按 ${tb.length} 桌配数量（kind 为 carry，不需要坐标）`]:[])].join('\n')||'- 无';
 return `活动：${r.name}；类型：${r.event_type||'未填'}；日期：${r.event_date||'未填'}；人数：${r.guests||'未填'}；风格：${r.style||'未填'}；预算：${r.budget||'未填'}。
客户需求原文：${r.brief||'（未填写）'}
场地：${v.name||''} 宽（x 方向）${v.width} 米 × 长（y 方向）${v.length} 米${v.height?'，层高 '+v.height+' 米':''}。
平面图上的固定对象：
${objs}
照片读取结果：${an?JSON.stringify(an):'无'}
公司物料库（名称｜单位｜单价｜类型｜规格｜材质）。类型：wall 靠墙或背景、floor 落地、flat 地面铺装、hang 墙面张贴、carry 随场物料无坐标：
${libText}
公司参数：税点 ${pr.taxRate}%，安装搭建服务费率 ${pr.serviceFeeRate}%，运输费 ${pr.transportFee} 元。

要求：
1. 按动线划分 3–6 个分区（入口签到、主舞台、展示、合影、休息等，按活动需要取舍），分区编号用大写字母 A、B、C…，给出分区矩形 x,y,w,d。
2. 每个点位编号为“分区字母-两位序号”，如 A-01。material 必须与物料库名称完全一致。
3. 坐标 x,y 是点位占地矩形左上角；w 是 x 方向尺寸，d 是 y 方向尺寸，h 为高度。靠上下墙（y=0 或 y=长）摆放的背景墙：w 写画面宽度、d 写厚度；靠左右墙（x=0 或 x=宽）摆放的：w 写厚度（约 0.6）、d 写画面宽度。件类物料用物料库规格尺寸；㎡类物料按实际需要给出 w×h（地毯给 w×d），qty 是块数（左右两块同尺寸写 2），不要把面积填进 qty。
4. 门前 1.5 米内保持通畅，主通道宽度不少于 1.5 米，点位不要互相重叠，不要压柱子；背景墙、展架不要挡在窗（window）前；背景墙放在舞台后方或主视觉墙面。
5. 签到台前贴等附着在其他点位上的物料，用 "with":"被附着点位编号"，坐标与被附着点位相同。
6. 有坐标的点位，qty 是同一位置的数量；分散在不同位置的物料要拆成多个点位分别给坐标。carry 类（胸卡、工作证、折页、资料袋、签到簿、绶带、桌牌、展签、拍照牌）不给坐标（x,y 为 null），数量按人数估算。
7. 控制在预算内（如有），优先保证主背景、签到、导视；预算紧时减少易拉宝、展板等重复点位，缩小背景尺寸。
8. qty 是份数（块、件、张）。㎡类物料按 w×h 面积计价，一整块画面 qty 填 1，不要把面积填进 qty。
9. concept 不写金额，也不写“控制在预算内”之类的承诺；预算由系统按报价单核对。

只输出 JSON：
{"title":"方案名称","concept":"给客户看的方案说明，3–5 句，说明整体风格、动线与亮点","zones":[{"code":"A","name":"入口签到区","purpose":"用途","x":0,"y":0,"w":0,"d":0}],"points":[{"id":"A-01","zone":"A","material":"物料库名称","x":0,"y":0,"w":0,"d":0,"h":0,"qty":"1","with":"","note":"位置说明"}]}`;}
// "5 万元以内" / "50000" / "3.5万" / "8千" → yuan; anything unparseable → null (no budget check).
function budgetYuan(t){const m=String(t||'').replace(/[,，\s]/g,'').match(/(\d+(?:\.\d+)?)(万|千|k|K|w|W)?/);if(!m)return null;
 const n=Number(m[1])*({'万':1e4,w:1e4,W:1e4,'千':1e3,k:1e3,K:1e3}[m[2]]||1);return n>=100?Math.round(n):null;}
function RENDER_VIEWS(r,v,an,layout,d){
 // English prompt, no event or material names: the image model renders any Chinese it sees as (often garbled) signage.
 const has=n=>layout.points.some(p=>p.material===n);
 const place=[an?.space,an?.floor&&'floor: '+an.floor,an?.walls&&'walls: '+an.walls,an?.ceiling&&'ceiling: '+an.ceiling,an?.lighting&&'lighting: '+an.lighting].filter(Boolean).join('; ');
 const base='Photorealistic event venue setup visualisation, 16:9 landscape. Venue: an indoor hall about '+v.width+' m by '+v.length+' m'+(v.height?', '+v.height+' m ceiling':'')+(place?' ('+place+')':'')+'. Design style: '+(r.style||'clean and modern')+'.';
 const no=' All printed graphics show only abstract shapes and colour blocks: absolutely no text, letters, numbers, Chinese characters, logos or signage lettering anywhere in the image. No recognisable faces.';
 const items=[...new Set(layout.points.filter(p=>p.kind!=='carry').map(p=>Lay.info(p.material).en).filter(Boolean))].slice(0,10).join('; ');
 const views=[{key:'overview',title:'全场俯视',prompt:base+' High 45-degree overhead view of the whole venue showing every zone and the walking route. Setup items: '+items+'.'+no}];
 views.push(has('喷绘背景画面')||has('桁架租赁')?{key:'stage',title:'主背景与舞台',prompt:base+' Front view facing the main stage: a large printed backdrop on an aluminium truss frame, a low stage in front, audience seating, roll-up banner stands on both sides.'+no}:{key:'entry',title:'入口签到区',prompt:base+' View from the entrance towards the reception area: welcome carpet runner, reception desk with a graphic front panel, wayfinding sign boards and poster stands.'+no});
 return views;}
function makeRender(){const url=process.env.FN_RENDER_URL||'';
 async function call(p,body,timeout=120000){if(!url)throw Object.assign(Error('渲染服务未配置'),{status:503});let res;
  try{res=await fetch(url.replace(/\/+$/,'')+p,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),signal:AbortSignal.timeout(timeout)});}catch{throw Object.assign(Error('渲染服务无法连接'),{status:502});}
  const j=await res.json().catch(()=>null);if(!res.ok||!j)throw Object.assign(Error(j?.error||'渲染服务返回 '+res.status),{status:res.status===400?400:502});return j;}
 return {ready:()=>!!url,call,
  async watermark({image,text,sub}){const j=await call('/watermark',{image:image.toString('base64'),text,sub});return Buffer.from(j.image,'base64');}};}
module.exports.prompts={PHOTO_PROMPT,LAYOUT_SYSTEM,LAYOUT_PROMPT,RENDER_VIEWS};module.exports.budgetYuan=budgetYuan;
