// Banquet tables in the venue editor: box a region → centred grid of round tables, avoiding pillars/doors/stage/fixed;
// saved via API; map shows circles + legend; layout validate treats tables as obstacles.
// Usage: PW=<playwright> [FN_LIVE=1 FN_PID=<id>] node tests/tables-browser.cjs [base]
const {chromium}=require(process.env.PW),fs=require('fs'),os=require('os');
const BASE=process.argv[2]||'http://127.0.0.1:8791/jiangan-fengniao';const LIVE=!!process.env.FN_LIVE;const T=LIVE?300000:30000;const OUT=process.env.SHOTS||'/tmp/fn-shots-tables';fs.mkdirSync(OUT,{recursive:true});
const ACC=LIVE?JSON.parse(fs.readFileSync(os.homedir()+'/.saig27-accounts.json','utf8')):null;
const res=[];const ok=(n,c,i='')=>{res.push(c);console.log((c?'PASS ':'FAIL ')+n+(i?' — '+String(i).replace(/\s+/g,' ').slice(0,260):''));};
const OBJS=[{"type":"door","label":"主入口","x":35.7,"y":8,"w":0.2,"d":3.6},{"type":"stage","label":"LED 屏","x":0,"y":6.5,"w":0.6,"d":7},{"type":"door","label":"后厨通道","x":3,"y":19.8,"w":1.8,"d":0.2},{"type":"door","label":"侧门","x":26,"y":19.8,"w":2.4,"d":0.2},{"type":"fixed","label":"吧台","x":30,"y":16.8,"w":5.4,"d":2.6},{"type":"pillar","label":"柱","x":11.6,"y":9.6,"w":0.8,"d":0.8},{"type":"pillar","label":"柱","x":23.6,"y":9.6,"w":0.8,"d":0.8}];
(async()=>{const b=await chromium.launch({channel:'chrome',headless:true});const ctx=await b.newContext({viewport:{width:1600,height:900}});const p=await ctx.newPage();p.setDefaultTimeout(T);const errs=[];
 p.on('pageerror',e=>errs.push('pageerror '+e.message));p.on('console',m=>{if(/Content Security Policy|Refused to/.test(m.text()))errs.push('CSP '+m.text().slice(0,160));});
 p.on('response',r=>{if(r.status()>=400&&!(r.status()===401&&r.url().endsWith('/me')))errs.push(r.status()+' '+r.url());});
 await p.goto(BASE+'/workbench/');await p.fill('#login-user','designer');await p.fill('#login-pass',LIVE?ACC.designer:'designer'.padEnd(12,'x'));await p.click('.login-card button.primary');await p.waitForSelector('#fn-header nav a.active');
 const call=(m,u,body)=>p.evaluate(async([m,u,body])=>{const me=await (await fetch('/jiangan-fengniao/api/me')).json();const r=await fetch('/jiangan-fengniao/api'+u,{method:m,headers:{'Content-Type':'application/json','X-CSRF-Token':me.csrf},body:body?JSON.stringify(body):undefined});return [r.status,await r.json().catch(()=>null)];},[m,u,body]);
 let pid=+process.env.FN_PID||0;
 if(!pid){const [,pr]=await call('POST','/projects',{name:'宴会厅圆桌测试',eventType:'企业年会',eventDate:'2027-01-15',guests:280,demo:true});pid=pr.id;
  const [s]=await call('PUT','/projects/'+pid+'/venue',{name:'宴会厅',width:35.9,length:20,height:4.5,objects:OBJS});ok('venue set',s===200,s);}
 const [,before]=await call('GET','/projects/'+pid);const keep=before.venue.objects.filter(o=>o.type!=='table');
 await p.goto(BASE+'/event-plan/?project='+pid);await p.waitForSelector('.tabs button');await p.click('.tabs button:nth-child(1)');await p.waitForSelector('#add-type');
 if(before.venue.objects.some(o=>o.type==='table')){await p.click('text=清除圆桌');}
 const inputs=p.locator('span:has-text("宴会圆桌：桌径") input');await inputs.nth(0).fill('1.8');const TB=(process.env.TB||'3.5,1.6,29.5,18.6,3.4').split(',').map(Number);await inputs.nth(1).fill(String(TB[4]));await inputs.nth(2).fill('28');
 await p.selectOption('#add-type','table');await p.click('text=在图上框选添加');
 const svg=p.locator('.map-wrap svg').first();const at=async(x,y)=>{const bb=await svg.boundingBox();const d=await svg.evaluate(s=>({k:+s.dataset.k,pad:+s.dataset.pad,vw:s.viewBox.baseVal.width}));const sc=bb.width/d.vw;await p.mouse.click(bb.x+(d.pad+x*d.k)*sc,bb.y+(d.pad+y*d.k)*sc);};
 await at(TB[0],TB[1]);await at(TB[2],TB[3]);await p.waitForFunction(()=>/已排 \d+ 张圆桌/.test(document.getElementById('fn-status')?.textContent||''));
 const msg=await p.textContent('#fn-status');ok('tables laid out',/已排 2[0-8] 张/.test(msg),msg);
 await p.getByRole('button',{name:'完成',exact:true}).click();ok('add mode ends',await p.getByRole('button',{name:'在图上框选添加'}).isVisible());const circles=await p.$$eval('.map-wrap svg circle',c=>c.length);const NT=+(msg.match(/共 (\d+) 张/)||[])[1];ok('circles drawn',circles===NT,circles);
 await p.click('text=保存场地');await p.waitForFunction(()=>/场地已保存/.test(document.getElementById('fn-status')?.textContent||''));
 const [,after]=await call('GET','/projects/'+pid);const tb=after.venue.objects.filter(o=>o.type==='table');ok('saved tables',tb.length===NT&&tb[NT-1].label==='桌'+NT,tb.length);
 const ov=(a,o,g)=>a.x<o.x+o.w+g&&o.x<a.x+a.w+g&&a.y<o.y+o.d+g&&o.y<a.y+a.d+g;
 ok('no table on pillar/door/stage/fixed',!tb.some(t=>keep.filter(o=>!['window','power'].includes(o.type)).some(o=>ov(t,o,0.29))));
 ok('other objects kept',after.venue.objects.length===keep.length+NT);
 ok('underlay kept',JSON.stringify(after.venue.underlay)===JSON.stringify(before.venue.underlay));
 const v=await p.evaluate(()=>{const L=window.Layout;const venue={width:35.9,length:20,objects:[{type:'table',x:10,y:10,w:1.8,d:1.8}]};return L.validate(venue,{zones:[],points:[{id:'E-01',zone:'E',material:'导视牌',x:10.2,y:10.2,w:0.6,d:0.4,qty:'1'}]},[{name:'导视牌',unit:'件',price:100}]);});
 ok('layout treats table as obstacle',v.issues.some(i=>i.id==='E-01'),JSON.stringify(v.issues));
 await p.evaluate(()=>document.querySelector('.map-wrap').scrollIntoView({block:'center'}));await p.screenshot({path:OUT+'/tables-editor.png'});
 ok('no errors',errs.length===0,errs.join(' | '));console.log('pid',pid);
 await b.close();console.log(res.filter(Boolean).length+'/'+res.length+' passed');process.exit(res.every(Boolean)?0:1);})().catch(e=>{console.error('ERR',e.message);process.exit(1);});
