// Full fictional-data regression for #27, run identically against r1 and r2 engines.
// Usage: node full.cjs <label> <corePath> <app|demo>
// Oracle data comes from oracle.py (Python Decimal, independent uppercase algorithm).
'use strict';
const path=require('path'),fs=require('fs');
const [label,corePath,mode]=process.argv.slice(2);
const core=require(path.resolve(corePath));
const audit=d=>mode==='app'?core.audit(d,{requireClaims:false}):core.audit(d);
const isR2=typeof core.checkUpper==='function';
// r2: anything not reported as an UPPER issue counts as accepted (ok = known equivalent form, style = same amount, note only).
const acceptsUpper=(text,n)=>isR2?['ok','style'].includes(core.checkUpper(text,n).status):core.normalizeUpper(text)===core.upper(n);
const styleMutations=f=>[f,f.replace(/零/g,''),f.replace(/整$/,''),/分$/.test(f)?f+'整':f,f.replace(/^壹拾/,'拾'),f.replace(/元/,'圆'),'人民币'+f];
// Line amounts for pre-filling written values come from the r1 app engine (validated against the Decimal oracle in A).
const ref=require('../baseline-r1/core.js');
const load=f=>JSON.parse(fs.readFileSync(path.join(__dirname,f),'utf8'));
const out={label,mode,core:corePath,engine:isR2?'r2':'r1'};

// A. Exclusive / inclusive totals against the Decimal oracle (3000 random fictional quotes).
{const docs=load('random-docs.json');let ok=0,bad=[],incl=0,excl=0,cleanIssues=0;
 for(const d0 of docs){const e=d0._expect;const d=structuredClone(d0);delete d._expect;d.taxMode==='inclusive'?incl++:excl++;
  const rr=ref.audit(d,{requireClaims:false});rr.lines.forEach(l=>d.items[l.index].claimedAmount=l.amount);d.claimedTax=e.tax;d.claimedTotal=e.total;d.claimedUpper=e.upper;
  const r0=audit(d);
  if(!r0.totals){bad.push([d.name,'no totals',r0.issues.slice(0,2)]);continue;}
  const want=e.upper;
  const got=r0.totals;if(got.net!==e.net||got.tax!==e.tax||got.total!==e.total||got.upper!==want){bad.push([d.name,got,e]);continue;}
  // fill every written value with the oracle's numbers, then the tool must report zero issues
  const r=r0;if(r.issues.length){cleanIssues++;bad.push([d.name,'issues on correct quote',r.issues.slice(0,2)]);continue;}ok++;}
 out.A_totals={docs:docs.length,exclusive:excl,inclusive:incl,pass:ok,cleanButFlagged:cleanIssues,failures:bad.slice(0,5),failCount:bad.length};}

// B. Uppercase: canonical forms, legal equivalent forms, and different amounts.
{const U=load('upper-cases.json');let canon=0,canonBad=[];for(const [v,u] of U){if(acceptsUpper(u,core.fixed(v)))canon++;else canonBad.push([v,u]);}
 const V=load('upper-variants.json');let vTotal=0,vOk=0,vBad=[];for(const [v,forms] of V){const n=core.fixed(v);for(const f of forms){vTotal++;if(acceptsUpper(f,n))vOk++;else if(vBad.length<6)vBad.push([v,f]);}}
 // different amounts must never be accepted: compare the correct-form text of n+delta against n
 const deltas=[1n,-1n,10n,-10n,100n,-100n,1000n,1000000n,-1000000n,9n,90n];let dTotal=0,dMissed=[];
 for(const [v] of U){const n=core.fixed(v);for(const dlt of deltas){const m=n+dlt;if(m<0n||m>99999999999999n)continue;dTotal++;const forms=(isR2?core.upperVariants(m):[core.upper(m)]).flatMap(styleMutations);for(const f of forms){if(acceptsUpper(f,n)){dMissed.push([v,f]);break;}}}}
 let roundTrip=null;if(isR2){let rt=0,rtBad=[];for(const [v] of U){const n=core.fixed(v);for(const f of core.upperVariants(n)){if(core.parseUpper(f)===n)rt++;else rtBad.push([v,f]);}}roundTrip={pass:rt,fail:rtBad.length,samples:rtBad.slice(0,3)};}
 out.B_upper={canonicalCases:U.length,canonicalAccepted:canon,canonicalRejectedSamples:canonBad.slice(0,3),
  legalVariantForms:vTotal,legalVariantAccepted:vOk,legalVariantRejectedSamples:vBad,
  differentAmountChecks:dTotal,differentAmountWronglyAccepted:dMissed.length,differentAmountSamples:dMissed.slice(0,3),variantParseRoundTrip:roundTrip};}

// C. Number format boundaries (field kind -> expected canonical value or REJECT).
{const T=[['money','2369.10','2369.10'],['money','2,369.10','2369.10'],['money','1,234,567.8','1234567.80'],['money','¥2369.10','2369.10'],['money','￥ 2369.10','2369.10'],['money','2369.10元','2369.10'],['money','２３６９．１０','2369.10'],['money','2，369.10','2369.10'],
  ['money','23,69.10','REJECT'],['money','2.369,10','REJECT'],['money','2,3690.10','REJECT'],['money','-5','REJECT'],['money','1e3','REJECT'],['money','2369.101','REJECT'],['money','2369.10$','REJECT'],['money','二千','REJECT'],['money','','REJECT'],['money','2 369.10','REJECT'],
  ['rate','6','6.00'],['rate','6%','6.00'],['rate','６％','6.00'],['rate','6.5 %','6.50'],['rate','6percent','REJECT'],
  ['length','6','6.000'],['length','6m','6.000'],['length','2.5米','2.500'],['length','6cm','REJECT'],['length','6mm','REJECT'],
  ['count','5','5.000'],['count','5个','5.000'],['count','5件','5.000'],['count','5㎡','REJECT'],['count','5箱子','REJECT'],['count','5-6','REJECT']];
 const field={money:'claimedTotal',rate:'taxRate',length:'width',count:'qty'};const dec={money:2,rate:2,length:3,count:3};
 const rows=[];let pass=0;for(const [kind,input,expect] of T){let got;try{const n=isR2?core.fixed(input,dec[kind],core.KIND[field[kind]]):core.fixed(input,dec[kind]);const s=n.toString().padStart(dec[kind]+1,'0');got=s.slice(0,-dec[kind])+'.'+s.slice(-dec[kind]);}catch(e){got='REJECT';}
  const ok=got===expect;if(ok)pass++;rows.push({kind,input,expect,got,ok});}
 out.C_formats={cases:T.length,pass,fail:rows.filter(r=>!r.ok)};}

// D. Missing points: delete 1–3 random rows from correct fictional quotes.
{const docs=load('random-docs.json').filter(d=>d.items.length>=4).slice(0,800);let seed=99;const rnd=()=>(seed=(seed*1103515245+12345)%2147483648)/2147483648;let trials=0,ok=0,miss=[];
 for(const d0 of docs){const d=structuredClone(d0);delete d._expect;const r0=ref.audit(d,{requireClaims:false});if(!r0.totals){console.error("D-null",d.name,JSON.stringify(r0.issues.slice(0,2)));process.exit(3);}r0.lines.forEach(l=>d.items[l.index].claimedAmount=l.amount);d.claimedTax=r0.totals.tax;d.claimedTotal=r0.totals.total;d.claimedUpper=r0.totals.upper;
  const k=1+Math.floor(rnd()*3),gone=[];for(let i=0;i<k;i++){const j=Math.floor(rnd()*d.items.length);gone.push(d.items[j].pointId);d.items.splice(j,1);}
  trials++;const r=audit(d);const found=gone.every(id=>r.issues.some(x=>x.code==='MISSING_POINT'&&x.where===id));if(found)ok++;else miss.push(gone);}
 out.D_missing={trials,allDeletedFound:ok,samples:miss.slice(0,3)};}

// E. Five independent mentor edits (13 kinds), plus realistic format noise.
{let seed=27;const rnd=()=>(seed=(seed*1103515245+12345)%2147483648)/2147483648,pick=a=>a[Math.floor(rnd()*a.length)];
 const bump=v=>{const n=Number(v);let m=n+pick([1,2,5,-1,0.5,10]);if(m<=0)m=n+1;return String(Math.round(m*100)/100);};
 const prep=d=>{const r=ref.audit(d,{requireClaims:false});r.lines.forEach(l=>d.items[l.index].claimedAmount=l.amount);d.claimedTax=r.totals.tax;d.claimedTotal=r.totals.total;d.claimedUpper=r.totals.upper;return d;};
 const clean=load('../fixtures/clean.json');
 const docs=[structuredClone(clean),...load('random-docs.json').filter(d=>d.items.length>=5).slice(0,600).map(d=>{delete d._expect;return prep(d);})];
 const M=[
  {k:'width',row:true,need:r=>r.unit==='㎡',f:(d,i)=>d.items[i].width=bump(d.items[i].width),hit:['POINT_WIDTH']},
  {k:'height',row:true,need:r=>r.unit==='㎡',f:(d,i)=>d.items[i].height=bump(d.items[i].height),hit:['POINT_HEIGHT']},
  {k:'qty',row:true,f:(d,i)=>d.items[i].qty=String(Number(d.items[i].qty)+1),hit:['POINT_QTY']},
  {k:'price',row:true,f:(d,i)=>d.items[i].price=bump(d.items[i].price),hit:['PRICE']},
  {k:'lineAmount',row:true,f:(d,i)=>d.items[i].claimedAmount=bump(d.items[i].claimedAmount),hit:['LINE_TOTAL']},
  {k:'deleteRow',row:true,del:true,hit:['MISSING_POINT']},
  {k:'material',row:true,f:(d,i)=>{const o=d.prices.find(p=>p.material!==d.items[i].material&&p.unit===d.items[i].unit);if(!o)return false;d.items[i].material=o.material;},hit:['MATERIAL']},
  {k:'tax',slot:'tax',f:d=>d.claimedTax=bump(d.claimedTax),hit:['TAX_TOTAL']},
  {k:'total',slot:'total',f:d=>d.claimedTotal=bump(d.claimedTotal),hit:['GRAND_TOTAL']},
  {k:'upper',slot:'upper',f:d=>{const t=core.fixed(d.claimedTotal.replace(/,/g,''));d.claimedUpper=core.upper(t+pick([100n,1000n,10n,-100n].filter(x=>t+x>=0n)));},hit:['UPPER']},
  {k:'extraRow',slot:'extra',f:(d,_,used)=>{const p=d.prices.find(p=>p.unit==='件')||d.prices[0];used.add('rowX99');d.items.push({pointId:'X99',material:p.material,unit:p.unit,width:p.unit==='㎡'?'1':'',height:p.unit==='㎡'?'1':'',qty:'1',price:p.price,claimedAmount:p.price});},hit:['UNKNOWN_POINT']},
  {k:'duplicateRow',slot:'dup',f:(d,_,used)=>{const src=d.items.find(r=>!used.has('row'+r.pointId));if(!src)return false;used.add('row'+src.pointId);d.items.push(structuredClone(src));d._dup=src.pointId;},hit:['DUPLICATE'],pidFrom:d=>d._dup},
  {k:'taxRate',slot:'rate',f:d=>d.taxRate=d.taxRate==='6'?'3':'6',hit:['TAX_TOTAL','GRAND_TOTAL','TAX_RATE'],indirect:true},
 ];
 const noises={
  none:null,
  totalThousands:d=>{d.claimedTotal=Number(d.claimedTotal).toLocaleString('en-US',{minimumFractionDigits:2});},
  lineYuanSuffix:d=>{const r=d.items.find(x=>x.claimedAmount);if(r)r.claimedAmount=r.claimedAmount+'元';},
  ratePercent:d=>{d.taxRate=d.taxRate+'%';},
  lineGarbled:d=>{const r=d.items[0];if(r)r.claimedAmount='见附件';},
 };
 out.E_fiveErrors={};
 for(const [noiseName,noise] of Object.entries(noises)){seed=27;const dist={};let n=0,ge4=0;
  for(let t=0;t<4000;t++){const base=docs[t%docs.length];const d=structuredClone(base),used=new Set(),applied=[];let tries=0;
   while(applied.length<5&&tries++<300){const m=pick(M);let i=null;
    if(m.row){const cand=d.items.map((r,j)=>j).filter(j=>!used.has('row'+d.items[j].pointId)&&(!m.need||m.need(d.items[j])));if(!cand.length)continue;i=pick(cand);}
    else if(used.has(m.slot))continue;
    if(m.del){const pid=d.items[i].pointId;d.items.splice(i,1);used.add('row'+pid);applied.push({m,pid});continue;}
    const pid=m.row?d.items[i].pointId:null;if(m.f(d,i,used)===false)continue;used.add(m.row?'row'+pid:m.slot);applied.push({m,pid:m.pidFrom?m.pidFrom(d):pid});}
   if(applied.length<5)continue;if(noise)noise(d);delete d._dup;
   const r=audit(d);let found=0;for(const a of applied)if(r.issues.some(x=>a.m.hit.includes(x.code)&&(a.pid?x.where.includes(a.pid):true)))found++;
   if(found<5&&process.env.SHOWMISS&&noiseName===process.env.SHOWMISS)console.error(JSON.stringify({noise:noiseName,missed:applied.filter(a=>!r.issues.some(x=>a.m.hit.includes(x.code)&&(a.pid?x.where.includes(a.pid):true))).map(a=>a.m.k+':'+(a.pid||'')),issues:r.issues.map(x=>x.code+'@'+x.where)}));
   n++;dist[found]=(dist[found]||0)+1;if(found>=4)ge4++;}
  out.E_fiveErrors[noiseName]={trials:n,foundDistribution:dist,passRateAtLeast4:(ge4/n*100).toFixed(2)+'%'};}}
console.log(JSON.stringify(out,null,1));
