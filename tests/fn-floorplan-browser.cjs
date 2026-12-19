// Floor-plan import (#26 venue editor) + WeChat progress summary (#28).
// Calibrates the self-drawn banquet-hall plan (venue2/floorplan-banquet.png: 10 m scale bar, 36 × 20 m hall), adds the main
// entrance by clicking two corners on the plan, saves. Usage: PW=<playwright> node tests/fn-floorplan-browser.cjs [base]
const {chromium}=require(process.env.PW),fs=require('fs'),os=require('os'),path=require('path');
const BASE=process.argv[2]||'http://127.0.0.1:8791/jiangan-fengniao';const OUT=process.env.SHOTS||'/tmp/fn-shots-floorplan';fs.mkdirSync(OUT,{recursive:true});
const LIVE=!!process.env.FN_LIVE;const ACC=LIVE?JSON.parse(fs.readFileSync(os.homedir()+'/.saig27-accounts.json','utf8')):null;const T=LIVE?240000:30000;
const PLAN=path.join(__dirname,'../../venue2/floorplan-banquet.png');const PTS=JSON.parse(fs.readFileSync(path.join(__dirname,'../../venue2/floorplan-points.json'),'utf8'));
const res=[];const ok=(n,c,i='')=>{res.push(c);console.log((c?'PASS ':'FAIL ')+n+(i?' — '+String(i).replace(/\s+/g,' ').slice(0,220):''));};
async function session(b,user){const ctx=await b.newContext({viewport:{width:1600,height:900},permissions:['clipboard-read','clipboard-write']});const p=await ctx.newPage();p.setDefaultTimeout(T);p.errs=[];
 p.on('pageerror',e=>p.errs.push('pageerror '+e.message));p.on('console',m=>{if(/Content Security Policy|Refused to/.test(m.text()))p.errs.push('CSP '+m.text().slice(0,160));});
 p.on('response',r=>{if(r.status()>=400&&!(r.status()===401&&r.url().endsWith('/me')))p.errs.push(r.status()+' '+r.url());});
 await p.goto(BASE+'/workbench/');await p.fill('#login-user',user);await p.fill('#login-pass',LIVE?ACC[user]:user.padEnd(12,'x'));await p.click('.login-card button.primary');await p.waitForSelector('#fn-header nav a.active');return p;}
const apiIn=(p,method,pa,body)=>p.evaluate(async([m,pa,bo])=>{const me=await (await fetch('/jiangan-fengniao/api/me')).json();
 const r=await fetch('/jiangan-fengniao/api'+pa,{method:m,headers:{'Content-Type':'application/json','X-CSRF-Token':me.csrf},body:bo?JSON.stringify(bo):undefined});return {status:r.status,j:await r.json().catch(()=>null)};},[method,pa,body]);
(async()=>{const b=await chromium.launch({channel:'chrome',headless:true});
 let p=await session(b,'designer');let pid=+(process.env.FN_PID||0);
 if(!pid){const c=await apiIn(p,'POST','/projects',{name:process.env.FN_NAME||'平面图导入测试',client:'示例',eventType:'年会',eventDate:'2027-01-15',guests:280,demo:true});pid=c.j.id;}
 ok('project',pid>0,'project '+pid);
 await p.goto(BASE+'/event-plan/?project='+pid);await p.waitForSelector('.tabs');await p.click('.tabs button:nth-child(1)');await p.waitForSelector('input[accept="image/jpeg,image/png,application/pdf"]',{state:'attached'});
 await p.setInputFiles('input[accept="image/jpeg,image/png,application/pdf"]',PLAN);await p.waitForSelector('dialog img');await p.waitForFunction(()=>document.querySelector('dialog img').naturalWidth>0);
 const at=async([x,y])=>{const r=await p.$eval('dialog img',i=>{const b=i.getBoundingClientRect();return {x:b.x,y:b.y,w:b.width,h:b.height,nw:i.naturalWidth,nh:i.naturalHeight};});
  // the dialog image is compressed client-side (max 2400 px) — scale from the original file's size
  await p.mouse.click(r.x+x*r.w/PTS.size[0],r.y+y*r.h/PTS.size[1]);};
 await at(PTS.scale[0]);await at(PTS.scale[1]);await p.fill('dialog input[type=number]','10');await p.screenshot({path:OUT+'/01-calibrate-scale.png'});await p.click('dialog button.primary');
 await at(PTS.tl);await at(PTS.br);await p.screenshot({path:OUT+'/02-calibrate-corners.png'});await p.click('dialog button.primary');await p.waitForSelector('dialog',{state:'detached'});
 const [wv,lv]=await p.$$eval('.grid2 .grid3 input[type=number]',a=>a.slice(0,2).map(i=>+i.value));ok('calibrated size ≈ 36 × 20 m',Math.abs(wv-36)<=0.3&&Math.abs(lv-20)<=0.3,wv+' × '+lv);
 ok('underlay shown in editor',!!(await p.$('.map-wrap svg image')));
 // add main entrance (x 35.8–36, y 8–11.6) and LED screen (x 0–0.6, y 6.5–13.5) by clicking two corners on the plan
 const svgPt=async(xm,ym)=>{const r=await p.$eval('.map-wrap svg',s=>{const b=s.getBoundingClientRect();return {x:b.x,y:b.y,sc:b.width/s.viewBox.baseVal.width,k:+s.dataset.k,pad:+s.dataset.pad};});return [r.x+(r.pad+xm*r.k)*r.sc,r.y+(r.pad+ym*r.k)*r.sc];};
 const boxAdd=async(type,a,c)=>{await p.selectOption('#add-type',type);
  await p.click('#add-type + button');console.log('btn',await p.textContent('#add-type + button'),await p.evaluate(()=>document.getElementById('fn-status')?.textContent));let q=await svgPt(...a);await p.mouse.click(...q);q=await svgPt(...c);await p.mouse.click(...q);await p.click('#add-type + button');};
 const n0=(await p.$$('.grid2 .fn-table tbody tr')).length;
 await boxAdd('door',[35.75,8],[36,11.6]);await boxAdd('stage',[0,6.5],[0.6,13.5]);
 const n1=(await p.$$('.grid2 .fn-table tbody tr')).length;ok('box-added 2 objects',n1===n0+2,n0+' → '+n1);
 await p.evaluate(()=>document.querySelectorAll('.card')[1].scrollIntoView());await p.screenshot({path:OUT+'/03-editor-underlay.png'});
 await p.click('text=保存场地');await p.waitForFunction(()=>/场地已保存/.test(document.getElementById('fn-status')?.textContent||''));
 const v=(await apiIn(p,'GET','/projects/'+pid)).j.venue;ok('venue saved with underlay',v&&v.underlay&&v.underlay.fileId>0&&Math.abs(v.width-36)<=0.3,JSON.stringify({w:v?.width,l:v?.length,u:v?.underlay}));
 const door=v.objects.find(o=>o.type==='door');ok('door position from plan',door&&Math.abs(door.y-8)<0.3&&door.x>35,JSON.stringify(door));
 ok('designer no errors',p.errs.length===0,p.errs.join(' | '));
 if(!process.env.FN_SKIP_SUMMARY){
  p=await session(b,'sitelead');await p.goto(BASE+'/site-progress/?project='+(process.env.FN_SUMMARY_PID||1));await p.waitForSelector('.cards');await p.click('text=复制进度摘要（发微信群）');await p.waitForSelector('dialog textarea');
  const t=await p.$eval('dialog textarea',x=>x.value);ok('WeChat summary text',/施工进度/.test(t)&&/已完成 \d+\/\d+/.test(t)&&!/http/.test(t),t.split('\n').slice(0,3).join(' / '));
  const clip=await p.evaluate(()=>navigator.clipboard.readText().catch(()=>''));ok('summary copied to clipboard',clip===t);await p.screenshot({path:OUT+'/04-summary.png'});
  ok('sitelead no errors',p.errs.length===0,p.errs.join(' | '));}
 fs.writeFileSync(OUT+'/result.json',JSON.stringify({pid}));await b.close();console.log(res.filter(Boolean).length+'/'+res.length+' passed, project '+pid);process.exit(res.every(Boolean)?0:1);})().catch(e=>{console.error('ERR',e.message);process.exit(1);});
