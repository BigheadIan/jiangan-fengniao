(function(root){
'use strict';
// Area-based material estimation and quote building from company parameters.
// Shared by the browser and the server so both produce the same numbers. Exact decimal arithmetic (BigInt), no floats.
const M=typeof module!=='undefined'?require('./model.js'):root.QuoteModel;
const RULES={
 cover:'按面积铺设（㎡）：需求面积＝区域面积×(1+损耗率)，按卷宽／幅宽向上取整到 0.01 米',
 per_area:'按面积配置（件）：数量＝区域面积÷每件覆盖面积，向上取整，不少于最少数量',
 perimeter:'按周长配置：件数＝周长÷间距向上取整；㎡物料按周长×高度',
 fixed:'每个区域固定数量',
 manual:'不自动测算，由报价人员填写'
};
// Parse a non-negative decimal string to a BigInt scaled by 10^d. Throws on bad input or too many decimals.
function dec(v,d,label){
 const s=String(v??'').trim();
 if(!/^\d+(?:\.\d+)?$/.test(s))throw Error(label+'应为非负数字');
 const [a,b='']=s.split('.');
 if(b.length>d)throw Error(label+'最多 '+d+' 位小数');
 return BigInt(a)*10n**BigInt(d)+BigInt(b.padEnd(d,'0'));
}
const ceilDiv=(a,b)=>(a+b-1n)/b;
const show=(n,d)=>{const s=n.toString().padStart(d+1,'0');const r=d?s.slice(0,-d)+'.'+s.slice(-d):s;return d?r.replace(/\.?0+$/,''):r;};
// Zone geometry in thousandths of a metre (length) and millionths of a m² (area).
function geometry(z){
 const hasLW=String(z.length??'').trim()!==''&&String(z.width??'').trim()!=='';
 if(hasLW){const L=dec(z.length,3,'区域长度'),W=dec(z.width,3,'区域宽度');if(!L||!W)throw Error('区域长宽须大于 0');return {L,W,A:L*W,P:2n*(L+W)};}
 const A=dec(z.area,6,'区域面积');if(!A)throw Error('区域面积须大于 0');return {L:null,W:null,A,P:null};
}
// Returns {points:[{id,material,width,height,qty}], notes:[...], errors:[...]}
function estimate(library,params,zones){
 const lib=new Map(library.map(m=>[m.name,m]));const points=[],notes=[],errors=[];
 const defLoss=dec(params.defaultLoss??'0',2,'默认损耗率');
 zones.forEach((z,zi)=>{
  let g;try{g=geometry(z);}catch(e){errors.push((z.name||'区域'+(zi+1))+'：'+e.message);return;}
  const zid=(z.code||('Z'+(zi+1))).trim();let n=0;
  for(const sel of z.materials||[]){
   const name=typeof sel==='string'?sel:sel.material;const m=lib.get(name);const where=(z.name||zid)+' / '+name;
   if(!m){errors.push(where+'：物料库中没有这项物料');continue;}
   const r={...(m.rule||{type:'manual'}),...(typeof sel==='object'&&sel.rule||{})};
   try{
    const id=zid+'-'+String(++n).padStart(2,'0');let p;
    if(r.type==='cover'){
     if(m.unit!=='㎡')throw Error('按面积铺设只适用于㎡物料');
     const loss=r.loss!=null&&r.loss!==''?dec(r.loss,2,'损耗率'):defLoss; // percent ×100
     const need=g.A*(10000n+loss); // ×1e-6 m² ×1e-4
     const width=r.rollWidth?dec(r.rollWidth,3,'卷宽'):(g.L??null);
     if(!width)throw Error('只有面积时须设定卷宽');
     // height (mm) = need / width ; round up to 10 mm
     const hmm=ceilDiv(need,width*10000n); const h10=ceilDiv(hmm,10n)*10n;
     p={width:show(width,3),height:show(h10,3),qty:'1'};
     notes.push(where+'：面积 '+show(g.A,6)+'㎡ ×(1+'+show(loss,2)+'%) ＝ '+show(need/10000n,6)+'㎡，按宽 '+show(width,3)+' 米铺设需长 '+show(h10,3)+' 米');
    }else if(r.type==='per_area'){
     const cov=dec(r.coverage,2,'每件覆盖面积');if(!cov)throw Error('每件覆盖面积须大于 0');
     let q=ceilDiv(g.A,cov*10000n);const min=BigInt(r.min||0);if(q<min)q=min;
     p={width:m.specWidth||'',height:m.specHeight||'',qty:q.toString()};
     notes.push(where+'：面积 '+show(g.A,6)+'㎡ ÷ 每件 '+show(cov,2)+'㎡ → '+q+' 件'+(min&&q===min?'（按最少数量）':''));
    }else if(r.type==='perimeter'){
     if(g.P==null)throw Error('按周长测算需要区域长和宽');
     if(m.unit==='㎡'){const h=dec(r.height,3,'高度');p={width:show(g.P,3),height:show(h,3),qty:'1'};notes.push(where+'：周长 '+show(g.P,3)+' 米 × 高 '+show(h,3)+' 米');}
     else{const sp=dec(r.spacing,3,'间距');if(!sp)throw Error('间距须大于 0');let q=ceilDiv(g.P,sp);const min=BigInt(r.min||0);if(q<min)q=min;p={width:m.specWidth||'',height:m.specHeight||'',qty:q.toString()};notes.push(where+'：周长 '+show(g.P,3)+' 米 ÷ 间距 '+show(sp,3)+' 米 → '+q+' 件');}
    }else if(r.type==='fixed'){
     const q=BigInt(dec(r.qty??'1',0,'固定数量'));p={width:m.specWidth||'',height:m.specHeight||'',qty:q.toString()};notes.push(where+'：固定 '+q+' 件');
    }else throw Error('此物料设为不自动测算，请手动添加');
    points.push({id,material:name,...p});
   }catch(e){errors.push(where+'：'+e.message);}
  }
 });
 return {points,notes,errors};
}
// Build a quote document (same shape the auditing engine uses) from the library, company parameters and points.
// Company fees become explicit lines so the engine recomputes and audits them like any other line.
function buildQuote(library,params,points,meta={}){
 const lib=new Map(library.map(m=>[m.name,m]));
 const used=[...new Set(points.map(p=>p.material))];
 const prices=used.map(n=>{const m=lib.get(n);if(!m)throw Error('物料库中没有：'+n);return {material:n,unit:m.unit,price:m.price};});
 const items=points.map(p=>({pointId:p.id,material:p.material,unit:lib.get(p.material).unit,width:p.width,height:p.height,qty:p.qty,price:lib.get(p.material).price,claimedAmount:''}));
 const base={name:meta.name||'未命名报价',taxMode:params.taxMode||'exclusive',taxRate:String(params.taxRate??''),referenceTaxRate:String(params.taxRate??''),claimedTax:'',claimedTotal:'',claimedUpper:'',prices,points:points.map(p=>({...p})),items};
 const r=M.analyze(M.normalize(structuredClone(base)));
 if(!r.totals)throw Error('物料行有误，无法计算：'+r.issues.slice(0,3).map(i=>i.where+' '+i.message).join('；'));
 const subtotal=r.lines.reduce((s,l)=>s+dec(l.amount,2,'行金额'),0n); // cents
 const fees=[];
 const rate=dec(params.serviceFeeRate??'0',2,'安装搭建服务费率');
 if(rate>0n){const fee=(subtotal*rate+5000n)/10000n;fees.push({name:params.serviceFeeName||'安装搭建服务费',price:show(fee,2),note:'物料小计 '+show(subtotal,2)+' 元 × '+show(rate,2)+'%'});}
 const transport=dec(params.transportFee??'0',2,'运输费');
 if(transport>0n)fees.push({name:params.transportFeeName||'运输费',price:show(transport,2),note:'固定'});
 fees.forEach((f,i)=>{const id='F'+String(i+1).padStart(2,'0');base.prices.push({material:f.name,unit:'件',price:f.price});base.points.push({id,material:f.name,width:'',height:'',qty:'1'});base.items.push({pointId:id,material:f.name,unit:'件',width:'',height:'',qty:'1',price:f.price,claimedAmount:''});});
 const doc=M.normalize(base);const result=M.analyze(structuredClone(doc));
 return {doc,result,subtotal:show(subtotal,2),fees};
}
const api={RULES,estimate,buildQuote,dec,show};
if(typeof module!=='undefined')module.exports=api;else root.QuoteEstimate=api;
})(typeof globalThis!=='undefined'?globalThis:this);
