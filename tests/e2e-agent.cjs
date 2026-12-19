// End-to-end: real AI (organizer gateway) + local render service. Usage: node tests/e2e-agent.cjs <dataDir> [--no-renders]
'use strict';
const fs=require('fs'),path=require('path'),{spawn}=require('child_process');
const dir=process.argv[2]||'/tmp/fn-e2e';fs.mkdirSync(dir,{recursive:true});
for(const l of fs.readFileSync(process.env.HOME+'/.saig27-ai.env','utf8').split('\n')){const m=l.match(/^SAIG27_AI_(KEY|BASE_URL)=(.*)$/);if(m)process.env['FN_AI_'+m[1]]=m[2].trim();}
process.env.FN_AI_BASE_URL=process.env.FN_AI_BASE_URL||'https://llm.markyin.com/v1';
process.env.FN_RENDER_URL='http://127.0.0.1:8791';
const rs=spawn('python3',[path.join(__dirname,'../render/render.py')],{env:{...process.env,FN_RENDER_PORT:'8791'},stdio:['ignore','inherit','inherit']});
const stop=()=>{try{rs.kill();}catch{}};process.on('exit',stop);
const {createApp}=require('../server/app.js');const {seedRaw}=require('../server/seed.js');
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
(async()=>{await sleep(1500);
 const app=createApp({dbFile:path.join(dir,'fn.db'),dataDir:dir,plugins:[require('../server/assist.js'),require('../server/fengniao.js')]});
 if(!app.db.prepare('SELECT COUNT(*) n FROM users').get().n){const pw={};for(const k of ['admin','manager','designer','estimator','producer','sitelead','worker','judge'])pw[k]=k.padEnd(12,'x');seedRaw(app,{passwords:pw});}
 const user=name=>{const u=app.db.prepare('SELECT * FROM users WHERE username=?').get(name);return {...u,perms:app.PERMS[u.role]};};
 const D=user('designer');const I=(u,m,p,b)=>app.invoke(u,m,p,b);
 const pr=await I(D,'POST','/projects',{name:'SAIG 黑客松颁奖典礼',client:'江岸区活动主办方（示例）',eventType:'颁奖典礼＋作品路演',eventDate:'2026-12-20',guests:300,style:'工业风，保留红砖墙与裸露管线的质感，黑色＋霓虹蓝紫点缀',budget:'5 万元以内',demo:true,
  brief:'在旧厂房一层办 300 人的黑客松颁奖典礼。需要：入口签到与导视；LED 大屏前的主舞台背景；参赛作品展示区（易拉宝/展板）；合影打卡区；嘉宾休息区。动线清楚，主通道保持通畅。'});
 console.log('project',pr.id,pr.code);
 const pillars=[];for(const x of [6.2,13.2])for(const y of [5,11,17,23,29,35])pillars.push({type:'pillar',label:'柱',x,y,w:0.6,d:0.6});
 await I(D,'PUT','/projects/'+pr.id+'/venue',{name:'旧厂房一层大厅（按照片估算）',width:20,length:40,height:4.5,objects:[{type:'stage',label:'LED 大屏',x:7,y:0,w:6,d:1.5},{type:'door',label:'主入口',x:9,y:39.8,w:2.4,d:0.2},{type:'door',label:'侧门',x:0,y:20,w:0.2,d:1.8},...pillars]});
 for(const f of fs.readdirSync('/tmp/fn-photos'))await I(D,'POST','/projects/'+pr.id+'/photos',{name:f,type:'image/jpeg',data:fs.readFileSync('/tmp/fn-photos/'+f).toString('base64')});
 const t0=Date.now();const st=await I(D,'POST','/projects/'+pr.id+'/plans',{});console.log('plan start',st);
 let pl;for(;;){await sleep(5000);pl=await I(D,'GET','/projects/'+pr.id+'/plans/'+st.version);
  process.stdout.write('\r'+Math.round((Date.now()-t0)/1000)+'s '+pl.steps.map(s=>s.key+':'+s.status).join(' '));if(pl.status!=='running')break;}
 console.log('\nstatus',pl.status,pl.note||'','ms',pl.durationMs);for(const s of pl.steps)console.log(' -',s.title,s.status,s.ms,s.detail);
 console.log('issues',JSON.stringify(pl.issues));console.log('concept',JSON.stringify(pl.concept));
 fs.writeFileSync(path.join(dir,'plan.json'),JSON.stringify(pl,null,1));
 const Lay=require('../src/layout.js');const v=(await I(D,'GET','/projects/'+pr.id)).venue;
 if(pl.layout){fs.writeFileSync(path.join(dir,'map.svg'),Lay.toSvg(v,pl.layout));for(const r of pl.renders){const f=app.db.prepare('SELECT * FROM files WHERE id=?').get(r.fileId);fs.copyFileSync(path.join(dir,'files',f.rel),path.join(dir,'render-'+r.fileId+'.jpg'));}}
 stop();process.exit(0);
})().catch(e=>{console.error('ERR',e.status,e.message);stop();process.exit(1);});
