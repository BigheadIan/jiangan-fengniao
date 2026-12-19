(function(root){
'use strict';
const MAX=99999999999999n;
const labels={width:'宽度',height:'高度',qty:'数量',price:'单价',claimedAmount:'原填金额',claimedTax:'原填税额',claimedTotal:'原填合计',taxRate:'税点',referenceTaxRate:'约定税点'};
// Field kinds decide which symbols are accepted. Anything else is rejected, never guessed.
const KIND={width:'length',height:'length',qty:'count',price:'money',claimedAmount:'money',claimedTax:'money',claimedTotal:'money',taxRate:'rate',referenceTaxRate:'rate'};
const SUFFIX={money:/^(?:人民币|RMB|CNY|[¥￥])?\s*(.*?)\s*(?:元)?$/i,rate:/^(.*?)\s*[%％]?$/,length:/^(.*?)\s*(?:m|M|米)?$/,count:/^(.*?)\s*(?:件|个|張|张|块|套|组|只|项|处|樘|面|幅)?$/};
function toHalf(s){return s.replace(/[０-９]/g,c=>String.fromCharCode(c.charCodeAt(0)-0xFEE0)).replace(/．/g,'.').replace(/，/g,',');}
// Returns canonical digit string or throws a field-specific reason.
function clean(v,kind){
 let s=toHalf(String(v??'').trim());
 if(!s)throw Error('未填写');
 if(kind&&SUFFIX[kind])s=s.replace(SUFFIX[kind],'$1').trim();
 if(s.includes(',')){
  if(!/^\d{1,3}(?:,\d{3})+(?:\.\d+)?$/.test(s))throw Error('千分位逗号位置不正确，请写成 2,369.10 或 2369.10');
  s=s.replace(/,/g,'');
 }
 if(/^-/.test(s))throw Error('不能为负数');
 if(!/^\d+(?:\.\d+)?$/.test(s))throw Error('无法识别为数字'+(kind==='count'?'（数量只接受数字或“件/个/张”等计数单位）':kind==='length'?'（尺寸以米为单位，可写 6 或 6m）':kind==='rate'?'（税点按百分数填写，如 6 或 6%）':'（金额可写 2369.10、2,369.10、¥2369.10 或 2369.10元）'));
 return s;
}
function fixed(v,d=2,kind){
 const s=clean(v,kind);
 const [a,b='']=s.split('.');
 if(a.length>12)throw Error('数值超出原型上限');
 if(b.length>d)throw Error('最多 '+d+' 位小数');
 const n=BigInt(a)*10n**BigInt(d)+BigInt(b.padEnd(d,'0'));
 if(n>MAX)throw Error('数值超出原型上限');return n;
}
const round=(n,d)=>(n+d/2n)/d;
const money=n=>(n/100n).toString()+'.'+(n%100n).toString().padStart(2,'0');
const pct=n=>{const s=money(n).replace(/\.?0+$/,'');return s+'%';};
const DIG='零壹贰叁肆伍陆柒捌玖',U4=['','拾','佰','仟'];
// Integer part as a list of tokens; {opt:true} marks a "零" that the rules allow to be written or omitted.
function intTokens(yuan){
 const secs=[Number(yuan/100000000n),Number(yuan/10000n%10000n),Number(yuan%10000n)],names=['亿','万',''];
 const out=[];let started=false,pending=false,prevEndsZero=false;
 secs.forEach((g,i)=>{
  if(!g){if(started)pending=true;return;}
  if(started){if(pending||g<1000)out.push({t:'零'});else if(prevEndsZero)out.push({t:'零',opt:true});}
  let txt='',zero=false;for(let k=3;k>=0;k--){const v=Math.floor(g/10**k)%10;if(v){if(zero)txt+='零';txt+=DIG[v]+U4[k];zero=false;}else if(txt)zero=true;}
  out.push({t:txt+names[i]});started=true;pending=false;prevEndsZero=g%10===0;
 });
 return out;
}
function expand(tokens){let list=[''];for(const x of tokens){if(Array.isArray(x)){const next=[];for(const s of list)for(const alt of x)next.push(s+alt);list=next;}else if(x.opt){list=list.flatMap(s=>[s,s+x.t]);}else list=list.map(s=>s+x.t);}return list;}
// Equivalent written forms of one amount that are not flagged (they follow 会计基础工作规范第五十二条 or common 票据填写规定).
// Accepting a form only means "same amount, no style hint"; it is not a compliance ruling for any specific voucher.
function upperVariants(n){
 if(typeof n!=='bigint'||n<0n||n>MAX)throw Error('金额超出 0–999999999999.99');
 const yuan=n/100n,j=Number(n%100n/10n),f=Number(n%10n);
 const head=yuan?[...intTokens(yuan),{t:'元'}]:[];
 if(!j&&!f)return expand(yuan?[...head,{t:'整'}]:[{t:'零元整'}]);
 const tail=[];
 if(j){if(yuan&&yuan%10n===0n)tail.push({t:'零',opt:true});tail.push({t:DIG[j]+'角'});if(f)tail.push({t:DIG[f]+'分'});else tail.push({t:'整',opt:true});}
 else{if(yuan)tail.push({t:'零'});tail.push({t:DIG[f]+'分'});}
 const forms=expand([...head,...tail]);
 if(!yuan){for(const s of [...forms]){forms.push('零元'+s);if(!j)forms.push('零元零'+s);}}
 return [...new Set(forms)];
}
function upper(n){
 // Display form, unchanged from r1: 整 only when the amount ends at 元. Other equal-amount forms are accepted by checkUpper().
 if(typeof n!=='bigint'||n<0n||n>MAX)throw Error('金额超出 0–999999999999.99');
 const yuan=n/100n,j=Number(n%100n/10n),f=Number(n%10n);
 let s=yuan?expand(intTokens(yuan).filter(x=>!x.opt))[0]+'元':'零元';
 if(!j&&!f)return s+'整';
 if(j){s+=DIG[j]+'角';return f?s+DIG[f]+'分':s;}
 return s+(yuan?'零':'')+DIG[f]+'分';
}
const TRAD={'貳':'贰','參':'叁','叄':'叁','陸':'陆','萬':'万','億':'亿','圓':'元','圆':'元','正':'整','幣':'币'};
function normalizeUpper(s){return String(s??'').replace(/[\s　]/g,'').replace(/[貳參叄陸萬億圓圆正幣]/g,c=>TRAD[c]).replace(/^人民币[:：]?/,'');}
// Strict reader used only to explain a mismatch; acceptance always goes through upperVariants().
function parseUpper(raw){
 const s=normalizeUpper(raw);if(!s)throw Error('未填写');
 const m=/^(?:(.*?)元)?(零)?(?:([壹贰叁肆伍陆柒捌玖])角)?(零)?(?:([壹贰叁肆伍陆柒捌玖])分)?(整)?$/.exec(s);
 if(!m||(m[1]===undefined&&!m[3]&&!m[5]))throw Error('不是可识别的大写金额');
 let yuan=0n;
 if(m[1]!==undefined&&m[1]!==''&&m[1]!=='零'){
  let total=0n,sec=0n,num=null,lastUnit=10000,hadYi=false,hadWan=false;
  for(const ch of m[1]){
   const d=DIG.indexOf(ch);
   if(d>0){if(num!==null)throw Error('数字相连');num=BigInt(d);}
   else if(ch==='零'){if(num!==null)throw Error('零位置不正确');}
   else if('拾佰仟'.includes(ch)){const u='拾佰仟'.indexOf(ch)+1;if(u>=lastUnit)throw Error('单位顺序不正确');if(num===null&&!(ch==='拾'&&sec===0n))throw Error('单位前缺数字');sec+=(num??1n)*10n**BigInt(u);num=null;lastUnit=u;}
   else if(ch==='万'){if(hadWan)throw Error('万重复');const v=sec+(num??0n);if(!v)throw Error('万前缺数字');total+=v*10000n;sec=0n;num=null;lastUnit=10000;hadWan=true;}
   else if(ch==='亿'){if(hadYi||hadWan)throw Error('亿位置不正确');const v=sec+(num??0n);if(!v)throw Error('亿前缺数字');total+=v*100000000n;sec=0n;num=null;lastUnit=10000;hadYi=true;}
   else throw Error('含有非大写数字“'+ch+'”');
  }
  yuan=total+sec+(num??0n);
 }
 return yuan*100n+BigInt(m[3]?DIG.indexOf(m[3]):0)*10n+BigInt(m[5]?DIG.indexOf(m[5]):0);
}
// Compare a written uppercase amount with an amount in cents.
function checkUpper(raw,n){
 const s=normalizeUpper(raw);
 if(upperVariants(n).includes(s))return {status:'ok'};
 let parsed=null,reason='';try{parsed=parseUpper(raw);}catch(e){reason=e.message;}
 if(parsed===n)return {status:'style',parsed};
 return {status:parsed===null?'unreadable':'different',parsed,reason};
}
function audit(doc,options={}){
 const requireClaims=options.requireClaims!==false;
 const hasClaim=v=>String(v??'').trim()!=='';
 const issues=[],lines=[],notes=[];const add=(code,where,message)=>issues.push({code,where,message});
 if(!doc||!Array.isArray(doc.items)||!Array.isArray(doc.points)||!Array.isArray(doc.prices))return {valid:false,issues:[{code:'SCHEMA',where:'文件',message:'需要 items、points、prices 三个数组'}],lines:[],totals:null,notes,taxRateCheck:null};
 if(doc.items.length>500||doc.points.length>500||doc.prices.length>500)return {valid:false,issues:[{code:'LIMIT',where:'文件',message:'每张表最多 500 行'}],lines:[],totals:null,notes,taxRateCheck:null};
 let invalid=false;const blocked=[];const fail=(where,e)=>{invalid=true;blocked.push(where);add('INVALID',where,e.message);};
 const num=(row,k,d)=>{try{return fixed(row[k],d,KIND[k]);}catch(e){throw Error(labels[k]+'：'+e.message);}};
 // A written (原填) value is checked on its own: a format problem marks only that cell and never stops other checks.
 const claim=(v,k,where)=>{if(!hasClaim(v)){if(requireClaims)add('CLAIM_MISSING',where,labels[k]+'未填写，未比对');return null;}try{return fixed(v,2,'money');}catch(e){add('CLAIM_FORMAT',where,labels[k]+'“'+String(v).trim()+'”无法识别（'+e.message+'），此项未比对，其他检查照常');return null;}};
 const prices=new Map(),points=new Map();
 doc.prices.forEach((p,i)=>{try{if(!p||!p.material||!['㎡','件'].includes(p.unit))throw Error('物料名或计价单位无效');if(prices.has(p.material))throw Error('价格表物料重复');prices.set(p.material,{...p,cents:num(p,'price',2)});}catch(e){fail('价格表 '+(i+1),e);}});
 doc.points.forEach((p,i)=>{try{if(!p||!p.id||!p.material)throw Error('点位编号或物料缺失');if(points.has(p.id))throw Error('点位编号重复');const price=prices.get(p.material);if(!price)throw Error('物料不在价格表');const v={};for(const k of price.unit==='㎡'?['width','height','qty']:['qty']){v[k]=num(p,k,3);if(!v[k])throw Error(labels[k]+' 必须大于零');}points.set(p.id,{...p,v});}catch(e){fail('点位表 '+(i+1),e);}});
 let rate=null;try{rate=fixed(doc.taxRate,2,'rate');if(rate>10000n)throw Error('税点须介于 0–100%');if(!['exclusive','inclusive'].includes(doc.taxMode))throw Error('请选择含税或未税单价');if(rate>0n&&rate<100n)add('TAX_RATE_SMALL','税点','税点按百分数计算：当前为 '+pct(rate)+'；如指 '+pct(rate*100n)+'，请填 '+money(rate*100n).replace(/\.?0+$/,''));}catch(e){rate=null;fail('税点',Error('税点：'+e.message));}
 if(!doc.items.length)fail('报价清单',Error('清单不能为空'));
 let sum=0n;const seen=new Set();
 doc.items.forEach((r,i)=>{
  const where='第 '+(i+1)+' 行 / '+(r?.pointId||'无点位');
  try{
   if(!r||!r.pointId||!r.material)throw Error('点位和物料必填');
   if(seen.has(r.pointId))add('DUPLICATE',where,'点位重复；每个点位/物料请使用独立编号');seen.add(r.pointId);
   const p=prices.get(r.material),expected=points.get(r.pointId);
   if(!p)throw Error('物料未列入价格表');
   const keys=p.unit==='㎡'?['width','height','qty']:['qty'],v={};
   for(const k of keys){v[k]=num(r,k,3);if(!v[k])throw Error(labels[k]+' 必须大于零');}
   const price=num(r,'price',2);
   if(!expected)add('UNKNOWN_POINT',where,'点位不在需求清单');
   else{
    if(expected.material!==r.material)add('MATERIAL',where,'物料应为 '+expected.material);
    else for(const k of keys)if(v[k]!==expected.v[k])add('POINT_'+k.toUpperCase(),where,labels[k]+' 与点位清单不符，应为 '+expected[k]);
   }
   if(r.unit!==p.unit)add('UNIT',where,'计价单位应为 '+p.unit);
   if(price!==p.cents)add('PRICE',where,'单价与价格表不符，应为 '+money(p.cents));
   let amount,area='—';
   if(p.unit==='㎡'){const a=v.width*v.height;area=(a/1000000n)+'.'+(a%1000000n).toString().padStart(6,'0');amount=round(a*v.qty*price,1000000000n);}
   else amount=round(v.qty*price,1000n);
   if(amount>MAX)throw Error('行金额超出上限');
   const c=claim(r.claimedAmount,'claimedAmount',where);
   if(c!==null&&c!==amount)add('LINE_TOTAL',where,'填写金额 '+String(r.claimedAmount).trim()+'；重算应为 '+money(amount));
   sum+=amount;lines.push({index:i,pointId:r.pointId,area,amount:money(amount)});
  }catch(e){fail(where,e);}
 });
 for(const [id,p] of points)if(!seen.has(id))add('MISSING_POINT',id,'漏项：'+p.material+'，需求数量 '+p.qty);
 // Tax point against an explicit reference only; without one, say so instead of guessing.
 let taxRateCheck;
 const split=(s,r)=>{const tax=doc.taxMode==='exclusive'?round(s*r,10000n):round(s*r,10000n+r);const net=doc.taxMode==='exclusive'?s:s-tax;return {net,tax,total:net+tax};};
 if(!hasClaim(doc.referenceTaxRate)){taxRateCheck={status:'unset',message:'未设置约定税点：只按报价填写的税点计算，不能判断税点本身是否正确'};}
 else{let ref=null;try{ref=fixed(doc.referenceTaxRate,2,'rate');if(ref>10000n)throw Error('须介于 0–100%');}catch(e){ref=null;taxRateCheck={status:'invalid',message:'约定税点“'+String(doc.referenceTaxRate).trim()+'”无法识别：'+e.message};add('TAX_RATE_REF','约定税点',taxRateCheck.message);}
  if(ref!==null){
   if(rate===null)taxRateCheck={status:'pending',message:'约定税点 '+pct(ref)+'；报价税点无效，暂不能比对'};
   else if(ref===rate)taxRateCheck={status:'match',message:'报价税点 '+pct(rate)+' 与约定税点一致'};
   else{taxRateCheck={status:'mismatch',message:'报价税点 '+pct(rate)+' 与约定税点 '+pct(ref)+' 不符'};
    let extra='';if(!invalid){const t=split(sum,ref);extra='；按约定税点，税额应为 '+money(t.tax)+'、价税合计应为 '+money(t.total)+'（'+upper(t.total)+'）';}
    add('TAX_RATE','税点',taxRateCheck.message+extra);}
  }}
 // Written totals and uppercase are always checked against each other; against the recomputation only when it exists.
 const claimedTax=claim(doc.claimedTax,'claimedTax','汇总'),claimedTotal=claim(doc.claimedTotal,'claimedTotal','汇总');
 const upperRaw=String(doc.claimedUpper??'').trim();
 let totals=null;
 if(!invalid){try{
  const t=split(sum,rate);if(t.total>MAX)throw Error('总额超出上限');
  totals={net:money(t.net),tax:money(t.tax),total:money(t.total),upper:upper(t.total)};
  if(claimedTax!==null&&claimedTax!==t.tax)add('TAX_TOTAL','汇总','原填税额 与重算结果不符，应为 '+money(t.tax));
  if(claimedTotal!==null&&claimedTotal!==t.total)add('GRAND_TOTAL','汇总','原填合计 与重算结果不符，应为 '+money(t.total));
  if(!upperRaw){if(requireClaims)add('UPPER_MISSING','汇总','请填写原报价单大写金额以核对');}
  else{const u=checkUpper(upperRaw,t.total);
   if(u.status==='style')notes.push('原填大写“'+upperRaw+'”与重算金额一致，不计为差异。写法参考（非合规判定）：'+totals.upper+'；如用于填制会计凭证，书写要求见《会计基础工作规范》第五十二条，其他报价格式以适用约定为准');
   else if(u.status!=='ok'){const vsLower=claimedTotal!==null&&u.parsed!==null?(u.parsed===claimedTotal?'；与原填小写合计一致':'；与原填小写合计 '+money(claimedTotal)+' 也不一致'):'';add('UPPER','汇总',(u.status==='different'?'大写金额不一致：原填大写表示 '+money(u.parsed)+' 元'+vsLower:'原填大写无法识别（'+u.reason+'）')+'，应为 '+totals.upper);}
   else if(claimedTotal!==null&&claimedTotal!==t.total)notes.push('原填大写与重算一致，但与原填小写合计 '+money(claimedTotal)+' 不一致');}
 }catch(e){fail('汇总',e);totals=null;}}
 else{
  const blockers=blocked.filter(x=>x!=='汇总');
  if(claimedTax!==null||claimedTotal!==null||upperRaw)add('TOTALS_BLOCKED','汇总','因 '+blockers.join('、')+' 输入无效，税额、合计与大写暂未与重算比对');
  if(upperRaw&&claimedTotal!==null){const u=checkUpper(upperRaw,claimedTotal);if(u.status==='different'||u.status==='unreadable')add('UPPER','汇总','原填大写与原填小写合计 '+money(claimedTotal)+' 不一致'+(u.status==='different'?'（大写表示 '+money(u.parsed)+' 元）':'（'+u.reason+'）'));}
 }
 return {valid:!invalid,issues,lines,totals,notes,taxRateCheck};
}
const api={fixed,clean,round,money,upper,upperVariants,parseUpper,checkUpper,normalizeUpper,audit,KIND};if(typeof module!=='undefined')module.exports=api;else root.QuoteCore=api;
})(typeof globalThis!=='undefined'?globalThis:this);
