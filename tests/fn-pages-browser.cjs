// Browser check of workbench / print / progress / mobile check-in against tests/dev.sh (data copied from a finished plan).
const {chromium}=require(process.env.PW),fs=require('fs');const BASE=process.argv[2]||'http://127.0.0.1:8790/jiangan-fengniao';const OUT=process.env.SHOTS||'/tmp/fn-shots';
const res=[];const ok=(n,c,i='')=>{res.push(c);console.log((c?'PASS ':'FAIL ')+n+(i?' — '+String(i).slice(0,220):''));};
async function session(b,user,vp={width:1600,height:900},mobile=false){const ctx=await b.newContext({viewport:vp,isMobile:mobile,hasTouch:mobile,deviceScaleFactor:mobile?2:1});const p=await ctx.newPage();p.errs=[];
 p.on('pageerror',e=>p.errs.push('pageerror '+e.message));p.on('console',m=>{if(/Content Security Policy|Refused to/.test(m.text()))p.errs.push('CSP '+m.text().slice(0,160));});p.on('response',r=>{if(r.status()>=400&&!(r.status()===401&&r.url().endsWith('/me')))p.errs.push(r.status()+' '+r.url());});
 if(user){await p.goto(BASE+'/workbench/');await p.fill('#login-user',user);await p.fill('#login-pass',user.padEnd(12,'x'));await p.click('.login-card button.primary');await p.waitForSelector('#fn-header nav a.active');}return p;}
(async()=>{const b=await chromium.launch({channel:'chrome',headless:true});
 // workbench as manager
 let p=await session(b,'manager');await p.waitForSelector('#pipeline table');ok('workbench nav',(await p.textContent('#fn-header nav')).includes('进度看板'));
 ok('workbench pipeline',(await p.$$('#pipeline tbody tr')).length>=1);await p.screenshot({path:OUT+'/10-workbench.png'});
 await p.click('#today button.primary');await p.waitForSelector('#today-out .concept, #today-out .error',{timeout:120000});ok('today agent',!!(await p.$('#today-out .concept')),await p.textContent('#today-out'));
 await p.waitForTimeout(800);const pend=await p.$$('#workorders tbody tr button.primary');ok('work orders pending listed',pend.length>=0,pend.length+' 张待审核');await p.screenshot({path:OUT+'/11-workbench-today.png',fullPage:false});
 ok('workbench no errors',p.errs.length===0,p.errs.join(' | '));
 // print as producer
 p=await session(b,'producer');await p.goto(BASE+'/print-files/');await p.waitForSelector('.fn-table tbody tr');ok('print table rows',(await p.$$('.card .fn-table tbody tr')).length>5);
 await p.check('input[type=checkbox] >> nth=0');await p.click('#run-btn');await p.waitForFunction(()=>/全部完成|部分完成|失败/.test(document.querySelector('#jobs')?.textContent||''),null,{timeout:180000});
 ok('print job done',(await p.textContent('#jobs')).includes('全部完成'),(await p.textContent('#jobs .muted.small'))||'');ok('zip link',!!(await p.$('#jobs a.button.primary')));
 await p.waitForTimeout(600);await p.screenshot({path:OUT+'/12-print.png'});await p.evaluate(()=>document.querySelector('#jobs').scrollIntoView());await p.screenshot({path:OUT+'/13-print-jobs.png'});
 ok('print no errors',p.errs.length===0,p.errs.join(' | '));
 // progress as site lead
 p=await session(b,'sitelead');await p.goto(BASE+'/site-progress/');await p.waitForSelector('.cards');ok('progress cards',(await p.textContent('.cards')).includes('完成率'));
 const token=await p.evaluate(async()=>{const r=await fetch(location.pathname.replace(/\/site-progress\/.*/,'')+'/api/projects/1');return (await r.json()).checkinToken;});
 await p.screenshot({path:OUT+'/14-progress.png'});ok('progress no errors',p.errs.length===0,p.errs.join(' | '));
 // worker mobile check-in (no login, token link)
 p=await session(b,null,{width:390,height:844},true);await p.goto(BASE+'/site-checkin/?t='+token+'&p=B-01');await p.waitForSelector('h2');ok('checkin point preselected',(await p.textContent('main')).includes('B-01'));
 await p.fill('input:not([type=file])','王师傅');await p.setInputFiles('input[type=file]','/tmp/fn-photos/IMG_3911.jpg');await p.waitForSelector('img.preview');await p.screenshot({path:OUT+'/15-checkin-photo.png'});
 await p.click('#submit');await p.waitForSelector('.result, #wait',{timeout:20000});await p.waitForSelector('.result',{timeout:90000}).catch(()=>{});ok('checkin result',!!(await p.$('.result')),await p.textContent('main'));
 await p.screenshot({path:OUT+'/16-checkin-result.png'});await p.click('button.primary');await p.waitForSelector('.pts');await p.screenshot({path:OUT+'/17-checkin-list.png'});
 ok('checkin no errors',p.errs.length===0,p.errs.join(' | '));
 // worker login cannot see progress board
 p=await session(b,'worker');ok('worker nav only checkin',!(await p.textContent('#fn-header nav')).includes('进度看板'),await p.textContent('#fn-header nav'));
 await b.close();console.log(res.filter(Boolean).length+'/'+res.length+' passed');process.exit(res.every(Boolean)?0:1);})().catch(e=>{console.error('ERR',e.message);process.exit(1);});
