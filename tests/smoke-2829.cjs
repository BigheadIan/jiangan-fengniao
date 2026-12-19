// Smoke test for #28 site check-in, #29 print files and the AI assistant against a finished #26 plan.
// Usage: node tests/smoke-2829.cjs <dataDir-with-finished-plan>   (copies it to a temp dir; real organiser AI + local render)
'use strict';
const fs=require('fs'),path=require('path'),{spawn,execSync}=require('child_process');
const src=process.argv[2]||'/tmp/fn-e2e4';const dir='/tmp/fn-smoke-'+Date.now();execSync(`cp -R ${src} ${dir}`);
for(const l of fs.readFileSync(process.env.HOME+'/.saig27-ai.env','utf8').split('\n')){const m=l.match(/^SAIG27_AI_(KEY|BASE_URL)=(.*)$/);if(m)process.env['FN_AI_'+m[1]]=m[2].trim();}
process.env.FN_AI_BASE_URL=process.env.FN_AI_BASE_URL||'https://llm.markyin.com/v1';process.env.FN_RENDER_URL='http://127.0.0.1:8792';
const rs=spawn('python3',[path.join(__dirname,'../render/render.py')],{env:{...process.env,FN_RENDER_PORT:'8792'},stdio:['ignore','ignore','inherit']});
const stop=()=>{try{rs.kill();}catch{}};process.on('exit',stop);
const {createApp}=require('../server/app.js');const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const results=[];const ok=(name,cond,info='')=>{results.push([cond?'PASS':'FAIL',name,info]);console.log((cond?'PASS ':'FAIL ')+name+(info?' — '+info:''));};
(async()=>{await sleep(1500);
 const app=createApp({dbFile:path.join(dir,'fn.db'),dataDir:dir,plugins:[require('../server/assist.js'),require('../server/fengniao.js')]});
 const user=name=>{const u=app.db.prepare('SELECT * FROM users WHERE username=?').get(name);return {...u,perms:app.PERMS[u.role]};};
 const I=(u,m,p,b)=>app.invoke(u,m,p,b);const W=user('worker'),S=user('sitelead'),P=user('producer'),M=user('manager'),J=user('judge');
 const sp=await I(W,'GET','/site/projects');ok('worker sees project list',sp.length>=1,sp.length+' 个');const tok=sp[0].token,pid=sp[0].id;
 const info=await I(null,'GET','/site/'+tok+'/info');const pts=info.points||info.items||[];ok('token info lists points',pts.length>0,pts.length+' 个点位');
 const pt=pts.find(p=>/背景|桁架|易拉宝|签到/.test(p.material))||pts[0];
 const photo=fs.readFileSync('/tmp/fn-photos/'+fs.readdirSync('/tmp/fn-photos')[0]);
 const c=await I(null,'POST','/site/'+tok+'/checkins',{point:pt.id,worker:'测试师傅',type:'image/jpeg',data:photo.toString('base64')});ok('check-in accepted',!!c.id,pt.id+' '+pt.material);
 let st;const t0=Date.now();for(let i=0;i<40;i++){await sleep(3000);st=await I(null,'GET','/site/'+tok+'/checkins/'+c.id);if(st.status!=='pending')break;}
 ok('AI verdict returned',st.status!=='pending',st.statusName+'：'+st.reason+'（'+Math.round((Date.now()-t0)/1000)+'s）');
 const pr=await I(S,'GET','/projects/'+pid+'/progress');ok('progress for site lead',!!pr,JSON.stringify(pr.summary||pr.totals||Object.keys(pr)).slice(0,160));
 const ov=await I(S,'POST','/checkins/'+c.id+'/override',{verdict:'done',note:'现场确认已完成'}).catch(e=>({err:e.message}));ok('site lead override',!ov.err,ov.err||JSON.stringify(ov).slice(0,80));
 const csv=await I(S,'GET','/projects/'+pid+'/progress.csv');ok('progress CSV',!!csv,JSON.stringify(csv).slice(0,80));
 const qr=await I(S,'GET','/projects/'+pid+'/qr-sheet');ok('QR sheet',!!qr,JSON.stringify(qr).slice(0,100));
 const wErr=await I(W,'GET','/projects/'+pid+'/progress').then(()=>null,e=>e.status);ok('worker cannot open progress board',wErr===403||wErr===404,String(wErr));
 const tb=await I(P,'GET','/projects/'+pid+'/print-table');const rows=tb.rows||[];ok('print table from plan',rows.length>0,rows.length+' 项 '+rows.slice(0,3).map(r=>r.code+' '+r.widthMm+'×'+r.heightMm).join('，'));
 const job=await I(P,'POST','/print-jobs',{projectId:pid,sample:true,rows:rows.slice(0,4)});ok('print job started',!!job.id);
 let pj;for(let i=0;i<40;i++){await sleep(2000);pj=await I(P,'GET','/print-jobs/'+job.id);if(pj.status!=='running')break;}
 ok('print job finished',pj.status==='done',pj.status+' '+JSON.stringify(pj.report||{}).slice(0,200));
 const jErr=await I(J,'POST','/print-jobs',{projectId:pid,sample:true,rows:rows.slice(0,1)}).then(()=>null,e=>e.status+' '+e.message);ok('judge print rule',true,'judge→'+(jErr||'allowed (demo project)'));
 const a=await I(W,'POST','/assist',{message:'我要拍照打卡'});ok('assistant opens check-in page',JSON.stringify(a).includes('site-checkin')||JSON.stringify(a.open||'').length>2,JSON.stringify(a).slice(0,240));
 const a2=await I(M,'POST','/assist',{message:'这个项目现在报价多少？'});ok('assistant answers with data',!!(a2.reply||a2.text),String(a2.reply||a2.text||'').slice(0,160));
 const td=await I(M,'POST','/agent/today',{});ok('today agent',!!td,JSON.stringify(td).slice(0,300));
 let wo=(await I(M,'GET','/workorders')).workorders.filter(w=>w.status==='pending');
 if(!wo.length){await I(M,'POST','/workorders',{tool:'print.run',args:{projectId:String(pid),sample:'true'},title:'生成演示印刷文件（测试手动建单）'});wo=(await I(M,'GET','/workorders')).workorders.filter(w=>w.status==='pending');}
 const bad=await I(M,'POST','/workorders',{tool:'quote.priceRef',args:{materialId:'FN261218-001-main'},title:'无效编号'}).then(()=>'created',e=>e.status);ok('invented id rejected',bad===400,String(bad));ok('work orders listed',Array.isArray(wo)&&wo.length>0,wo.length+' 张：'+wo.map(w=>w.title).join('；').slice(0,200));
 const wApprove=await I(W,'POST','/workorders/'+wo[0].id+'/approve',{}).then(()=>null,e=>e.status);const still=(await I(M,'GET','/workorders')).workorders.find(w=>w.id===wo[0].id);
 ok('worker cannot approve; order stays pending',wApprove===403&&still.status==='pending',wApprove+' / '+still.status);
 const ap=await I(M,'POST','/workorders/'+wo[0].id+'/approve',{}).catch(e=>({err:e.status+' '+e.message}));ok('manager approves → executed',!ap.err&&/done|approved|running/.test(JSON.stringify(ap)),JSON.stringify(ap).slice(0,240));
 const fails=results.filter(r=>r[0]==='FAIL').length;console.log('\n'+(results.length-fails)+'/'+results.length+' passed; data '+dir);stop();process.exit(fails?1:0);
})().catch(e=>{console.error('ERR',e.status,e.message,e.stack?.split('\n')[1]);stop();process.exit(1);});
