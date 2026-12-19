'use strict';
// #28 Site check-in and progress. Workers scan the point QR code (project check-in link), take a photo, submit:
// three steps, no login. The photo is compared by the vision model with the point list (material, size) and the
// rendering; result: 已完成 / 与效果图不符 / 待确认; points without a check-in are 缺项. Photos are private project
// files (internal use only), never published; the check-in link only reaches its own project.
const {now}=require('./db.js');const Lay=require('../src/layout.js');
const STATUS={done:'已完成',mismatch:'与效果图不符',unclear:'待确认',missing:'缺项',pending:'识别中'};
module.exports=function site(app){
 const {R,q,one,run,log,fail}=app;const F=app.fn;const can=F.can;
 const byToken=t=>{const r=/^[A-Za-z0-9_-]{20,40}$/.test(String(t||''))&&one('SELECT * FROM projects WHERE checkin_token=?',t);if(!r)fail(404,'打卡链接无效或已失效');return r;};
 const planOf=r=>{const pl=r.current_plan&&one('SELECT * FROM plans WHERE id=?',r.current_plan);return pl&&pl.layout?{version:pl.version,layout:JSON.parse(pl.layout),renders:JSON.parse(pl.renders||'[]')}:null;};
 const sitePoints=pl=>pl?pl.layout.points.filter(p=>Lay.info(p.material).kind!=='carry'&&!p.with):[];
 const pointOut=(p,zones)=>{const inf=Lay.info(p.material);const h=inf.kind==='flat'?p.d:(p.h??p.d);return {id:p.id,material:p.material,finish:inf.finish,size:Lay.fmt(Lay.faceW(p))+'×'+Lay.fmt(h)+' 米',zone:(zones.find(z=>z.code===p.zone)||{}).name||p.zone,note:p.note||'',qty:p.qty};};
 // ---------- worker side (token, no login) ----------
 const hits=new Map();function limit(t){const n=Date.now(),a=(hits.get(t)||[]).filter(x=>n-x<3600000);if(a.length>=150)fail(429,'提交太频繁，请稍后再试');a.push(n);hits.set(t,a);}
 // check-ins of a project, latest per point
 function progress(r){const pl=planOf(r);const pts=sitePoints(pl);const zones=pl?.layout.zones||[];
  const cs=q('SELECT c.*,f.id fid FROM checkins c LEFT JOIN files f ON f.id=c.photo_file WHERE c.project_id=? ORDER BY c.id',r.id);
  const last=new Map();for(const c of cs)last.set(c.point_id,c);
  const rows=pts.map(p=>{const c=last.get(p.id);const st=c?(c.override||c.verdict):'missing';return {...pointOut(p,zones),status:st,statusName:STATUS[st],checkinId:c?.id||null,worker:c?.worker||'',at:c?.created_at||'',reason:c?(c.override?'人工改判：'+(c.override_note||''):c.reason):'',photoFile:c?.photo_file||null,count:cs.filter(x=>x.point_id===p.id).length};});
  const count=k=>rows.filter(x=>x.status===k).length;
  // Deadline: every point not yet accepted ("done") after the setup deadline is overdue.
  const dl=F.deadlineOf(r),dlMs=F.deadlineMs(dl),late=dlMs!=null&&Date.now()>dlMs;for(const x of rows)x.overdue=late&&x.status!=='done';
  const zs=new Map();for(const x of rows){const z=zs.get(x.zone)||{zone:x.zone,total:0,done:0,missing:0,problem:0};z.total++;if(x.status==='done')z.done++;else if(x.status==='missing')z.missing++;else if(x.status==='mismatch')z.problem++;zs.set(x.zone,z);}
  const zoneStats=[...zs.values()].map(z=>({...z,rate:Math.round(z.done/z.total*1000)/10}));
  const hoursLeft=dlMs!=null?Math.round((dlMs-Date.now())/360000)/10:null;
  return {project:{id:r.id,code:r.code,name:r.name,eventDate:r.event_date},version:pl?.version||null,rows,zones:zoneStats,deadline:dl&&{...dl,overdue:late,hoursLeft},
   summary:{total:rows.length,done:count('done'),mismatch:count('mismatch'),unclear:count('unclear')+count('pending'),missing:count('missing'),overdue:rows.filter(x=>x.overdue).length,rate:rows.length?Math.round(count('done')/rows.length*1000)/10:0},updatedAt:now()};}
 async function judge(cid,r,p,zones,photo,render){
  try{const gw=F.gw;const imgs=['data:image/jpeg;base64,'+photo.toString('base64')];if(render)imgs.unshift('data:'+render.mime+';base64,'+F.readFile(render).toString('base64'));
   const pt=pointOut(p,zones);
   const res=await gw.chat({model:gw.config().vision,images:imgs,maxTokens:700,timeout:90000,user:`你在做活动搭建现场验收。${render?'第 1 张是该活动的效果图（示意），第 2 张是':'这张是'}施工师傅刚拍的现场照片。
需要验收的点位：${pt.id}，物料：${pt.material}（${pt.finish}），尺寸约 ${pt.size}，所在分区：${pt.zone}${pt.note?'，位置说明：'+pt.note:''}。
判断现场照片里这个点位是否已按要求完成：
- done：照片中清楚可见该物料已安装到位，类型、大致尺寸与要求一致；
- mismatch：明显不符，例如物料类型不对、尺寸差距很大、明显缺件、画面颜色或样式与效果图明显不同、照片拍的根本不是这个物料；
- unclear：照片太暗、太糊、角度看不清，无法判断。
只根据照片里看得到的内容判断，不要猜测。只输出 JSON：{"verdict":"done|mismatch|unclear","reason":"一句话理由，给现场负责人看","seen":"照片里看到了什么"}`});
   const v=['done','mismatch','unclear'].includes(res.data.verdict)?res.data.verdict:'unclear';
   run('UPDATE checkins SET verdict=?,reason=?,model=?,decided_at=? WHERE id=?',v,String(res.data.reason||'').slice(0,200)+(res.data.seen?'（看到：'+String(res.data.seen).slice(0,120)+'）':''),res.model,now(),cid);}
  catch(e){run("UPDATE checkins SET verdict='unclear',reason=?,decided_at=? WHERE id=?",'自动识别失败，请人工确认（'+String(e.message).slice(0,80)+'）',now(),cid);}}
 R('GET','/site/*token/info',null,async({p,url})=>{const r=byToken(p.token);const pl=planOf(r);const zones=pl?.layout.zones||[];const pr=progress(r);
  return {project:{code:r.code,name:r.name,eventDate:r.event_date},version:pl?.version||null,points:pr.rows.map(x=>({id:x.id,material:x.material,size:x.size,zone:x.zone,note:x.note,status:x.status,statusName:x.statusName})),summary:pr.summary,
   render:pl?.renders?.[0]?.fileId||null,point:url.searchParams.get('p')||null};});
 R('GET','/site/*token/render/:fid',null,async({p})=>{const r=byToken(p.token);const f=one("SELECT * FROM files WHERE id=? AND project_id=? AND kind='render'",+p.fid,r.id)||fail(404,'图片不存在');return {buffer:F.readFile(f),type:f.mime,name:f.name};},{raw:true});
 R('POST','/site/*token/checkins',null,async({p,body})=>{const r=byToken(p.token);limit(p.token);const pl=planOf(r)||fail(400,'该项目还没有方案点位');
  const pt=sitePoints(pl).find(x=>x.id===String(body?.point||''))||fail(400,'点位不存在');const worker=String(body?.worker||'').trim().slice(0,20)||fail(400,'请填写姓名');
  if(body?.type!=='image/jpeg')fail(415,'照片须为 JPG');const buf=Buffer.from(String(body.data||''),'base64');if(!buf.subarray(0,2).equals(Buffer.from([0xff,0xd8])))fail(400,'照片格式不正确');if(buf.length>6e6)fail(413,'照片过大');
  const fid=F.saveFile({projectId:r.id,kind:'checkin',name:r.code+'-'+pt.id+'-'+Date.now()+'.jpg',mime:'image/jpeg',buffer:buf,meta:{point:pt.id,worker}});
  const cid=Number(run('INSERT INTO checkins(project_id,point_id,worker,photo_file,verdict,created_at) VALUES(?,?,?,?,?,?)',r.id,pt.id,worker,fid,'pending',now()).lastInsertRowid);
  log(null,'checkin.submit',r.code,{point:pt.id,checkin:cid});
  const rf=pl.renders?.[0]?.fileId&&one('SELECT * FROM files WHERE id=?',pl.renders[0].fileId);
  if(F.gw.config().ready)judge(cid,r,pt,pl.layout.zones,buf,rf);else run("UPDATE checkins SET verdict='unclear',reason='AI 未配置，请人工确认' WHERE id=?",cid);
  return {id:cid,point:pt.id,status:'pending'};},{maxBody:9_000_000});
 R('GET','/site/*token/checkins/:id',null,async({p})=>{const r=byToken(p.token);const c=one('SELECT * FROM checkins WHERE id=? AND project_id=?',+p.id,r.id)||fail(404,'记录不存在');
  const st=c.override||c.verdict;return {id:c.id,point:c.point_id,status:st,statusName:STATUS[st],reason:c.reason||''};});
 // ---------- manager side (login) ----------
 R('GET','/site/projects','',async({u})=>{if(!(can(u,'site.checkin')||can(u,'site.manage')||can(u,'projects.demo')))fail(403,'当前角色不能打卡');
  const rows=can(u,'projects.all')||can(u,'site.checkin')?q('SELECT * FROM projects WHERE current_plan IS NOT NULL ORDER BY updated_at DESC LIMIT 30'):[];
  return rows.filter(r=>can(u,'site.checkin')||can(u,'site.manage')||r.demo).map(r=>({id:r.id,code:r.code,name:r.name,eventDate:r.event_date,token:r.checkin_token}));});
 R('GET','/projects/:id/progress','',async({u,p})=>progress(F.project(u,p.id)));
 R('GET','/projects/:id/checkins','',async({u,p})=>{const r=F.project(u,p.id);return q('SELECT * FROM checkins WHERE project_id=? ORDER BY id DESC LIMIT 300',r.id).map(c=>({id:c.id,point:c.point_id,worker:c.worker,photoFile:c.photo_file,verdict:c.verdict,override:c.override,status:c.override||c.verdict,statusName:STATUS[c.override||c.verdict],reason:c.reason,overrideNote:c.override_note,at:c.created_at}));});
 R('POST','/checkins/:id/override','',async({u,p,body})=>{const c=one('SELECT * FROM checkins WHERE id=?',+p.id)||fail(404,'记录不存在');const r=F.project(u,c.project_id);
  if(!(can(u,'site.manage')||(can(u,'projects.demo')&&r.demo)))fail(403,'当前角色不能改判');const v=String(body?.verdict||'');if(!['done','mismatch','unclear'].includes(v))fail(400,'结果无效');
  const note=String(body?.note||'').trim().slice(0,120)||fail(400,'请写改判原因');run('UPDATE checkins SET override=?,override_by=?,override_note=? WHERE id=?',v,u.id,note,c.id);log(u.id,'checkin.override',r.code,{checkin:c.id,verdict:v});return {ok:true};});
 R('GET','/projects/:id/progress.csv','',async({u,p})=>{const pr=progress(F.project(u,p.id));
  const csv='﻿点位,物料,尺寸,分区,状态,逾期,打卡人,时间,说明\n'+pr.rows.map(x=>[x.id,x.material,x.size,x.zone,x.statusName,x.overdue?'逾期':'',x.worker,x.at,x.reason].map(v=>/[",\n]/.test(String(v))?'"'+String(v).replace(/"/g,'""')+'"':v).join(',')).join('\n')+`\n\n合计,${pr.summary.total},已完成,${pr.summary.done},与效果图不符,${pr.summary.mismatch},待确认,${pr.summary.unclear},缺项,${pr.summary.missing},逾期,${pr.summary.overdue},完成率,${pr.summary.rate}%${pr.deadline?',搭建完成时间,'+pr.deadline.at.replace('T',' '):''}\n`;
  return {buffer:Buffer.from(csv,'utf8'),type:'text/csv; charset=utf-8',name:pr.project.code+'-施工进度.csv',download:true};},{raw:true});
 R('GET','/projects/:id/qr-sheet','',async({u,p,url})=>{const r=F.project(u,p.id);if(!(can(u,'site.manage')||can(u,'projects.edit')||(can(u,'projects.demo')&&r.demo)))fail(403,'无权打印打卡码');
  const pl=planOf(r)||fail(400,'该项目还没有方案点位');const origin=(process.env.FN_PUBLIC_ORIGIN||'https://jiangan-fengniao.timux.cn').replace(/\/+$/,'');
  const items=sitePoints(pl).map(x=>{const o=pointOut(x,pl.layout.zones);return {id:o.id,material:o.material,size:o.size,zone:o.zone,url:origin+app.ROOT+'/site-checkin/?t='+r.checkin_token+'&p='+encodeURIComponent(o.id)};});
  const j=await F.render.call('/qr-sheet',{title:r.code+' '+r.name,items});log(u.id,'checkin.qr',r.code,{points:items.length});
  return {buffer:Buffer.from(j.pdf,'base64'),type:'application/pdf',name:r.code+'-打卡二维码.pdf',download:url.searchParams.get('dl')==='1'};},{raw:true});
 // ---------- AI tools ----------
 const I=(u,m,pq,b)=>app.invoke(u,m,pq,b);
 app.page({key:'site.checkin',service:'site',title:'拍照打卡',path:'/site-checkin/',desc:'施工师傅选点位（或扫点位二维码）→ 拍照 → 提交，系统自动比对',params:{project:'项目 id（可选）',p:'点位编号（可选）'}});
 app.page({key:'site.progress',service:'progress',title:'进度看板',path:'/site-progress/',desc:'按点位查看已完成、缺项、与效果图不符，改判，导出进度表，打印点位二维码',params:{project:'项目 id'}});
 app.tool({name:'site.progress',service:'progress',title:'查看施工进度',kind:'read',desc:'某项目每个点位的打卡状态与完成率',args:{projectId:'项目 id'},call:async(u,a)=>{const x=await I(u,'GET','/projects/'+(+a.projectId)+'/progress');return {summary:x.summary,rows:x.rows.map(r=>({id:r.id,material:r.material,status:r.statusName,worker:r.worker,reason:r.reason,checkinId:r.checkinId}))};}});
 app.tool({name:'site.override',service:'progress',title:'人工改判打卡结果',kind:'write',perm:'',desc:'把某条打卡记录改判为 done/mismatch/unclear 并写明原因',args:{checkinId:'打卡记录 id',verdict:'done|mismatch|unclear',note:'改判原因'},project:a=>one('SELECT project_id FROM checkins WHERE id=?',+a.checkinId)?.project_id,
  call:(u,a)=>I(u,'POST','/checkins/'+(+a.checkinId)+'/override',{verdict:a.verdict,note:a.note})});
 app.brief(async u=>{const ps=(await I(u,'GET','/projects')).filter(x=>x.plan&&x.plan.status==='done').slice(0,8);const lines=[];
  for(const x of ps){const pr=progress(one('SELECT * FROM projects WHERE id=?',x.id));lines.push(`id=${x.id} ${x.name}（${x.eventDate||'日期未定'}）：点位 ${pr.summary.total}，已完成 ${pr.summary.done}，不符 ${pr.summary.mismatch}${pr.rows.filter(r=>r.status==='mismatch').map(r=>'（'+r.id+' 打卡记录 id='+r.checkinId+'：'+r.reason.slice(0,40)+'）').join('')}，待确认 ${pr.summary.unclear}，缺项 ${pr.summary.missing}${pr.deadline?'，搭建须在 '+pr.deadline.at.replace('T',' ')+' 前完成'+(pr.deadline.overdue?'（已过时限，'+pr.summary.overdue+' 个点位未完成）':'（还剩约 '+pr.deadline.hoursLeft+' 小时）'):''}`);}
  return ['【现场打卡】'+(lines.join('；')||'暂无进入施工的项目')];});
 app.fn.progress=progress;
};
