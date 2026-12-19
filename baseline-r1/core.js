(function(root){
'use strict';
const MAX=99999999999999n;
const labels={width:'宽度',height:'高度',qty:'数量',claimedTax:'原填税额',claimedTotal:'原填合计'};
function fixed(v,d=2){
 const s=String(v??'').trim();
 if(!new RegExp('^\\d{1,12}(?:\\.\\d{1,'+d+'})?$').test(s))throw Error('须为非负十进制数，最多 '+d+' 位小数');
 const [a,b='']=s.split('.');const n=BigInt(a)*10n**BigInt(d)+BigInt(b.padEnd(d,'0'));
 if(n>MAX)throw Error('数值超出原型上限');return n;
}
const round=(n,d)=>(n+d/2n)/d;
const money=n=>(n/100n).toString()+'.'+(n%100n).toString().padStart(2,'0');
function upper(n){
 if(typeof n!=='bigint'||n<0n||n>MAX)throw Error('金额超出 0–999999999999.99');
 const digits='零壹贰叁肆伍陆柒捌玖',units=['','拾','佰','仟'];
 function group(x){let s='',zero=false;for(let i=3;i>=0;i--){const v=Math.floor(x/10**i)%10;if(v){if(zero)s+='零';s+=digits[v]+units[i];zero=false;}else if(s)zero=true;}return s;}
 let yuan=n/100n,s='',pending=false;const gs=[Number(yuan/100000000n),Number(yuan/10000n%10000n),Number(yuan%10000n)];
 gs.forEach((g,i)=>{if(g){if(s&&(pending||g<1000))s+='零';s+=group(g)+['亿','万',''][i];pending=false;}else if(s)pending=true;});
 s=(s||'零')+'元';const j=Number(n%100n/10n),f=Number(n%10n);
 if(!j&&!f)return s+'整';if(j)s+=digits[j]+'角';else if(yuan&&f)s+='零';if(f)s+=digits[f]+'分';return s;
}
function normalizeUpper(s){return String(s??'').replace(/^人民币/,'').replace(/[\s,，]/g,'').replace(/圓|圆/g,'元').replace(/正$/,'整');}
function audit(doc,options={}){
 const requireClaims=options.requireClaims!==false;
 const hasClaim=v=>String(v??'').trim()!=='';
 const issues=[],lines=[];const add=(code,where,message)=>issues.push({code,where,message});
 if(!doc||!Array.isArray(doc.items)||!Array.isArray(doc.points)||!Array.isArray(doc.prices))return {valid:false,issues:[{code:'SCHEMA',where:'文件',message:'需要 items、points、prices 三个数组'}],lines:[],totals:null};
 if(doc.items.length>500||doc.points.length>500||doc.prices.length>500)return {valid:false,issues:[{code:'LIMIT',where:'文件',message:'每张表最多 500 行'}],lines:[],totals:null};
 let invalid=false;const fail=(where,e)=>{invalid=true;add('INVALID',where,e.message);};
 const prices=new Map(),points=new Map();
 doc.prices.forEach((p,i)=>{try{if(!p||!p.material||!['㎡','件'].includes(p.unit))throw Error('物料名或计价单位无效');if(prices.has(p.material))throw Error('价格表物料重复');prices.set(p.material,{...p,cents:fixed(p.price)});}catch(e){fail('价格表 '+(i+1),e);}});
 doc.points.forEach((p,i)=>{try{if(!p||!p.id||!p.material)throw Error('点位编号或物料缺失');if(points.has(p.id))throw Error('点位编号重复');const price=prices.get(p.material);if(!price)throw Error('物料不在价格表');for(const k of price.unit==='㎡'?['width','height','qty']:['qty'])if(!fixed(p[k],3))throw Error(labels[k]+' 必须大于零');points.set(p.id,p);}catch(e){fail('点位表 '+(i+1),e);}});
 let rate;try{rate=fixed(doc.taxRate);if(rate>10000n)throw Error('税点须介于 0–100%');if(!['exclusive','inclusive'].includes(doc.taxMode))throw Error('请选择含税或未税单价');}catch(e){fail('税点',e);}
 if(!doc.items.length)fail('报价清单',Error('清单不能为空'));
 let sum=0n;const seen=new Set();
 doc.items.forEach((r,i)=>{
  const where='第 '+(i+1)+' 行 / '+(r?.pointId||'无点位');
  try{
   if(!r||!r.pointId||!r.material)throw Error('点位和物料必填');
   if(seen.has(r.pointId))add('DUPLICATE',where,'点位重复；每个点位/物料请使用独立编号');seen.add(r.pointId);
   const p=prices.get(r.material),expected=points.get(r.pointId);
   if(!p)throw Error('物料未列入价格表');
   if(!expected)add('UNKNOWN_POINT',where,'点位不在需求清单');
   else{
    if(expected.material!==r.material)add('MATERIAL',where,'物料应为 '+expected.material);
    for(const k of p.unit==='㎡'?['width','height','qty']:['qty'])if(fixed(r[k],3)!==fixed(expected[k],3))add('POINT_'+k.toUpperCase(),where,labels[k]+' 与点位清单不符，应为 '+expected[k]);
   }
   if(r.unit!==p.unit)add('UNIT',where,'计价单位应为 '+p.unit);
   const qty=fixed(r.qty,3),price=fixed(r.price);if(!qty)throw Error('数量必须大于零');
   if(price!==p.cents)add('PRICE',where,'单价与价格表不符，应为 '+money(p.cents));
   let amount,area='—';
   if(p.unit==='㎡'){const w=fixed(r.width,3),h=fixed(r.height,3);if(!w||!h)throw Error('长宽必须大于零');const a=w*h;area=(a/1000000n)+'.'+(a%1000000n).toString().padStart(6,'0');amount=round(a*qty*price,1000000000n);}
   else amount=round(qty*price,1000n);
   if(amount>MAX)throw Error('行金额超出上限');
   if((requireClaims||hasClaim(r.claimedAmount))&&fixed(r.claimedAmount)!==amount)add('LINE_TOTAL',where,'填写金额 '+r.claimedAmount+'；重算应为 '+money(amount));
   sum+=amount;lines.push({index:i,pointId:r.pointId,area,amount:money(amount)});
  }catch(e){fail(where,e);}
 });
 for(const [id,p] of points)if(!seen.has(id))add('MISSING_POINT',id,'漏项：'+p.material+'，需求数量 '+p.qty);
 let totals=null;
 if(!invalid){try{
  const tax=doc.taxMode==='exclusive'?round(sum*rate,10000n):round(sum*rate,10000n+rate);
  const net=doc.taxMode==='exclusive'?sum:sum-tax,total=net+tax;
  if(total>MAX)throw Error('总额超出上限');
  totals={net:money(net),tax:money(tax),total:money(total),upper:upper(total)};
  for(const [k,v] of [['claimedTax',tax],['claimedTotal',total]])if((requireClaims||hasClaim(doc[k]))&&fixed(doc[k])!==v)add(k==='claimedTax'?'TAX_TOTAL':'GRAND_TOTAL','汇总',labels[k]+' 与重算结果不符，应为 '+money(v));
  if(!String(doc.claimedUpper??'').trim()){if(requireClaims)add('UPPER_MISSING','汇总','请填写原报价单大写金额以核对');}
  else if(normalizeUpper(doc.claimedUpper)!==upper(total))add('UPPER','汇总','大写金额不一致，应为 '+upper(total));
 }catch(e){fail('汇总',e);totals=null;}}
 return {valid:!invalid,issues,lines,totals};
}
const api={fixed,round,money,upper,normalizeUpper,audit};if(typeof module!=='undefined')module.exports=api;else root.QuoteCore=api;
})(typeof globalThis!=='undefined'?globalThis:this);
