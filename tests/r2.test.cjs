// r2 candidate tests: new behaviour, user-reported reproductions, and r1/r2 storage & backup compatibility. Fictional data only.
const {test}=require('node:test'),assert=require('node:assert/strict'),path=require('node:path');
const C=require('../src/core.js'),M=require('../src/model.js'),R1M=require(path.join(__dirname,'../baseline-r1/model.js'));
const cases=require('../regression/repro-cases.cjs'),clean=require('../fixtures/clean.json'),sample=require('../fixtures/live-sample.json');
const storage=()=>{const map=new Map();return {map,getItem:k=>map.get(k)??null,setItem:(k,v)=>map.set(k,v),removeItem:k=>map.delete(k)};};
for(const [group,id,build,exp] of cases)for(const mode of exp.appOnly?['app']:['app','demo'])test(`${mode} ${group} ${id}`,()=>{const r=mode==='app'?C.audit(build(),{requireClaims:false}):C.audit(build());const codes=r.issues.map(x=>x.code);
 for(const c of exp.codes||[])assert.ok(codes.includes(c),'缺少 '+c+' '+codes);for(const c of exp.absent||[])assert.ok(!codes.includes(c),'不应出现 '+c+' '+codes);
 if(exp.totals===true)assert.notEqual(r.totals,null);if(exp.totals===false)assert.equal(r.totals,null);if(exp.note)assert.ok(r.notes.some(n=>n.includes(exp.note)),'缺少说明');if(exp.taxCheck)assert.equal(r.taxRateCheck.status,exp.taxCheck);});
test('等值写法不称合规：写法提示措辞只说金额一致',()=>{const d=structuredClone(clean);d.claimedTotal='2369.00';d.claimedUpper='贰仟叁佰陆拾玖元';d.items[0].claimedAmount='810.00';const one={...d,prices:[{material:'板',unit:'件',price:'2369.00'}],points:[{id:'Z',material:'板',width:'',height:'',qty:'1'}],items:[{pointId:'Z',material:'板',unit:'件',width:'',height:'',qty:'1',price:'2369.00',claimedAmount:'2369.00'}],taxRate:'0',claimedTax:'0'};const r=C.audit(one);assert.ok(!r.issues.some(i=>i.code.startsWith('UPPER')));const n=r.notes.find(t=>t.includes('写法参考'));assert.ok(n);assert.match(n,/金额一致，不计为差异/);assert.match(n,/非合规判定/);});
test('内置示例：零提示、税点一致、3850.77',()=>{const r=C.audit(sample);assert.deepEqual(r.issues,[]);assert.equal(r.totals.total,'3850.77');assert.equal(r.taxRateCheck.status,'match');});
test('示例接受“元零柒角”等值写法',()=>{const d=structuredClone(sample);d.claimedUpper='叁仟捌佰伍拾元零柒角柒分';assert.deepEqual(C.audit(d).issues,[]);});
test('含税模式下税点不符时给出按约定税点的金额',()=>{const d=structuredClone(sample);d.taxMode='inclusive';d.referenceTaxRate='6';d.taxRate='9';const r=C.audit(d,{requireClaims:false});const x=r.issues.find(i=>i.code==='TAX_RATE');assert.match(x.message,/按约定税点，税额应为/);});
test('输入无效时：说明汇总暂停原因，且原填大小写仍互相比对',()=>{const d=structuredClone(clean);d.items[0].width='abc';d.claimedUpper='贰仟叁佰陆拾玖元整';const codes=C.audit(d).issues.map(x=>x.code);assert.ok(codes.includes('TOTALS_BLOCKED'));assert.ok(codes.includes('UPPER'));});
test('税点小于1%提示可能少写了百分数',()=>{const d=structuredClone(clean);d.taxRate='0.06';assert.ok(C.audit(d).issues.some(x=>x.code==='TAX_RATE_SMALL'));});
test('DEMO 空原填行金额：报 CLAIM_MISSING，不停汇总',()=>{const d=structuredClone(clean);d.items[0].claimedAmount='';const r=C.audit(d);assert.notEqual(r.totals,null);assert.ok(r.issues.some(x=>x.code==='CLAIM_MISSING'));});
// ---- storage / backup / rollback ----
test('r2 使用独立草稿键，与 r1 键不同',()=>{assert.notEqual(M.KEY,M.LEGACY_KEY);assert.equal(M.LEGACY_KEY,R1M.KEY);});
test('只有 r1 草稿时：r2 只读提供恢复，保存写入新键，r1 草稿逐字节不变',()=>{const s=storage();const a=R1M.saveStore(s,clean,null);const before=s.getItem(R1M.KEY);const got=M.readStore(s);assert.equal(got.legacy,true);assert.equal(got.current.name,clean.name);const saved=M.saveStore(s,{...got.current,name:'r2改'},got.revision);assert.equal(s.getItem(R1M.KEY),before);assert.equal(M.readStore(s).legacy,false);assert.equal(M.readStore(s).previous.name,clean.name);assert.ok(saved.revision);});
test('回滚到 r1：r1 仍读到自己的旧草稿，看不到 r2 新键',()=>{const s=storage();R1M.saveStore(s,clean,null);const g=M.readStore(s);M.saveStore(s,{...g.current,name:'r2改',referenceTaxRate:'6'},g.revision);assert.equal(R1M.readStore(s).current.name,clean.name);});
test('r1 草稿过期保护仍有效',()=>{const s=storage();const a=R1M.saveStore(s,clean,null);assert.throws(()=>M.saveStore(s,clean,'stale'),/另一个页面/);});
test('r2 备份 v2 往返保留约定税点',()=>{const d={...structuredClone(clean),referenceTaxRate:'6'};const back=M.parse(M.backup(d));assert.equal(back.referenceTaxRate,'6');});
test('r2 可读 r1 备份 v1（约定税点为空）',()=>{const back=M.parse(R1M.backup(clean));assert.equal(back.referenceTaxRate,'');assert.equal(back.name,clean.name);});
test('r1 读 r2 备份 v2：明确拒绝，不会静默丢字段',()=>{assert.throws(()=>R1M.parse(M.backup(clean)),/不支持此文件类型或版本/);});
test('删除本机草稿只删 r2 键',()=>{const s=storage();R1M.saveStore(s,clean,null);M.saveStore(s,clean,M.readStore(s).revision);s.removeItem(M.KEY);assert.ok(s.getItem(R1M.KEY));});
