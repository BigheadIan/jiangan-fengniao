'use strict';
// #29 Print files: design + size table -> print-ready PDF per item (bleed, crop marks, material label), named by
// material code, plus a ZIP of the batch. Designs stay on our server (private files, never sent to AI or third parties).
const zlib=require('node:zlib');const {now}=require('./db.js');const Lay=require('../src/layout.js');
// Production defaults per material: bleed (mm) and minimum effective resolution at final size (DPI).
const SPEC={'喷绘背景画面':[50,30],'合影区喷绘':[50,30],'彩印横幅':[30,50],'展区标题画面':[3,150],'临时墙贴':[5,100],'楼层指引贴':[5,100],'签到台前贴':[5,100],
 '导视牌':[3,100],'议程展板':[3,100],'铝合金易拉宝':[3,100],'门型展架':[3,100],'X展架':[3,100],'地面箭头贴':[3,100],
 '分流桌牌':[3,300],'产品展签':[3,300],'手持拍照牌':[3,150],'工作证':[3,300],'来宾胸卡':[3,300],'活动折页':[3,300]};
const spec=m=>SPEC[m]||[3,150];
function crc(b){return zlib.crc32(b)>>>0;}
// Minimal ZIP writer (stored entries; PDFs are already compressed). UTF-8 names.
function zip(files){const parts=[],central=[];let off=0;
 for(const f of files){const name=Buffer.from(f.name,'utf8'),data=f.buffer,c=crc(data);
  const h=Buffer.alloc(30);h.writeUInt32LE(0x04034b50,0);h.writeUInt16LE(20,4);h.writeUInt16LE(0x0800,6);h.writeUInt16LE(0,8);h.writeUInt32LE(0,10);h.writeUInt32LE(c,14);h.writeUInt32LE(data.length,18);h.writeUInt32LE(data.length,22);h.writeUInt16LE(name.length,26);h.writeUInt16LE(0,28);
  parts.push(h,name,data);
  const cd=Buffer.alloc(46);cd.writeUInt32LE(0x02014b50,0);cd.writeUInt16LE(20,4);cd.writeUInt16LE(20,6);cd.writeUInt16LE(0x0800,8);cd.writeUInt16LE(0,10);cd.writeUInt32LE(0,12);cd.writeUInt32LE(c,16);cd.writeUInt32LE(data.length,20);cd.writeUInt32LE(data.length,24);cd.writeUInt16LE(name.length,28);cd.writeUInt32LE(off,42);
  central.push(cd,name);off+=30+name.length+data.length;}
 const cs=Buffer.concat(central);const e=Buffer.alloc(22);e.writeUInt32LE(0x06054b50,0);e.writeUInt16LE(files.length,8);e.writeUInt16LE(files.length,10);e.writeUInt32LE(cs.length,12);e.writeUInt32LE(off,16);
 return Buffer.concat([...parts,cs,e]);}

module.exports=function print(app){
 const {R,q,one,run,log,fail}=app;const F=app.fn;const can=F.can;
 const canPrint=(u,r)=>can(u,'print.run')||(can(u,'projects.demo')&&(!r||!!r.demo));
 const matCode=name=>{const m=app.library().find(x=>x.name===name);return m?'M'+String(m.id).padStart(2,'0'):'M00';};
 const codeOf=(pointId,material)=>(pointId?pointId+'_':'')+matCode(material);
 const designs=pid=>q("SELECT id,name,mime,size,meta,created_at FROM files WHERE project_id IS ? AND kind='design' ORDER BY id",pid).map(f=>({id:f.id,name:f.name,mime:f.mime,size:f.size,...JSON.parse(f.meta||'{}')}));
 // Suggested size table from the current plan: every printed point, real size in mm, material code, default bleed/DPI.
 // Size table = printed points of the current plan + manual items (imported CSV or added by hand, kept on the project).
 function table(r){const pl=r.current_plan&&one('SELECT * FROM plans WHERE id=?',r.current_plan);
  const ds=designs(r.id);const rows=[];const des=code=>{const d=ds.filter(x=>x.code===code).pop();return {designFileId:d?.id||null,designName:d?.name||null};};
  if(pl&&pl.layout)for(const p of JSON.parse(pl.layout).points){const inf=Lay.info(p.material);if(!inf.print)continue;
   const w=Lay.faceW(p),h=inf.kind==='flat'?p.d:(p.h??p.d);if(!(w>0&&h>0))continue;const [bleed,dpi]=spec(p.material);const code=codeOf(p.id,p.material);
   rows.push({code,point:p.id,material:p.material,finish:inf.finish,widthMm:Math.round(w*1000),heightMm:Math.round(h*1000),bleedMm:bleed,minDpi:dpi,qty:Number(p.qty)||1,fit:'cover',source:'plan',...des(code)});}
  const seen=new Set(rows.map(x=>x.code.toLowerCase()));
  for(const x of JSON.parse(r.print_extra||'[]'))if(!seen.has(x.code.toLowerCase())){seen.add(x.code.toLowerCase());rows.push({...x,point:x.point||'',fit:x.fit||'cover',source:'manual',...des(x.code)});}
  return {version:pl&&pl.layout?pl.version:null,rows};}
 // One print row from user input (manual item, CSV line or job row). Bleed/DPI default by material.
 function rowIn(x){const code=String(x.code||'').trim();if(!/^[A-Za-z0-9][A-Za-z0-9_-]{0,39}$/.test(code))fail(400,'物料编码无效：'+(code||'（空）')+'（只能用字母、数字、下划线、连字号）');
  const material=String(x.material||'').trim().slice(0,30)||fail(400,code+'：缺少物料名称');const [bl,dp]=spec(material);
  const n=(k,lo,hi,t,def)=>{const raw=x[k];if((raw===''||raw==null)&&def!=null)return def;const v=Number(raw);if(!(v>=lo&&v<=hi))fail(400,code+'：'+t+'须在 '+lo+'–'+hi+' 之间');return v;};
  return {code,point:String(x.point||'').slice(0,12),material,finish:(String(x.finish||'').trim()||Lay.info(material).finish||'').slice(0,40),widthMm:n('widthMm',20,30000,'成品宽'),heightMm:n('heightMm',20,30000,'成品高'),bleedMm:n('bleedMm',0,50,'出血',bl),minDpi:n('minDpi',20,1200,'要求分辨率',dp),
   qty:Math.max(1,Math.min(100000,Math.round(Number(x.qty)||1))),fit:x.fit==='strict'?'strict':'cover'};}
 R('PUT','/projects/:id/print-extra','',async({u,p,body})=>{const r=F.project(u,p.id);if(!canPrint(u,r))fail(403,'当前角色不能修改印刷尺寸表');
  const list=Array.isArray(body?.rows)?body.rows:fail(400,'缺少 rows');if(list.length>40)fail(400,'手动印刷项最多 40 项');
  const seen=new Set();const rows=list.map(x=>{const v=rowIn(x);if(seen.has(v.code.toLowerCase()))fail(400,'物料编码重复：'+v.code);seen.add(v.code.toLowerCase());return v;});
  const planCodes=new Set(table({...r,print_extra:'[]'}).rows.map(x=>x.code.toLowerCase()));const dup=rows.find(x=>planCodes.has(x.code.toLowerCase()));if(dup)fail(400,'物料编码与方案点位重复：'+dup.code);
  run('UPDATE projects SET print_extra=?,updated_at=? WHERE id=?',JSON.stringify(rows),now(),r.id);log(u.id,'print.extra',r.code,{items:rows.length});return table(one('SELECT * FROM projects WHERE id=?',r.id));});
 R('GET','/projects/:id/print-table','',async({u,p})=>{const r=F.project(u,p.id);return {...table(r),designs:designs(r.id),canRun:canPrint(u,r)};});
 R('POST','/designs','',async({u,body})=>{const pid=body?.projectId?+body.projectId:null;const r=pid?F.project(u,pid):null;if(!canPrint(u,r))fail(403,'当前角色不能上传设计稿');
  const mime=String(body?.type||'');if(!['image/jpeg','image/png','application/pdf'].includes(mime))fail(415,'设计稿只支持 PDF、PNG、JPG');
  const buf=Buffer.from(String(body.data||''),'base64');const head=buf.subarray(0,4);
  if(!(mime==='application/pdf'?head.toString()==='%PDF':mime==='image/png'?head.toString('hex')==='89504e47':head.toString('hex').startsWith('ffd8')))fail(400,'文件内容与类型不符');
  const code=String(body.code||'').trim();if(code&&!/^[A-Za-z0-9][A-Za-z0-9_-]{0,39}$/.test(code))fail(400,'物料编码只能是字母、数字、下划线、连字号');
  const id=F.saveFile({projectId:pid,kind:'design',name:String(body.name||code||'设计稿').slice(0,80),mime,buffer:buf,meta:{code,sample:false},uid:u.id});
  log(u.id,'design.upload',r?.code||'',{file:id,code});return {id};},{maxBody:app.MAX_UPLOAD*2});
 const jobOut=j=>j&&{id:j.id,projectId:j.project_id,status:j.status,rows:JSON.parse(j.rows),report:j.report&&JSON.parse(j.report),zipFile:j.zip_file,createdAt:j.created_at};
 const busy=new Set();
 // POST /print-jobs {projectId?, rows?, sample?:bool, allowLowDpi?:bool}. rows default to the project's size table.
 R('POST','/print-jobs','',async({u,body})=>{const pid=body?.projectId?+body.projectId:null;const r=pid?F.project(u,pid):null;if(!canPrint(u,r))fail(403,'当前角色不能出印刷文件');
  if(!F.render.ready())fail(503,'印刷渲染服务未配置');const key=pid||('u'+u.id);if(busy.has(key))fail(409,'上一批还在生成中');
  let rows=Array.isArray(body?.rows)&&body.rows.length?body.rows:(r?table(r).rows:[]);if(!rows.length)fail(400,'没有需要印刷的物料（请先生成方案或填写尺寸表）');if(rows.length>40)fail(400,'每批最多 40 项');
  const seen=new Set();rows=rows.map(x=>{const v=rowIn(x);if(seen.has(v.code.toLowerCase()))fail(400,'物料编码重复：'+v.code);seen.add(v.code.toLowerCase());
   return {...v,designFileId:x.designFileId?+x.designFileId:null,status:'waiting'};});
  const ins=run('INSERT INTO print_jobs(project_id,status,rows,user_id,created_at) VALUES(?,?,?,?,?)',pid,'running',JSON.stringify(rows),u.id,now());const jid=Number(ins.lastInsertRowid);
  busy.add(key);log(u.id,'print.start',r?.code||'',{job:jid,items:rows.length});
  runJob(jid,r,rows,u,{sample:body?.sample===true,allowLowDpi:body?.allowLowDpi===true}).catch(e=>run("UPDATE print_jobs SET status='failed',report=? WHERE id=?",JSON.stringify({error:e.message}),jid)).finally(()=>busy.delete(key));
  return {id:jid,status:'running',items:rows.length};});
 async function runJob(jid,r,rows,u,{sample,allowLowDpi}){const out=[],files=[];const save=()=>run('UPDATE print_jobs SET rows=? WHERE id=?',JSON.stringify(rows),jid);
  for(const row of rows){row.status='running';save();
   try{let f=row.designFileId&&one("SELECT * FROM files WHERE id=? AND kind='design'",row.designFileId);
    if(f&&(f.project_id!==(r?.id??null)||(f.project_id==null&&f.user_id!==u.id)))f=null;
    let data,type;
    if(f){data=F.readFile(f);type=f.mime==='application/pdf'?'pdf':'image';}
    else if(sample){const j=await F.render.call('/sample',{code:row.code,material:row.material,width_mm:row.widthMm,height_mm:row.heightMm,bleed_mm:row.bleedMm,project:r?r.name:''});data=Buffer.from(j.pdf,'base64');type='pdf';
     row.designFileId=F.saveFile({projectId:r?.id??null,kind:'design',name:row.code+'-演示设计稿.pdf',mime:'application/pdf',buffer:data,meta:{code:row.code,sample:true},uid:u.id});row.sampleDesign=true;}
    else throw Object.assign(Error('缺少设计稿'),{missing:true});
    const j=await F.render.call('/print',{id:row.code,material:row.material,finish:row.finish,width_mm:row.widthMm,height_mm:row.heightMm,bleed_mm:row.bleedMm,min_dpi:row.minDpi,fit:row.fit,qty:row.qty,point:row.point,project:r?r.code+' '+r.name:'',type,data:data.toString('base64'),allowLowDpi},180000);
    const pdf=Buffer.from(j.pdf,'base64');row.pdfFile=F.saveFile({projectId:r?.id??null,kind:'print',name:row.code+'.pdf',mime:'application/pdf',buffer:pdf,meta:{job:jid,code:row.code},uid:u.id});
    row.previewFile=F.saveFile({projectId:r?.id??null,kind:'print-preview',name:row.code+'.png',mime:'image/png',buffer:Buffer.from(j.preview,'base64'),meta:{job:jid,code:row.code},uid:u.id});
    Object.assign(row,{status:'done',report:j.report});files.push({name:row.code+'.pdf',buffer:pdf});out.push(j.report);}
   catch(e){row.status=e.missing?'missing':'blocked';row.error=e.message;}
   save();}
  const csv='﻿物料编码,点位,物料,材质,成品宽mm,成品高mm,出血mm,数量,输出比例,有效DPI,要求DPI,色彩,文件,状态\n'+rows.map(x=>[x.code,x.point,x.material,x.finish,x.widthMm,x.heightMm,x.bleedMm,x.qty,x.report?'1:'+x.report.scale:'',x.report?.dpi??(x.report?'矢量':''),x.minDpi,x.report?.color?(x.report.color==='CMYK'?'CMYK':x.report.color==='gray'?'灰度':'RGB（建议转 CMYK）'):'',x.status==='done'?x.code+'.pdf':'',{done:'已生成',missing:'缺设计稿',blocked:'未通过：'+(x.error||'')}[x.status]].map(v=>/[",\n]/.test(String(v))?'"'+String(v).replace(/"/g,'""')+'"':v).join(',')).join('\n');
  files.push({name:'尺寸表与检查结果.csv',buffer:Buffer.from(csv,'utf8')});
  const z=files.length>1?F.saveFile({projectId:r?.id??null,kind:'print-zip',name:(r?r.code:'print')+'-印刷文件-'+jid+'.zip',mime:'application/zip',buffer:zip(files),meta:{job:jid},uid:u.id}):null;
  const done=rows.filter(x=>x.status==='done').length;
  run('UPDATE print_jobs SET status=?,rows=?,report=?,zip_file=? WHERE id=?',done===rows.length?'done':done?'partial':'failed',JSON.stringify(rows),JSON.stringify({done,missing:rows.filter(x=>x.status==='missing').length,blocked:rows.filter(x=>x.status==='blocked').length}),z,jid);
  log(u.id,'print.done',r?.code||'',{job:jid,done});}
 const visibleJob=(u,j)=>{if(j.project_id)F.project(u,j.project_id);else if(j.user_id!==u.id&&!can(u,'projects.all'))fail(403,'无权查看');return j;};
 R('GET','/print-jobs','',async({u,url})=>{const pid=+url.searchParams.get('project')||null;if(pid)F.project(u,pid);
  const rows=pid?q('SELECT * FROM print_jobs WHERE project_id=? ORDER BY id DESC LIMIT 20',pid):q('SELECT * FROM print_jobs WHERE '+(can(u,'projects.all')?'1=1':'user_id=?')+' ORDER BY id DESC LIMIT 20',...(can(u,'projects.all')?[]:[u.id]));
  return rows.map(jobOut);});
 R('GET','/print-jobs/:id','',async({u,p})=>jobOut(visibleJob(u,one('SELECT * FROM print_jobs WHERE id=?',+p.id)||fail(404,'批次不存在'))));
 // ---------- AI tools ----------
 const I=(u,m,pq,b)=>app.invoke(u,m,pq,b);
 app.page({key:'print',service:'print',title:'印刷文件',path:'/print-files/',desc:'按方案点位或尺寸表，把设计稿一键出成带出血、裁切线、材质标注的印刷 PDF，按物料编码命名',params:{project:'项目 id'}});
 app.tool({name:'print.table',service:'print',title:'查看印刷尺寸表',kind:'read',desc:'某项目需要印刷的物料、尺寸、出血、是否已有设计稿',args:{projectId:'项目 id'},call:async(u,a)=>(await I(u,'GET','/projects/'+(+a.projectId)+'/print-table')).rows.map(({finish,...x})=>x)});
 app.tool({name:'print.jobs',service:'print',title:'查看印刷批次',kind:'read',desc:'最近的印刷批次与每项结果',args:{projectId:'项目 id（可选）'},call:async(u,a)=>(await I(u,'GET','/print-jobs'+(a.projectId?'?project='+(+a.projectId):''))).slice(0,5).map(j=>({id:j.id,status:j.status,report:j.report,items:j.rows.map(x=>({code:x.code,status:x.status,error:x.error}))}))});
 app.tool({name:'print.run',service:'print',title:'生成印刷文件',kind:'write',perm:'',desc:'按项目尺寸表生成印刷 PDF；sample=true 时为缺设计稿的物料生成演示设计稿',args:{projectId:'项目 id',sample:'true/false'},project:a=>+a.projectId,call:(u,a)=>I(u,'POST','/print-jobs',{projectId:+a.projectId,sample:String(a.sample)==='true'})});
 app.brief(async u=>{const ps=await I(u,'GET','/projects');const lines=[];for(const x of ps.slice(0,10)){if(!x.plan||x.plan.status!=='done')continue;const t=table(one('SELECT * FROM projects WHERE id=?',x.id));const j=one('SELECT status,report FROM print_jobs WHERE project_id=? ORDER BY id DESC LIMIT 1',x.id);
   lines.push(`id=${x.id} ${x.name}：需印刷 ${t.rows.length} 项，已有设计稿 ${t.rows.filter(r=>r.designFileId).length} 项，${j?'最近批次 '+j.status+' '+j.report:'尚未出印刷文件'}`);}
  return ['【印刷文件】'+(lines.join('；')||'暂无已完成方案的项目')];});
 app.fn.printTable=table;
};
module.exports.zip=zip;module.exports.SPEC=SPEC;
