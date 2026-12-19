// Build fixtures/event-sample.json from the user-supplied fictional WH27 workbook through the same import path the page uses.
// Usage: node scripts/make-event-sample.cjs inbound-wh27/WH27-sample.xlsx
const fs=require('fs'),path=require('path'),I=require('../src/importer.js'),M=require('../src/model.js');
(async()=>{const src=await I.readFile('WH27.xlsx',fs.readFileSync(process.argv[2]));let d={...M.blank(),referenceTaxRate:'6'};
 for(const name of ['物料价表','点位清单','当前模拟']){const s=await src.book.sheet(src.book.sheets.findIndex(x=>x.name===name));const g=I.detect(s.grid),a=I.autoMap(s.grid,g.header,g.target);
  const st=I.stage(s.grid,{target:g.target,header:g.header,map:a.map,dimUnit:a.dimUnit,priceTable:d.prices});if(st.counts.error||st.mapErrors.length)throw Error(name+' has errors');
  d=I.apply(d,st,{mode:g.target==='items'?'replace':'append',taxMode:a.taxMode}).doc;}
 d.name='江城灵感日 · 活动物料（模拟数据，非真实报价）';d=M.normalize(d);const r=M.analyze(d);
 if(r.issues.length||r.totals.total!=='13218.70')throw Error('event sample does not reproduce the workbook: '+JSON.stringify(r.totals));
 fs.writeFileSync(path.join(__dirname,'../fixtures/event-sample.json'),JSON.stringify(d,null,1)+'\n');console.log('event sample',d.prices.length,d.points.length,d.items.length,r.totals);})().catch(e=>{console.error(e.message);process.exit(1)});
