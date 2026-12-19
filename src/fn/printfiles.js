// #29 设计稿一键出印刷文件 — size table from plan points, design upload per item, batch PDF with bleed/crop marks, ZIP.
'use strict';
const PF={pid:null,table:null,jobs:[],polling:false};
const ROW_ST={waiting:'排队',running:'生成中',done:'已生成',missing:'缺设计稿',blocked:'未通过检查'};
const JOB_ST={running:'生成中',done:'全部完成',partial:'部分完成',failed:'失败'};
window.FN_PAGE={key:'print',title:'印刷文件 · 设计稿一键出印刷 PDF',context:()=>PF.pid?{projectId:PF.pid}:{},
 async start(){const id=+param('project');const pk=await projectPicker(id,pid=>open(pid),{label:'项目'});PF.pick=pk.el;
  if(!pk.list.length)return put($('fn-main'),h('div',{class:'card'},h('p',{class:'muted'},'还没有项目。请先在“活动方案”新建项目并生成方案。')));
  await open(id&&pk.list.some(p=>p.id===id)?id:pk.list[0].id);}};
function setUrl(id){const u=new URL(location.href);u.searchParams.set('project',id);history.replaceState(null,'',u.pathname+u.search);}
async function open(pid){PF.pid=pid;setUrl(pid);PF.pick.querySelector('select').value=pid;
 [PF.table,PF.jobs]=await Promise.all([api('GET','/projects/'+pid+'/print-table'),api('GET','/print-jobs?project='+pid)]);draw();
 if(PF.jobs[0]?.status==='running')poll(PF.jobs[0].id);}
function draw(){const t=PF.table;const missing=t.rows.filter(r=>!r.designFileId).length;
 const sample=h('input',{type:'checkbox'}),low=h('input',{type:'checkbox'});
 const rows=t.rows.map(r=>{const up=h('input',{type:'file',accept:'application/pdf,image/png,image/jpeg',hidden:true,onchange:e=>upload(r,e.target.files[0],e.target)});
  return h('tr',{},h('td',{},h('strong',{},r.code),r.source==='manual'?h('div',{class:'muted small'},'手动添加'):null),h('td',{},r.point||'—'),h('td',{},r.material),h('td',{class:'small'},r.finish),h('td',{class:'num'},r.widthMm+' × '+r.heightMm),h('td',{class:'num'},r.bleedMm),h('td',{class:'num'},r.qty),
   h('td',{},r.designFileId?h('a',{href:fileUrl(r.designFileId,true)},r.designName||'设计稿'):h('span',{class:'muted'},'未上传')),
   h('td',{},t.canRun?[up,h('button',{class:'small',onclick:()=>up.click()},r.designFileId?'替换':'上传'),r.source==='manual'?h('button',{class:'link',onclick:()=>removeExtra(r.code)},'删除'):null]:null));});
 put($('fn-main'),h('div',{class:'section-head'},h('h2',{},'印刷文件'),h('div',{class:'row center'},PF.pick,h('a',{class:'button',href:ROOT+'/event-plan/?project='+PF.pid},'查看方案'))),
  h('div',{class:'card'},h('div',{class:'section-head'},h('h3',{},'尺寸表'+(t.version?'（来自方案第 '+t.version+' 版点位）':'')),h('span',{class:'muted small'},'物料编码＝点位编号＋物料代码，PDF 按编码命名')),
   t.canRun?toolsRow():null,
   t.rows.length?table(['物料编码','点位','物料','材质','成品尺寸 mm','出血 mm','数量','设计稿',''],rows):h('p',{class:'muted'},'该项目还没有需要印刷的物料。可以在“活动方案”生成方案，或在上方手动添加、导入尺寸表（CSV）。'),
   h('p',{class:'muted small'},'设计稿支持 PDF、PNG、JPG。位图按成品尺寸检查有效分辨率，低于要求的不输出并标红；设计稿只保存在平台内，登录后才能下载，不发送给 AI。')),
  t.canRun&&t.rows.length?h('div',{class:'card'},h('h3',{},'批量生成'),
   h('div',{class:'row center'},h('label',{class:'row center',style:'flex-direction:row'},sample,'缺设计稿的项目用演示稿代替（'+missing+' 项缺稿）'),h('label',{class:'row center',style:'flex-direction:row'},low,'分辨率不足也输出（标注提醒）')),
   h('div',{class:'row',style:'margin-top:10px'},h('button',{class:'primary',id:'run-btn',disabled:PF.jobs[0]?.status==='running',onclick:()=>run(sample.checked,low.checked)},'一键生成印刷 PDF'),
    h('span',{class:'muted small'},'每份 PDF：成品尺寸＋出血、四角共 8 条裁切线、TrimBox／BleedBox、材质与数量标注。现场打卡二维码在“施工进度”页另行打印。'))):null,
  h('div',{class:'card',id:'jobs'}));
 drawJobs();}
async function upload(r,file,inp){inp.value='';if(!file)return;if(file.size>15e6)return note('设计稿超过 15 MB','error');
 const type=file.type||(file.name.endsWith('.pdf')?'application/pdf':'');
 const x=await act('正在上传 '+file.name+'…',async()=>api('POST','/designs',{projectId:PF.pid,code:r.code,name:file.name,type,data:await fileB64(file)}),'设计稿已上传：'+r.code);if(x)open(PF.pid);}
async function run(sample,allowLowDpi){const j=await act('正在提交印刷任务…',()=>api('POST','/print-jobs',{projectId:PF.pid,sample,allowLowDpi}),'已开始生成');if(!j)return;PF.jobs=await api('GET','/print-jobs?project='+PF.pid);draw();poll(j.id);}
async function poll(id){if(PF.polling)return;PF.polling=true;
 try{for(;;){await sleep(2000);const j=await api('GET','/print-jobs/'+id);const i=PF.jobs.findIndex(x=>x.id===id);if(i>=0)PF.jobs[i]=j;drawJobs();
  if(j.status!=='running'){note('印刷文件生成'+(JOB_ST[j.status]||j.status)+'：'+j.report.done+' 份',j.status==='failed'?'error':'ok');const b=$('run-btn');if(b)b.disabled=false;break;}}}
 catch(e){note(e.message,'error');}finally{PF.polling=false;}}
function drawJobs(){const box=$('jobs');if(!box)return;if(!PF.jobs.length)return put(box,h('h3',{},'生成记录'),h('p',{class:'muted'},'还没有生成过印刷文件。'));
 const j=PF.jobs[0];
 const rows=j.rows.map(r=>h('tr',{},h('td',{},h('strong',{},r.code)),h('td',{},r.material),h('td',{},chip(r.status,ROW_ST[r.status]||r.status),r.sampleDesign?h('span',{class:'muted small'},' 演示稿'):null),
  h('td',{class:'small'},r.report?[h('div',{},'成品 '+r.widthMm+'×'+r.heightMm+' mm＋出血 '+r.bleedMm+' mm'+(r.finish?' · '+r.finish:'')),(r.report.dpi?'有效 '+r.report.dpi+' dpi':'矢量'),'；比例 1:'+r.report.scale,r.report.lowDpi?h('div',{class:'error'},'分辨率低于要求 '+r.report.min_dpi+' dpi'):null,r.report.cropped?h('div',{class:'muted'},'比例不同，裁去 '+r.report.crop_pct+'%'):null,r.report.colorNote?h('div',{class:'warn-text'},'RGB 颜色：送印前建议转 CMYK'):r.report.color?h('div',{class:'muted'},r.report.color==='gray'?'灰度':'CMYK'):null]:r.error?h('span',{class:'error'},r.error):''),
  h('td',{},r.previewFile?h('img',{src:fileUrl(r.previewFile),class:'thumb',alt:r.code,onclick:()=>zoomImg(fileUrl(r.previewFile))}):null),
  h('td',{},r.pdfFile?h('a',{href:fileUrl(r.pdfFile,true)},r.code+'.pdf'):null)));
 put(box,h('div',{class:'section-head'},h('h3',{},'最近一批 #'+j.id+' · ',chip(j.status,JOB_ST[j.status]||j.status)),j.zipFile?h('a',{class:'button primary',href:fileUrl(j.zipFile,true)},'下载全部（ZIP：PDF＋尺寸表与检查结果）'):null),
  j.report?h('p',{class:'muted small'},'已生成 '+j.report.done+' 份，缺设计稿 '+j.report.missing+' 份，未通过检查 '+j.report.blocked+' 份。'):null,
  table(['物料编码','物料','状态','检查结果','预览','PDF'],rows),
  PF.jobs.length>1?h('details',{style:'margin-top:8px'},h('summary',{},'更早的 '+(PF.jobs.length-1)+' 批'),h('ul',{},PF.jobs.slice(1).map(x=>h('li',{},'#'+x.id+' · '+(JOB_ST[x.status]||x.status)+' · '+fmtTime(x.createdAt)+' ',x.zipFile?h('a',{href:fileUrl(x.zipFile,true)},'下载 ZIP'):null)))):null);}
function zoomImg(src){const d=h('dialog',{onclick:()=>d.close(),onclose:()=>d.remove()},h('img',{src}));document.body.append(d);d.showModal();}

// ---------- size table tools: manual items, CSV import, batch design upload ----------
const extras=()=>PF.table.rows.filter(r=>r.source==='manual').map(({code,point,material,finish,widthMm,heightMm,bleedMm,minDpi,qty,fit})=>({code,point,material,finish,widthMm,heightMm,bleedMm,minDpi,qty,fit}));
async function saveExtras(list,done){const x=await act('正在保存尺寸表…',()=>api('PUT','/projects/'+PF.pid+'/print-extra',{rows:list}),done);if(x)await open(PF.pid);return x;}
function removeExtra(code){if(confirm('删除手动印刷项 '+code+'？'))saveExtras(extras().filter(x=>x.code!==code),'已删除 '+code);}
function toolsRow(){const csvIn=h('input',{type:'file',accept:'.csv,text/csv',hidden:true,onchange:e=>{const f=e.target.files[0];e.target.value='';if(f)importCsv(f);}});
 const multi=h('input',{type:'file',accept:'application/pdf,image/png,image/jpeg',multiple:true,hidden:true,onchange:e=>{const fs=[...e.target.files];e.target.value='';if(fs.length)batchUpload(fs);}});
 return h('div',{class:'row no-print',style:'margin:4px 0 10px'},h('button',{class:'small',onclick:addDialog},'＋ 手动添加印刷项'),csvIn,h('button',{class:'small',onclick:()=>csvIn.click()},'导入尺寸表（CSV）'),
  h('button',{class:'small link',onclick:csvTemplate},'下载 CSV 模板'),multi,h('button',{class:'small',onclick:()=>multi.click()},'批量上传设计稿（按文件名匹配编码）'));}
async function materialNames(){if(!PF.lib){try{PF.lib=(await api('GET','/materials')).items.filter(x=>x.active!==false).map(x=>x.name);}catch{PF.lib=[];}}return PF.lib;}
async function addDialog(){const names=await materialNames();const dl=h('datalist',{id:'pf-mats'},names.map(n=>h('option',{value:n})));
 const f={code:h('input',{maxLength:40,placeholder:'如 EX-01',required:true}),material:h('input',{list:'pf-mats',maxLength:30,placeholder:'如 工作证、彩印横幅',required:true}),finish:h('input',{maxLength:40,placeholder:'不填按物料库'}),
  widthMm:h('input',{type:'number',min:20,max:30000,required:true}),heightMm:h('input',{type:'number',min:20,max:30000,required:true}),qty:h('input',{type:'number',min:1,value:1}),bleedMm:h('input',{type:'number',min:0,max:50,placeholder:'不填按物料'})};
 const d=h('dialog',{onclose:()=>d.remove()},h('form',{method:'dialog',class:'card',style:'margin:0;min-width:520px',onsubmit:async e=>{if(e.submitter?.value!=='ok')return;e.preventDefault();
   const row=Object.fromEntries(Object.entries(f).map(([k,el])=>[k,el.value.trim()]));if(await saveExtras([...extras(),row],'已添加 '+row.code))d.close();}},
  h('h3',{},'手动添加印刷项'),h('p',{class:'muted small'},'用于方案之外的印刷物（如工作证、横幅、桌卡）。尺寸为成品尺寸，单位毫米；出血和分辨率要求不填时按物料默认。'),dl,
  h('div',{class:'grid3'},h('label',{},'物料编码 *',f.code),h('label',{},'物料 *',f.material),h('label',{},'材质',f.finish),h('label',{},'成品宽 mm *',f.widthMm),h('label',{},'成品高 mm *',f.heightMm),h('label',{},'数量',f.qty),h('label',{},'出血 mm',f.bleedMm)),
  h('div',{class:'row',style:'margin-top:12px'},h('button',{class:'primary',value:'ok'},'添加'),h('button',{value:'cancel',formnovalidate:true},'取消'))));document.body.append(d);d.showModal();f.code.focus();}
// CSV: header names in Chinese or English; first row is the header. Rows with the same code replace existing manual rows.
const COLS={code:['物料编码','编码','编号','code'],material:['物料','名称','物料名称','material','name'],finish:['材质','工艺','finish'],widthMm:['成品宽mm','成品宽','宽mm','宽','width','widthmm'],
 heightMm:['成品高mm','成品高','高mm','高','height','heightmm'],qty:['数量','qty','quantity'],bleedMm:['出血mm','出血','bleed','bleedmm'],point:['点位','point']};
function parseCsv(text){const rows=[];let row=[],cell='',q=false;text=text.replace(/^﻿/,'');
 for(let i=0;i<text.length;i++){const c=text[i];if(q){if(c==='"'){if(text[i+1]==='"'){cell+='"';i++;}else q=false;}else cell+=c;}
  else if(c==='"')q=true;else if(c===','||c==='\t'){row.push(cell);cell='';}else if(c==='\n'||c==='\r'){if(c==='\r'&&text[i+1]==='\n')i++;row.push(cell);rows.push(row);row=[];cell='';}else cell+=c;}
 if(cell||row.length){row.push(cell);rows.push(row);}return rows.filter(r=>r.some(x=>x.trim()));}
async function importCsv(file){let text=await file.text();if(/�/.test(text)){try{text=new TextDecoder('gbk').decode(await file.arrayBuffer());}catch{}}
 const rows=parseCsv(text);if(rows.length<2)return note('CSV 里没有数据行','error');
 const head=rows[0].map(x=>x.trim().toLowerCase().replace(/[\s（）()／/]/g,''));const idx={};for(const [k,names] of Object.entries(COLS)){const i=head.findIndex(x=>names.some(n=>x===n.toLowerCase()));if(i>=0)idx[k]=i;}
 const miss=['code','material','widthMm','heightMm'].filter(k=>idx[k]==null);if(miss.length)return note('CSV 缺少列：'+miss.map(k=>COLS[k][0]).join('、')+'。可先下载模板。','error');
 const incoming=rows.slice(1).map(r=>Object.fromEntries(Object.entries(idx).map(([k,i])=>[k,(r[i]||'').trim()]))).filter(x=>x.code);
 const planCodes=new Set(PF.table.rows.filter(r=>r.source!=='manual').map(r=>r.code.toLowerCase()));const clash=incoming.filter(x=>planCodes.has(x.code.toLowerCase()));
 if(clash.length)return note('这些编码已是方案点位，不需要导入：'+clash.map(x=>x.code).slice(0,6).join('、'),'error');
 const keep=extras().filter(x=>!incoming.some(y=>y.code.toLowerCase()===x.code.toLowerCase()));
 await saveExtras([...keep,...incoming],'已导入 '+incoming.length+' 项');}
function csvTemplate(){const t='﻿物料编码,物料,材质,成品宽mm,成品高mm,数量,出血mm\r\nEX-01,工作证,,90,130,50,\r\nEX-02,彩印横幅,,6000,900,2,\r\n';
 const a=h('a',{href:URL.createObjectURL(new Blob([t],{type:'text/csv'})),download:'印刷尺寸表模板.csv'});a.click();setTimeout(()=>URL.revokeObjectURL(a.href),2000);}
// Designers export one file per item named with the code (e.g. "A-03_M08 签到台前贴.pdf"): match the longest code in the name.
async function batchUpload(files){const codes=PF.table.rows.map(r=>r.code).sort((a,b)=>b.length-a.length);const done=[],skip=[];
 for(const [i,f] of files.entries()){const base=f.name.replace(/\.[^.]+$/,'').toLowerCase();const code=codes.find(c=>base===c.toLowerCase()||base.startsWith(c.toLowerCase())||base.includes(c.toLowerCase()));
  if(!code){skip.push(f.name+'（没有匹配的编码）');continue;}if(f.size>15e6){skip.push(f.name+'（超过 15 MB）');continue;}
  const type=f.type||(f.name.toLowerCase().endsWith('.pdf')?'application/pdf':'');
  const x=await act('正在上传 '+(i+1)+'/'+files.length+'：'+f.name+'…',async()=>api('POST','/designs',{projectId:PF.pid,code,name:f.name,type,data:await fileB64(f)}));if(x)done.push(code);else skip.push(f.name+'（上传失败）');}
 await open(PF.pid);note('已上传 '+done.length+' 份设计稿'+(skip.length?'；未上传：'+skip.join('、'):''),skip.length?'error':'ok');}
