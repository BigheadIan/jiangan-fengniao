// API tests: node --test tests/api.test.cjs   (in-memory database, mock AI endpoint, no network)
const test=require('node:test'),assert=require('node:assert/strict'),http=require('node:http');
process.env.SAIG27_INSECURE_COOKIE='1';
const {createApp}=require('../server/app.js'),{seedRaw}=require('../server/seed.js'),E=require('../src/estimate.js');
const PW={admin:'admin-pass-123',manager:'manager-pass-123',estimator:'estimator-pass-1',judge:'judge-pass-1234'};
let mockReply=null,searchReply=null,searchStatus=200;const calls=[];
const PAGE='<html><head><title>展会地毯报价（模拟页面）</title></head><body><p>拉绒地毯 展会专用 宽4米</p><p>2026-10-02 报价：每平方米 21.50 元，不含税，100㎡起订。</p><p>去年价格 2025-01-05：每平方米 19.00 元。</p><script>var x=1</script></body></html>';
const fetchImpl=async(url,opt={})=>{calls.push({url,opt});
 if(String(url).includes('/multimodal-generation/'))return {ok:searchStatus===200,status:searchStatus,json:async()=>searchReply};
 if(String(url).endsWith('/chat/completions'))return {ok:true,status:200,json:async()=>({choices:[{message:{content:typeof mockReply==='function'?mockReply(JSON.parse(opt.body)):mockReply}}]})};
 if(String(url).includes('page.example'))return {status:200,headers:{get:k=>k==='content-type'?'text/html; charset=utf-8':null},arrayBuffer:async()=>Buffer.from(PAGE)};
 return {status:String(url).includes('dead')?404:200,headers:{get:()=>null}};};
const lookup=async host=>host.includes('internal')?[{address:'172.18.0.5'}]:[{address:'93.184.216.34'}];
const app=createApp({dbFile:':memory:',fetchImpl,today:'2026-12-18',lookup});seedRaw(app,{passwords:PW});
const srv=http.createServer(app.handle);let base;
test.before(()=>new Promise(r=>srv.listen(0,'127.0.0.1',()=>{base='http://127.0.0.1:'+srv.address().port+app.API;r();})));
test.after(()=>srv.close());
async function login(u,pw=PW[u]){const r=await fetch(base+'/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username:u,password:pw})});const j=await r.json();if(r.status!==200)return {status:r.status,j};
 const cookie=r.headers.get('set-cookie').split(';')[0];const call=async(method,path,body,extra={})=>{const res=await fetch(base+path,{method,headers:{cookie,...(body!==undefined?{'Content-Type':'application/json'}:{}),...(method!=='GET'?{'X-CSRF-Token':j.csrf}:{}),...extra},body:body!==undefined?JSON.stringify(body):undefined});return {status:res.status,j:await res.json()};};
 return {status:200,j,call,cookie,csrf:j.csrf};}

test('login: wrong password 401, cookie HttpOnly/SameSite, no password hash exposed',async()=>{
 assert.equal((await login('manager','wrong-password')).status,401);
 const r=await fetch(base+'/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username:'manager',password:PW.manager})});
 const c=r.headers.get('set-cookie');assert.match(c,/HttpOnly/);assert.match(c,/SameSite=Strict/);const j=await r.json();assert.equal(j.user.role,'manager');assert.ok(!JSON.stringify(j).includes('hash'));});
test('login throttling after 5 failures',async()=>{for(let i=0;i<5;i++)assert.equal((await login('ghost','nope-'+i)).status,401);assert.equal((await login('ghost','x')).status,429);});
test('unauthenticated and CSRF',async()=>{assert.equal((await fetch(base+'/quotes')).status,401);const m=await login('manager');
 const r=await fetch(base+'/params',{method:'PUT',headers:{cookie:m.cookie,'Content-Type':'application/json'},body:'{}'});assert.equal(r.status,403);});
test('roles: estimator and viewer cannot change parameters or materials; viewer cannot create quotes',async()=>{
 const e=await login('estimator'),v=await login('admin');const mats=(await e.call('GET','/materials')).j.items;
 assert.equal((await e.call('PUT','/params',{data:{}})).status,403);assert.equal((await e.call('PUT','/materials/'+mats[0].id,{...mats[0]})).status,403);
 assert.equal((await e.call('GET','/users')).status,403);assert.equal((await v.call('GET','/users')).j.length,8);});
test('company parameters are versioned and validated; estimate uses the latest version',async()=>{
 const m=await login('manager');const p=(await m.call('GET','/params')).j;assert.equal(p.data.taxRate,'6');
 assert.equal((await m.call('PUT','/params',{data:{...p.data,taxRate:'abc'}})).status,400);
 const up=await m.call('PUT','/params',{data:{...p.data,serviceFeeRate:'10',defaultLoss:'8'},note:'test'});assert.equal(up.status,200);assert.equal(up.j.version,p.version+1);
 const zones=[{name:'入口',length:'10',width:'6',materials:['迎宾地毯','导视牌','签到台']}];
 const est=(await m.call('POST','/estimate',{zones})).j;assert.deepEqual(est.errors,[]);
 // 60 m² × 1.08 = 64.8 m², roll width 4 m → 16.2 m; 60/60 → 1 → min 2 signs; 1 desk
 assert.deepEqual(est.points.map(p=>[p.material,p.qty]),[['迎宾地毯','1'],['导视牌','2'],['签到台','1']]);assert.deepEqual([est.points[0].width,est.points[0].height],['4','16.2']);
 // subtotal 4×16.2×22.8=1477.44 + 2×38 + 168 = 1721.44; fee 10% = 172.14; transport 300 → net 2193.58; tax 6% 131.61
 assert.equal(est.quote.subtotal,'1721.44');assert.deepEqual(est.quote.fees.map(f=>f.price),['172.14','300']);assert.equal(est.quote.result.totals.net,'2193.58');assert.equal(est.quote.result.totals.total,'2325.19');assert.equal(est.quote.result.issues.length,0);
 await m.call('PUT','/params',{data:p.data,note:'restore'});});
test('material update keeps history; disabled material is not used for estimation',async()=>{
 const m=await login('manager');const mats=(await m.call('GET','/materials')).j.items;const sign=mats.find(x=>x.name==='导视牌');
 assert.equal((await m.call('PUT','/materials/'+sign.id,{...sign,price:'40',reason:'供应商调价（模拟）'})).j.price,'40');
 const h=(await m.call('GET','/materials/'+sign.id+'/history')).j;assert.equal(h[0].before.price,'38');assert.equal(h[0].after.price,'40');assert.match(h[0].reason,/调价/);
 assert.equal((await m.call('PUT','/materials/'+sign.id,{...sign,rule:{type:'per_area'}})).status,400);
 await m.call('PUT','/materials/'+sign.id,{...sign,price:'38',reason:'还原'});});
test('quotes: owner sees own, estimator cannot see manager quote, versions recomputed by server',async()=>{
 const e=await login('estimator'),m=await login('manager'),j=await login('judge');
 const list=(await e.call('GET','/quotes')).j;assert.equal(list.length,2);const ev=list.find(x=>/江城/.test(x.title));assert.equal(ev.total,'13218.70');assert.equal(ev.issues,0);
 const v1=(await e.call('GET','/quotes/'+ev.id+'/versions/1')).j;const doc=structuredClone(v1.doc);doc.items[0].width='7.2';
 const s=(await e.call('POST','/quotes/'+ev.id+'/versions',{doc,note:'改宽度'})).j;assert.equal(s.version,2);assert.ok(s.summary.issues>0);
 const detail=(await j.call('GET','/quotes/'+ev.id)).j;assert.deepEqual(detail.versions.map(v=>v.version),[2,1]);assert.equal(detail.canEdit,false);
 assert.equal((await j.call('POST','/quotes/'+ev.id+'/versions',{doc})).status,403);
 const mq=(await m.call('POST','/quotes',{title:'主管报价',doc:v1.doc})).j;assert.equal((await e.call('GET','/quotes/'+mq.id)).status,403);
 // tampered client result is ignored: server recomputes
 const t=(await e.call('POST','/quotes',{title:'篡改测试',doc:{...v1.doc,claimedTotal:'1'},result:{totals:{total:'1'}}})).j;assert.ok(t.summary.issues>0);assert.equal(t.summary.total,'13218.70');});
test('AI price reference (search mode): sources come from the search engine, every page is read and verified; adoption is manual and logged',async()=>{
 const m=await login('manager'),e=await login('estimator');const mats=(await m.call('GET','/materials')).j.items;const carpet=mats.find(x=>x.name==='迎宾地毯');
 delete process.env.SAIG27_AI_KEY;assert.equal((await m.call('POST','/materials/'+carpet.id+'/price-refs',{})).status,503);
 Object.assign(process.env,{SAIG27_AI_MODE:'search',SAIG27_AI_BASE_URL:'https://ai.example.invalid/compatible-mode/v1',SAIG27_AI_MODEL:'mock-model',SAIG27_AI_KEY:'test-key-not-real',SAIG27_AI_EXTRA:'{"enable_thinking":false}'});
 searchReply={output:{choices:[{message:{content:[{text:'模型自己写的文字不采用 https://fake.example.invalid'}]}}],search_info:{search_results:[
  {index:1,site_name:'示例',title:'展会地毯报价',url:'https://page.example.invalid/a'},{index:2,title:'重复',url:'https://page.example.invalid/a'},
  {index:3,title:'失效',url:'https://dead.example.invalid/x'},{index:4,title:'内网',url:'http://internal.example.invalid/x'},{index:5,title:'脚本',url:'javascript:alert(1)'}]}}};
 mockReply=JSON.stringify({items:[{title:'拉绒地毯',price:'21.50',unit:'元/平方米',date:'2026-10-02',evidence:'2026-10-02 报价：每平方米 21.50 元，不含税，100㎡起订。'},
  {title:'old',price:'19.00',unit:'元/平方米',date:'2025-01-05',evidence:'去年价格 2025-01-05：每平方米 19.00 元。'},{title:'编造',price:'18',unit:'元/平方米',date:'2026-11-01',evidence:'每平方米 18 元'}],summary:'21.5 元/㎡'});
 assert.equal((await e.call('POST','/materials/'+carpet.id+'/price-refs',{})).status,403);
 const r=(await m.call('POST','/materials/'+carpet.id+'/price-refs',{})).j;
 assert.equal(r.mode,'search');assert.deepEqual(r.sources.map(s=>s.url),['https://page.example.invalid/a','https://dead.example.invalid/x','http://internal.example.invalid/x']);
 assert.deepEqual(r.items.map(i=>[i.price,i.url,i.link]),[['21.50','https://page.example.invalid/a','已读取']]);
 const reasons=r.rejected.map(i=>i.reason).join('|');assert.match(reasons,/超过一年/);assert.match(reasons,/原文中找不到 AI 引用的句子/);assert.match(reasons,/网页无法读取/);assert.match(reasons,/内网/);
 searchReply={output:{search_info:{search_results:[{title:'无报价',url:'https://page.example.invalid/b'}]}}};mockReply=JSON.stringify({items:[],summary:''});
 const empty=(await m.call('POST','/materials/'+carpet.id+'/price-refs',{})).j;assert.deepEqual(empty.rejected.map(i=>i.reason),['网页中没有找到该物料的明确报价']);
 mockReply=JSON.stringify({items:[{title:'拉绒地毯',price:'21.50',unit:'元/平方米',date:'2026-10-02',evidence:'2026-10-02 报价：每平方米 21.50 元，不含税，100㎡起订。'}]});
 const sent=JSON.parse(calls.find(c=>String(c.url).includes('/multimodal-generation/')).opt.body);
 assert.equal(calls.find(c=>String(c.url).includes('/multimodal-generation/')).url,'https://ai.example.invalid/api/v1/services/aigc/multimodal-generation/generation');
 assert.equal(sent.parameters.enable_search,true);assert.equal(sent.parameters.search_options.forced_search,true);assert.equal(sent.model,'mock-model');assert.match(sent.input.messages[0].content[0].text,/迎宾地毯/);
 assert.ok(!calls.some(c=>String(c.url).includes('fake.example')));
 assert.equal(JSON.parse(calls.filter(c=>String(c.url).endsWith('/chat/completions')).at(-1).opt.body).enable_thinking,false);
 assert.equal((await m.call('GET','/materials')).j.items.find(x=>x.id===carpet.id).price,'22.8');
 assert.match((await m.call('GET','/price-refs')).j.find(x=>x.id===r.id).query,/^联网检索：迎宾地毯/);
 assert.equal((await m.call('POST','/price-refs/'+r.id+'/adopt',{price:'21.5'})).j.material.price,'21.5');
 assert.equal((await m.call('POST','/price-refs/'+r.id+'/adopt',{price:'21'})).status,409);
 const h=(await m.call('GET','/materials/'+carpet.id+'/history')).j[0];assert.match(h.reason,/人工确认采纳/);
 const audit=(await m.call('GET','/audit')).j;assert.ok(audit.some(a=>a.action==='ai.adopt'));assert.ok(!JSON.stringify(audit).includes('test-key-not-real'));
 searchReply={output:{search_info:{search_results:[]}}};const none=(await m.call('POST','/materials/'+carpet.id+'/price-refs',{})).j;assert.equal(none.items.length,0);assert.match(none.summary,/没有找到/);
 searchStatus=500;assert.equal((await m.call('POST','/materials/'+carpet.id+'/price-refs',{})).status,502);searchStatus=200;
 await m.call('PUT','/materials/'+carpet.id,{...carpet,price:'22.8',reason:'还原'});});
test('admin user management; cannot demote self; disabled user cannot log in',async()=>{
 const a=await login('admin');assert.equal((await a.call('POST','/users',{username:'temp1',display:'临时',role:'estimator',password:'short'})).status,400);
 const u=(await a.call('POST','/users',{username:'temp1',display:'临时',role:'estimator',password:'temp-pass-1234'})).j;assert.equal((await login('temp1','temp-pass-1234')).status,200);
 await a.call('PUT','/users/'+u.id,{active:false});assert.equal((await login('temp1','temp-pass-1234')).status,401);
 const me=(await a.call('GET','/me')).j.user;assert.equal((await a.call('PUT','/users/'+me.id,{role:'viewer'})).status,400);});
test('estimate engine: exact rounding', ()=>{const lib=[{name:'毯',unit:'㎡',price:'10',rule:{type:'cover',rollWidth:'3'}}];
 const r=E.estimate(lib,{defaultLoss:'0'},[{area:'10',materials:['毯']}]);assert.equal(r.points[0].height,'3.34');
 const r2=E.estimate(lib,{defaultLoss:'5'},[{area:'230.5',materials:[{material:'毯',rule:{rollWidth:'4'}}]}]);assert.equal(r2.points[0].height,'60.51');});

test('AI extract mode: reads public pages only; keeps items whose price and sentence are in the page and dated within a year',async()=>{
 const m=await login('manager');const carpet=(await m.call('GET','/materials')).j.items.find(x=>x.name==='迎宾地毯');
 Object.assign(process.env,{SAIG27_AI_MODE:'extract',SAIG27_AI_BASE_URL:'https://ai.example.invalid/v1',SAIG27_AI_MODEL:'mock-model',SAIG27_AI_KEY:'test-key-not-real'});delete process.env.SAIG27_AI_EXTRA;
 assert.equal((await m.call('POST','/materials/'+carpet.id+'/price-refs',{urls:[]})).status,400);
 mockReply=body=>{assert.match(body.messages[0].content,/每平方米 21\.50 元/);assert.doesNotMatch(body.messages[0].content,/var x=1/);return JSON.stringify({items:[
  {title:'展会地毯',price:'21.50',unit:'元/平方米',date:'2026-10-02',dateType:'published',evidence:'2026-10-02 报价：每平方米 21.50 元，不含税，100㎡起订。'},
  {title:'去年',price:'19.00',unit:'元/平方米',date:'2025-01-05',evidence:'去年价格 2025-01-05：每平方米 19.00 元。'},
  {title:'编造',price:'18.80',unit:'元/平方米',date:'2026-11-01',evidence:'特价每平方米 18.80 元'}],summary:'模拟'});};
 const r=(await m.call('POST','/materials/'+carpet.id+'/price-refs',{urls:['https://page.example.invalid/q','http://internal.example.invalid/admin','http://127.0.0.1/api/users','https://page.example.invalid:8443/x']})).j;
 assert.deepEqual(r.items.map(i=>[i.price,i.date]),[['21.50','2026-10-02']]);
 const reasons=r.rejected.map(i=>i.reason);assert.ok(reasons.includes('超过一年'));assert.ok(reasons.includes('原文中找不到 AI 引用的句子'));
 assert.equal(reasons.filter(x=>/内网或保留地址/.test(x)).length,2);assert.ok(reasons.some(x=>/80\/443/.test(x)));
 assert.ok(!calls.some(c=>/internal|127\.0\.0\.1|8443/.test(String(c.url))));
 assert.equal((await m.call('GET','/materials')).j.items.find(x=>x.id===carpet.id).price,'22.8');});
