(function(root){
'use strict';
const Core=typeof module!=='undefined'?require('./core.js'):root.QuoteCore;
const FORMAT='saig27-quote',VERSION=2,KEY='saig:jiangan-fengniao:material-quote-audit:v2:draft',LEGACY_KEY='saig:jiangan-fengniao:material-quote-audit:v1:draft',MAX_BYTES=1000000;
const F={prices:['material','unit','price'],points:['id','material','width','height','qty'],items:['pointId','material','unit','width','height','qty','price','claimedAmount']};
function blank(){return {name:'未命名报价',taxMode:'exclusive',taxRate:'',referenceTaxRate:'',claimedTax:'',claimedTotal:'',claimedUpper:'',prices:[],points:[],items:[]};}
function string(v,key){if(v==null)return '';if(!['string','number'].includes(typeof v)||typeof v==='number'&&!Number.isFinite(v))throw Error(key+' 必须是文字或有限数值');const s=String(v).trim();if(s.length>200)throw Error(key+' 不得超过200字');return s;}
function normalize(input){
 if(!input||typeof input!=='object'||Array.isArray(input))throw Error('不是有效报价对象');
 const d=blank();for(const key of ['name','taxMode','taxRate','referenceTaxRate','claimedTax','claimedTotal','claimedUpper'])d[key]=string(input[key],key);
 if(!['exclusive','inclusive'].includes(d.taxMode))throw Error('税价口径只支持exclusive或inclusive');
 for(const [table,fields]of Object.entries(F)){
  if(!Array.isArray(input[table]))throw Error(table+' 必须为数组');if(input[table].length>500)throw Error('每张表最多500行');
  d[table]=input[table].map((row,i)=>{if(!row||typeof row!=='object'||Array.isArray(row))throw Error(table+' 第'+(i+1)+'行结构错误');const out={};for(const key of fields)out[key]=string(row[key],table+'.'+key);if(Object.hasOwn(out,'unit'))out.unit=({'m²':'㎡','m2':'㎡','m^2':'㎡','平方米':'㎡'})[out.unit.toLowerCase()]||out.unit;return out;});
 }
 if(new TextEncoder().encode(JSON.stringify(d)).length>MAX_BYTES)throw Error('报价超过1 MB上限');return d;
}
function parse(text){if(new TextEncoder().encode(text).length>MAX_BYTES)throw Error('JSON文件超过1 MB');let p;try{p=JSON.parse(text);}catch{throw Error('JSON格式损坏，未载入');}if(p?.format!==undefined){if(p.format!==FORMAT||![1,VERSION].includes(p.schemaVersion))throw Error('不支持此文件类型或版本');return normalize(p.quote);}return normalize(p);}
function backup(d){return JSON.stringify({format:FORMAT,schemaVersion:VERSION,exportedAt:new Date().toISOString(),quote:normalize(d)},null,2);}
function analyze(d){
 const r=Core.audit(d,{requireClaims:false});let supplied=0;for(const row of d.items)if(String(row.claimedAmount??'').trim())supplied++;for(const k of ['claimedTax','claimedTotal','claimedUpper'])if(String(d[k]??'').trim())supplied++;
 return {...r,comparison:{supplied,total:d.items.length+3,complete:supplied===d.items.length+3}};
}
function generate(d){
 if(!d.prices.length||!d.points.length)throw Error('请先填写价目表和点位需求');
 const byMaterial=new Map(d.prices.map(p=>[p.material,p]));
 const items=d.points.map(p=>({pointId:p.id,material:p.material,unit:byMaterial.get(p.material)?.unit??'',width:p.width,height:p.height,qty:p.qty,price:byMaterial.get(p.material)?.price??'',claimedAmount:''}));
 const candidate={...d,items,claimedTax:'',claimedTotal:'',claimedUpper:''};const r=analyze(candidate);if(!r.valid)throw Error('生成前请修正依据或税点：'+r.issues.filter(x=>x.code==='INVALID').map(x=>x.where+' '+x.message).join('；'));return candidate;
}
function readKey(storage,key,legacy){const raw=storage.getItem(key);if(!raw)return null;let s;try{s=JSON.parse(raw);}catch{throw Error('本机草稿损坏；页面资料未受影响，请用JSON备份恢复');}if(s.format!=='saig27-local'||![1,2].includes(s.schemaVersion)||typeof s.revision!=='string'||typeof s.savedAt!=='string')throw Error('本机草稿版本或结构不支持');return {...s,legacy,current:normalize(s.current),previous:s.previous?normalize(s.previous):null};}
// Reads this version's draft; if none exists yet, offers the r1 draft read-only. Nothing here writes the r1 key.
function readStore(storage){return readKey(storage,KEY,false)??readKey(storage,LEGACY_KEY,true);}
function saveStore(storage,d,expectedRevision){const old=readStore(storage);if((old?.revision??null)!==expectedRevision)throw Error('另一个页面已更新草稿。请先导出当前JSON，再恢复最新草稿，避免覆盖他人修改');const s={format:'saig27-local',schemaVersion:2,revision:Date.now()+'-'+Math.random().toString(36).slice(2),savedAt:new Date().toISOString(),current:normalize(d),previous:old?.current??null};storage.setItem(KEY,JSON.stringify(s));return s;}
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function csvCell(v){let s=String(v??'');if(/^[\s]*[=+@-]/.test(s)||/^[\t\r\n]/.test(s))s="'"+s;return '"'+s.replace(/"/g,'""')+'"';}
function csv(d,r){const rows=[['报价名称',d.name],['口径',d.taxMode==='exclusive'?'未税单价':'含税单价'],['税点%',d.taxRate],['约定税点%',d.referenceTaxRate||'未设置'],['税点核验',r.taxRateCheck?.message??''],['点位','物料','单位','宽(m)','高(m)','数量','单价(元)','原填金额','面积(㎡)','重算金额']];d.items.forEach((x,i)=>{const l=r.lines.find(y=>y.index===i);rows.push([x.pointId,x.material,x.unit,x.width,x.height,x.qty,x.price,x.claimedAmount,l?.area??'',l?.amount??'无效']);});rows.push([],['未税',r.totals?.net??'不可计算'],['税额',r.totals?.tax??'不可计算'],['合计',r.totals?.total??'不可计算'],['大写',r.totals?.upper??'不可计算'],['原填比对',r.comparison.supplied+'/'+r.comparison.total],...(r.notes||[]).map(n=>['说明',n]),['提示数量',String(r.issues.length)]);for(const x of r.issues)rows.push([x.code,x.where,x.message]);return '\uFEFF'+rows.map(row=>row.map(csvCell).join(',')).join('\r\n');}
function report(d,r){return '<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'; base-uri \'none\'; form-action \'none\'"><title>报价核对报告</title><style>body{font:15px/1.7 system-ui;color:#20354b;max-width:1100px;margin:35px auto}table{width:100%;border-collapse:collapse}td,th{border:1px solid #ddd;padding:8px;text-align:left}h1{font-size:25px}.note{color:#52677a}@media print{body{margin:0}tr{break-inside:avoid}}</style><h1>'+esc(d.name||'未命名报价')+'｜核对报告</h1><p>'+esc(new Date().toISOString())+'</p><p>口径：'+(d.taxMode==='exclusive'?'未税单价':'含税单价')+'；税点 '+esc(d.taxRate)+'%。币种人民币。</p><p>税点核验：'+esc(r.taxRateCheck?.message??'—')+'</p><table><tr><th>点位</th><th>物料</th><th>尺寸/数量</th><th>单价</th><th>原填金额</th><th>重算金额</th></tr>'+d.items.map((x,i)=>'<tr><td>'+esc(x.pointId)+'</td><td>'+esc(x.material)+' ('+esc(x.unit)+')</td><td>'+esc(x.unit==='㎡'?x.width+'×'+x.height+'m / '+x.qty:x.qty)+'</td><td>'+esc(x.price)+'</td><td>'+esc(x.claimedAmount||'未填')+'</td><td>'+esc(r.lines.find(l=>l.index===i)?.amount??'无效')+'</td></tr>').join('')+'</table><h2>重算结果</h2><p>未税 '+esc(r.totals?.net??'—')+'；税额 '+esc(r.totals?.tax??'—')+'；合计 '+esc(r.totals?.total??'—')+'</p><p>'+esc(r.totals?.upper??'输入错误，无法汇总')+'</p>'+(r.notes||[]).map(n=>'<p>'+esc(n)+'</p>').join('')+'<p>已填原值 '+r.comparison.supplied+'/'+r.comparison.total+' 项；未填项未比对。提示 '+r.issues.length+' 项。</p><ul>'+r.issues.map(x=>'<li>'+esc(x.where+'：'+x.message)+'</li>').join('')+'</ul><p class="note">面积=宽×高；㎡行=面积×数量×单价，件行=数量×单价。面积不先取整。逐行四舍五入到分再求和；汇总税额四舍五入到分。大写只核对金额是否一致，不判定书写格式是否合规；如用于填制会计凭证，书写要求见财政部《会计基础工作规范》第五十二条。原填值与重算值独立保留。提示数不等于独立错误数；无提示不等于正式验收。完整依据及可恢复数据见同时导出的JSON备份。</p></html>';}
const api={FORMAT,VERSION,KEY,LEGACY_KEY,MAX_BYTES,F,blank,normalize,parse,backup,analyze,generate,readStore,saveStore,csv,report,esc,csvCell};if(typeof module!=='undefined')module.exports=api;else root.QuoteModel=api;
})(typeof globalThis!=='undefined'?globalThis:this);
