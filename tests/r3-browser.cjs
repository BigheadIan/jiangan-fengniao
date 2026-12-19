// r3 browser checks: import dialog end to end, offline, file://, fictional data only.
// Usage: PLAYWRIGHT_MODULE=/path/to/playwright node tests/r3-browser.cjs
const {chromium}=require(process.env.PLAYWRIGHT_MODULE),fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),{pathToFileURL}=require('node:url');
const root=path.resolve(__dirname,'..'),shots=path.join(root,'evidence/r3-shots');fs.mkdirSync(shots,{recursive:true});
const I=require('../src/importer.js'),R1M=require('../baseline-r1/model.js');
const WH=path.join(root,'inbound-wh27/WH27-sample.xlsx'),hasWH=fs.existsSync(WH);
(async()=>{const browser=await chromium.launch({channel:'chrome',headless:true});const checks=[],errors=[],requests=[];
const ctx=await browser.newContext({offline:true,viewport:{width:1920,height:1080},acceptDownloads:true});ctx.on('request',r=>{if(/^https?:/.test(r.url()))requests.push(r.url());});
const page=await ctx.newPage();page.on('pageerror',e=>errors.push(e.message));
const check=async(name,fn)=>{const detail=await fn();checks.push({name,passed:true,detail:detail??null});console.log('PASS',name);};
const app=pathToFileURL(path.join(root,'site/app/index.html')).href;
const yes=async()=>{await page.locator('#confirm-dialog').waitFor({state:'visible'});await page.locator('#confirm-ok').click();await page.locator('#confirm-dialog').waitFor({state:'hidden'});};
const codes=()=>page.evaluate(()=>App27.result().issues.map(x=>x.code+'@'+x.where));
const snap=()=>page.evaluate(()=>App27.snapshot());
const storage=()=>page.evaluate(()=>JSON.stringify(Object.fromEntries(Object.keys(localStorage).sort().map(k=>[k,localStorage.getItem(k)]))));
const openFile=async(file,name)=>{await page.locator('#import-table').click();await page.locator('#import-dialog').waitFor({state:'visible'});
 await page.locator('#import-file').setInputFiles(typeof file==='string'?file:{name,mimeType:'application/octet-stream',buffer:Buffer.from(file)});await page.waitForFunction(()=>!document.getElementById('import-setup').hidden||/未读取/.test(document.getElementById('import-file-info').textContent));};
const pickSheet=async name=>{const v=await page.locator('#import-sheet option',{hasText:name}).first().getAttribute('value');await page.locator('#import-sheet').selectOption(v);};
const applyImport=async()=>{await page.locator('#import-apply').click();await yes();await page.locator('#import-dialog').waitFor({state:'hidden'});};
const shot=async name=>page.screenshot({path:path.join(shots,name)});
try{
 // Seed an r1 draft and an r2 draft; import must never write local storage.
 await page.goto(app);
 const seeded=(()=>{const m=new Map();const st={getItem:k=>m.get(k)??null,setItem:(k,v)=>m.set(k,v),removeItem:k=>m.delete(k)};R1M.saveStore(st,{...require('../fixtures/clean.json')},null);return [...m.entries()];})();
 await page.evaluate(kv=>{for(const [k,v] of kv)localStorage.setItem(k,v);},seeded);await page.reload();
 const before=await storage();
 if(hasWH){
  await check('WH27：空白页先导入物料价表，自动选中该表并识别列；单价多列需确认',async()=>{
   await openFile(WH);assert.equal(await page.locator('#import-sheet option:checked').innerText().then(t=>t.startsWith('物料价表')),true);
   assert.equal(await page.locator('#import-target').inputValue(),'prices');assert.equal(await page.locator('#import-header').inputValue(),'7');
   const notes=await page.locator('#import-notes').innerText();assert.match(notes,/单价有多列可选（G 当前单价、H 历史单价）/);
   assert.match(await page.locator('#import-counts').innerText(),/通过 26/);await shot('r3-01-import-prices-preview.png');await applyImport();
   assert.equal((await snap()).prices.length,26);return notes;});
  await check('WH27：再导入点位清单（明细编号作点位编号，长×宽按宽×高）',async()=>{
   await openFile(WH);assert.match(await page.locator('#import-sheet option:checked').innerText(),/^点位清单/);
   assert.match(await page.locator('#import-notes').innerText(),/长对应宽、宽对应高/);assert.equal(await page.locator('#import-map select[data-field="id"] option:checked').innerText(),'B · 明细编号');await applyImport();
   const d=await snap();assert.equal(d.points.length,44);assert.deepEqual(d.points.find(p=>p.id==='P02-02'),{id:'P02-02',material:'楼层指引贴',width:'0.635',height:'0.425',qty:'3'});});
  await check('WH27：导入当前模拟报价，汇总区（K/L 列、一行两组）一并识别，重算与文件一致、0 提示',async()=>{
   await openFile(WH);assert.match(await page.locator('#import-sheet option:checked').innerText(),/^当前模拟/);
   const sum=await page.locator('#import-summary').innerText();for(const s of ['报价税点：6%','原填税额：748.23','原填合计：13218.7','原填大写：人民币壹万叁仟贰佰壹拾捌元柒角','文件未税合计（仅对照）：12470.47'])assert.ok(sum.includes(s),s);
   assert.match(await page.locator('#import-notes').innerText(),/个单元格是公式，读取的是文件保存的计算结果/);await shot('r3-02-import-quote-summary.png');
   await page.locator('#import-apply').click();const body=await page.locator('#confirm-body').innerText();assert.match(body,/报价明细（近期报价单）：原有 0 行将替换为 44 行/);await page.locator('#confirm-ok').click();await page.locator('#import-dialog').waitFor({state:'hidden'});
   await page.locator('#referenceTaxRate').fill('6');
   assert.deepEqual(await codes(),[]);assert.equal(await page.locator('#total').innerText(),'13218.70');assert.equal(await page.locator('#tax').innerText(),'748.23');
   assert.match(await page.locator('#status').innerText(),/文件未税合计 12470.47 与重算一致/);await shot('r3-03-wh27-audited.png');return body;});
  await check('导入不写本机存储：r1 草稿与 localStorage 全部不变',async()=>{assert.equal(await storage(),before);});
  await check('撤销上次导入：还原到导入报价之前',async()=>{await page.locator('#undo-import').click();await yes();const d=await snap();assert.equal(d.items.length,0);assert.equal(d.points.length,44);assert.equal(await page.locator('#undo-import').isDisabled(),true);});
  await check('取消导入不改页面资料',async()=>{const a=JSON.stringify(await snap());await openFile(WH);await page.locator('#import-cancel').click();assert.equal(JSON.stringify(await snap()),a);});
  await check('虚构历史：改用“历史单价”更新物料表（逐项列出旧→新），再导入历史报价 → 0 提示、760.73',async()=>{
   await openFile(WH);await pickSheet('物料价表');await page.locator('#import-map select[data-field="price"]').selectOption({label:'H · 历史单价'});
   await page.locator('input[name="import-mode"][value="update"]').check();await page.locator('#import-apply').click();const body=await page.locator('#confirm-body').innerText();assert.match(body,/更新 26 行/);assert.match(body,/更新 M01|更新 喷绘背景画面：㎡ 28.6 → ㎡ 27.2/);
   await page.locator('#confirm-ok').click();await page.locator('#import-dialog').waitFor({state:'hidden'});
   await openFile(WH);await pickSheet('虚构历史');await applyImport();
   assert.deepEqual(await codes(),[]);assert.equal(await page.locator('#tax').innerText(),'760.73');assert.equal(await page.locator('#total').innerText(),'13439.48');return body.split('\n').slice(0,3);});
  await check('导出 Excel 后重新导入：同一核算结果',async()=>{
   const dl=page.waitForEvent('download');await page.locator('#export-xlsx').click();const d=await dl;const file=path.join(shots,'exported.xlsx');await d.saveAs(file);
   const b=await I.readFile('e.xlsx',fs.readFileSync(file));assert.deepEqual(b.book.sheets.map(s=>s.name),['报价明细','物料表','点位需求','核对结果']);
   const total=await page.locator('#total').innerText();await page.locator('#new').click();await yes();
   for(const s of ['物料表','点位需求','报价明细']){await openFile(file);await pickSheet(s);await applyImport();}
   await page.locator('#referenceTaxRate').fill('6');assert.deepEqual(await codes(),[]);assert.equal(await page.locator('#total').innerText(),total);return d.suggestedFilename();});
 }
 await check('内置活动物料示例：一键载入，0 提示、合计 13218.70，名称标明模拟数据',async()=>{await page.locator('#sample-event').click();await yes();assert.equal(await page.locator('#total').innerText(),'13218.70');assert.equal(await page.locator('#issue-count').innerText(),'0');assert.match(await page.locator('#name').inputValue(),/模拟数据/);await shot('r3-05-event-sample.png');});
 await check('下载导入模板，可直接导回并算出示例合计',async()=>{const dl=page.waitForEvent('download');await page.locator('#template').click();const d=await dl;const f=path.join(shots,'template.xlsx');await d.saveAs(f);
  await page.locator('#new').click();await yes();for(const s of ['物料表','点位需求','报价明细']){await openFile(f);await pickSheet(s);await applyImport();}assert.equal(await page.locator('#total').innerText(),'1517.92');assert.deepEqual(await codes(),[]);});
 await check('GBK 编码 CSV 物料表：识别编码、千分位单价、平方米→㎡',async()=>{await page.locator('#new').click();await yes();await openFile(path.join(root,'fixtures/import/prices-gbk.csv'));
  assert.match(await page.locator('#import-file-info').innerText(),/GBK/);assert.match(await page.locator('#import-notes').innerText(),/平方米→㎡/);await applyImport();assert.deepEqual((await snap()).prices.map(p=>p.price),['38.00','65','1,260.00']);});
 await check('从 Excel 复制粘贴（制表符）导入点位需求，厘米换算为米',async()=>{await page.locator('#import-table').click();await page.locator('#import-paste-go').evaluate(b=>b.closest('details').open=true);
  await page.locator('#import-paste').fill('点位编号\t物料名称\t宽(cm)\t高(cm)\t数量\nS01\t喷绘画面\t800\t300\t1\nS02\t桁架\t\t\t2');await page.locator('#import-paste-go').click();await page.waitForFunction(()=>!document.getElementById('import-setup').hidden);
  assert.equal(await page.locator('#import-target').inputValue(),'points');assert.equal(await page.locator('#import-dim').inputValue(),'cm');await applyImport();assert.deepEqual((await snap()).points[0],{id:'S01',material:'喷绘画面',width:'8',height:'3',qty:'1'});});
 await check('问题文件：错误行标红默认不导入；.xls 给出另存说明且不改页面',async()=>{
  await openFile(path.join(root,'fixtures/import/messy-quote.xlsx'));await pickSheet('报价');assert.match(await page.locator('#import-counts').innerText(),/错误 3/);
  assert.equal(await page.locator('#import-preview tr.lv-error').count(),3);await shot('r3-04-import-errors.png');await page.locator('#import-cancel').click();
  const a=JSON.stringify(await snap());await openFile(path.join(root,'fixtures/import/old-format.xls'));assert.match(await page.locator('#import-file-info').innerText(),/旧版 \.xls/);await page.locator('#import-cancel').click();assert.equal(JSON.stringify(await snap()),a);});
 await check('导入全程本机存储未被写入',async()=>{assert.equal(await storage(),before);});
 assert.deepEqual(errors,[]);assert.deepEqual(requests,[]);
}catch(e){console.error('FAIL',e.message);checks.push({name:'FAILED',passed:false,detail:e.message});process.exitCode=1;}
finally{fs.writeFileSync(path.join(root,'evidence/r3-browser-results.json'),JSON.stringify({time:new Date().toISOString(),browser:browser.version(),wh27:hasWH,passed:checks.filter(c=>c.passed).length,checks,pageErrors:errors,externalRequests:requests},null,2));await browser.close();}
})();
