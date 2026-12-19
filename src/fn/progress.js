// #28 负责人端：point-by-point progress, AI comparison results, override, CSV export, QR sheet, worker link.
'use strict';
const PG={pid:null,data:null,checkins:[],project:null,filter:'all',timer:null};
const FILTERS=[['all','全部'],['overdue','逾期未完成'],['missing','缺项'],['mismatch','与效果图不符'],['unclear','待确认'],['pending','识别中'],['done','已完成']];
window.FN_PAGE={key:'progress',title:'施工进度 · 现场验收看板',context:()=>PG.pid?{projectId:PG.pid}:{},
 async start(){const id=+param('project');const pk=await projectPicker(id,pid=>open(pid));PG.pick=pk.el;
  if(!pk.list.length)return put($('fn-main'),h('div',{class:'card'},h('p',{class:'muted'},'还没有项目。')));
  await open(id&&pk.list.some(p=>p.id===id)?id:pk.list[0].id);}};
function setUrl(id){const u=new URL(location.href);u.searchParams.set('project',id);history.replaceState(null,'',u.pathname+u.search);}
async function open(pid){PG.pid=pid;setUrl(pid);PG.pick.querySelector('select').value=pid;PG.project=await api('GET','/projects/'+pid);await load();
 clearInterval(PG.timer);PG.timer=setInterval(()=>{if(!document.hidden&&!document.querySelector('dialog[open]'))load().catch(()=>{});},15000);}
async function load(){[PG.data,PG.checkins]=await Promise.all([api('GET','/projects/'+PG.pid+'/progress'),api('GET','/projects/'+PG.pid+'/checkins')]);draw();}
function draw(){const d=PG.data,s=d.summary;const manage=can('site.manage')||(can('projects.demo')&&PG.project.demo);
 const link=location.origin+ROOT+'/site-checkin/?t='+PG.project.checkinToken;
 const match=(r,k)=>k==='all'||(k==='overdue'?r.overdue:r.status===k);
 const rows=d.rows.filter(r=>match(r,PG.filter)).map(r=>h('tr',{class:r.overdue?'late':''},h('td',{class:'nw'},h('strong',{},r.id),r.overdue?h('div',{class:'error small'},'逾期'):null),h('td',{class:'nw'},r.zone),h('td',{},r.material,h('div',{class:'muted small'},r.size+(r.qty&&r.qty!=='1'?' × '+r.qty:''))),
  h('td',{},chip(r.status,r.statusName),r.count>1?h('div',{class:'muted small'},'共 '+r.count+' 次打卡'):null),
  h('td',{},r.photoFile?h('img',{src:fileUrl(r.photoFile),class:'thumb',alt:r.id,onclick:()=>zoom(fileUrl(r.photoFile))}):h('span',{class:'muted'},'—')),
  h('td',{class:'small'},r.reason||'',r.worker?h('div',{class:'muted'},r.worker+' · '+fmtTime(r.at)):null),
  h('td',{},manage&&r.checkinId?h('button',{class:'small',onclick:()=>override(r)},'改判'):null)));
 put($('fn-main'),h('div',{class:'section-head'},h('h2',{},'施工进度'),h('div',{class:'row center'},PG.pick,h('a',{class:'button',href:ROOT+'/event-plan/?project='+PG.pid},'查看方案'))),
  h('div',{class:'card'},h('div',{class:'section-head'},h('h3',{},d.project.name+' · '+(d.project.eventDate||'')),h('span',{class:'muted small'},d.version?'按方案第 '+d.version+' 版点位 · 每 15 秒自动刷新':'')),
   d.version?h('div',{class:'cards'},h('div',{},h('span',{},'完成率'),h('strong',{},s.rate+'%')),h('div',{},h('span',{},'已完成'),h('strong',{},s.done+' / '+s.total)),h('div',{},h('span',{},'与效果图不符'),h('strong',{class:s.mismatch?'error':''},s.mismatch)),
    h('div',{},h('span',{},'待确认'),h('strong',{},s.unclear)),h('div',{},h('span',{},'缺项（未打卡）'),h('strong',{},s.missing))):h('p',{class:'muted'},'该项目还没有方案点位。'),
   deadlineBar(d,manage),d.version&&d.zones?.length?zoneBars(d.zones):null,
   h('div',{class:'row no-print',style:'margin-top:12px'},h('a',{class:'button',href:API+'/projects/'+PG.pid+'/progress.csv'},'导出进度表（CSV）'),manage?h('a',{class:'button',href:API+'/projects/'+PG.pid+'/qr-sheet'},'打印点位打卡二维码（PDF）'):null,
    manage?h('button',{onclick:async()=>{try{await navigator.clipboard.writeText(link);note('师傅打卡链接已复制','ok');}catch{prompt('复制师傅打卡链接',link);}}},'复制师傅打卡链接'):null,
    h('a',{class:'button',href:link,target:'_blank',rel:'noopener'},'打开手机打卡页'),h('button',{class:'primary',onclick:copySummary},'复制进度摘要（发微信群）'),h('button',{onclick:()=>window.print()},'打印进度表 / 导出 PDF'))),
  h('div',{class:'card'},h('div',{class:'tabs'},FILTERS.map(([k,t])=>h('button',{class:PG.filter===k?'active':'',onclick:()=>{PG.filter=k;draw();}},t+(k==='all'?'':'（'+d.rows.filter(r=>match(r,k)).length+'）')))),
   table(['点位','分区','物料','状态','现场照片','AI 比对 / 说明','',],rows,{empty:'没有符合条件的点位。'}),
   h('p',{class:'muted small'},'现场照片只在本项目内查看，不生成公开链接。AI 比对结果供参考，负责人可以改判。')));}
function override(r){const sel=h('select',{},[['done','已完成'],['mismatch','与效果图不符'],['unclear','待确认']].map(([k,t])=>h('option',{value:k,selected:k===r.status},t)));
 const why=h('input',{maxLength:120,placeholder:'改判原因（必填），例如：现场已复核，画面正确'});
 const d=h('dialog',{onclose:()=>d.remove()},h('form',{method:'dialog',class:'card',style:'margin:0;min-width:420px',onsubmit:async e=>{if(e.submitter?.value!=='ok')return;e.preventDefault();if(!why.value.trim())return note('请写改判原因','error');
   const x=await act('正在保存…',()=>api('POST','/checkins/'+r.checkinId+'/override',{verdict:sel.value,note:why.value.trim()}),'已改判 '+r.id);if(x!==undefined){d.close();load();}}},
  h('h3',{},'改判 '+r.id+' '+r.material),r.reason?h('p',{class:'muted small'},'AI：'+r.reason):null,h('label',{},'结果',sel),h('label',{},'原因',why),
  h('div',{class:'row',style:'margin-top:12px'},h('button',{class:'primary',value:'ok'},'保存'),h('button',{value:'cancel'},'取消'))));
 document.body.append(d);d.showModal();why.focus();}
function zoom(src){const d=h('dialog',{onclick:()=>d.close(),onclose:()=>d.remove()},h('img',{src}));document.body.append(d);d.showModal();}

// Setup deadline: after it passes, every point not accepted is overdue (red). Site lead can change it here.
function deadlineBar(d,manage){const dl=d.deadline;
 const txt=!dl?'未设置搭建完成时间（填写活动日期后默认为活动前一天 22:00）':
  '搭建须在 '+dl.at.replace('T',' ')+' 前完成'+(dl.set?'':'（默认：活动前一天 22:00）')+(dl.overdue?'，已过时限':'，还剩约 '+fmtHours(dl.hoursLeft));
 const edit=manage?h('button',{class:'small no-print',onclick:()=>{const inp=h('input',{type:'datetime-local',value:dl?.at||''});
  const dg=h('dialog',{onclose:()=>dg.remove()},h('form',{method:'dialog',class:'card',style:'margin:0;min-width:380px',onsubmit:async e=>{if(e.submitter?.value!=='ok')return;e.preventDefault();
    const x=await act('正在保存…',()=>api('PUT','/projects/'+PG.pid+'/schedule',{setupDeadline:inp.value}),'搭建完成时间已更新');if(x!==undefined){dg.close();load();}}},
   h('h3',{},'搭建完成时间'),h('p',{class:'muted small'},'超过这个时间仍未验收通过的点位会标红为“逾期”。清空则按活动前一天 22:00 计算。'),inp,
   h('div',{class:'row',style:'margin-top:12px'},h('button',{class:'primary',value:'ok'},'保存'),h('button',{value:'cancel'},'取消'))));document.body.append(dg);dg.showModal();}},'修改'):null;
 return h('div',{class:'deadline'+(dl?.overdue&&d.summary.overdue?' late':dl&&dl.hoursLeft<12&&d.summary.done<d.summary.total?' soon':'')},h('span',{},txt),
  dl?.overdue&&d.summary.overdue?h('strong',{},d.summary.overdue+' 个点位逾期未完成'):null,edit);}
const fmtHours=hh=>hh>=48?Math.floor(hh/24)+' 天':hh>=1?Math.round(hh)+' 小时':Math.max(1,Math.round(hh*60))+' 分钟';
function zoneBars(zs){return h('div',{class:'zones'},zs.map(z=>h('div',{class:'zone'},h('div',{class:'row center',style:'justify-content:space-between'},h('strong',{},z.zone),h('span',{class:'small muted'},z.done+'/'+z.total+(z.problem?' · 不符 '+z.problem:'')+(z.missing?' · 缺 '+z.missing:''))),
 h('div',{class:'bar'},h('i',{style:'width:'+z.rate+'%'})))));}

// Plain-text progress summary for the site WeChat group: counts, deadline, problem points by name, missing points by zone.
// No photos and no links that work without login (photos stay inside the project).
function summaryText(){const d=PG.data,s=d.summary,dl=d.deadline;const t=new Date();const hm=String(t.getMonth()+1)+'/'+t.getDate()+' '+String(t.getHours()).padStart(2,'0')+':'+String(t.getMinutes()).padStart(2,'0');
 const L=['【'+d.project.name+' · 施工进度】'+hm,'已完成 '+s.done+'/'+s.total+'（'+s.rate+'%）'+(dl?'；搭建须在 '+dl.at.slice(5).replace('-','/').replace('T',' ')+' 前完成，'+(dl.overdue?'已过时限':'还剩约 '+fmtHours(dl.hoursLeft)):'')];
 const list=(st,max=8)=>d.rows.filter(r=>r.status===st).slice(0,max);const more=(st,max=8)=>{const n=d.rows.filter(r=>r.status===st).length;return n>max?' 等 '+n+' 个':'';};
 if(s.mismatch)L.push('⚠ 与效果图不符 '+s.mismatch+' 个，请整改后重拍：',...list('mismatch').map(r=>'  '+r.id+' '+r.material+(r.reason?'：'+r.reason.replace(/（看到：.*$/,'').slice(0,40):'')));
 const unc=d.rows.filter(r=>r.status==='unclear'||r.status==='pending');if(unc.length)L.push('❔ 待确认 '+unc.length+' 个：'+unc.slice(0,8).map(r=>r.id).join('、'));
 if(s.missing){L.push('⏳ 未打卡 '+s.missing+' 个'+(dl?.overdue?'（已逾期）':'')+'：');const by={};for(const r of d.rows.filter(r=>r.status==='missing'))(by[r.zone]=by[r.zone]||[]).push(r.id);for(const [z,ids] of Object.entries(by))L.push('  '+z+'：'+ids.join('、'));}
 if(d.zones?.length)L.push('分区：'+d.zones.map(z=>z.zone+' '+z.done+'/'+z.total).join('，'));
 L.push('师傅打卡：扫点位二维码，或打开项目打卡链接选点位拍照。');return L.join('\n');}
async function copySummary(){const t=summaryText();try{await navigator.clipboard.writeText(t);note('进度摘要已复制，可直接粘贴到微信群','ok');}catch{}
 const ta=h('textarea',{rows:14,style:'width:100%;font-size:13px',readOnly:true});ta.value=t;
 const dg=h('dialog',{onclose:()=>dg.remove()},h('form',{method:'dialog',class:'card',style:'margin:0;min-width:560px'},h('h3',{},'进度摘要'),h('p',{class:'muted small'},'已复制到剪贴板；如未复制成功，可全选下面的文字手动复制。不含现场照片。'),ta,
  h('div',{class:'row',style:'margin-top:10px'},h('button',{class:'primary',value:'ok'},'关闭'))));document.body.append(dg);dg.showModal();ta.select();}
