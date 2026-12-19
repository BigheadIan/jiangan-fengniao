// Logged-in console: quotes and versions, area estimation, material library, company parameters, AI price references,
// accounts and the audit log. Every value is rendered with textContent; the server enforces all permissions again.
(function(){
'use strict';
const E=QuoteEstimate,$=id=>document.getElementById(id);
const API=location.pathname.replace(/\/app\/[^/]*$/,'').replace(/\/$/,'')+'/api';
const S={me:null,csrf:null,params:null,materials:[],rules:{},current:null,tab:'quotes'};
function h(tag,attrs,...kids){const el=document.createElement(tag);for(const [k,v] of Object.entries(attrs||{})){if(v==null||v===false)continue;if(k==='class')el.className=v;else if(k.startsWith('on'))el[k]=v;else if(k in el&&k!=='list')el[k]=v;else el.setAttribute(k,v===true?'':v);}for(const c of kids.flat())if(c!=null&&c!==false)el.append(c instanceof Node?c:String(c));return el;}
const put=(el,...kids)=>el.replaceChildren(...kids.flat().filter(x=>x!=null&&x!==false));
const can=p=>!!S.me&&S.me.perms.includes(p);
const fmtTime=t=>t?new Date(t).toLocaleString('zh-CN',{hour12:false}):'';
function note(text,error){const n=$('console-status');n.textContent=text;n.classList.toggle('error',!!error);}
async function api(method,path,body){
 const res=await fetch(API+path,{method,credentials:'same-origin',headers:{...(body!==undefined?{'Content-Type':'application/json'}:{}),...(method!=='GET'&&S.csrf?{'X-CSRF-Token':S.csrf}:{})},body:body!==undefined?JSON.stringify(body):undefined});
 let j=null;try{j=await res.json();}catch{}
 if(res.status===401&&path!=='/login'){showLogin('登录已过期，请重新登录。');throw Error('请先登录');}
 if(!res.ok)throw Error(j?.error||('请求失败（'+res.status+'）'));return j;}
function table(headers,rows){return h('div',{class:'scroll'},h('table',{class:'console-table'},h('thead',{},h('tr',{},headers.map(x=>h('th',{},x)))),h('tbody',{},rows.length?rows:h('tr',{},h('td',{colSpan:headers.length,class:'muted'},'暂无资料')))));}
// ---------- login / shell ----------
function showLogin(msg){S.me=null;$('login-view').hidden=false;$('console-nav').hidden=true;$('console').hidden=true;document.querySelector('main').hidden=true;$('login-msg').textContent=msg||'';$('login-user').focus();}
function showOffline(){$('login-view').hidden=true;$('console-nav').hidden=true;$('console').hidden=true;document.querySelector('main').hidden=false;$('server-bar').hidden=false;$('server-bar').replaceChildren(h('span',{class:'muted'},'未连接报价服务：当前为离线核对模式，资料只在本浏览器内处理。'));}
async function boot(){
 if(location.protocol==='file:')return showOffline();
 try{const me=await fetch(API+'/me',{credentials:'same-origin'});if(me.status===401)return showLogin();if(!me.ok)return showOffline();enter(await me.json());}catch{showOffline();}}
function enter(me){S.me={...me.user,perms:me.perms||[]};S.csrf=me.csrf;S.roles=me.roles;S.matrix=me.matrix;S.ai=me.ai;
 $('login-view').hidden=true;$('console-nav').hidden=false;$('user-chip').textContent=S.me.display+' · '+S.me.roleName;
 for(const b of document.querySelectorAll('#console-nav [data-tab]')){const need=b.dataset.perm;b.hidden=!!need&&!can(need);}
 // ?quote=<id> (links from the event-plan, workbench and print services) opens that quote directly, once.
 const qid=+new URLSearchParams(location.search).get('quote');
 loadRefs().then(()=>{if(qid&&!enter.opened){enter.opened=true;go('quotes');const pane=$('console-pane');drawQuote(pane,qid).catch(err=>pane.replaceChildren(h('p',{class:'error'},err.message)));}else go(S.tab);});}
$('login-form').onsubmit=async e=>{e.preventDefault();$('login-msg').textContent='';
 try{const j=await api('POST','/login',{username:$('login-user').value,password:$('login-pass').value});$('login-pass').value='';const me=await api('GET','/me');enter({...me,csrf:j.csrf});}catch(err){$('login-msg').textContent=err.message;}};
$('logout').onclick=async()=>{try{await api('POST','/logout',{});}catch{}S.current=null;showLogin('已退出。');};
async function loadRefs(){const [p,m]=await Promise.all([api('GET','/params'),api('GET','/materials')]);S.params=p;S.materials=m.items;S.rules=m.rules;}
function go(tab){S.tab=tab;for(const b of document.querySelectorAll('#console-nav [data-tab]'))b.classList.toggle('active',b.dataset.tab===tab);
 const editor=tab==='editor';document.querySelector('main').hidden=!editor;$('console').hidden=editor;note('');
 if(editor){drawBar();return;}const pane=$('console-pane');pane.replaceChildren(h('p',{class:'muted'},'载入中…'));
 ({quotes:drawQuotes,estimate:drawEstimate,materials:drawMaterials,params:drawParams,ai:drawAI,users:drawUsers,audit:drawAudit}[tab])(pane).catch(err=>pane.replaceChildren(h('p',{class:'error'},err.message)));}
for(const b of document.querySelectorAll('#console-nav [data-tab]'))b.onclick=()=>go(b.dataset.tab);
// ---------- editor bar (server quote attached to the r3 workbench) ----------
function drawBar(){const bar=$('server-bar');bar.hidden=false;const c=S.current;
 const title=h('input',{id:'srv-title',value:c?.title||App27.snapshot().name||'',placeholder:'报价标题','aria-label':'报价标题'}),client=h('input',{id:'srv-client',value:c?.client||'',placeholder:'客户（选填）','aria-label':'客户'});
 const vnote=h('input',{id:'srv-note',placeholder:'本版说明（选填）','aria-label':'本版说明'});
 put(bar,h('strong',{},c?.id?'报价 #'+c.id+' · 当前第 '+c.version+' 版':'新报价（尚未保存到服务器）'),title,client,vnote,
  c?.id&&c.canEdit?h('button',{class:'primary',id:'srv-save',onclick:saveVersion},'保存为新版本'):null,
  can('quotes.edit')?h('button',{id:'srv-save-new',class:c?.id?'':'primary',onclick:saveNew},'另存为新报价'):null,
  h('button',{id:'srv-apply',onclick:applyLibrary,title:'按物料库最新单价和公司参数重算价目、服务费、运输费与税点'},'套用最新物料库与公司参数'),
  h('span',{class:'muted'},'公司参数第 '+(S.params?.version??'—')+' 版'));}
async function saveVersion(){const c=S.current;try{const r=await api('POST','/quotes/'+c.id+'/versions',{doc:App27.snapshot(),zones:c.zones,note:$('srv-note').value});c.version=r.version;drawBar();note('已保存为第 '+r.version+' 版：合计 '+(r.summary.total??'—')+'，差异提示 '+r.summary.issues+' 项。');}catch(e){note('保存失败：'+e.message,true);}}
async function saveNew(){const title=$('srv-title').value.trim();if(!title)return note('请先填写报价标题',true);
 try{const r=await api('POST','/quotes',{title,client:$('srv-client').value,doc:App27.snapshot(),zones:S.current?.zones,note:$('srv-note').value||'新建'});S.current={id:r.id,title,client:$('srv-client').value,version:r.version,canEdit:true,zones:S.current?.zones};drawBar();note('已保存为报价 #'+r.id+' 第 1 版：合计 '+(r.summary.total??'—')+'。');}catch(e){note('保存失败：'+e.message,true);}}
async function applyLibrary(){try{await loadRefs();const d=App27.snapshot();const feeNames=[S.params.data.serviceFeeName,S.params.data.transportFeeName];
 const pts=d.points.filter(p=>!feeNames.includes(p.material));const b=E.buildQuote(S.materials.filter(m=>m.active),S.params.data,pts,{name:d.name});
 const doc={...b.doc,claimedTax:d.claimedTax,claimedTotal:d.claimedTotal,claimedUpper:d.claimedUpper};
 const keep=new Map(d.items.map(i=>[i.pointId,i.claimedAmount]));doc.items.forEach(i=>{if(keep.get(i.pointId))i.claimedAmount=keep.get(i.pointId);});
 App27.load(doc,'已按物料库和公司参数第 '+S.params.version+' 版重算：物料小计 '+b.subtotal+' 元'+b.fees.map(f=>'，'+f.name+' '+f.price+' 元（'+f.note+'）').join('')+'。');drawBar();}catch(e){note('无法套用：'+e.message,true);}}
async function openVersion(q,v,thenExport){const d=await api('GET','/quotes/'+q.id+'/versions/'+v);App27.load(d.doc,'已打开报价 #'+q.id+' 第 '+v+' 版。修改后可保存为新版本，旧版本保留。');
 S.current={id:q.id,title:q.title,client:q.client||'',version:q.versions?.[0]?.version??v,canEdit:!!q.canEdit,zones:d.zones};go('editor');if(thenExport)$('export-xlsx').click();}
// ---------- quotes ----------
async function drawQuotes(pane){const list=await api('GET','/quotes');
 const rows=list.map(q=>h('tr',{},h('td',{},'#'+q.id),h('td',{},q.title),h('td',{},q.client),h('td',{},q.owner),h('td',{},'第 '+q.version+' 版'),h('td',{class:'num'},q.total??'—'),h('td',{class:'num'},String(q.issues??'—')),h('td',{},fmtTime(q.updatedAt)),h('td',{},h('button',{onclick:()=>drawQuote(pane,q.id)},'版本与输出'))));
 pane.replaceChildren(h('div',{class:'section-head'},h('h2',{},'报价单'),can('quotes.edit')?h('div',{},h('button',{class:'primary',onclick:()=>{S.current=null;App27.load({...App27.snapshot(),prices:[],points:[],items:[],name:'',claimedTax:'',claimedTotal:'',claimedUpper:'',taxMode:S.params.data.taxMode,taxRate:S.params.data.taxRate,referenceTaxRate:S.params.data.taxRate},'已新建空白报价，税点按公司参数预填。');go('editor');}},'新建报价'),h('button',{onclick:()=>go('estimate')},'按面积测算新报价')):null),
  h('p',{class:'muted'},can('quotes.all')?'显示全部报价。':'显示你建立的报价。'),table(['编号','标题','客户','负责人','最新版本','价税合计','差异提示','更新时间',''],rows));}
async function drawQuote(pane,id){const q=await api('GET','/quotes/'+id);
 const rows=q.versions.map(v=>h('tr',{},h('td',{},'第 '+v.version+' 版'),h('td',{},v.note),h('td',{},v.by),h('td',{},fmtTime(v.at)),h('td',{},v.paramsVersion?'第 '+v.paramsVersion+' 版':'—'),h('td',{class:'num'},v.net??'—'),h('td',{class:'num'},v.tax??'—'),h('td',{class:'num'},v.total??'—'),h('td',{class:'num'},String(v.issues)),
  h('td',{},h('button',{onclick:()=>openVersion(q,v.version)},q.canEdit?'打开修改':'打开查看'),h('button',{onclick:()=>openVersion(q,v.version,true)},'导出 Excel'))));
 pane.replaceChildren(h('div',{class:'section-head'},h('h2',{},'报价 #'+q.id+' · '+q.title),h('button',{onclick:()=>drawQuotes(pane)},'返回列表')),h('p',{class:'muted'},'客户：'+(q.client||'—')+'；负责人：'+q.owner+'。每次保存都会新增一个版本，旧版本不会被覆盖；打开任一版本修改后再保存，即成为最新版本。'),
  table(['版本','说明','保存人','时间','公司参数','未税','税额','价税合计','差异提示','操作'],rows));}
// ---------- area estimation ----------
const ruleText=m=>{const r=m.rule||{};const t={cover:'按面积铺设：宽 '+(r.rollWidth||'区域长')+' 米，损耗 '+(r.loss||('默认 '+(S.params?.data.defaultLoss??'')))+'%',per_area:'按面积配置：每 '+r.coverage+'㎡ 1 件'+(r.min?'，至少 '+r.min+' 件':''),perimeter:m.unit==='㎡'?'按周长：高 '+r.height+' 米':'按周长：每 '+r.spacing+' 米 1 件'+(r.min?'，至少 '+r.min+' 件':''),fixed:'每区域固定 '+(r.qty||1)+' 件',manual:'不自动测算'};return t[r.type]||'不自动测算';};
let zones=null;
async function drawEstimate(pane){await loadRefs();zones=zones||[{code:'A',name:'入口签到区',length:'12',width:'8',area:'',materials:['迎宾地毯','导视牌','签到台','彩印横幅']}];
 const est=S.materials.filter(m=>m.active&&m.rule?.type&&m.rule.type!=='manual');const out=h('div',{id:'estimate-result'});
 const zoneBox=h('div',{class:'zones'});const name=h('input',{id:'est-name',value:'面积测算报价','aria-label':'报价名称'});
 function drawZones(){zoneBox.replaceChildren(...zones.map((z,i)=>{const f=(k,label,w)=>h('label',{},label,h('input',{value:z[k]||'',style:'width:'+w,'data-zone-field':k,oninput:e=>{z[k]=e.target.value;}}));
  return h('fieldset',{class:'zone'},h('legend',{},'区域 '+(i+1)),h('div',{class:'zone-row'},f('code','编号','60px'),f('name','名称','140px'),f('length','长（米）','80px'),f('width','宽（米）','80px'),f('area','或面积（㎡）','90px'),h('button',{onclick:()=>{zones.splice(i,1);drawZones();}},'删除区域')),
   h('div',{class:'zone-mats'},est.map(m=>h('label',{class:'chk',title:ruleText(m)},h('input',{type:'checkbox',checked:z.materials.includes(m.name),onchange:e=>{z.materials=e.target.checked?[...z.materials,m.name]:z.materials.filter(x=>x!==m.name);}}),' '+m.name+'（'+ruleText(m)+'）'))));}));}
 drawZones();
 pane.replaceChildren(h('div',{class:'section-head'},h('h2',{},'按面积测算物料数量'),h('div',{},h('button',{onclick:()=>{zones.push({code:String.fromCharCode(65+zones.length),name:'',length:'',width:'',area:'',materials:[]});drawZones();}},'＋新增区域'),h('button',{class:'primary',id:'run-estimate',onclick:run},'测算并计价'))),
  h('p',{class:'muted'},'填写各区域的长和宽（或只填面积），勾选需要的物料。数量按物料库中的测算规则和公司参数（默认损耗率 '+S.params.data.defaultLoss+'%、服务费率 '+S.params.data.serviceFeeRate+'%、运输费 '+S.params.data.transportFee+' 元、税点 '+S.params.data.taxRate+'%）计算；不自动测算的物料可在报价编辑中手动添加。'),
  h('label',{},'报价名称 ',name),zoneBox,out);
 async function run(){try{const r=await api('POST','/estimate',{zones,name:name.value});
  const pts=table(['点位','物料','宽／米','高／米','数量','单价','行金额'],r.points.map(p=>{const idx=r.quote?r.quote.doc.items.findIndex(i=>i.pointId===p.id):-1;const line=r.quote?.result.lines.find(l=>l.index===idx);const m=S.materials.find(x=>x.name===p.material);return h('tr',{},h('td',{},p.id),h('td',{},p.material),h('td',{},p.width||'—'),h('td',{},p.height||'—'),h('td',{class:'num'},p.qty),h('td',{class:'num'},m?.price+' / '+m?.unit),h('td',{class:'num'},line?.amount??'—'));}));
  const t=r.quote?.result.totals;
  put(out,h('h3',{},'测算过程'),h('ul',{class:'est-notes'},r.notes.map(n=>h('li',{},n))),r.errors.length?h('ul',{class:'est-errors'},r.errors.map(n=>h('li',{class:'error'},n))):null,pts,
   r.quote?h('div',{class:'est-total'},h('p',{},'物料小计 '+r.quote.subtotal+' 元'+r.quote.fees.map(f=>'；'+f.name+' '+f.price+' 元（'+f.note+'）').join('')),h('p',{class:'big'},'未税 '+t.net+' ＋ 税 '+t.tax+' ＝ 价税合计 '+t.total+' 元'),h('p',{},'大写：'+t.upper+'（公司参数第 '+r.paramsVersion+' 版）'),
    can('quotes.edit')?h('button',{class:'primary',id:'est-open',onclick:()=>{S.current={id:null,title:name.value,client:'',zones:structuredClone(zones)};App27.load(r.quote.doc,'已由面积测算生成报价，可继续修改后保存到服务器。');go('editor');}},'打开为报价并编辑'):null):null);}catch(e){note('测算失败：'+e.message,true);}}}
// ---------- materials ----------
async function drawMaterials(pane){await loadRefs();const edit=can('materials.edit'),ai=can('ai.run');
 const rows=S.materials.map(m=>h('tr',{class:m.active?'':'inactive'},h('td',{},m.name),h('td',{},m.unit),h('td',{class:'num'},m.price),h('td',{},m.category),h('td',{},m.spec),h('td',{},ruleText(m)),h('td',{},m.source),h('td',{},fmtTime(m.updatedAt)),
  h('td',{},edit?h('button',{onclick:()=>materialForm(pane,m)},'编辑'):null,h('button',{onclick:()=>materialHistory(pane,m)},'变更记录'),ai?h('button',{onclick:()=>aiForm(pane,m),disabled:!S.ai?.ready,title:S.ai?.ready?'':'AI 接口尚未配置'},S.ai?.mode==='search'?'AI 检索近一年报价':'AI 读取报价网页'):null)));
 pane.replaceChildren(h('div',{class:'section-head'},h('h2',{},'物料库'),edit?h('button',{class:'primary',onclick:()=>materialForm(pane,null)},'＋新增物料'):null),
  h('p',{class:'muted'},'单价为本公司报价单价，报价编辑和面积测算都引用这里。示例物料与价格均为模拟资料。'+(edit?'':'当前角色只能查看。')),h('div',{id:'material-form'}),table(['物料','单位','单价（元）','分类','规格','测算规则','来源','更新时间','操作'],rows));}
function materialForm(pane,m){const box=$('material-form');const v={name:'',unit:'件',price:'',category:'',spec:'',specWidth:'',specHeight:'',rule:{type:'manual'},active:true,...structuredClone(m||{})};
 const inp=(k,label,obj=v,w='110px')=>h('label',{},label,h('input',{value:obj[k]??'',style:'width:'+w,'data-mf':k,oninput:e=>{obj[k]=e.target.value;}}));
 const ruleBox=h('div',{class:'rule-box'});const drawRule=()=>{const r=v.rule;const f={cover:[['rollWidth','卷宽（米，空则用区域长）'],['loss','损耗率 %（空则用默认）']],per_area:[['coverage','每件覆盖面积 ㎡'],['min','最少数量']],perimeter:v.unit==='㎡'?[['height','高度（米）']]:[['spacing','间距（米）'],['min','最少数量']],fixed:[['qty','每区域数量']],manual:[]}[r.type]||[];ruleBox.replaceChildren(...f.map(([k,l])=>inp(k,l,r,'90px')));};
 const unit=h('select',{'data-mf':'unit',onchange:e=>{v.unit=e.target.value;drawRule();}},['㎡','件'].map(u=>h('option',{value:u,selected:v.unit===u},u)));
 const type=h('select',{'data-mf':'rule',onchange:e=>{v.rule={type:e.target.value};drawRule();}},Object.entries(S.rules).map(([k,t])=>h('option',{value:k,selected:v.rule.type===k,title:t},t.split('：')[0])));
 const reason=h('input',{placeholder:'修改原因（记录在变更记录中）',style:'width:260px','data-mf':'reason'});const active=h('input',{type:'checkbox',checked:v.active!==false});
 drawRule();
 box.replaceChildren(h('section',{class:'form-card'},h('h3',{},m?'编辑物料：'+m.name:'新增物料'),h('div',{class:'form-row'},inp('name','名称',v,'150px'),h('label',{},'单位',unit),inp('price','单价（元）'),inp('category','分类'),inp('spec','规格说明',v,'150px'),inp('specWidth','件规格宽（米）',v,'70px'),inp('specHeight','件规格高（米）',v,'70px')),
  h('div',{class:'form-row'},h('label',{},'测算规则',type),ruleBox,h('label',{class:'chk'},active,' 启用')),h('div',{class:'form-row'},m?reason:null,h('button',{class:'primary',id:'mf-save',onclick:async()=>{try{const body={...v,active:active.checked,reason:reason.value};await api(m?'PUT':'POST',m?'/materials/'+m.id:'/materials',body);note('物料已保存，变更已记录。');drawMaterials(pane);}catch(e){note('未保存：'+e.message,true);}}},'保存'),h('button',{onclick:()=>box.replaceChildren()},'取消'))));box.scrollIntoView({block:'nearest'});}
async function materialHistory(pane,m){const hist=await api('GET','/materials/'+m.id+'/history');$('material-form').replaceChildren(h('section',{class:'form-card'},h('h3',{},'变更记录：'+m.name),
 table(['时间','操作人','原因','单价变化','测算规则'],hist.map(x=>h('tr',{},h('td',{},fmtTime(x.at)),h('td',{},x.by||''),h('td',{},x.reason||''),h('td',{},(x.before?x.before.price+' → ':'')+x.after.price),h('td',{},x.after.rule?ruleText({...x.after}):'')))),h('button',{onclick:()=>$('material-form').replaceChildren()},'关闭')));}
function aiForm(pane,m){const box=$('material-form');const ta=h('textarea',{id:'ai-urls',rows:4,style:'width:720px;font:inherit',placeholder:'每行一个公开报价网页网址（最多 5 个），例如供应商报价页、电商商品页或采购公告'});
 put(box,h('section',{class:'form-card'},h('h3',{},'AI 价格参考：'+m.name+'（现价 '+m.price+' 元/'+m.unit+'）'),h('p',{class:'muted'},S.ai?.mode==='search'?'由模型联网检索；网址可留空。':'服务器读取这些网页的文字，由 AI 摘出价格、单位、日期和规格。只保留价格和原文句子都能在网页中找到、且日期在一年内的结果；参考价须人工确认采纳后才会改单价。'),ta,
  h('div',{class:'form-row'},h('button',{class:'primary',id:'ai-run',onclick:()=>runAI(pane,m,ta.value.split(/\s+/).filter(Boolean))},'开始读取'),h('button',{onclick:()=>box.replaceChildren()},'取消'))));ta.focus();}
async function runAI(pane,m,urls){note('正在读取并分析“'+m.name+'”的报价网页，约需几十秒…');try{const r=await api('POST','/materials/'+m.id+'/price-refs',{urls});note('完成：保留 '+r.items.length+' 条可核实的参考，剔除 '+r.rejected.length+' 条。采纳前单价不会改变。');go('ai');}catch(e){note('失败：'+e.message,true);}}
// ---------- company parameters ----------
async function drawParams(pane){await loadRefs();const edit=can('params.edit');const data=structuredClone(S.params.data);const fields=S.params.fields;const hist=await api('GET','/params/history');
 const form=h('div',{class:'form-grid'},Object.entries(fields).map(([k,f])=>h('label',{},f.label,f.type==='enum'?h('select',{disabled:!edit,'data-param':k,onchange:e=>{data[k]=e.target.value;}},f.values.map(x=>h('option',{value:x,selected:data[k]===x},x==='exclusive'?'未税单价，另加税':'含税单价，拆分税额'))):h('input',{value:data[k]??'',disabled:!edit,'data-param':k,oninput:e=>{data[k]=e.target.value;}}))));
 const noteIn=h('input',{placeholder:'调整说明（选填）',style:'width:280px'});
 const diff=(a,b)=>Object.keys(fields).filter(k=>a&&String(a[k])!==String(b[k])).map(k=>fields[k].label+' '+a[k]+'→'+b[k]).join('；');
 pane.replaceChildren(h('div',{class:'section-head'},h('h2',{},'公司参数（第 '+S.params.version+' 版）')),h('p',{class:'muted'},'税点、计税口径、损耗率、服务费率和运输费会用于面积测算和“套用最新物料库与公司参数”。每次保存生成新版本，已保存的报价记录当时使用的版本。'),form,
  edit?h('div',{class:'form-row'},noteIn,h('button',{class:'primary',id:'params-save',onclick:async()=>{try{const r=await api('PUT','/params',{data,note:noteIn.value});S.params={...S.params,...r};note('已保存为第 '+r.version+' 版公司参数。');drawParams(pane);}catch(e){note('未保存：'+e.message,true);}}},'保存为新版本')):h('p',{class:'muted'},'当前角色只能查看。'),
  h('h3',{},'历史版本'),table(['版本','时间','操作人','说明','改动'],hist.map((x,i)=>h('tr',{},h('td',{},'第 '+x.version+' 版'),h('td',{},fmtTime(x.at)),h('td',{},x.by||''),h('td',{},x.note||''),h('td',{},hist[i+1]?diff(hist[i+1].data,x.data)||'无改动':'初始')))));}
// ---------- AI references ----------
async function drawAI(pane){const refs=await api('GET','/price-refs');const decide=can('ai.decide');
 const cards=refs.map(r=>{const price=h('input',{placeholder:'采纳单价',style:'width:90px','aria-label':'采纳单价'});
  return h('section',{class:'form-card ai-ref'},h('h3',{},r.material+'（现价 '+r.currentPrice+' 元/'+r.unit+'）· '+{pending:'待确认',adopted:'已采纳',rejected:'已忽略'}[r.status]),h('p',{class:'muted'},'检索 #'+r.id+' · '+fmtTime(r.at)+' · '+(r.by||'')+' · 模型 '+(r.model||'')+(r.summary?' · '+r.summary:'')),
   table(['来源','价格','单位','日期','规格／条件','网页原文'],r.items.map(i=>h('tr',{},h('td',{},h('a',{href:i.url,target:'_blank',rel:'noopener noreferrer'},i.title||i.url)),h('td',{class:'num'},i.price),h('td',{},i.unit),h('td',{},i.date),h('td',{},[i.region,i.spec,i.note].filter(Boolean).join('；')),h('td',{class:'detail'},i.evidence||i.link||'')))),
   r.rejected.length?h('details',{},h('summary',{},'已剔除 '+r.rejected.length+' 条（原文找不到、无日期、超过一年或网页无法读取）'),h('ul',{},r.rejected.map(i=>h('li',{},(i.title||'未命名')+'：'+i.reason)))):null,
   decide&&r.status==='pending'?h('div',{class:'form-row'},price,h('button',{class:'primary',onclick:async()=>{try{await api('POST','/price-refs/'+r.id+'/adopt',{price:price.value});note('已采纳：'+r.material+' 单价改为 '+price.value+' 元，变更已记录。');drawAI(pane);}catch(e){note(e.message,true);}}},'人工确认采纳'),h('button',{onclick:async()=>{await api('POST','/price-refs/'+r.id+'/reject',{});drawAI(pane);}},'忽略')):null);});
 pane.replaceChildren(h('div',{class:'section-head'},h('h2',{},'AI 价格参考')),h('p',{class:'muted'},(S.ai?.ready?'已接入模型 '+S.ai.model+'。':'AI 接口尚未配置。')+(S.ai?.mode==='search'?'在物料库按“AI 检索近一年报价”发起。':'在物料库按“AI 读取报价网页”发起：填写公开报价网页，服务器读取后由 AI 摘出报价。')+'只保留能在原网页核实、且日期在一年内的结果；参考价不会自动改动物料单价，须报价主管人工确认采纳。'),...(cards.length?cards:[h('p',{class:'muted'},'暂无检索记录。')]));}
// ---------- users ----------
const PERM_NAMES={'users.manage':'管理账号与权限','params.edit':'调整公司参数','materials.edit':'维护物料库','ai.run':'发起 AI 检索','ai.decide':'采纳 AI 参考价','quotes.edit':'建立和修改报价','quotes.all':'查看全部报价','audit.read':'查看操作记录'};
async function drawUsers(pane){const users=await api('GET','/users');
 const matrix=table(['权限',...Object.values(S.roles)],Object.entries(PERM_NAMES).map(([k,n])=>h('tr',{},h('td',{},n),...Object.keys(S.roles).map(r=>h('td',{class:'center'},S.matrix[r].includes(k)?'✓':'')))));
 const rows=users.map(u=>{const role=h('select',{},Object.entries(S.roles).map(([k,n])=>h('option',{value:k,selected:u.role===k},n)));const act=h('input',{type:'checkbox',checked:u.active});const pw=h('input',{type:'password',placeholder:'重设密码（选填）',autocomplete:'new-password'});
  return h('tr',{},h('td',{},u.username),h('td',{},u.display),h('td',{},role),h('td',{class:'center'},act),h('td',{},pw),h('td',{},h('button',{onclick:async()=>{try{await api('PUT','/users/'+u.id,{role:role.value,active:act.checked,password:pw.value||undefined});note('账号 '+u.username+' 已更新。');drawUsers(pane);}catch(e){note(e.message,true);}}},'保存')));});
 const nu={username:'',display:'',role:'estimator',password:''};
 pane.replaceChildren(h('div',{class:'section-head'},h('h2',{},'账号与权限')),h('h3',{},'角色权限'),matrix,h('h3',{},'账号'),table(['账号','名称','角色','启用','密码',''],rows),
  h('section',{class:'form-card'},h('h3',{},'新增账号'),h('div',{class:'form-row'},h('label',{},'账号',h('input',{oninput:e=>nu.username=e.target.value})),h('label',{},'名称',h('input',{oninput:e=>nu.display=e.target.value})),h('label',{},'角色',h('select',{onchange:e=>nu.role=e.target.value},Object.entries(S.roles).map(([k,n])=>h('option',{value:k,selected:k==='estimator'},n)))),h('label',{},'初始密码（至少 10 位）',h('input',{type:'password',autocomplete:'new-password',oninput:e=>nu.password=e.target.value})),
   h('button',{class:'primary',onclick:async()=>{try{await api('POST','/users',nu);note('已新增账号 '+nu.username+'。');drawUsers(pane);}catch(e){note(e.message,true);}}},'新增'))));}
// ---------- audit ----------
const ACTIONS={'login':'登录','login.fail':'登录失败','logout':'退出','params.update':'调整公司参数','material.create':'新增物料','material.update':'修改物料','quote.create':'新建报价','quote.version':'保存报价新版本','ai.lookup':'AI 检索','ai.fail':'AI 检索失败','ai.adopt':'采纳 AI 参考价','ai.reject':'忽略 AI 参考','user.create':'新增账号','user.update':'修改账号'};
async function drawAudit(pane){const log=await api('GET','/audit');pane.replaceChildren(h('div',{class:'section-head'},h('h2',{},'操作记录')),h('p',{class:'muted'},'最近 200 条。'),
 table(['时间','操作人','操作','对象','详情'],log.map(a=>h('tr',{},h('td',{},fmtTime(a.at)),h('td',{},a.by||''),h('td',{},ACTIONS[a.action]||a.action),h('td',{},a.target||''),h('td',{class:'detail'},a.detail?JSON.stringify(a.detail):'')))));}
window.Console27={state:()=>({me:S.me,current:S.current,tab:S.tab}),go};
boot();
})();
