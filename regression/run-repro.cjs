// Usage: node run-repro.cjs <label> <corePath> <mode:app|demo> [modelPath]
const path=require('path');const [label,corePath,mode]=process.argv.slice(2);
const core=require(path.resolve(corePath));const cases=require('./repro-cases.cjs');
const out=[];let pass=0;
for(const [group,id,build,exp] of cases){if(exp.appOnly&&mode!=='app')continue;const d=build();
 const r=mode==='app'?core.audit(d,{requireClaims:false}):core.audit(d);
 const codes=r.issues.map(x=>x.code);const fails=[];
 for(const c of exp.codes||[])if(!codes.includes(c))fails.push('缺少 '+c);
 for(const c of exp.absent||[])if(codes.includes(c))fails.push('不应出现 '+c);
 if(exp.totals===true&&!r.totals)fails.push('汇总被停掉');
 if(exp.totals===false&&r.totals)fails.push('非法输入却出了汇总');
 if(exp.note&&!(r.notes||[]).some(n=>n.includes(exp.note)))fails.push('缺少说明 '+exp.note);if(exp.taxCheck&&(r.taxRateCheck?.status)!==exp.taxCheck)fails.push('税点核验状态应为 '+exp.taxCheck+'，实际 '+(r.taxRateCheck?.status??'无此能力'));
 if(!fails.length)pass++;out.push({group,id,ok:!fails.length,fails,issues:r.issues.map(x=>x.code+'@'+x.where+'｜'+x.message),total:r.totals?.total??null,taxRateCheck:r.taxRateCheck??null});}
console.log(JSON.stringify({label,mode,core:corePath,pass,total:out.length,cases:out},null,1));
