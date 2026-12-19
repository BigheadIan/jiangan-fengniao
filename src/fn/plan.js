// #26 活动布置方案智能体 — project brief, venue editor, photos, one-click plan, map, renders, edits, materials and quote.
'use strict';
const P={status:null,project:null,plan:null,tab:'brief',venue:null,edit:null,hl:null,lib:[],polling:false};
window.FN_PAGE={key:'plan',title:'活动方案 · 布置方案智能体',context:()=>P.project?{projectId:P.project.id}:{},
 async start(){P.status=await api('GET','/fn/status');const id=+param('project');if(id)return openProject(id);return drawList();}};
const OBJ_TYPES={door:'门',stage:'舞台/大屏',pillar:'柱子',window:'窗',power:'电源',fixed:'固定家具',table:'宴会圆桌'};
const STEP_IC={done:'✓',running:'…',failed:'✕',waiting:'·',skipped:'–'};
const LEVEL={fix:'已自动修正',warn:'需人工确认',error:'已移除'};
const main=()=>$('fn-main');
function setUrl(id){const u=new URL(location.href);if(id)u.searchParams.set('project',id);else u.searchParams.delete('project');history.replaceState(null,'',u.pathname+u.search);}

// ---------- project list / create ----------
async function drawList(){P.project=null;P.plan=null;setUrl(null);const list=await api('GET','/projects');
 const rows=list.map(p=>h('tr',{},h('td',{},p.code),h('td',{},h('a',{href:'#',onclick:e=>{e.preventDefault();openProject(p.id);}},p.name),p.demo?h('span',{class:'chip'},' 演示'):null),
  h('td',{},p.client),h('td',{},p.eventDate),h('td',{class:'num'},p.guests??''),
  h('td',{},p.plan?chip(p.plan.status,{done:'第 '+p.plan.version+' 版已完成',running:'生成中',failed:'生成失败'}[p.plan.status]||p.plan.status):chip('missing','未生成')),
  h('td',{class:'num'},p.checkedPoints||0),h('td',{},h('button',{class:'small',onclick:()=>openProject(p.id)},'打开'))));
 put(main(),h('div',{class:'section-head'},h('h2',{},'活动项目'),P.status.canCreate?h('button',{class:'primary',onclick:drawCreate},'＋ 新建项目'):null),
  h('div',{class:'card'},table(['编号','项目','客户','日期','人数','方案','已打卡点位',''],rows,{empty:'还没有项目。点“新建项目”，填写客户需求即可开始。'})),
  aiNote());}
function aiNote(){const a=P.status.ai;return h('p',{class:'muted small'},a.ready?'AI：方案 '+a.text+'，读图 '+a.vision+'，效果图 '+a.image+(P.status.render?'；效果图水印与印刷服务已连接':'；效果图水印服务未连接'):'AI 接口未配置，暂不能一键生成方案。');}
function projectFields(v={}){const f={name:h('input',{value:v.name||'',maxLength:60,required:true}),client:h('input',{value:v.client||'',maxLength:60}),eventType:h('input',{value:v.eventType||'',maxLength:30,placeholder:'如：颁奖典礼、发布会、展会'}),
 eventDate:h('input',{type:'date',value:v.eventDate||''}),setupDeadline:h('input',{type:'datetime-local',value:v.setupDeadline||'',title:'现场搭建必须完成的时间；不填则按活动前一天 22:00'}),guests:h('input',{type:'number',min:1,max:100000,value:v.guests??''}),style:h('input',{value:v.style||'',maxLength:60,placeholder:'如：工业风，黑色＋霓虹蓝紫'}),
 budget:h('input',{value:v.budget||'',maxLength:30,placeholder:'如：5 万元以内'}),brief:h('textarea',{rows:5,maxLength:2000,placeholder:'可直接粘贴客户原话：要哪些区域、动线、特别要求…'},v.brief||'')};
 const grid=h('div',{class:'grid3'},h('label',{},'项目名称 *',f.name),h('label',{},'客户',f.client),h('label',{},'活动类型',f.eventType),h('label',{},'活动日期',f.eventDate),h('label',{},'搭建完成时间（不填＝前一天 22:00）',f.setupDeadline),h('label',{},'人数',f.guests),h('label',{},'预算',f.budget),h('label',{style:'grid-column:span 2'},'风格',f.style),h('label',{style:'grid-column:1/-1'},'客户需求原文',f.brief));
 const val=()=>({name:f.name.value.trim(),client:f.client.value.trim(),eventType:f.eventType.value.trim(),eventDate:f.eventDate.value,setupDeadline:f.setupDeadline.value,guests:f.guests.value?+f.guests.value:null,style:f.style.value.trim(),budget:f.budget.value.trim(),brief:f.brief.value.trim()});
 return {f,grid,val};}
function drawCreate(){const pf=projectFields();const demoOnly=!can('projects.edit');const demo=h('input',{type:'checkbox',checked:true,disabled:demoOnly});
 put(main(),h('div',{class:'section-head'},h('h2',{},'新建活动项目'),h('button',{onclick:drawList},'返回列表')),
  h('form',{class:'card',onsubmit:async e=>{e.preventDefault();const v=pf.val();if(!v.name)return note('请填写项目名称','error');
   const r=await act('正在创建项目…',()=>api('POST','/projects',{...v,demo:demo.checked}),'项目已创建，下一步：设置场地');if(r)openProject(r.id,'venue');}},
   pf.grid,h('label',{class:'row center',style:'flex-direction:row;margin-top:10px'},demo,demoOnly?'演示项目（评审账号只能在演示项目中操作）':'标记为演示项目（评审可以在演示项目中操作）'),
   h('div',{class:'row',style:'margin-top:12px'},h('button',{class:'primary'},'创建项目'))));
 pf.f.name.focus();}

// ---------- project ----------
async function openProject(id,tab){P.project=await api('GET','/projects/'+id);setUrl(id);P.venue=structuredClone(P.project.venue||{name:'',width:20,length:30,height:4,objects:[]});
 P.plan=null;P.edit=null;P.hl=null;if(P.project.currentPlan||P.project.plans?.length){const last=P.project.plans.reduce((a,b)=>b.version>a.version?b:a);await loadPlan(last.version);}
 P.tab=tab||(P.plan?'plan':P.project.venue?'plan':'brief');drawProject();
 if(P.plan&&P.plan.status==='running')poll(P.plan.version);}
async function loadPlan(v){P.plan=await api('GET','/projects/'+P.project.id+'/plans/'+v);P.edit=P.plan.layout?structuredClone(P.plan.layout.points):null;}
function drawProject(){const r=P.project;const tabs=[['brief','① 需求与场地'],['plan','② 方案与点位图'],['bill','③ 物料与报价'],['versions','版本记录']];
 put(main(),h('div',{class:'section-head'},h('div',{},h('h2',{},r.name+' ',h('span',{class:'muted small'},r.code+(r.demo?' · 演示项目':''))),h('div',{class:'muted small'},[r.client,r.eventType,r.eventDate,r.guests?r.guests+' 人':'',r.budget].filter(Boolean).join(' · '))),
  h('div',{class:'row no-print'},h('button',{onclick:drawList},'全部项目'),P.plan?.status==='done'&&P.plan.layout?h('button',{class:'primary',onclick:exportProposal},'导出方案书（PDF）'):null,P.plan?.quoteId?h('a',{class:'button',href:ROOT+'/material-quote-audit/app/?quote='+P.plan.quoteId},'在报价核算中打开'):null,
   h('a',{class:'button',href:ROOT+'/print-files/?project='+r.id},'印刷文件'),h('a',{class:'button',href:ROOT+'/site-progress/?project='+r.id},'施工进度'))),
  h('div',{class:'tabs'},tabs.map(([k,t])=>h('button',{class:P.tab===k?'active':'',onclick:()=>{P.tab=k;drawProject();}},t))),h('div',{id:'tab'}));
 ({brief:drawBrief,plan:drawPlan,bill:drawBill,versions:drawVersions})[P.tab]();}

// ---------- ① brief, venue, photos ----------
function drawBrief(){const r=P.project,w=r.canWrite;const pf=projectFields(r);if(!w)Object.values(pf.f).forEach(x=>x.disabled=true);
 const v=P.venue;const num=(k,step='0.1')=>h('input',{type:'number',step,min:0,value:v[k]??'',disabled:!w,oninput:e=>{v[k]=e.target.value===''?null:+e.target.value;preview();}});
 const objRows=()=>v.objects.map((o,i)=>h('tr',{},h('td',{},h('select',{disabled:!w,onchange:e=>{o.type=e.target.value;preview();}},Object.entries(OBJ_TYPES).map(([k,t])=>h('option',{value:k,selected:o.type===k},t)))),
  h('td',{},h('input',{value:o.label||'',disabled:!w,maxLength:20,oninput:e=>{o.label=e.target.value;preview();}})),
  ...['x','y','w','d'].map(k=>h('td',{},h('input',{type:'number',step:'0.1',value:o[k],disabled:!w,oninput:e=>{o[k]=+e.target.value;preview();}}))),
  h('td',{},w?h('button',{class:'link',onclick:()=>{v.objects.splice(i,1);drawObjs();}},'删除'):null)));
 const tbody=h('tbody',{});const drawObjs=()=>{put(tbody,objRows());preview();};const wIn=num('width'),lIn=num('length');
 const pv=h('div',{class:'map-wrap',style:'max-height:560px'});
 function preview(){try{pv.innerHTML=Layout.toSvg({width:v.width||1,length:v.length||1,objects:v.objects},{zones:[],points:[]},{legend:false,rotate:false,underlay:v.underlay?{...v.underlay,href:fileUrl(v.underlay.fileId)}:null});}catch{pv.textContent='尺寸无效';return;}
  const svg=pv.querySelector('svg');if(add.type)svg.style.cursor='crosshair';
  svg.onclick=e=>{if(!add.type)return;const rc=svg.getBoundingClientRect(),sc=rc.width/svg.viewBox.baseVal.width,k=+svg.dataset.k,pad=+svg.dataset.pad;
   const m=[((e.clientX-rc.left)/sc-pad)/k,((e.clientY-rc.top)/sc-pad)/k].map(x=>Math.round(x*10)/10);add.pts.push(m);
   if(add.pts.length<2)return note('再点对角的另一个点','busy');const [[x1,y1],[x2,y2]]=add.pts;
   if(add.type==='table'){add.pts=[];return fillTables(Math.max(0,Math.min(x1,x2)),Math.max(0,Math.min(y1,y2)),Math.min(v.width,Math.max(x1,x2)),Math.min(v.length,Math.max(y1,y2)));}
   const o={type:add.type,label:OBJ_TYPES[add.type]||'',x:Math.max(0,Math.min(x1,x2)),y:Math.max(0,Math.min(y1,y2)),w:Math.max(0.2,Math.abs(x2-x1)),d:Math.max(0.2,Math.abs(y2-y1))};
   o.w=Layout.r2(Math.min(o.w,v.width-o.x));o.d=Layout.r2(Math.min(o.d,v.length-o.y));o.x=Layout.r2(o.x);o.y=Layout.r2(o.y);v.objects.push(o);add.pts=[];note('已添加 '+(OBJ_TYPES[o.type]||o.type)+'，可继续框选；按“完成”结束','ok');drawObjs();};}
 // Banquet tables: fill the boxed region with a centred grid of round tables (diameter tD, centre spacing tS, at most tN).
 const tD=h('input',{type:'number',step:'0.1',value:1.8,style:'width:64px'}),tS=h('input',{type:'number',step:'0.1',value:3.2,style:'width:64px'}),tN=h('input',{type:'number',step:'1',min:1,placeholder:'不限',style:'width:64px'});
 function fillTables(x0,y0,x1,y1){const d=+tD.value,sp=+tS.value,max=+tN.value||Infinity;if(!(d>=0.6&&d<=4))return note('桌径须在 0.6–4 米之间','error');if(!(sp>=d+0.6))return note('中心距须比桌径至少大 0.6 米（留出座椅与通道）','error');
  const nx=Math.floor((x1-x0-d)/sp)+1,ny=Math.floor((y1-y0-d)/sp)+1;if(nx<1||ny<1)return note('框选区域放不下一张桌','error');
  const ox=x0+(x1-x0-(nx-1)*sp-d)/2,oy=y0+(y1-y0-(ny-1)*sp-d)/2;let n=0;
  const busy=v.objects.filter(o=>o.type!=='table'&&o.type!=='window'&&o.type!=='power');
  for(let j=0;j<ny;j++)for(let i=0;i<nx;i++){if(n>=max)break;const t={type:'table',label:'',x:Layout.r2(ox+i*sp),y:Layout.r2(oy+j*sp),w:d,d:d};
   if(busy.some(o=>t.x<o.x+o.w+0.3&&o.x<t.x+t.w+0.3&&t.y<o.y+o.d+0.3&&o.y<t.y+t.d+0.3))continue;v.objects.push(t);n++;}
  const all=v.objects.filter(o=>o.type==='table');all.forEach((o,i)=>o.label='桌'+(i+1));
  const g=+P.project.guests||0;note('已排 '+n+' 张圆桌（共 '+all.length+' 张'+(g?'，按每桌 10 人约 '+all.length*10+' 座，来宾 '+g+' 人':'')+'）；避开了柱子、门、舞台和固定家具。可继续框选或按“完成”结束','ok');drawObjs();}
 const add={type:null,pts:[]};const addSel=h('select',{id:'add-type'},Object.entries(OBJ_TYPES).map(([k,t])=>h('option',{value:k},k==='table'?'宴会圆桌（框选区域自动排桌）':t)));
 const addBtn=h('button',{type:'button',class:'small',onclick:()=>{if(add.type){add.type=null;add.pts=[];addBtn.textContent='在图上框选添加';note('');}else{add.type=addSel.value;add.pts=[];addBtn.textContent='完成';note(addSel.value==='table'?'在右侧图上点排桌区域的两个对角（会按桌径和中心距自动排满）':'在右侧图上点 '+addSel.selectedOptions[0].textContent+' 的两个对角','busy');}preview();}},'在图上框选添加');
 const plan=h('input',{type:'file',accept:'image/jpeg,image/png,application/pdf',hidden:true,onchange:async e=>{const f=e.target.files[0];e.target.value='';if(!f)return;
  const x=await act('正在上传平面图…',async()=>{const isPdf=f.type==='application/pdf'||/\.pdf$/i.test(f.name);if(f.size>15e6)throw Error('平面图超过 15 MB');
   const body=isPdf?{name:f.name,type:'application/pdf',data:await fileB64(f)}:await (async()=>{const img=await compressImage(f,2400,0.85);return {name:f.name,type:img.type,data:img.data};})();return api('POST','/projects/'+r.id+'/floorplan',body);},'平面图已上传，请定比例');
  if(x)calibrate(x.id);}});
 const ulBtns=h('span',{class:'row center'});const drawUl=()=>put(ulBtns,h('button',{type:'button',class:'small primary',onclick:()=>plan.click()},v.underlay?'更换平面图':'导入平面图（照片/图片/PDF）'),
   v.underlay?h('button',{type:'button',class:'small',onclick:()=>calibrate(v.underlay.fileId)},'重新定比例'):null,
   v.underlay?h('button',{type:'button',class:'small link',onclick:()=>{delete v.underlay;preview();drawUl();note('已移除底图，保存场地后生效','ok');}},'移除底图'):null);drawUl();
 function calibrate(fileId){calibrateFloorplan(fileId,res=>{v.width=res.width;v.length=res.length;v.underlay=res.underlay;wIn.value=v.width;lIn.value=v.length;drawObjs();drawUl();note('已按平面图设定场地 '+v.width+' × '+v.length+' 米，可在图上框选添加门、舞台、柱子；记得保存场地','ok');});}
 const sx=h('input',{type:'number',step:'0.5',value:6,style:'width:70px'}),sy=h('input',{type:'number',step:'0.5',value:6,style:'width:70px'}),ss=h('input',{type:'number',step:'0.1',value:0.6,style:'width:70px'});
 const grid=()=>{v.objects=v.objects.filter(o=>o.type!=='pillar');const a=+sx.value,b=+sy.value,s=+ss.value;if(!(a>1&&b>1))return note('柱距须大于 1 米','error');
  for(let x=a;x<v.width-0.5;x+=a)for(let y=b;y<v.length-0.5;y+=b)v.objects.push({type:'pillar',label:'柱',x:+(x-s/2).toFixed(2),y:+(y-s/2).toFixed(2),w:s,d:s});drawObjs();};
 const photos=h('div',{class:'photos'});const drawPhotos=()=>put(photos,r.photos.length?r.photos.map(p=>h('div',{class:'ph'},h('img',{src:fileUrl(p.id),alt:p.name,class:'thumb',style:'height:96px',onclick:()=>zoom(fileUrl(p.id))}),
  w?h('button',{class:'danger',title:'删除',onclick:async()=>{if(!confirm('删除这张照片？'))return;if(await act('正在删除…',()=>api('DELETE','/projects/'+r.id+'/photos/'+p.id),'已删除')!==undefined){r.photos=r.photos.filter(x=>x.id!==p.id);drawPhotos();}}},'×'):null)):h('p',{class:'muted'},'还没有场地照片。上传后，AI 会先读取层高、地面、墙面、光线与现有设施。'));
 const up=h('input',{type:'file',accept:'image/jpeg,image/png,image/webp',multiple:true,hidden:true,onchange:async e=>{const files=[...e.target.files].slice(0,12);e.target.value='';
  for(const [i,f] of files.entries()){const c=await act('正在压缩并上传第 '+(i+1)+'/'+files.length+' 张…',async()=>{const img=await compressImage(f,1400,0.78);const send=()=>api('POST','/projects/'+r.id+'/photos',{name:img.name,type:img.type,data:img.data});
   try{return await send();}catch(e){if(e.status)throw e;note('网络不稳定，正在重试第 '+(i+1)+' 张…','busy');await sleep(1500);return send();}});if(c)r.photos.push({id:c.id,name:f.name});}
  drawPhotos();note('照片已上传','ok');}});
 put($('tab'),h('form',{class:'card',onsubmit:async e=>{e.preventDefault();const val=pf.val();if(!val.name)return note('请填写项目名称','error');
   const x=await act('正在保存需求…',()=>api('PUT','/projects/'+r.id,val),'需求已保存');if(x)Object.assign(r,x);}},h('h3',{},'客户需求'),pf.grid,w?h('div',{class:'row',style:'margin-top:10px'},h('button',{class:'primary'},'保存需求')):null),
  h('div',{class:'card'},h('div',{class:'section-head'},h('h3',{},'场地平面图'),h('div',{class:'row center'},h('span',{class:'muted small'},'坐标以左上角为原点，x 向右、y 向下，单位：米'),
    w?[plan,ulBtns]:null)),
   h('div',{class:'grid2'},h('div',{},h('div',{class:'grid3'},h('label',{},'场地名称',h('input',{value:v.name||'',disabled:!w,maxLength:40,oninput:e=>{v.name=e.target.value;}})),h('label',{},'宽（x 方向）米',wIn),h('label',{},'长（y 方向）米',lIn),h('label',{},'层高 米',num('height'))),
     h('h3',{style:'margin-top:14px'},'固定对象'),h('div',{class:'scroll',style:'max-height:340px'},h('table',{class:'fn-table'},h('thead',{},h('tr',{},['类型','名称','x','y','宽','深',''].map(t=>h('th',{},t)))),tbody)),
     w?h('div',{class:'row',style:'margin-top:8px'},h('button',{type:'button',onclick:()=>{v.objects.push({type:'door',label:'入口',x:0,y:0,w:2,d:0.2});drawObjs();}},'＋ 添加对象'),
      h('span',{class:'row center small'},addSel,addBtn),h('span',{class:'row center small'},'按柱网生成柱子：x 每',sx,'米，y 每',sy,'米，柱宽',ss,'米',h('button',{type:'button',class:'small',onclick:grid},'生成')),
      h('span',{class:'row center small'},'宴会圆桌：桌径',tD,'米，中心距',tS,'米，最多',tN,'张',
       h('button',{type:'button',class:'small link',onclick:()=>{v.objects=v.objects.filter(o=>o.type!=='table');drawObjs();note('已清除全部圆桌','ok');}},'清除圆桌'))):null,
     w?h('div',{class:'row',style:'margin-top:12px'},h('button',{class:'primary',type:'button',onclick:saveVenue},'保存场地')):null),pv)),
  h('div',{class:'card'},h('div',{class:'section-head'},h('h3',{},'场地照片（'+r.photos.length+'/12）'),w?h('button',{onclick:()=>up.click()},'上传照片'):null),up,photos));
 drawObjs();drawPhotos();}
async function saveVenue(){const v=P.venue;const x=await act('正在保存场地…',()=>api('PUT','/projects/'+P.project.id+'/venue',v),'场地已保存');if(x){P.project.venue=x;P.venue=structuredClone(x);}}

// ---------- ② plan ----------
function drawPlan(){const r=P.project,pl=P.plan;const tab=$('tab');
 const gen=h('div',{class:'card no-print'},h('div',{class:'section-head'},h('h3',{},'一键生成方案'),aiNote()),
  !r.venue?h('p',{class:'error'},'请先在“需求与场地”中保存场地尺寸。'):h('p',{class:'muted'},'智能体按需求、场地平面图、照片和公司物料库，依次：读照片 → 出分区与点位 → 规则核对（通道、门前、重叠、柱子） → 点位图 → 效果图（示意） → 物料清单 → 报价单。'),
  r.canWrite&&r.venue?h('button',{class:'primary',disabled:!P.status.ai.ready||pl?.status==='running',onclick:runPlan},pl?'重新生成（新版本）':'一键生成方案'):null);
 if(!pl)return put(tab,gen);
 const kids=[gen,stepsCard(pl)];
 if(pl.status==='done'&&pl.layout){
  if(pl.concept)kids.push(h('div',{class:'card'},h('h3',{},pl.concept.title||'方案说明'),h('p',{class:'concept'},pl.concept.concept),
   h('div',{class:'row'},(pl.concept.zonesNote||[]).map(z=>h('span',{class:'chip'},z.code+' '+z.name+(z.purpose?'：'+z.purpose:''))))));
  if(pl.issues?.length)kids.push(issuesCard(pl.issues));
  kids.push(mapCard(),rendersCard(pl),pointsCard());}
 put(tab,kids);}
function stepsCard(pl){const t0=Date.parse(pl.startedAt);const el=h('span',{class:'muted'});
 const tick=()=>{el.textContent=pl.status==='running'?'已用时 '+Math.round((Date.now()-t0)/1000)+' 秒':pl.durationMs?'总耗时 '+Math.round(pl.durationMs/1000)+' 秒':'';};tick();
 if(pl.status==='running'){clearInterval(stepsCard.t);stepsCard.t=setInterval(()=>{if(!document.body.contains(el))return clearInterval(stepsCard.t);tick();},1000);}
 return h('div',{class:'card'},h('div',{class:'section-head'},h('h3',{},'第 '+pl.version+' 版 · ',{running:'生成中',done:'已完成',failed:'生成失败'}[pl.status]||pl.status),el),
  h('ol',{class:'steps'},pl.steps.map(s=>h('li',{class:s.status},h('span',{class:'ic'},STEP_IC[s.status]||'·'),h('strong',{},s.title),h('span',{class:'muted'},s.ms!=null?(s.ms/1000).toFixed(1)+' 秒':''),h('span',{},s.detail||'')))),
  pl.status==='failed'?h('p',{class:'error'},'未完成：'+(pl.note||'')+'。可以检查场地与需求后重新生成。'):null);}
function issuesCard(list){const g={};for(const i of list)(g[i.level]=g[i.level]||[]).push(i);
 return h('div',{class:'card'},h('h3',{},'规则核对结果'),['warn','error','fix'].filter(k=>g[k]).map(k=>h('details',{open:k!=='fix'},h('summary',{},chip(k,LEVEL[k]),' '+g[k].length+' 处'),h('ul',{class:'issues'},g[k].map(i=>h('li',{},h('strong',{},i.id+'：'),i.msg))))));}
function mapCard(){const wrap=h('div',{class:'map-wrap'});drawMap(wrap);const w=P.project.canWrite;
 const pts=P.edit,carry=pts.filter(p=>(p.kind||Layout.info(p.material).kind)==='carry').length,att=pts.filter(p=>p.with&&pts.some(x=>x.id===p.with)).length,drawn=pts.length-carry-att;
 return h('div',{class:'card'},h('div',{class:'section-head'},h('h3',{},'点位图（按比例）'),h('div',{class:'row no-print'},h('span',{class:'muted small'},w?'拖动点位可直接调整位置；点击点位在下表定位':'点击点位可在下表定位'),
   h('button',{class:'small',onclick:downloadSvg},'下载 SVG'),h('button',{class:'small',onclick:()=>window.print()},'打印点位图'))),
  h('p',{class:'muted small'},'共 '+pts.length+' 个点位：图上 '+drawn+' 个'+(att?'，附着在其他点位上的 '+att+' 个（与宿主编号合并显示，如 A-02+A-03）':'')+(carry?'，随场物料 '+carry+' 项（胸卡、折页等，不占位置）':'')+'。现场打卡按图上点位进行。'),wrap);}
function drawMap(wrap){wrap=wrap||document.querySelector('.map-wrap');if(!wrap)return;const v=P.project.venue;
 wrap.innerHTML=Layout.toSvg(v,{zones:P.plan.layout.zones,points:P.edit.map(p=>({...p,kind:p.kind||Layout.info(p.material).kind}))},{highlight:P.hl,underlay:v.underlay?{...v.underlay,href:fileUrl(v.underlay.fileId),opacity:0.3}:null});
 const svg=wrap.querySelector('svg');const k=+svg.dataset.k,rot=svg.dataset.rot==='1',W=+svg.dataset.w,L=+svg.dataset.l;markDirty();
 for(const g of wrap.querySelectorAll('g[data-point]')){const id=g.dataset.point;
  g.onpointerdown=e=>{if(e.button)return;const p=P.edit.find(x=>x.id===id);const canDrag=P.project.canWrite&&p&&p.x!=null;
   const scale=svg.getBoundingClientRect().width/svg.viewBox.baseVal.width;const x0=e.clientX,y0=e.clientY,px=p?.x,py=p?.y;let moved=false;
   if(canDrag)g.setPointerCapture(e.pointerId);
   g.onpointermove=ev=>{if(!canDrag)return;const dx=(ev.clientX-x0)/scale,dy=(ev.clientY-y0)/scale;if(!moved&&Math.hypot(dx,dy)<4)return;moved=true;g.setAttribute('transform','translate('+dx+' '+dy+')');g.style.opacity=.7;};
   g.onpointerup=ev=>{g.onpointermove=g.onpointerup=null;
    if(!moved){P.hl=id;drawMap(wrap);const tr=document.querySelector('tr[data-id="'+CSS.escape(id)+'"]');if(tr){tr.scrollIntoView({block:'center',behavior:'smooth'});tr.classList.add('hl');setTimeout(()=>tr.classList.remove('hl'),1500);}return;}
    const dx=(ev.clientX-x0)/scale/k,dy=(ev.clientY-y0)/scale/k;const mx=rot?-dy:dx,my=rot?dx:dy;
    p.x=Layout.r2(Math.min(Math.max(0,Math.round((px+mx)*10)/10),Math.max(0,W-(p.w||0))));p.y=Layout.r2(Math.min(Math.max(0,Math.round((py+my)*10)/10),Math.max(0,L-(p.d||0))));
    for(const c of P.edit)if(c.with===id&&c.x!=null){c.x=Layout.r2(c.x+(p.x-px));c.y=Layout.r2(c.y+(p.y-py));}
    P.hl=id;syncRow(p);for(const c of P.edit)if(c.with===id)syncRow(c);drawMap(wrap);note(id+' 已移到 x '+p.x+'，y '+p.y+' 米；保存后会重新核对规则并重算报价','ok');};};}}
function syncRow(p){const tr=document.querySelector('tr[data-id="'+CSS.escape(p.id)+'"]');if(!tr)return;const ins=tr.querySelectorAll('input[type=number]');if(ins[0])ins[0].value=p.x;if(ins[1])ins[1].value=p.y;}
// unsaved-changes marker next to the save button
function markDirty(){const el=$('plan-dirty');if(!el||!P.plan?.layout)return;const dirty=JSON.stringify(P.edit)!==JSON.stringify(P.plan.layout.points);el.hidden=!dirty;}
function downloadSvg(){const svg=Layout.toSvg(P.project.venue,{zones:P.plan.layout.zones,points:P.edit});const a=h('a',{href:URL.createObjectURL(new Blob([svg],{type:'image/svg+xml'})),download:P.project.code+'-第'+P.plan.version+'版-点位图.svg'});a.click();setTimeout(()=>URL.revokeObjectURL(a.href),2000);}
function rendersCard(pl){return h('div',{class:'card'},h('h3',{},'效果图（示意，非实景）'),pl.renders.length?h('div',{class:'renders'},pl.renders.map(x=>h('figure',{},h('img',{src:fileUrl(x.fileId),alt:x.view,loading:'lazy',onclick:()=>zoom(fileUrl(x.fileId))}),h('figcaption',{},x.view+' · AI 生成示意图，已加水印')))):h('p',{class:'muted'},'本版没有效果图。'));}
function zoom(src){const d=h('dialog',{onclick:()=>d.close(),onclose:()=>d.remove()},h('img',{src}));document.body.append(d);d.showModal();}

// ---------- points editor ----------
async function ensureLib(){if(!P.lib.length){const m=await api('GET','/materials');P.lib=m.items.filter(x=>x.active!==false);}}
function pointsCard(){const card=h('div',{class:'card'});const w=P.project.canWrite;
 (async()=>{await ensureLib().catch(()=>{});const names=P.lib.map(m=>m.name);
  const num=(p,k)=>h('input',{type:'number',step:'0.1',value:p[k]??'',disabled:!w||(k!=='qty'&&p.kind==='carry'),style:'width:64px',onchange:e=>{p[k]=e.target.value===''?null:+e.target.value;drawMap();}});
  const rows=P.edit.map((p,i)=>h('tr',{'data-id':p.id,class:P.hl===p.id?'hl':''},h('td',{},h('strong',{},p.id)),h('td',{},p.zone),
   h('td',{},w?h('select',{onchange:e=>{p.material=e.target.value;p.kind=Layout.info(p.material).kind;drawMap();}},(names.includes(p.material)?names:[p.material,...names]).map(n=>h('option',{selected:n===p.material},n))):p.material),
   h('td',{},num(p,'x')),h('td',{},num(p,'y')),h('td',{},num(p,'w')),h('td',{},num(p,'d')),h('td',{},num(p,'h')),
   h('td',{},h('input',{value:p.qty,disabled:!w,style:'width:56px',onchange:e=>{p.qty=e.target.value.trim();markDirty();}})),h('td',{},p.unit||''),h('td',{class:'small'},p.with?'附着 '+p.with+'；':'',p.note||''),
   h('td',{},w?h('button',{class:'link',onclick:()=>{P.edit.splice(i,1);drawProjectKeep();}},'删除'):null)));
  const note1=h('input',{placeholder:'修改说明（选填）',maxLength:80,style:'width:260px'});const ins=h('textarea',{rows:2,maxLength:500,placeholder:'用一句话告诉 AI 怎么改，例如：合影区挪到西墙，主背景加宽到 8 米，易拉宝减少到 6 个'});
  setTimeout(markDirty);put(card,h('div',{class:'section-head'},h('h3',{},'点位清单（'+P.edit.length+' 个）'),w?h('div',{class:'row no-print'},note1,h('button',{onclick:()=>{P.edit=structuredClone(P.plan.layout.points);drawProjectKeep();}},'撤销修改'),h('span',{id:'plan-dirty',class:'chip warn',hidden:true},'有未保存的修改'),h('button',{class:'primary',onclick:()=>saveEdit(note1.value)},'保存修改为新版本')):null),
   h('p',{class:'muted small'},'x、y 为点位左上角坐标；宽、深为占地，高为画面或展架高度（米）。随场物料（胸卡、折页等）只填数量。保存时会重新核对规则并重算报价。'),
   table(['编号','分区','物料','x','y','宽','深','高','数量','单位','说明',''],rows),
   w?h('div',{class:'row no-print',style:'margin-top:12px'},h('label',{class:'grow'},'让 AI 按文字修改（生成新版本，原版本保留）',ins),h('button',{onclick:()=>revise(ins.value)},'AI 修改')):null);})();
 return card;}
function drawProjectKeep(){const y=scrollY;drawProject();scrollTo(0,y);}
async function saveEdit(text){const r=await act('正在核对并重算报价…',()=>api('POST','/projects/'+P.project.id+'/plans/'+P.plan.version+'/edit',{points:P.edit,note:text||undefined}),'已保存为新版本');
 if(r){await openProject(P.project.id,'plan');const fixes=(r.issues||[]).filter(i=>i.level!=='fix').length;note('已保存为第 '+r.version+' 版'+(fixes?'，有 '+fixes+' 处需确认':''),'ok');}}
async function revise(text){if(!text.trim())return note('请写明要怎么改','error');
 const r=await act('AI 正在按要求修改方案，约需 1 分钟…',()=>api('POST','/projects/'+P.project.id+'/plans/'+P.plan.version+'/revise',{instruction:text}),'AI 已修改，已存为新版本');
 if(r){await openProject(P.project.id,'plan');if(r.changes?.length)note('AI 修改：'+r.changes.join('；'),'ok');}}

// ---------- run + poll ----------
async function runPlan(){if(P.plan&&!confirm('重新生成会建立新版本，现有版本保留。继续？'))return;
 const st=await act('正在启动方案智能体…',()=>api('POST','/projects/'+P.project.id+'/plans',{}));if(!st)return;
 note('方案智能体已开始，通常 1–3 分钟完成','ok');await loadPlan(st.version);P.tab='plan';drawProject();poll(st.version);}
async function poll(v){if(P.polling)return;P.polling=true;const id=P.project.id;
 try{for(;;){await sleep(3000);if(!P.project||P.project.id!==id||P.tab!=='plan'&&P.plan?.version!==v)break;
  const pl=await api('GET','/projects/'+id+'/plans/'+v);P.plan=pl;P.edit=pl.layout?structuredClone(pl.layout.points):null;
  if(pl.status!=='running'){await openProject(id,'plan');note(pl.status==='done'?'方案已生成：第 '+v+' 版':'方案生成失败：'+(pl.note||''),pl.status==='done'?'ok':'error');break;}
  if(P.tab==='plan')drawProjectKeep();}}
 catch(e){note(e.message,'error');}finally{P.polling=false;}}

// ---------- ③ materials and quote ----------
async function drawBill(){const pl=P.plan;if(!pl||pl.status!=='done')return put($('tab'),h('div',{class:'card'},h('p',{class:'muted'},'方案生成后，这里会列出物料清单和报价。')));
 const rows=Layout.materialList(P.plan.layout);
 const card=h('div',{class:'card'},h('div',{class:'section-head'},h('h3',{},'物料清单（第 '+pl.version+' 版）'),h('button',{class:'small no-print',onclick:()=>csv(rows)},'下载 CSV')),
  table(['物料','尺寸','材质','单位','数量','点位','印刷'],rows.map(x=>h('tr',{},h('td',{},x.material),h('td',{},x.size),h('td',{},x.finish),h('td',{},x.unit),h('td',{class:'num'},x.qty),h('td',{class:'small'},x.points.join('、')),h('td',{},x.print?'需印刷':'')))));
 const qc=h('div',{class:'card'},h('p',{class:'muted'},'正在读取报价…'));put($('tab'),card,qc);
 try{const q=await api('GET','/quotes/'+pl.quoteId);const v=q.versions[0];
  put(qc,h('div',{class:'section-head'},h('h3',{},'报价单 · '+q.title),h('a',{class:'button primary no-print',href:ROOT+'/material-quote-audit/app/?quote='+q.id},'在报价核算中打开 / 修改')),
   h('div',{class:'cards'},h('div',{},h('span',{},'未税金额 / 元'),h('strong',{},money(v.net))),h('div',{},h('span',{},'税额 / 元'),h('strong',{},money(v.tax))),h('div',{},h('span',{},'价税合计 / 元'),h('strong',{},money(v.total))),h('div',{},h('span',{},'核对差异'),h('strong',{},v.issues+' 项'))),
   h('p',{class:'muted small'},'按公司物料库单价与公司参数（税点、服务费、运输费）计算，共 '+v.lines+' 行；'+v.note+'，'+fmtTime(v.at)+'。'+(P.project.budget?'客户预算：'+P.project.budget+'。':'')));}
 catch(e){put(qc,h('p',{class:'error'},'报价读取失败：'+e.message));}}
function csv(rows){const esc=s=>'"'+String(s??'').replace(/"/g,'""')+'"';const t='﻿'+[['物料','尺寸','材质','单位','数量','点位'],...rows.map(x=>[x.material,x.size,x.finish,x.unit,x.qty,x.points.join(' ')])].map(r=>r.map(esc).join(',')).join('\r\n');
 const a=h('a',{href:URL.createObjectURL(new Blob([t],{type:'text/csv'})),download:P.project.code+'-物料清单.csv'});a.click();setTimeout(()=>URL.revokeObjectURL(a.href),2000);}

// ---------- versions ----------
function drawVersions(){const r=P.project;put($('tab'),h('div',{class:'card'},h('h3',{},'方案版本'),
 table(['版本','状态','说明','开始','耗时',''],r.plans.map(v=>h('tr',{},h('td',{},'第 '+v.version+' 版'),h('td',{},chip(v.status,{done:'已完成',running:'生成中',failed:'失败'}[v.status]||v.status)),h('td',{},v.note||''),
  h('td',{},fmtTime(v.startedAt)),h('td',{},v.durationMs?Math.round(v.durationMs/1000)+' 秒':''),h('td',{},h('button',{class:'small',onclick:async()=>{await loadPlan(v.version);P.tab='plan';drawProject();}},'查看')))))));}

// ---------- 方案书: one printable document for the client (browser "Save as PDF") ----------
async function exportProposal(){const r=P.project,pl=P.plan,v=r.venue;
 const q=await act('正在整理方案书…',async()=>{const meta=await api('GET','/quotes/'+pl.quoteId);return api('GET','/quotes/'+pl.quoteId+'/versions/'+meta.versions[0].version);});if(!q)return;
 const items=q.doc.items||[],lines=q.result.lines||[],t=q.result.totals||{};const tax=Number(q.doc.taxRate)||0;
 const sec=(title,...kids)=>h('section',{},h('h2',{},title),...kids);
 const doc=h('div',{id:'fn-proposal'},
  h('section',{class:'cover'},h('div',{class:'muted'},'活动布置方案'),h('h1',{},r.name),
   h('table',{class:'pkv'},[['客户',r.client],['活动类型',r.eventType],['活动日期',r.eventDate],['人数',r.guests?r.guests+' 人':''],['场地',[v.name,v.width+' × '+v.length+' 米'+(v.height?'，层高 '+v.height+' 米':'')].filter(Boolean).join('，')],['风格',r.style],['预算',r.budget],['方案版本','第 '+pl.version+' 版 · '+fmtTime(pl.startedAt)]]
    .filter(x=>x[1]).map(([k,x])=>h('tr',{},h('th',{},k),h('td',{},x)))),
   h('div',{class:'total'},h('span',{},'方案报价（价税合计）'),h('strong',{},money(t.total)+' 元'),h('div',{class:'muted'},t.upper||''))),
  pl.concept?sec('一、方案说明',h('h3',{},pl.concept.title||''),h('p',{},pl.concept.concept||''),h('ul',{},(pl.concept.zonesNote||[]).map(z=>h('li',{},h('strong',{},z.code+' '+z.name),z.purpose?'：'+z.purpose:'')))):null,
  r.brief?sec('二、需求要点',h('p',{class:'pre'},r.brief)):null,
  h('section',{class:'land'},h('h2',{},'三、点位图'),(()=>{const d=h('div',{class:'map'});d.innerHTML=Layout.toSvg(v,{zones:pl.layout.zones,points:pl.layout.points});return d;})(),h('p',{class:'muted small'},'按比例绘制，单位：米。编号与物料清单、报价单一致。')),
  pl.renders.length?sec('四、效果图',...pl.renders.map(x=>h('figure',{},h('img',{src:fileUrl(x.fileId),alt:x.view}),h('figcaption',{},x.view+'（示意图，实际效果以现场搭建为准）')))):null,
  sec('五、物料清单',table(['物料','尺寸','材质','单位','数量','点位'],Layout.materialList(pl.layout).map(x=>h('tr',{},h('td',{},x.material),h('td',{},x.size),h('td',{},x.finish),h('td',{},x.unit),h('td',{class:'num'},x.qty),h('td',{class:'small'},x.points.join('、')))))),
  sec('六、报价单',table(['点位','物料','规格（米）','单位','数量','单价','金额'],items.map((it,i)=>h('tr',{},h('td',{},it.pointId||''),h('td',{},it.material),h('td',{},[it.width,it.height].filter(Boolean).join(' × ')),h('td',{},it.unit),h('td',{class:'num'},it.qty),h('td',{class:'num'},money(it.price)),h('td',{class:'num'},money(lines[i]?.amount))))),
   h('table',{class:'pkv sum'},h('tr',{},h('th',{},'未税金额'),h('td',{},money(t.net)+' 元')),h('tr',{},h('th',{},'税额（'+tax+'%）'),h('td',{},money(t.tax)+' 元')),h('tr',{},h('th',{},'价税合计'),h('td',{},h('strong',{},money(t.total)+' 元'),' ',t.upper||''))),
   h('p',{class:'muted small'},'面积类物料按实际尺寸计算面积；报价含税'+(tax?' '+tax+'%':'')+'。')));
 document.getElementById('fn-proposal')?.remove();document.body.append(doc);document.body.classList.add('print-proposal');
 await Promise.all([...doc.querySelectorAll('img')].map(i=>i.decode().catch(()=>{})));note('');
 const done=()=>{document.body.classList.remove('print-proposal');doc.remove();removeEventListener('afterprint',done);};addEventListener('afterprint',done);
 const old=document.title;document.title=r.code+'-'+r.name+'-方案书-第'+pl.version+'版';window.print();setTimeout(()=>{document.title=old;},1000);}

// ---------- floor-plan calibration: two points of a known length, then the venue's two opposite corners ----------
function calibrateFloorplan(fileId,done){const img=h('img',{src:fileUrl(fileId),style:'display:block;max-width:1100px;max-height:62vh;cursor:crosshair;user-select:none',draggable:false});
 const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');svg.setAttribute('style','position:absolute;left:0;top:0;width:100%;height:100%;pointer-events:none');
 const stage=h('div',{style:'position:relative;display:inline-block'},img,svg);const msg=h('p',{class:'small'});const dist=h('input',{type:'number',step:'0.1',min:0.5,placeholder:'例如 10',style:'width:100px'});
 const nextBtn=h('button',{type:'button',class:'primary',disabled:true},'下一步');const S={step:0,pts:[],mpp:null};
 const nat=e=>{const rc=img.getBoundingClientRect();return [(e.clientX-rc.left)*img.naturalWidth/rc.width,(e.clientY-rc.top)*img.naturalHeight/rc.height];};
 const drawPts=()=>{const rc=img.getBoundingClientRect();svg.setAttribute('viewBox','0 0 '+img.naturalWidth+' '+img.naturalHeight);const r=6*img.naturalWidth/Math.max(1,rc.width);
  svg.innerHTML=S.pts.map(([x,y],i)=>`<circle cx="${x}" cy="${y}" r="${r}" fill="${S.step?'#0b7f78':'#e74c3c'}"/><text x="${x+r*1.6}" y="${y-r}" font-size="${r*2.4}" fill="#e74c3c">${i+1}</text>`).join('')+
   (S.pts.length===2?(S.step?`<rect x="${Math.min(S.pts[0][0],S.pts[1][0])}" y="${Math.min(S.pts[0][1],S.pts[1][1])}" width="${Math.abs(S.pts[1][0]-S.pts[0][0])}" height="${Math.abs(S.pts[1][1]-S.pts[0][1])}" fill="rgba(11,127,120,.12)" stroke="#0b7f78" stroke-width="${r/2}"/>`
    :`<line x1="${S.pts[0][0]}" y1="${S.pts[0][1]}" x2="${S.pts[1][0]}" y2="${S.pts[1][1]}" stroke="#e74c3c" stroke-width="${r/2}"/>`):'');};
 const say=()=>{msg.textContent=S.step===0?'① 在图上点两个点：比例尺的两端，或一段已知长度的墙（如标注 10 米的那段），再填实际长度。':'② 点场地内墙的左上角和右下角（场地范围）。点错了可以“重新点”。';
  nextBtn.textContent=S.step===0?'下一步':'完成';nextBtn.disabled=S.pts.length<2||(S.step===0&&!(+dist.value>0));dist.parentElement.hidden=S.step!==0;drawPts();};
 img.onclick=e=>{if(S.pts.length>=2)S.pts=[];S.pts.push(nat(e));say();};dist.oninput=say;img.onload=say;
 nextBtn.onclick=()=>{if(S.step===0){const [[x1,y1],[x2,y2]]=S.pts;const px=Math.hypot(x2-x1,y2-y1);if(px<10)return note('两点太近，请点远一些','error');S.mpp=+dist.value/px;S.step=1;S.pts=[];return say();}
  const [[x1,y1],[x2,y2]]=S.pts;const ox=Math.min(x1,x2),oy=Math.min(y1,y2),m=S.mpp;const r1=x=>Math.round(x*10)/10;
  const width=r1(Math.abs(x2-x1)*m),length=r1(Math.abs(y2-y1)*m);if(!(width>=2&&length>=2&&width<=300&&length<=300))return note('场地 '+width+' × '+length+' 米不在 2–300 米之间，请检查比例','error');
  d.close();done({width,length,underlay:{fileId,x:Math.round(-ox*m*1000)/1000,y:Math.round(-oy*m*1000)/1000,w:Math.round(img.naturalWidth*m*1000)/1000,h:Math.round(img.naturalHeight*m*1000)/1000}});};
 const d=h('dialog',{onclose:()=>d.remove(),style:'max-width:96vw'},h('div',{class:'card',style:'margin:0'},h('h3',{},'按平面图定比例'),msg,h('div',{style:'overflow:auto;max-height:66vh'},stage),
  h('div',{class:'row center',style:'margin-top:10px'},h('label',{class:'row center',style:'flex-direction:row'},'实际长度',dist,'米'),h('button',{type:'button',onclick:()=>{S.pts=[];say();}},'重新点'),nextBtn,h('button',{type:'button',onclick:()=>d.close()},'取消'))));
 document.body.append(d);d.showModal();say();}
