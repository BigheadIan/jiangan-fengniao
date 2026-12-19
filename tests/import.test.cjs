// r3 import tests. Fixtures are written by tools independent of this code (openpyxl, LibreOffice, Python codecs).
// All data is fictional. WH27 cases run only when the user-supplied fictional workbook is present locally.
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const I=require('../src/importer.js'),M=require('../src/model.js');
const R=path.join(__dirname,'..'),FX=path.join(R,'fixtures/import');
async function open(file){return I.readFile(path.basename(file),fs.readFileSync(file));}
async function sheetOf(src,name){const i=typeof name==='number'?name:src.book.sheets.findIndex(s=>s.name===name);assert.ok(i>=0,'sheet '+name);return src.book.sheet(i);}
// Same steps as the dialog: detect -> auto map -> stage -> apply.
async function load(doc,src,sheet,o={}){const s=await sheetOf(src,sheet);const d=I.detect(s.grid);const target=o.target||d.target;const a=I.autoMap(s.grid,o.header??d.header,target);
 const st=I.stage(s.grid,{target,header:o.header??d.header,map:{...a.map,...(o.map||{})},dimUnit:o.dim||a.dimUnit,priceTable:doc.prices});
 const res=st.mapErrors.length?null:I.apply(doc,st,{mode:o.mode||(target==='items'?'replace':'append'),includeErrors:!!o.includeErrors,useSummary:o.useSummary!==false,taxMode:a.taxMode});return {st,a,d,target,doc:res?.doc,report:res?.report};}
const codes=r=>r.issues.map(x=>x.code+'@'+x.where);

test('number text from Excel doubles: 15 significant digits, no binary noise',()=>{
 for(const [a,b] of [['748.8000000000001','748.8'],['0.30000000000000004','0.3'],['1e-7','0.0000001'],['12470.47','12470.47'],['2.5E+3','2500'],['0.809625','0.809625']])assert.equal(I.plain(a),b);
 assert.equal(I.shift('120',2),'1.2');assert.equal(I.shift('12.5',3),'0.0125');assert.equal(I.shift('0.06',-2),'6');
});
test('size, dimension unit and pricing unit parsing',()=>{
 assert.deepEqual(I.toMeters('120','cm'),{value:'1.2',converted:true});assert.deepEqual(I.toMeters('2400mm','m'),{value:'2.4',converted:true});assert.equal(I.toMeters('abc','m').error!=null,true);
 assert.deepEqual(I.splitSize('120×240cm'),{width:'120cm',height:'240cm'});assert.deepEqual(I.splitSize('1.2*2.4m'),{width:'1.2m',height:'2.4m'});assert.ok(I.splitSize('1×2×3').error);
 assert.equal(I.unitOf('平方米').unit,'㎡');assert.equal(I.unitOf('本').unit,'件');assert.equal(I.unitOf('米').bad,true);assert.equal(I.unitOf('天').bad,true);
});
test('CSV: GBK, quoted commas and newlines, CRLF, thousands in quotes',async()=>{
 const src=await open(path.join(FX,'prices-gbk.csv'));assert.equal(src.encoding,'GBK/GB18030');
 const {st,doc}=await load(M.blank(),src,0);assert.equal(st.target,'prices');assert.deepEqual(doc.prices,[{material:'喷绘画面',unit:'㎡',price:'38.00'},{material:'KT板',unit:'㎡',price:'65'},{material:'桁架',unit:'件',price:'1,260.00'}]);
 assert.deepEqual(st.stats.units,{平方米:'㎡'});
});
test('TSV UTF-16 with centimetre headers converts exactly to metres',async()=>{
 const src=await open(path.join(FX,'points-utf16.txt'));assert.equal(src.encoding,'UTF-16LE');assert.equal(src.separator,'制表符');
 const base={...M.blank(),prices:[{material:'喷绘画面',unit:'㎡',price:'38'},{material:'KT板',unit:'㎡',price:'65'},{material:'桁架',unit:'件',price:'260'}]};
 const {st,doc}=await load(base,src,0);assert.equal(st.target,'points');assert.deepEqual(doc.points.map(p=>[p.id,p.width,p.height,p.qty]),[['S01','8','3','1'],['S02','1.2','2.4','4'],['S03','','','2']]);
 assert.ok(st.rows[0].msgs.some(m=>/换算为 8 m/.test(m)));
});
test('quote CSV: unreadable written amount is kept as written and only that cell is flagged; summary rows recognised',async()=>{
 const src=await open(path.join(FX,'items-utf8bom.csv'));
 let doc={...M.blank(),taxRate:'0',prices:[{material:'喷绘画面',unit:'㎡',price:'38'},{material:'KT板',unit:'㎡',price:'65'},{material:'桁架',unit:'件',price:'1260'}],points:[{id:'S01',material:'喷绘画面',width:'8',height:'3',qty:'1'},{id:'S02',material:'KT板',width:'1.2',height:'2.4',qty:'4'},{id:'S03',material:'桁架',width:'',height:'',qty:'2'}]};
 const r1=await load(doc,src,0);assert.equal(r1.st.counts.error,0);assert.equal(r1.st.counts.warn,1);assert.equal(r1.st.summary.claimedTotal.value,'4,180.80');
 const r=M.analyze(r1.doc);assert.equal(r.totals.net,'4180.80');assert.deepEqual(codes(r).filter(c=>!c.startsWith('TAX')),['CLAIM_FORMAT@第 2 行 / S02']);
});
test('unterminated quote, old .xls and garbage are rejected with a reason, never half-imported',async()=>{
 await assert.rejects(open(path.join(FX,'unterminated.csv')),/引号没有闭合/);
 await assert.rejects(open(path.join(FX,'old-format.xls')),/旧版 \.xls/);
 await assert.rejects(I.readFile('x.xlsx',new Uint8Array([0x50,0x4b,3,4,0,0,0,0])),/不是有效的 xlsx/);
 await assert.rejects(I.readFile('x.csv',new Uint8Array(0)),/空的/);
});
test('zip safety: encrypted flag and oversized declared content are refused',async()=>{
 const good=I.writeXlsx([{name:'a',rows:[['物料名称','单位','单价'],['x','件',{n:'1'}]]}]);
 const enc=good.slice();for(let i=0;i<enc.length-4;i++)if(enc[i]===0x50&&enc[i+1]===0x4b&&enc[i+2]===1&&enc[i+3]===2){enc[i+8]|=1;break;}
 await assert.rejects(I.readFile('e.xlsx',enc),/加密/);
 const big=good.slice();for(let i=0;i<big.length-4;i++)if(big[i]===0x50&&big[i+1]===0x4b&&big[i+2]===1&&big[i+3]===2){big[i+24]=0xff;big[i+25]=0xff;big[i+26]=0xff;big[i+27]=0x7f;}
 await assert.rejects(I.readFile('b.xlsx',big),/过大/);
});
test('messy xlsx (openpyxl): title rows, size column in cm, percent tax, dates, formulas without cached values, bad unit, rich text, merged cells, hidden sheet',async()=>{
 const src=await open(path.join(FX,'messy-quote.xlsx'));assert.deepEqual(src.book.sheets.map(s=>[s.name,s.hidden]),[['报价',false],['物料表',false],['点位（合并）',false],['隐藏备查',true]]);
 const pr=await load(M.blank(),src,'物料表');assert.equal(pr.st.rows[0].row.material,'喷绘');
 assert.equal(pr.st.counts.error,2);assert.ok(pr.st.rows.filter(x=>x.level==='error').every(x=>/重复/.test(x.msgs.join())));assert.ok(pr.doc.prices.every(p=>p.material!=='地贴'),'duplicate names are excluded, not silently chosen');
 const mg=await load({...M.blank(),prices:[{material:'喷绘',unit:'㎡',price:'38'},{material:'地贴',unit:'㎡',price:'55'},{material:'桁架',unit:'件',price:'260'}]},src,'点位（合并）');
 assert.equal(mg.st.stats.merged,1);assert.equal(mg.doc.points.find(p=>p.id==='A03-2').material,'地贴');
 const q=await load({...M.blank(),prices:pr.doc.prices},src,'报价');
 assert.equal(q.d.header,2);assert.equal(q.target,'items');
 const byId=Object.fromEntries(q.st.rows.map(x=>[x.row.pointId,x]));
 assert.deepEqual([byId.A01.row.width,byId.A01.row.height,byId.A01.row.unit],['1.2','2.4','㎡']);
 assert.equal(byId.A04.row.claimedAmount,'748.8');
 assert.equal(byId.A05.level,'error');assert.match(byId.A05.msgs.join(),/单位“米”不支持/);
 assert.equal(byId.A06.level,'error');assert.match(byId.A06.msgs.join(),/日期格式/);
 assert.equal(byId.A07.level,'error');assert.match(byId.A07.msgs.join(),/没有保存计算结果/);
 assert.equal(byId.A08.level,'warn');assert.match(byId.A08.msgs.join(),/原文保留/);
 assert.equal(q.st.summary.taxRate.value,'6%');assert.equal(q.st.summary.claimedTotal.value,'2,695.24');assert.equal(q.st.summary.subtotal.value,'2542.68');assert.ok(q.st.summary.claimedUpper.value.startsWith('贰仟'));
 assert.equal(q.st.counts.error,3);assert.equal(q.doc.items.length,5);assert.equal(q.doc.taxRate,'6');
 const withErr=I.apply({...M.blank()},q.st,{mode:'replace',includeErrors:true});assert.equal(withErr.doc.items.length,8);
});
test('apply() is pure and every merge mode reports what changes',()=>{
 const doc={...M.blank(),prices:[{material:'喷绘',unit:'㎡',price:'38'},{material:'桁架',unit:'件',price:'260'}]};const before=JSON.stringify(doc);
 const staged={target:'prices',mapErrors:[],summary:{},rows:[{level:'ok',row:{material:'喷绘',unit:'㎡',price:'40'}},{level:'ok',row:{material:'桁架',unit:'件',price:'260'}},{level:'ok',row:{material:'地贴',unit:'㎡',price:'55'}},{level:'error',row:{material:'坏',unit:'米',price:'x'}}]};
 const a=I.apply(doc,staged,{mode:'append'});assert.equal(JSON.stringify(doc),before);
 assert.deepEqual([a.report.added,a.report.unchanged,a.report.conflicts.length,a.report.excludedErrors],[1,1,1,1]);assert.equal(a.doc.prices.find(p=>p.material==='喷绘').price,'38');
 const u=I.apply(doc,staged,{mode:'update'});assert.equal(u.doc.prices.find(p=>p.material==='喷绘').price,'40');assert.deepEqual(u.report.updated,[{key:'喷绘',from:'㎡ 38',to:'㎡ 40'}]);
 const r=I.apply(doc,staged,{mode:'replace'});assert.deepEqual(r.doc.prices.map(p=>p.material),['喷绘','桁架','地贴']);assert.equal(r.report.replacedRows,2);
 assert.throws(()=>I.apply(doc,{...staged,mapErrors:['缺少必需列：单价']},{mode:'append'}),/缺少必需列/);
 const many={target:'prices',mapErrors:[],summary:{},rows:Array.from({length:501},(_,i)=>({level:'ok',row:{material:'m'+i,unit:'件',price:'1'}}))};assert.throws(()=>I.apply(M.blank(),many,{mode:'append'}),/超过 500 行/);
});
test('export → import round trip: the exported Excel re-imports to the same audit result',async()=>{
 const doc=M.normalize(require('../fixtures/live-sample.json'));const r=M.analyze(doc);
 const book=await I.readFile('rt.xlsx',I.quoteWorkbook(doc,r));assert.deepEqual(book.book.sheets.map(s=>s.name),['报价明细','物料表','点位需求','核对结果']);
 let d={...M.blank(),referenceTaxRate:'6',taxMode:doc.taxMode};
 d=(await load(d,book,'物料表')).doc;d=(await load(d,book,'点位需求')).doc;const q=await load(d,book,'报价明细');
 const r2=M.analyze(q.doc);assert.deepEqual(r2.totals,r.totals);assert.deepEqual(r2.issues,[]);assert.equal(q.doc.claimedUpper,doc.claimedUpper);
 const tpl=await I.readFile('t.xlsx',I.templateWorkbook());let t=M.blank();t=(await load(t,tpl,'物料表')).doc;t=(await load(t,tpl,'点位需求')).doc;const tq=await load(t,tpl,'报价明细');
 const tr=M.analyze(tq.doc);assert.equal(tr.totals.total,'1517.92');assert.deepEqual(tr.issues,[]);
});
test('xlsx written by our own writer escapes text: a cell starting with = stays text',async()=>{
 const x=I.writeXlsx([{name:'s',rows:[['物料名称','单位','单价'],['=HYPERLINK("x")','件',{n:'1'}],['<b>&amp;','件',{n:'2'}]]}]);
 const b=await I.readFile('x.xlsx',x),s=await b.book.sheet(0);assert.equal(s.grid[1][0].v,'=HYPERLINK("x")');assert.equal(s.grid[1][0].formula,undefined);assert.equal(s.grid[2][0].v,'<b>&amp;');
});

const ORD=path.join(R,'regression/import-oracle');
test('120 random fictional quotes written by openpyxl / as GBK CSV: imported totals equal the independent Python oracle',{skip:!fs.existsSync(path.join(ORD,'oracle.json'))},async()=>{
 const list=JSON.parse(fs.readFileSync(path.join(ORD,'oracle.json'),'utf8'));let n=0;
 for(const o of list){let d=M.blank();
  if(o.format==='xlsx'){const b=await open(path.join(ORD,o.files[0]));for(const s of ['物料表','点位需求','报价明细'])d=(await load(d,b,s)).doc;}
  else for(const f of o.files)d=(await load(d,await open(path.join(ORD,f)),0)).doc;
  assert.equal(d.taxMode,o.taxMode,'tax mode from header #'+o.n);const r=M.analyze(d);
  assert.deepEqual(r.totals,o.expect,'quote #'+o.n+' ('+o.format+')');assert.deepEqual(r.issues.filter(x=>!x.code.startsWith('TAX_RATE_SMALL')),[],'quote #'+o.n);n++;}
 assert.equal(n,120);
});

// ---- WH27 (user-supplied fictional workbook; not shipped) ----
const WH=path.join(R,'inbound-wh27'),DER=path.join(WH,'derived'),hasWH=fs.existsSync(path.join(WH,'WH27-sample.xlsx'));
async function wh(file,quote='当前模拟',priceCol='当前单价'){
 const b=await open(file);let d={...M.blank(),referenceTaxRate:'6'};const ps=await sheetOf(b,'物料价表');const pc=ps.grid[6].findIndex(c=>c.v===priceCol);
 d=(await load(d,b,'物料价表',{map:{price:pc}})).doc;d=(await load(d,b,'点位清单')).doc;const q=await load(d,b,quote);return {q,doc:q.doc,r:M.analyze(q.doc)};}
test('WH27 original: current quote reproduces 12470.47 / 748.23 / 13218.70 with no prompt; history quote vs history prices 13439.48',{skip:!hasWH},async()=>{
 const {r,q}=await wh(path.join(WH,'WH27-sample.xlsx'));assert.deepEqual(r.totals,{net:'12470.47',tax:'748.23',total:'13218.70',upper:'壹万叁仟贰佰壹拾捌元柒角'});assert.deepEqual(r.issues,[]);
 assert.equal(q.st.counts.ok,44);assert.equal(q.doc.taxMode,'exclusive');
 const line=id=>r.lines.find(l=>l.pointId===id);assert.deepEqual([line('P02-02').area,line('P02-02').amount],['0.269875','32.30']);assert.equal(line('P03-02').amount,'504.00');assert.equal(line('P03-01').amount,'448.45');assert.equal(line('P07-01').amount,'988.42');
 const h=await wh(path.join(WH,'WH27-sample.xlsx'),'虚构历史','历史单价');assert.deepEqual(h.r.totals,{net:'12678.75',tax:'760.73',total:'13439.48',upper:'壹万叁仟肆佰叁拾玖元肆角捌分'});assert.deepEqual(h.r.issues,[]);
 const x=await wh(path.join(WH,'WH27-sample.xlsx'),'虚构历史','当前单价');assert.equal(x.r.issues.filter(i=>i.code==='PRICE').length,44);
});
test('WH27 test-sheet mutations (edited copies, recalculated by LibreOffice)',{skip:!hasWH||!fs.existsSync(DER)},async()=>{
 const f=n=>path.join(DER,n);
 let t=await wh(f('m0-unchanged.xlsx'));assert.deepEqual(t.r.issues,[]);assert.equal(t.r.totals.total,'13218.70');
 t=await wh(f('m1-qty-P03-08-20.xlsx'));assert.ok(codes(t.r).includes('POINT_QTY@第 15 行 / P03-08'));assert.equal(t.r.totals.net,'10868.47');
 t=await wh(f('m2-price-P07-02-25.5.xlsx'));assert.ok(codes(t.r).includes('PRICE@第 26 行 / P07-02'));assert.equal(t.r.totals.net,'12574.15');
 t=await wh(f('m3-unit-P01-03-sqm.xlsx'));assert.ok(codes(t.r).includes('UNIT@第 3 行 / P01-03'));
 t=await wh(f('m4-delete-P12-04.xlsx'));assert.ok(codes(t.r).includes('MISSING_POINT@P12-04'));assert.equal(t.r.totals.net,'12322.47');assert.equal(t.q.st.skipped.blank>=1,true);
 t=await wh(f('m5-history-upper-7fen.xlsx'),'虚构历史','历史单价');const up=t.r.issues.find(i=>i.code==='UPPER');assert.ok(up);assert.match(up.message,/13439\.47/);assert.equal(t.r.totals.total,'13439.48');
 t=await wh(f('m6-tax-0.xlsx'));assert.equal(t.doc.taxRate,'0');assert.equal(t.r.totals.tax,'0.00');assert.equal(t.r.totals.total,'12470.47');assert.ok(codes(t.r).includes('TAX_RATE@税点'));
 t=await wh(f('m7-tax-blank.xlsx'));assert.equal(t.doc.taxRate,'');assert.equal(t.r.totals,null);assert.ok(t.q.st.summary.taxRate.error);
});

test('built-in event sample (from the fictional WH27 workbook): labelled as simulated, reproduces 13218.70 with no prompt; export leaves area blank for per-piece rows',async()=>{
 const d=M.normalize(require('../fixtures/event-sample.json'));assert.match(d.name,/模拟数据，非真实报价/);
 const r=M.analyze(d);assert.deepEqual(r.issues,[]);assert.deepEqual(r.totals,{net:'12470.47',tax:'748.23',total:'13218.70',upper:'壹万叁仟贰佰壹拾捌元柒角'});
 const b=await I.readFile('e.xlsx',I.quoteWorkbook(d,r)),s=await b.book.sheet(0);const row=s.grid.find(x=>x[0]?.v==='P01-02');assert.equal(row[8].v,'');assert.equal(row[9].v,'164');
 const sq=s.grid.find(x=>x[0]?.v==='P02-02');assert.equal(sq[8].v,'0.269875');
});
