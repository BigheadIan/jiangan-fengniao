// Browser check of the second-round features against tests/dev.sh (+ csp-proxy for the production CSP):
// #26 rotated map, drag-to-move, point-count note, unsaved marker, proposal export (PDF);
// #28 setup deadline, overdue marking, zone bars; #29 manual print items, CSV import, batch design upload.
// Usage: PW=<playwright> node tests/fn-deepen-browser.cjs [base]
const {chromium}=require(process.env.PW),fs=require('fs'),os=require('os'),path=require('path');
const BASE=process.argv[2]||'http://127.0.0.1:8791/jiangan-fengniao';const OUT=process.env.SHOTS||'/tmp/fn-shots-deepen';fs.mkdirSync(OUT,{recursive:true});
const LIVE=!!process.env.FN_LIVE;const ACC=LIVE?JSON.parse(fs.readFileSync(os.homedir()+'/.saig27-accounts.json','utf8')):null;const T=LIVE?240000:30000;
const res=[];const ok=(n,c,i='')=>{res.push(c);console.log((c?'PASS ':'FAIL ')+n+(i?' — '+String(i).replace(/\s+/g,' ').slice(0,220):''));};
async function session(b,user,vp={width:1600,height:900}){const ctx=await b.newContext({viewport:vp});const p=await ctx.newPage();p.setDefaultTimeout(T);p.errs=[];
 p.on('pageerror',e=>p.errs.push('pageerror '+e.message));p.on('console',m=>{if(/Content Security Policy|Refused to/.test(m.text()))p.errs.push('CSP '+m.text().slice(0,160));});
 p.on('response',r=>{if(r.status()>=400&&!(r.status()===401&&r.url().endsWith('/me')))p.errs.push(r.status()+' '+r.url());});
 await p.goto(BASE+'/workbench/');await p.fill('#login-user',user);await p.fill('#login-pass',LIVE?ACC[user]:user.padEnd(12,'x'));await p.click('.login-card button.primary');await p.waitForSelector('#fn-header nav a.active');return p;}
(async()=>{const b=await chromium.launch({channel:'chrome',headless:true});
 // ---------- #26 designer ----------
 let p=await session(b,'designer');await p.goto(BASE+'/event-plan/?project=1');await p.waitForSelector('.map-wrap svg g[data-point]');
 ok('long venue map is landscape',await p.$eval('.map-wrap svg',s=>s.dataset.rot==='1'&&s.viewBox.baseVal.width>s.viewBox.baseVal.height));
 const cnt=await p.textContent('.map-wrap ~ p, .card p.muted.small');const note=await p.evaluate(()=>[...document.querySelectorAll('.card p.muted.small')].map(x=>x.textContent).find(t=>t.includes('图上'))||'');
 ok('point-count note explains map vs list',/图上 \d+ 个/.test(note),note);
 await p.evaluate(()=>document.querySelector('.map-wrap').scrollIntoView());await p.screenshot({path:OUT+'/01-map-landscape.png'});
 const id=await p.$eval('.map-wrap g[data-point]',g=>g.dataset.point);await p.waitForSelector(`tr[data-id="${id}"] input`);const before=await p.$eval(`tr[data-id="${id}"]`,tr=>[...tr.querySelectorAll('input[type=number]')].slice(0,2).map(i=>+i.value));
 const box=await (await p.$(`.map-wrap g[data-point="${id}"] rect`)).boundingBox();const cx=box.x+box.width/2,cy=box.y+box.height/2;
 await p.mouse.move(cx,cy);await p.mouse.down();await p.mouse.move(cx+40,cy+10,{steps:6});await p.mouse.move(cx+80,cy+20,{steps:6});await p.mouse.up();await p.waitForTimeout(300);
 const after=await p.$eval(`tr[data-id="${id}"]`,tr=>[...tr.querySelectorAll('input[type=number]')].slice(0,2).map(i=>+i.value));
 // rotated: screen right = +y, screen down = -x
 ok('drag moves point (x down, y up)',after[1]>before[1]&&after[0]<=before[0],id+' '+before+' → '+after);
 ok('unsaved marker shown',await p.$eval('#plan-dirty',e=>!e.hidden));
 await p.click('text=撤销修改');await p.waitForTimeout(300);ok('undo clears marker',await p.$eval('#plan-dirty',e=>e.hidden));
 // proposal export: stub print, then render the print layout to PDF
 await p.evaluate(()=>{window.print=()=>{window.__printed=true;};});await p.click('text=导出方案书（PDF）');await p.waitForFunction(()=>window.__printed===true,null,{timeout:T});
 ok('proposal built',await p.$eval('#fn-proposal',d=>d.querySelectorAll('section').length>=5&&d.textContent.includes('价税合计')));
 await p.emulateMedia({media:'print'});const pdf=OUT+'/proposal.pdf';await p.pdf({path:pdf,format:'A4',printBackground:true});await p.emulateMedia({media:'screen'});
 const pages=(fs.readFileSync(pdf,'latin1').match(/\/Type\s*\/Page[^s]/g)||[]).length;ok('proposal PDF pages',pages>=5,pages+' 页');
 await p.evaluate(()=>dispatchEvent(new Event('afterprint')));ok('proposal removed after print',!(await p.$('#fn-proposal')));
 // setup deadline in brief form
 await p.click('.tabs button:nth-child(1)');await p.waitForSelector('form.card input[type=datetime-local]');await p.fill('form.card input[type=datetime-local]','2026-12-19T20:00');await p.click('form.card button.primary');await p.waitForFunction(()=>/需求已保存/.test(document.getElementById('fn-status')?.textContent||''),null,{timeout:T});
 const pr=await p.evaluate(async()=>(await fetch('/jiangan-fengniao/api/projects/1')).json());ok('deadline saved from brief',pr.setupDeadline==='2026-12-19T20:00',pr.setupDeadline);
 ok('designer no errors',p.errs.length===0,p.errs.join(' | '));
 // ---------- #28 site lead ----------
 p=await session(b,'sitelead');await p.goto(BASE+'/site-progress/?project=1');await p.waitForSelector('.deadline');
 ok('deadline bar',(await p.textContent('.deadline')).includes('2026-12-19 20:00'),await p.textContent('.deadline'));ok('zone bars',(await p.$$('.zones .zone')).length>=3);
 await p.click('.deadline button');await p.fill('dialog input[type=datetime-local]','2026-12-01T18:00');await p.click('dialog button.primary');await p.waitForSelector('.deadline.late');
 const lateTxt=await p.textContent('.deadline');ok('overdue after deadline',/逾期未完成/.test(lateTxt),lateTxt);ok('overdue rows red',(await p.$$('tr.late')).length>0);
 ok('overdue filter',/逾期未完成（\d+）/.test(await p.textContent('.tabs')));await p.screenshot({path:OUT+'/02-progress-overdue.png'});
 await p.click('.deadline button');await p.fill('dialog input[type=datetime-local]','');await p.click('dialog button.primary');await p.waitForFunction(()=>document.querySelector('.deadline')?.textContent.includes('默认'),null,{timeout:T});
 ok('clear deadline → default eve 22:00',(await p.textContent('.deadline')).includes('默认'),await p.textContent('.deadline'));
 ok('sitelead no errors',p.errs.length===0,p.errs.join(' | '));
 // ---------- #29 producer ----------
 p=await session(b,'producer');await p.goto(BASE+'/print-files/?project=1');await p.waitForSelector('.fn-table tbody tr');const n0=(await p.$$('.card:not(#jobs) .fn-table tbody tr')).length;
 await p.click('text=＋ 手动添加印刷项');const d=p.locator('dialog');await d.locator('input').nth(0).fill('EX-01');await d.locator('input').nth(1).fill('工作证');await d.locator('input').nth(3).fill('90');await d.locator('input').nth(4).fill('130');await d.locator('input').nth(5).fill('50');
 await d.locator('button.primary').click();await p.waitForFunction(n=>document.querySelectorAll('.card:not(#jobs) .fn-table tbody tr').length===n+1,n0);ok('manual item added',true);
 const csv=path.join(os.tmpdir(),'fn-size.csv');fs.writeFileSync(csv,'﻿物料编码,物料,材质,成品宽mm,成品高mm,数量,出血mm\nEX-02,彩印横幅,,6000,900,2,\nEX-03,分流桌牌,,210,100,20,3\n');
 await p.setInputFiles('input[accept=".csv,text/csv"]',csv);await p.waitForFunction(n=>document.querySelectorAll('.card:not(#jobs) .fn-table tbody tr').length===n+3,n0);ok('CSV imported',true);
 // batch upload: name contains the code
 const png=path.join(os.tmpdir(),'EX-03 分流桌牌 终稿.png');const pdfPath=path.join(os.tmpdir(),'EX-01.pdf');const {execSync}=require('child_process');
 execSync(`python3 -c "from PIL import Image;Image.new('RGB',(3200,1520),(30,90,160)).save('${png}')"`);execSync(`python3 -c "import fitz;o=fitz.open();pg=o.new_page(width=266,height=377);pg.draw_rect(pg.rect,color=(0.1,0.4,0.6),fill=(0.1,0.4,0.6));o.save('${pdfPath}')"`);
 await p.setInputFiles('input[multiple][accept^="application/pdf"]',[png,pdfPath]);await p.waitForFunction(()=>/已上传 2 份设计稿/.test(document.getElementById('fn-status')?.textContent||''),null,{timeout:T});
 const rowTxt=await p.textContent('.card:not(#jobs) .fn-table tbody');ok('batch upload matched by name',rowTxt.includes('EX-03 分流桌牌 终稿.png')&&rowTxt.includes('EX-01.pdf'));
 await p.screenshot({path:OUT+'/03-print-manual.png',fullPage:false});
 const prevJob=await p.evaluate(()=>(document.querySelector('#jobs h3')?.textContent.match(/#(\d+)/)||[])[1]||'');
 await p.check('input[type=checkbox] >> nth=0');await p.click('#run-btn');await p.waitForFunction(pj=>{const t=document.querySelector('#jobs h3')?.textContent||'';const m=t.match(/#(\d+)/);return m&&m[1]!==pj&&/全部完成|部分完成|失败/.test(t);},prevJob,{timeout:T*2});
 const jt=await p.textContent('#jobs');ok('RGB design flagged for CMYK',jt.includes('RGB 颜色'),'');ok('CMYK sample shown',jt.includes('CMYK'));ok('batch includes manual items',/EX-01/.test(jt)&&/EX-03/.test(jt)&&(await p.textContent('#jobs h3')).includes('全部完成'),await p.textContent('#jobs .muted.small'));
 p.once('dialog',dg=>dg.accept());await p.locator('.card:not(#jobs) .fn-table tbody tr',{hasText:'EX-02'}).first().locator('button.link').click();await p.waitForFunction(n=>document.querySelectorAll('.card:not(#jobs) .fn-table tbody tr').length===n+2,n0);ok('manual item deleted',true);
 ok('producer no errors',p.errs.length===0,p.errs.join(' | '));
 if(LIVE){const c=await p.evaluate(async()=>{const me=await (await fetch('/jiangan-fengniao/api/me')).json();const r=await fetch('/jiangan-fengniao/api/projects/1/print-extra',{method:'PUT',headers:{'Content-Type':'application/json','X-CSRF-Token':me.csrf},body:JSON.stringify({rows:[]})});return r.status;});ok('live cleanup: manual items removed',c===200,c);}
 await b.close();console.log(res.filter(Boolean).length+'/'+res.length+' passed');process.exit(res.every(Boolean)?0:1);})().catch(e=>{console.error('ERR',e.message);process.exit(1);});
