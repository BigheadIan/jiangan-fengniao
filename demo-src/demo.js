'use strict';
(function(){
const edits=[d=>d.items[0].width='5',d=>d.items[2].price='85',d=>d.items[1].claimedAmount='670',d=>d.items.pop(),d=>d.claimedUpper='零元整'];
const steps=[
 {title:'正确示例',seconds:12,text:'先看四个点位与三种物料。当前是虚构的完整报价，核对结果应为零提示。',codes:[]},
 {title:'计算与大小写',seconds:18,text:'810＋675＋400＋350＝2235.00；6% 税额134.10；价税合计2369.10，对应贰仟叁佰陆拾玖元壹角（写成“壹角整”也是同一金额，不报金额不一致）。报价税点与约定税点同为6%。',codes:[]},
 {title:'独立错漏 1 / 尺寸',seconds:15,text:'本步只把 A01 宽度从6改成5米。对照点位需求，实际应为6米；行金额和汇总变化是同一错误的连带影响。',fault:0,codes:['POINT_WIDTH']},
 {title:'独立错漏 2 / 单价',seconds:15,text:'已恢复正确基线，本步只把 B01 单价从80改为85元。核对依据仍为80元。',fault:1,codes:['PRICE']},
 {title:'独立错漏 3 / 行金额',seconds:15,text:'已恢复正确基线，本步只把 A02 原填金额675改为670元。按面积、数量与单价重算应为675元。',fault:2,codes:['LINE_TOTAL']},
 {title:'独立错漏 4 / 漏项',seconds:15,text:'已恢复正确基线，本步只删除 C01 签到台。需求清单仍保留 C01，因此引擎提示漏项。',fault:3,codes:['MISSING_POINT']},
 {title:'独立错漏 5 / 大写',seconds:15,text:'已恢复正确基线，本步只把原填大写改为零元整。小写合计仍为2369.10，直接核出不一致。',fault:4,codes:['UPPER']},
 {title:'五处同时存在',seconds:20,text:'现在同时加入上述5处独立错漏。引擎产生9项提示，其中包含连带差异；不是9处独立错误。下面显示5类主要提示，原工具保留全部提示。',combined:true,codes:['POINT_WIDTH','PRICE','LINE_TOTAL','MISSING_POINT','UPPER']},
 {title:'逐项修正后的结果',seconds:15,text:'将宽度恢复6米、单价80元、A02金额675元、补回C01，并恢复正确大写。实际重算回到2369.10、零提示。',repair:true,codes:[]},
 {title:'交给导师临时出题',seconds:10,text:'自动演示即将结束。点击“手动核验”或直接编辑下方报价，自动播放就会停止。任意新题都由同一核算引擎计算，不使用预录结果。',codes:[]}
];
let index=-1,mode='idle',timer=null,deadline=0,remaining=0,savedManual=null,dirty=false,transitioning=false;
const totalSeconds=steps.reduce((n,s)=>n+s.seconds,0),D=id=>document.getElementById(id);
const trace=[];
function event(kind){trace.push({kind,time:new Date().toISOString(),step:index,mode,total:result.totals?.total??null,codes:result.issues.map(x=>x.code)});}
function cancel(){if(timer!==null)clearTimeout(timer);timer=null;}
function backup(){if(dirty){savedManual=structuredClone(doc);dirty=false;}}
function update(){
 const active=index>=0?steps[index]:null;
 D('demo-state').textContent=({idle:'准备就绪',playing:'自动播放中',paused:'已暂停',manual:'手动核验中',completed:'演示结束'})[mode];
 D('demo-panel').dataset.mode=mode;D('demo-panel').dataset.step=String(index);
 D('demo-title').textContent=active?`${index+1} / ${steps.length} · ${active.title}`:'一键演示 · 约2分30秒';
 D('demo-description').textContent=mode==='manual'?'已停止自动切换。当前是您可编辑的实时数据；继续演示会备份当前数据并载入下一步预设示例。':active?.text??'按顺序展示正确报价、计算与大写、五处独立错漏、组合提示和修正结果。可随时暂停或手动出题。';
 D('demo-start').textContent=mode==='manual'?'继续演示（载入下一步）':mode==='paused'?'继续演示':mode==='completed'?'重新开始':'开始演示';
 D('demo-start').disabled=mode==='playing';D('demo-pause').disabled=mode!=='playing';D('demo-next').disabled=index===steps.length-1;
 D('demo-restore').disabled=!savedManual;
 D('demo-progress').value=Math.max(0,index+1);D('demo-position').textContent=index<0?'尚未开始':`${index+1}/${steps.length} 步 · 本步 ${active.seconds} 秒`;
 D('demo-select').value=String(index);
 D('demo-total').textContent=result.totals?`未税 ${result.totals.net} ＋ 税 ${result.totals.tax} ＝ ${result.totals.total} 元`:'当前输入不完整，汇总暂停';
 D('demo-upper').textContent='重算大写：'+(result.totals?.upper??'—');
 D('demo-errors').textContent=mode==='manual'?`实时核对：${result.issues.length} 项提示（不推算独立错误数）`:active?.combined?`5 处独立错漏 / 实际 ${result.issues.length} 项提示（含连带差异）`:active?.fault!==undefined?`本步 1 处独立错漏 / 实际 ${result.issues.length} 项提示（含连带差异）`:`实际 ${result.issues.length} 项提示`;
 const ul=D('demo-findings');ul.replaceChildren();
 let list=result.issues;
 if(mode!=='manual'&&active?.combined){list=active.codes.map(c=>result.issues.find(x=>x.code===c&&(c!=='LINE_TOTAL'||x.where.includes('A02')))).filter(Boolean);}
 else if(mode!=='manual'&&active?.codes.length)list=result.issues.filter(x=>active.codes.includes(x.code));
 if(!list.length){const li=document.createElement('li');li.textContent='实时检查未发现差异';ul.append(li);}
 for(const x of list){const li=document.createElement('li');li.dataset.code=x.code;li.textContent=x.where+' · '+x.message;ul.append(li);}
 const table=D('demo-rows');table.replaceChildren();for(const [i,r] of doc.items.entries()){const tr=document.createElement('tr');const calc=result.lines.find(l=>l.index===i);for(const value of [r.pointId,r.material,r.unit==='㎡'?`${r.width}×${r.height}m`:'按件',r.qty,r.price,r.claimedAmount,calc?.amount??'无效']){const td=document.createElement('td');td.textContent=value;tr.append(td);}table.append(tr);}
 D('demo-original-upper').textContent='原填大写：'+(doc.claimedUpper||'（空）');
}
function apply(i){
 backup();transitioning=true;index=i;const s=steps[i];
 if(s.repair){
 // Reconstruct the five-fault scenario then repair the five actual fields.
 doc=structuredClone(CLEAN);edits.forEach(fn=>fn(doc));
 doc.items[0].width='6';doc.items[2].price='80.00';doc.items[1].claimedAmount='675.00';doc.items.push(structuredClone(CLEAN.items[3]));doc.claimedUpper=CLEAN.claimedUpper;
 }else{doc=structuredClone(CLEAN);if(s.combined)edits.forEach(fn=>fn(doc));else if(s.fault!==undefined)edits[s.fault](doc);}
 render();remaining=s.seconds*1000;transitioning=false;event('step');update();D('demo-panel').scrollIntoView({block:'start',behavior:'instant'});
}
function schedule(){cancel();deadline=performance.now()+remaining;timer=setTimeout(()=>{timer=null;if(mode!=='playing')return;if(index===steps.length-1){mode='completed';event('complete');update();return;}apply(index+1);schedule();},remaining);}
function pause(reason='pause'){if(mode==='playing')remaining=Math.max(1,deadline-performance.now());cancel();mode=reason==='manual'?'manual':'paused';event(reason);update();}
function manual(){if(transitioning)return;pause('manual');dirty=true;update();}
const priorRecalc=recalc;recalc=function(){priorRecalc();update();};
D('demo-start').onclick=()=>{if(mode==='playing')return;if(mode==='manual'){backup();apply(index<steps.length-1?index+1:0);}else if(index<0||mode==='completed')apply(0);mode='playing';event('start');update();schedule();};
D('demo-pause').onclick=()=>pause();
D('demo-next').onclick=()=>{cancel();mode='paused';if(index<steps.length-1)apply(index+1);event('next');update();};
D('demo-reset').onclick=()=>{cancel();backup();index=-1;mode='idle';remaining=0;transitioning=true;doc=structuredClone(CLEAN);render();transitioning=false;event('reset');update();};
D('demo-manual').onclick=()=>{manual();D('items').scrollIntoView({block:'center',behavior:'instant'});};
D('demo-restore').onclick=()=>{if(!savedManual)return;cancel();mode='manual';transitioning=true;doc=structuredClone(savedManual);render();transitioning=false;dirty=true;event('restore');update();};
D('demo-select').onchange=()=>{const i=Number(D('demo-select').value);if(i<0)return;cancel();mode='paused';apply(i);event('jump');update();};
D('demo-log').onclick=()=>download('demo27-trace.json',JSON.stringify({totalPlannedSeconds:totalSeconds,events:trace},null,2),'application/json');
// Stop timers before normal UI handlers mutate data. Recalc then updates the live demo card.
for(const type of ['input','change','click'])document.addEventListener(type,e=>{if(e.target.closest('#demo-panel'))return;const editable=e.target.matches('input,textarea,select')||(type==='click'&&e.target.closest('#clean,#faults,#add,#apply,.remove'));if(editable)manual();},true);
document.addEventListener('visibilitychange',()=>{if(document.hidden&&mode==='playing')pause();});
window.addEventListener('pagehide',cancel);
steps.forEach((s,i)=>{const o=document.createElement('option');o.value=String(i);o.textContent=`${i+1}. ${s.title}`;D('demo-select').append(o);});
window.Demo27={getState:()=>({index,mode,remaining,dirty,trace:structuredClone(trace),totalSeconds}),getData:()=>structuredClone(doc)};
update();
})();
