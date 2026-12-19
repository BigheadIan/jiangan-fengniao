// Import dialog: read a local file or pasted cells, preview + map + validate, then apply only after confirmation.
// Shares page state with ui.js (doc, result, render, recalc, status, ask, dirtyState, download).
const QI=QuoteImport;
let imp=null,undoDoc=null,undoLabel='';
const FIELD_ORDER={prices:['material','unit','price'],points:['id','material','size','width','height','qty'],items:['pointId','material','unit','size','width','height','qty','price','claimedAmount']};
const MODES={prices:[['append','新增到现有物料表：同名物料保留原单位和单价，冲突逐项列出'],['update','同名物料按导入内容更新单位和单价（逐项列出旧值→新值）'],['replace','用导入内容替换整张物料表']],points:[['append','新增到现有点位需求：编号相同的保留原值，冲突逐项列出'],['replace','用导入内容替换整张点位需求']],items:[['replace','替换当前报价明细；物料表与点位需求不变']]};
const SUMMARY_LABEL={claimedTax:'原填税额',claimedTotal:'原填合计',claimedUpper:'原填大写',taxRate:'报价税点',subtotal:'文件未税合计（仅对照）'};
function el(tag,props={},...kids){const e=document.createElement(tag);for(const [k,v]of Object.entries(props)){if(k==='class')e.className=v;else if(k in e)e[k]=v;else e.setAttribute(k,v);}for(const k of kids)e.append(k);return e;}
function impStatus(text,error=false){const p=$('import-file-info');p.textContent=text;p.classList.toggle('error',error);}
function resetImport(){imp=null;$('import-setup').hidden=true;$('import-apply').disabled=true;$('import-preview').replaceChildren();$('import-paste').value='';$('import-file').value='';impStatus('请选择 xlsx／csv 文件，或粘贴从 Excel 复制的表格（含表头）。');}
async function openSource(src,label){
 const sheets=[];for(let i=0;i<src.book.sheets.length&&i<30;i++){try{const s=await src.book.sheet(i);sheets.push({...src.book.sheets[i],grid:s.grid,merged:s.merged,guess:QI.detect(s.grid)});}catch(e){sheets.push({...src.book.sheets[i],error:e.message});}}
 if(!sheets.some(s=>s.grid))throw Error(sheets[0]?.error||'没有可读取的工作表');
 imp={src,label,sheets,sheet:0};
 // Suggested order: material table, then point list, then quote.
 const want=!doc.prices.length?'prices':!doc.points.length?'points':'items';
 const ok=sheets.map((s,i)=>({s,i})).filter(x=>x.s.grid&&!x.s.hidden&&x.s.guess.score>=2);
 const pickSheet=(ok.find(x=>x.s.guess.target===want)||ok.sort((a,b)=>b.s.guess.score-a.s.guess.score)[0]||{i:sheets.findIndex(s=>s.grid)}).i;
 const sel=$('import-sheet');sel.replaceChildren(...sheets.map((s,i)=>el('option',{value:String(i),disabled:!s.grid,textContent:s.name+(s.hidden?'（隐藏）':'')+(s.error?'（无法读取：'+s.error+'）':s.grid&&s.guess.score>=2?'　· 看起来像'+QI.TARGETS[s.guess.target].label:'')})));
 sel.value=String(pickSheet);chooseSheet(pickSheet,true);
 $('import-setup').hidden=false;
 impStatus(label+(src.format==='xlsx'?' · Excel 工作簿，共 '+src.book.sheets.length+' 张表':src.format==='csv'?' · 文本表格（编码 '+src.encoding+'，分隔符 '+src.separator+'）':' · 粘贴内容（分隔符 '+src.separator+'）')+'。建议顺序：物料表 → 点位需求 → 报价明细。');
}
function chooseSheet(i,auto){const s=imp.sheets[i];imp.sheet=i;imp.grid=s.grid;const g=s.guess;imp.header=g.header;imp.target=g.score>=2?g.target:(imp.target||'items');$('import-target').value=imp.target;$('import-header').value=String(imp.header+1);remap();}
function remap(){const a=QI.autoMap(imp.grid,imp.header,imp.target);imp.map=a.map;imp.dimUnit=a.dimUnit||'m';imp.taxMode=a.taxMode;imp.notes=a.notes||[];$('import-dim').value=imp.dimUnit;imp.mode=MODES[imp.target][0][0];drawMap();restage();}
function drawMap(){
 const cols=QI.columns(imp.grid,imp.header),fields=QI.TARGETS[imp.target].fields,box=$('import-map');box.replaceChildren();
 for(const key of FIELD_ORDER[imp.target]){const f=fields[key];const sel=el('select',{'data-field':key,'aria-label':'对应列：'+f.label});sel.append(el('option',{value:'',textContent:'（不导入）'}));for(const c of cols)sel.append(el('option',{value:String(c.index),textContent:c.name+' · '+(c.header||'（无表头）')}));sel.value=imp.map[key]==null?'':String(imp.map[key]);sel.onchange=()=>{if(sel.value==='')delete imp.map[key];else{for(const [k,v]of Object.entries(imp.map))if(v===Number(sel.value)&&k!==key)delete imp.map[k];imp.map[key]=Number(sel.value);}drawMap();restage();};
  box.append(el('label',{},f.label+(f.req&&!(key==='unit'&&imp.target==='items')?' *':''),sel));}
}
function restage(){
 imp.staged=QI.stage(imp.grid,{target:imp.target,header:imp.header,map:imp.map,dimUnit:$('import-dim').value,priceTable:doc.prices});
 const st=imp.staged,notes=$('import-notes');notes.replaceChildren();
 for(const n of [...imp.notes,...st.mapErrors])notes.append(el('p',{class:st.mapErrors.includes(n)?'issue':'note',textContent:n}));
 const units=Object.entries(st.stats.units);if(units.length)notes.append(el('p',{class:'note',textContent:'计价单位：'+units.map(([a,b])=>a+'→'+b).join('、')+'（按件计价＝数量×单价；按㎡计价＝宽×高×数量×单价）'}));
 if(st.stats.formula)notes.append(el('p',{class:'note',textContent:st.stats.formula+' 个单元格是公式，读取的是文件保存的计算结果；本工具不执行 Excel 公式，会按导入的数值重新核算。'}));
 if(st.stats.merged)notes.append(el('p',{class:'note',textContent:st.stats.merged+' 个单元格取自合并单元格的左上值。'}));
 // mode
 const modeBox=$('import-mode');modeBox.replaceChildren();const existing=doc[imp.target].length;
 modeBox.append(el('p',{class:'muted',textContent:'当前页面'+QI.TARGETS[imp.target].label+'：'+existing+' 行。'+(existing?'':'（目前为空，直接导入）')}));
 if(existing)for(const [v,text]of MODES[imp.target]){const r=el('input',{type:'radio',name:'import-mode',value:v,checked:imp.mode===v});r.onchange=()=>{imp.mode=v;};modeBox.append(el('label',{class:'radio'},r,' '+text));}
 // summary (quote only)
 const sb=$('import-summary');sb.replaceChildren();sb.hidden=imp.target!=='items';
 if(imp.target==='items'){
  const list=Object.entries(st.summary);
  sb.append(el('p',{textContent:list.length?'表格下方识别到的汇总：':'没有识别到合计、税额、税点或大写；导入后这些原填值会留空，只做重算。'}));
  for(const [k,s]of list)sb.append(el('p',{class:s.error?'issue':'note',textContent:(SUMMARY_LABEL[k]||k)+'：'+(s.value||'（空）')+'　← 第 '+s.source+' 行“'+s.label+'”'+(s.error?'　'+s.error:s.warn?'　'+s.warn:'')}));
  const use=el('input',{type:'checkbox',id:'import-use-summary',checked:true});sb.append(el('label',{class:'radio'},use,' 把识别到的税点、原填税额、合计、大写一并带入（不勾选则留空）'));
  const tm=el('select',{id:'import-taxmode'});for(const [v,t]of [['','保持当前：'+(doc.taxMode==='exclusive'?'未税单价':'含税单价')],['exclusive','未税单价，另加税'],['inclusive','含税单价，拆出税']])tm.append(el('option',{value:v,textContent:t}));tm.value=imp.taxMode&&imp.taxMode!==doc.taxMode?imp.taxMode:'';
  sb.append(el('label',{},'计税口径'+(imp.taxMode?'（表头写的是'+(imp.taxMode==='exclusive'?'未税':'含税')+'单价）':''),tm));
  sb.append(el('label',{},'报价名称',el('input',{id:'import-name',maxLength:200,value:(imp.sheets[imp.sheet].name||'').replace(/^（.*）$/,'')||doc.name})));
 }
 // counts + preview
 const c=st.counts,sk=st.skipped;
 $('import-counts').textContent=`共 ${st.rows.length} 行数据：通过 ${c.ok}，有提示 ${c.warn}，错误 ${c.error}（默认不导入）。跳过空行 ${sk.blank}`+(sk.summary?`、汇总行 ${sk.summary}`:'')+(sk.afterTotal?`、合计之后的说明行 ${sk.afterTotal}`:'')+'。';
 const fields=FIELD_ORDER[imp.target].filter(k=>k!=='size'),tf=QI.TARGETS[imp.target].fields,t=$('import-preview');t.replaceChildren();
 t.append(el('thead',{},el('tr',{},el('th',{textContent:'源行'}),el('th',{textContent:'状态'}),...fields.map(k=>el('th',{textContent:tf[k].label.replace('（每行唯一）','')})),el('th',{textContent:'说明'}))));
 const body=el('tbody');for(const r of st.rows.slice(0,300))body.append(el('tr',{class:'lv-'+r.level},el('td',{textContent:String(r.source)}),el('td',{textContent:{ok:'通过',warn:'提示',error:'错误'}[r.level]}),...fields.map(k=>el('td',{textContent:r.row[k]??''})),el('td',{textContent:r.msgs.join('；')})));
 if(st.rows.length>300)body.append(el('tr',{},el('td',{colSpan:fields.length+3,textContent:'仅预览前 300 行；导入时处理全部 '+st.rows.length+' 行。'})));
 t.append(body);
 $('import-apply').disabled=!!st.mapErrors.length||!st.rows.length;
}
function describe(rep){
 const lab=QI.TARGETS[rep.target].label,lines=[];
 if(rep.target==='items'||rep.mode==='replace')lines.push(lab+'：原有 '+rep.replacedRows+' 行将替换为 '+rep.added+' 行。');
 else lines.push(lab+'：新增 '+rep.added+' 行'+(rep.updated.length?'，更新 '+rep.updated.length+' 行':'')+(rep.unchanged?'，相同 '+rep.unchanged+' 行':'')+(rep.conflicts.length?'，冲突 '+rep.conflicts.length+' 行（保留原值）':'')+'。');
 for(const u of rep.updated.slice(0,8))lines.push('  更新 '+u.key+'：'+u.from+' → '+u.to);
 for(const x of rep.conflicts.slice(0,8))lines.push('  冲突 '+x.key+'：现有 '+x.existing+'；文件 '+x.incoming);
 if(rep.updated.length>8||rep.conflicts.length>8)lines.push('  ……其余见导入后的状态说明');
 if(rep.excludedErrors)lines.push('有错误的 '+rep.excludedErrors+' 行不导入。');
 const names={claimedTax:'原填税额',claimedTotal:'原填合计',claimedUpper:'原填大写',taxRate:'报价税点',taxMode:'计税口径',name:'报价名称'};
 for(const [k,a,b]of rep.fields)lines.push(names[k]+'：'+(a||'（空）')+' → '+(b||'（空）'));
 lines.push('导入前的页面资料会保留，可按“撤销上次导入”还原。本机草稿不会自动改动。');
 return lines.join('\n');
}
$('import-table').onclick=()=>{resetImport();$('import-dialog').showModal();};
$('import-cancel').onclick=()=>{$('import-dialog').close();status('已取消导入，页面资料未改动。');};
$('import-dialog').addEventListener('cancel',()=>status('已取消导入，页面资料未改动。'));
$('import-file').onchange=async e=>{const f=e.target.files[0];if(!f)return;$('import-setup').hidden=true;$('import-apply').disabled=true;impStatus('正在读取 '+f.name+' …');try{if(f.size>QI.LIMIT.fileBytes)throw Error('文件超过 5 MB');const src=await QI.readFile(f.name,new Uint8Array(await f.arrayBuffer()));await openSource(src,f.name);}catch(err){imp=null;impStatus('未读取：'+err.message+'。页面资料没有改动。',true);}};
$('import-paste-go').onclick=async()=>{const text=$('import-paste').value;if(!text.trim()){impStatus('粘贴框是空的',true);return;}try{await openSource(QI.readPasted(text),'粘贴内容');}catch(err){impStatus('未读取：'+err.message,true);}};
$('import-sheet').onchange=()=>chooseSheet(Number($('import-sheet').value));
$('import-target').onchange=()=>{imp.target=$('import-target').value;remap();};
$('import-header').onchange=()=>{const n=Math.max(1,Math.min(50,Number($('import-header').value)||1));$('import-header').value=String(n);imp.header=n-1;remap();};
$('import-dim').onchange=()=>restage();
$('import-include-errors').onchange=()=>{};
$('import-apply').onclick=async()=>{
 try{const opts={mode:imp.mode,includeErrors:$('import-include-errors').checked,useSummary:imp.target==='items'?$('import-use-summary').checked:false,taxMode:imp.target==='items'?$('import-taxmode').value:'',name:imp.target==='items'?$('import-name').value.trim():''};
  const plan=QI.apply(doc,imp.staged,opts);
  if(!await ask('确认导入？',describe(plan.report)))return;
  undoDoc=structuredClone(doc);undoLabel=QI.TARGETS[imp.target].label;doc=plan.doc;dirtyState();render();$('undo-import').disabled=false;
  const sub=imp.staged.summary.subtotal;let extra='';if(imp.target==='items'&&sub&&result.totals){let same=false;try{same=QuoteCore.fixed(sub.value,2,'money')===QuoteCore.fixed(result.totals.net,2,'money');}catch{}extra=same?'文件未税合计 '+sub.value+' 与重算一致。':'注意：文件未税合计 '+sub.value+'，重算为 '+result.totals.net+'。';}
  const rep=plan.report;$('import-dialog').close();
  status('已导入'+undoLabel+'（'+(rep.target==='items'||rep.mode==='replace'?rep.added+' 行':'新增 '+rep.added+'，更新 '+rep.updated.length+'，冲突 '+rep.conflicts.length)+'）。'+(rep.conflicts.length?'冲突项保留原值：'+rep.conflicts.slice(0,20).map(x=>x.key).join('、')+'。':'')+extra+'请查看核算结果；需要时再保存到本机。');
 }catch(err){impStatus('未导入：'+err.message,true);}
};
$('undo-import').onclick=async()=>{if(!undoDoc)return;if(!await ask('撤销上次导入？','页面资料将还原到导入'+undoLabel+'之前的状态。导入后手动做的修改也会一起还原。'))return;doc=undoDoc;undoDoc=null;$('undo-import').disabled=true;dirtyState();render();status('已还原到导入前的页面资料。');};
$('export-xlsx').onclick=()=>{try{recalc();download('quote27-报价核对.xlsx',QI.quoteWorkbook(doc,result),'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');status('已生成 Excel：报价明细、物料表、点位需求、核对结果四张表。');}catch(e){status('导出失败：'+e.message,true);}};
$('template').onclick=()=>{download('quote27-导入模板.xlsx',QI.templateWorkbook(),'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');status('已生成导入模板（示例为虚构资料）。');};
window.App27.importState=()=>imp&&{target:imp.target,header:imp.header,map:{...imp.map},counts:imp.staged?.counts,summary:imp.staged?.summary,mapErrors:imp.staged?.mapErrors};
