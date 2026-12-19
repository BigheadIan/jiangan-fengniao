// Browser check of the #26 page against tests/dev.sh. Usage: PW=<playwright module> node tests/fn-plan-browser.cjs [base]
const {chromium}=require(process.env.PW),fs=require('fs');const BASE=process.argv[2]||'http://127.0.0.1:8790/jiangan-fengniao';const OUT=process.env.SHOTS||'/tmp/fn-shots';
(async()=>{const b=await chromium.launch({channel:'chrome',headless:true});const ctx=await b.newContext({viewport:{width:1600,height:900}});const p=await ctx.newPage();
 const errs=[];p.on('pageerror',e=>errs.push('pageerror '+e.message));p.on('console',m=>{if(/Content Security Policy|Refused to/.test(m.text()))errs.push('CSP '+m.text().slice(0,160));});p.on('response',r=>{if(r.status()>=400&&!(r.status()===401&&r.url().endsWith('/me')))errs.push(r.status()+' '+r.url());});
 const res=[];const ok=(n,c,i='')=>{res.push(c);console.log((c?'PASS ':'FAIL ')+n+(i?' — '+i:''));};const shot=n=>p.screenshot({path:OUT+'/'+n+'.png'});
 await p.goto(BASE+'/event-plan/');await p.fill('#login-user','designer');await p.fill('#login-pass','designerxxxx');await p.click('.login-card button.primary');
 await p.waitForSelector('#fn-header nav a.active',{timeout:8000});ok('login → header',true,await p.textContent('#fn-header nav'));
 await p.waitForSelector('.fn-table tbody tr');ok('project list',(await p.$$('.fn-table tbody tr')).length>=1);await shot('01-list');
 await p.click('.fn-table tbody tr a');await p.waitForSelector('.steps li');ok('plan tab steps',(await p.$$('.steps li.done')).length===7);
 await p.waitForSelector('.map-wrap svg g[data-point]');ok('map points',(await p.$$('.map-wrap svg g[data-point]')).length>5);
 await p.waitForFunction(()=>[...document.querySelectorAll('.renders img')].every(i=>i.complete&&i.naturalWidth>0),null,{timeout:15000}).then(()=>ok('renders load',true),()=>ok('renders load',false));
 await p.waitForSelector('tr[data-id]');ok('points table',(await p.$$('tr[data-id]')).length>5);await shot('02-plan');
 await p.locator('.map-wrap svg g[data-point]').nth(2).click();await p.waitForTimeout(400);ok('map click highlights row',!!(await p.$('tr.hl')));
 await p.evaluate(()=>scrollTo(0,document.body.scrollHeight*0.45));await shot('03-plan-mid');
 await p.click('.tabs button:nth-child(3)');await p.waitForSelector('.cards strong');await p.waitForTimeout(500);ok('bill tab quote total',(await p.textContent('.cards')).includes('19,692.83'),(await p.textContent('.cards')).replace(/\s+/g,' '));await shot('04-bill');
 await p.click('.tabs button:nth-child(1)');await p.waitForSelector('.photos img');ok('brief tab photos',(await p.$$('.photos img')).length===5);await shot('05-brief');
 await p.click('.tabs button:nth-child(4)');await p.waitForSelector('.fn-table tbody tr');ok('versions',true);
 // assistant
 await p.click('#fn-assist-btn');await p.fill('#fn-assist-input','我要看这个项目的施工进度');await p.click('#fn-assist-send');
 await p.waitForFunction(()=>document.querySelectorAll('#fn-assist-log .msg.assistant').length>=2&&!document.querySelector('#fn-assist-log').textContent.includes('思考中'),null,{timeout:90000}).catch(()=>{});
 await p.waitForTimeout(500);const log=await p.textContent('#fn-assist-log');ok('assistant replies',/打开|进度/.test(log),log.slice(-120));await shot('06-assist');
 ok('no page errors',errs.length===0,errs.slice(0,5).join(' | '));
 await b.close();console.log(res.filter(Boolean).length+'/'+res.length+' passed');process.exit(res.every(Boolean)?0:1);})().catch(e=>{console.error('ERR',e.message);process.exit(1);});
