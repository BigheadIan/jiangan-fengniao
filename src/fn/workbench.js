// 工作台：service entrances by role, "today" agent, work orders waiting for review, project pipeline.
'use strict';
window.FN_PAGE={key:'workbench',title:'工作台 · 蜂鸟创意活动制作平台',start:drawWorkbench};
const WO_STATUS={pending:'待审核',running:'执行中',done:'已执行',failed:'执行失败',rejected:'已驳回'};
const DESC={plan:'客户需求＋场地照片 → AI 出分区点位、点位图、效果图（示意）、物料清单和报价',quote:'报价版本、面积测算、物料价格库、公司参数、AI 价格参考',
 print:'按方案点位把设计稿批量出成带出血、裁切线、材质标注的印刷 PDF',progress:'按点位看施工完成情况、AI 比对结果，改判、导出进度表、打印点位二维码',checkin:'师傅选点位或扫码 → 拍照 → 提交，AI 自动比对效果图'};
async function drawWorkbench(){const main=$('fn-main');
 const svc=SERVICES.filter(s=>s.key!=='workbench'&&s.show());
 const today=h('div',{class:'card',id:'today'},h('div',{class:'section-head'},h('h3',{},'今天要做什么'),h('button',{class:'primary',onclick:runToday},'让 AI 盘点今天的工作')),
  h('p',{class:'muted'},'AI 读取各服务的状态（方案、报价、印刷、施工），列出今天最该处理的事，并把需要改动数据的事项生成工作单。工作单要有权限的人审核通过才会执行。'),h('div',{id:'today-out'}));
 put(main,h('h2',{},'你好，'+S.me.display),h('div',{class:'grid3',style:'margin-bottom:16px'},svc.map(s=>h('a',{class:'card svc',href:ROOT+s.path,style:'text-decoration:none;color:inherit;margin:0'},h('h3',{},s.title),h('p',{class:'muted small'},DESC[s.key]||'')))),
  today,h('div',{class:'card',id:'workorders'},h('p',{class:'muted'},'正在读取工作单…')),h('div',{class:'card',id:'pipeline'},h('p',{class:'muted'},'正在读取项目…')));
 await Promise.all([drawOrders(),drawPipeline()]);if(location.hash==='#workorders')$('workorders').scrollIntoView();}
async function runToday(){const out=$('today-out');put(out,h('p',{class:'muted'},'AI 正在读取各服务状态，约需 20–60 秒…'));
 try{const r=await api('POST','/agent/today',{page:'工作台'});
  put(out,h('p',{class:'concept'},r.summary||'（没有返回摘要）'),r.drafts?.length?h('p',{},'已生成 '+r.drafts.length+' 张工作单，见下方“待审核”。'):h('p',{class:'muted'},'没有需要生成工作单的改动。'));drawOrders();}
 catch(e){put(out,h('p',{class:'error'},e.message));}}
async function drawOrders(){const box=$('workorders');let list;try{list=(await api('GET','/workorders')).workorders;}catch(e){return put(box,h('p',{class:'error'},e.message));}
 const pending=list.filter(w=>w.status==='pending'),other=list.filter(w=>w.status!=='pending').slice(0,20);
 const row=w=>h('tr',{},h('td',{},'#'+w.id),h('td',{},chip(w.status,WO_STATUS[w.status]||w.status)),h('td',{},w.serviceName||w.service),h('td',{},h('strong',{},w.title),w.reason?h('div',{class:'muted small'},w.reason):null,
   h('div',{class:'muted small'},'操作：'+(w.toolTitle||w.tool)+'　参数：'+Object.entries(w.args||{}).map(([k,v])=>k+'='+v).join('，')),w.error?h('div',{class:'error small'},w.error):null),
  h('td',{class:'small'},(w.createdByName||'')+(w.source==='today'?'（AI 盘点）':w.source==='assist'?'（AI 助手）':''),h('br'),fmtTime(w.createdAt)),
  h('td',{},w.status==='pending'?h('div',{class:'row'},h('button',{class:'primary small',onclick:()=>decide(w,'approve')},'通过并执行'),h('button',{class:'small',onclick:()=>decide(w,'reject')},'驳回')):w.reviewedByName?h('span',{class:'small muted'},w.reviewedByName):null));
 put(box,h('div',{class:'section-head'},h('h3',{},'待审核工作单（'+pending.length+'）'),h('button',{class:'small',onclick:drawOrders},'刷新')),
  table(['编号','状态','服务','内容','来源','审核'],pending.map(row),{empty:'没有待审核的工作单。'}),
  other.length?h('details',{style:'margin-top:10px'},h('summary',{},'最近处理过的 '+other.length+' 张'),table(['编号','状态','服务','内容','来源','审核'],other.map(row))):null);}
async function decide(w,how){let note='';if(how==='reject'){note=prompt('驳回原因（选填）')??null;if(note===null)return;}
 const r=await act(how==='approve'?'正在执行工作单 #'+w.id+'…':'正在驳回…',()=>api('POST','/workorders/'+w.id+'/'+how,{note}),how==='approve'?'工作单 #'+w.id+' 已执行':'已驳回');
 if(r!==undefined)drawOrders();}
async function drawPipeline(){const box=$('pipeline');let list;try{list=await api('GET','/projects');}catch(e){return put(box,h('p',{class:'error'},e.message));}
 const link=(path,id,t)=>h('a',{href:ROOT+path+'?project='+id},t);
 put(box,h('h3',{},'项目进度'),table(['项目','日期','方案','报价','印刷 / 施工'],list.map(p=>h('tr',{},h('td',{},h('strong',{},p.name),h('div',{class:'muted small'},p.code+(p.demo?' · 演示':''))),h('td',{},p.eventDate),
  h('td',{},p.plan?chip(p.plan.status,p.plan.status==='done'?'第 '+p.plan.version+' 版':p.plan.status==='running'?'生成中':'失败'):chip('missing','未生成'),' ',link('/event-plan/',p.id,'打开')),
  h('td',{},p.plan?.quoteId?h('a',{href:ROOT+'/material-quote-audit/app/?quote='+p.plan.quoteId},'报价单'):h('span',{class:'muted'},'—')),
  h('td',{},link('/print-files/',p.id,'印刷文件'),'　',link('/site-progress/',p.id,'施工进度（已打卡 '+(p.checkedPoints||0)+'）')))),{empty:'还没有项目。'}));}
