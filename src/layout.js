// Venue / layout geometry shared by browser and server (UMD). Units: metres; origin top-left; x to the right, y down.
// venue  = {width, length, height, objects:[{type:'door'|'stage'|'pillar'|'window'|'power'|'fixed'|'table', x,y,w,d,label}]}
//          table = round banquet table provided by the venue (w = d = diameter); an obstacle, never quoted
// layout = {zones:[{code,name,x,y,w,d,purpose}], points:[{id,zone,material,x,y,w,d,h,qty,with,note}]}
//   w = width (along its face), d = footprint depth, h = height. Items of kind 'carry' have no position.
(function(root,factory){if(typeof module==='object'&&module.exports)module.exports=factory();else root.Layout=factory();})(this,function(){
'use strict';
// kind: wall = stands against a wall or backdrop; floor = furniture/stand; flat = lies on the floor (walkable);
//       hang = hung on a wall (no floor footprint); carry = hand-out item without a position.
const INFO={
 '喷绘背景画面':{en:'a large printed fabric backdrop on an aluminium truss frame',kind:'wall',finish:'510g 户外喷绘布，桁架安装',d:0.6,face:true,print:true},
 '桁架租赁':{en:'a silver aluminium truss frame',kind:'wall',finish:'铝合金桁架 300×300（租赁）',d:0.6,face:true},
 '合影区喷绘':{en:'a photo-wall backdrop on a truss frame',kind:'wall',finish:'510g 喷绘布，桁架安装',d:0.6,face:true,print:true},
 '展区标题画面':{en:'an acrylic header panel mounted on the wall',kind:'hang',finish:'亚克力 UV 直印',d:0.05,face:true,print:true},
 '临时墙贴':{en:'removable wall graphics',kind:'hang',finish:'可移除背胶写真',d:0.02,print:true},
 '楼层指引贴':{en:'wall-mounted direction graphics',kind:'hang',finish:'PVC 背胶写真＋覆膜',d:0.02,face:true,print:true},
 '彩印横幅':{en:'a long fabric banner',kind:'hang',finish:'彩旗布热转印',d:0.02,print:true},
 '导视牌':{en:'free-standing wayfinding sign boards',kind:'floor',finish:'5mm KT 板覆膜＋铝合金支架',d:0.4,print:true},
 '铝合金易拉宝':{en:'tall roll-up banner stands',kind:'floor',finish:'PET 防卷画面＋铝合金底座',d:0.3,print:true},
 '门型展架':{en:'door-frame poster stands',kind:'floor',finish:'铁质门型架＋PP 背胶画面',d:0.4,print:true},
 'X展架':{en:'X-frame poster stands',kind:'floor',finish:'玻纤 X 架＋PP 画面',d:0.4,print:true},
 '议程展板':{en:'easel-mounted foam boards',kind:'floor',finish:'5mm KT 板覆膜＋画架',d:0.5,print:true},
 '签到台':{en:'a reception desk',kind:'floor',finish:'木质签到台（租赁）',d:null},
 '签到台前贴':{en:'a graphic panel on the front of the reception desk',kind:'hang',finish:'PVC 背胶写真',d:0.01,face:true,print:true,attach:true},
 '咨询桌':{en:'small cloth-covered tables',kind:'floor',finish:'折叠桌＋台布',d:null},
 '迎宾地毯':{en:'a welcome carpet runner',kind:'flat',finish:'阻燃拉绒地毯',face:true},
 '地面箭头贴':{en:'floor arrow stickers marking the route',kind:'flat',finish:'防滑 PVC 地贴',print:true},
 '分流桌牌':{kind:'carry',finish:'亚克力台卡',print:true},
 '产品展签':{kind:'carry',finish:'300g 白卡',print:true},
 '手持拍照牌':{kind:'carry',finish:'KT 板异形切割',print:true},
 '工作证':{kind:'carry',finish:'PVC 卡＋挂绳',print:true},
 '来宾胸卡':{kind:'carry',finish:'PVC 卡＋挂绳',print:true},
 '活动折页':{kind:'carry',finish:'157g 铜版纸双面印刷',print:true},
 '资料袋':{kind:'carry',finish:'250g 白卡覆膜'},
 '签到簿':{kind:'carry',finish:'特种纸签到簿'},
 '礼仪绶带':{kind:'carry',finish:'缎面绶带烫金'}};
const info=name=>INFO[name]||{kind:'floor',finish:'',d:0.5};
const r2=v=>Math.round(Number(v)*100)/100;
const fmt=v=>{const n=r2(v);return String(n);};
const OBSTACLE={pillar:true,fixed:true,table:true};
function rectOf(o){return {x:r2(o.x),y:r2(o.y),w:r2(o.w),d:r2(o.d)};}
function overlap(a,b,gap=0){return a.x<b.x+b.w+gap&&b.x<a.x+a.w+gap&&a.y<b.y+b.d+gap&&b.y<a.y+a.d+gap;}
// Doors keep a 1.5 m clear zone in front of them (towards the inside of the venue).
function doorZone(o,venue,clear=1.5){const r=rectOf(o);
 if(r.y<=0.01)return {x:r.x,y:0,w:r.w,d:clear};if(r.y+r.d>=venue.length-0.01)return {x:r.x,y:venue.length-clear,w:r.w,d:clear};
 if(r.x<=0.01)return {x:0,y:r.y,w:clear,d:r.d};if(r.x+r.w>=venue.width-0.01)return {x:venue.width-clear,y:r.y,w:clear,d:r.d};
 return {x:r.x-0.5,y:r.y-0.5,w:r.w+1,d:r.d+1};}
// Normalise sizes from the material library: 件 items take their catalogue size; footprint depth from INFO.
function normalise(venue,layout,library){
 const lib=new Map((library||[]).map(m=>[m.name,m]));const issues=[];const pts=[];const seen=new Set();
 for(const raw of (layout.points||[])){
  const p={id:String(raw.id||'').trim(),zone:String(raw.zone||'').trim(),material:String(raw.material||'').trim(),x:raw.x,y:raw.y,w:raw.w,d:raw.d,h:raw.h,qty:String(raw.qty??'1'),with:raw.with?String(raw.with):'',note:String(raw.note||'').slice(0,80)};
  const m=lib.get(p.material);if(!m){issues.push({level:'error',id:p.id,msg:'物料库没有“'+p.material+'”，已移除'});continue;}
  if(!/^[A-Z]{1,2}-\d{2}$/.test(p.id)||seen.has(p.id)){issues.push({level:'fix',id:p.id,msg:'点位编号不规范或重复，已重新编号'});p.id='';}
  const inf=info(p.material);p.kind=inf.kind;p.finish=inf.finish;p.unit=m.unit;
  // Backdrops/graphics along a side wall (x = 0 or x = width) run in y: footprint d > w. Work on the face (swap) and swap back below.
  p.side=(inf.kind==='wall'||inf.kind==='hang')&&p.x!=null&&Number(p.d)>=1&&Number(p.d)>Number(p.w||0)*1.5;if(p.side)[p.w,p.d]=[p.d,p.w];
  if(m.unit==='件'&&m.spec_width!==undefined){}
  const sw=Number(m.specWidth||0),sh=Number(m.specHeight||0);
  if(m.unit==='件'&&sw&&sh){if(r2(p.w)!==r2(sw)||(p.h!=null&&r2(p.h)!==r2(sh)&&inf.kind!=='flat')){if(p.w!=null&&inf.kind!=='carry')issues.push({level:'fix',id:p.id,msg:p.material+' 按物料规格改为 '+fmt(sw)+'×'+fmt(sh)+' 米'});}p.w=sw;p.h=inf.kind==='flat'?null:sh;if(inf.kind==='flat')p.d=sh;}
  p.w=r2(p.w||1);p.h=p.h==null?null:r2(p.h);
  // ㎡ items are priced by area (w×h, or w×d for floor coverings); qty counts pieces. Models often copy the area into qty,
  // which would square the amount, so a qty that is fractional or matches the area is reset to one piece.
  if(m.unit==='㎡'){const area=Number(p.w)*Number(inf.kind==='flat'?(p.d||0):(p.h??p.d??0));const q=Number(p.qty);
   const n=area>=2&&q>=area*1.5?Math.round(q/area):0;   // qty = total area of n identical pieces (e.g. two 10 ㎡ side panels → 20)
   if(Number.isFinite(q)&&q>1&&(!Number.isInteger(q)||(area>0&&Math.abs(q-area)<=Math.max(0.5,area*0.1)))){issues.push({level:'fix',id:p.id,msg:p.material+' 按面积计价，数量 '+p.qty+' 与面积相同，改为 1 块'});p.qty='1';}
   else if(n>=2&&Math.abs(q-n*area)<=Math.max(0.5,q*0.05)){issues.push({level:'fix',id:p.id,msg:p.material+' 按面积计价，数量 '+p.qty+' 是 '+n+' 块的面积合计，改为 '+n+' 块'});p.qty=String(n);}}
  if(!/^\d{1,4}$/.test(p.qty)||p.qty==='0'){issues.push({level:'fix',id:p.id,msg:'数量无效，改为 1'});p.qty='1';}
  if(inf.kind==='carry'){p.x=null;p.y=null;p.d=null;}
  else{
   if(inf.d!=null&&inf.kind!=='flat')p.d=inf.d;
   if(inf.kind==='floor'&&inf.d==null)p.d=r2(sh||p.d||0.6);
   p.d=r2(p.d||0.5);p.x=r2(p.x??0);p.y=r2(p.y??0);
   if(p.side)[p.w,p.d]=[p.d,p.w];
  }
  if(!p.side)delete p.side;
  if(p.id)seen.add(p.id);pts.push(p);}
 // ㎡ items need a positive printed height (or depth for floor coverings); attached prints take the host's size.
 for(const p of pts){if(p.unit!=='㎡')continue;const host=p.with?pts.find(x=>x.id===p.with):null;
  if(p.kind==='flat'){if(!(Number(p.d)>0)){p.d=r2(host?.d||1);issues.push({level:'fix',id:p.id,msg:p.material+' 缺少铺设长度，按 '+fmt(p.d)+' 米计算'});}}
  else if(!(Number(p.h)>0)){const hh=host&&Number(host.h)>0?host.h:1;p.h=r2(hh);
   issues.push({level:'fix',id:p.id,msg:p.material+' 缺少画面高度，'+(host?'按 '+host.id+' 的高度 ':'暂按 ')+fmt(p.h)+' 米计算'});}}
 // renumber missing ids per zone
 for(const p of pts)if(!p.id){const z=(p.zone||'Z').replace(/[^A-Z]/g,'').slice(0,2)||'Z';let n=1;while(seen.has(z+'-'+String(n).padStart(2,'0')))n++;p.id=z+'-'+String(n).padStart(2,'0');seen.add(p.id);}
 return {points:pts,issues};}
// Validate and repair positions. Returns {layout, issues}; issues have level error|warn|fix.
function validate(venue,layout,library){
 const W=Number(venue.width),L=Number(venue.length);const {points,issues}=normalise(venue,layout,library);
 const obstacles=(venue.objects||[]).filter(o=>OBSTACLE[o.type]).map(rectOf);
 const doors=(venue.objects||[]).filter(o=>o.type==='door').map(o=>doorZone(o,{width:W,length:L}));
 const placed=[];
 const collides=(r,self)=>{
  if(r.x<0||r.y<0||r.x+r.w>W+1e-9||r.y+r.d>L+1e-9)return '超出场地';
  if(obstacles.some(o=>overlap(r,o)))return '压到柱子或固定设施';
  if(self.kind!=='flat'&&doors.some(o=>overlap(r,o)))return '挡住出入口通道';
  if(self.kind!=='flat'&&self.kind!=='hang'&&placed.some(o=>o.kind!=='flat'&&o.kind!=='hang'&&overlap(r,o.r,0.05)))return '与其他点位重叠';
  return '';};
 // A backdrop print next to a truss of about the same face width is mounted on it: attach instead of treating it as a second object.
 for(const p of points){const inf=info(p.material);if(p.with||p.kind!=='wall'||!inf.print)continue;
  const host=points.find(t=>t.material==='桁架租赁'&&t!==p&&overlap({x:p.x,y:p.y,w:p.w,d:p.d},{x:t.x,y:t.y,w:t.w,d:t.d},1)&&Math.abs(faceW(t)-faceW(p))<=0.5);
  if(host){p.with=host.id;p.x=host.x;p.y=host.y;issues.push({level:'fix',id:p.id,msg:p.material+' 与桁架 '+host.id+' 相邻，按挂在该桁架上处理'});}}
 for(const p of points){
  if(p.kind==='carry'||p.with){continue;}
  let r={x:p.x,y:p.y,w:p.w,d:p.d};
  // clamp into the venue first
  const cx=Math.min(Math.max(r.x,0),Math.max(W-r.w,0)),cy=Math.min(Math.max(r.y,0),Math.max(L-r.d,0));
  if(r.w>W||r.d>L){issues.push({level:'error',id:p.id,msg:p.material+' 尺寸大于场地'});placed.push({kind:p.kind,r});continue;}
  if(cx!==r.x||cy!==r.y){issues.push({level:'fix',id:p.id,msg:'超出场地，已移入场地内'});r.x=r2(cx);r.y=r2(cy);}
  let why=collides(r,p);
  if(why){let fixed=null;
   search:for(let step=1;step<=40;step++){const s=step*0.1;for(const [dx,dy] of [[s,0],[-s,0],[0,s],[0,-s],[s,s],[-s,s],[s,-s],[-s,-s]]){const t={...r,x:r2(r.x+dx),y:r2(r.y+dy)};if(!collides(t,p)){fixed=t;break search;}}}
   if(fixed){issues.push({level:'fix',id:p.id,msg:why+'，已移动 '+fmt(Math.hypot(fixed.x-r.x,fixed.y-r.y))+' 米'});r=fixed;}
   else issues.push({level:'warn',id:p.id,msg:why+'，请人工调整'});}
  p.x=r.x;p.y=r.y;placed.push({kind:p.kind,r});}
 // Standing or wall-mounted items right in front of a window block daylight/view: flag for a person to decide (not moved).
 const wins=(venue.objects||[]).filter(o=>o.type==='window').map(rectOf);
 for(const p of points){if(p.kind==='carry'||p.kind==='flat'||p.with||p.x==null)continue;const r={x:p.x,y:p.y,w:p.w,d:p.d||0.1};
  const w=wins.find(o=>overlap(r,o,1.5));if(w)issues.push({level:'warn',id:p.id,msg:p.material+' 贴近窗户（'+fmt(w.x)+', '+fmt(w.y)+'），可能遮挡采光或视线，请确认'});}
 const ids=new Set(points.map(p=>p.id));for(const p of points)if(p.with&&!ids.has(p.with)){issues.push({level:'fix',id:p.id,msg:'附着点位不存在，改为独立点位'});p.with='';}
 const zones=(layout.zones||[]).map(z=>({code:String(z.code||'').slice(0,2),name:String(z.name||'').slice(0,20),purpose:String(z.purpose||'').slice(0,60),x:r2(z.x||0),y:r2(z.y||0),w:r2(z.w||0),d:r2(z.d||0)}));
 return {layout:{zones,points},issues};}
// Quote rows for the #27 engine: width×height is the face (㎡) or catalogue size (件).
const faceW=p=>p.side?p.d:p.w;   // side-wall items: the face runs along y
function quotePoints(layout){
 return layout.points.map(p=>{const inf=info(p.material);const h=inf.kind==='flat'?p.d:(p.h??p.d);return {id:p.id,material:p.material,width:fmt(faceW(p)),height:fmt(h),qty:p.qty};});}
function materialList(layout){
 const rows=new Map();
 for(const p of layout.points){const inf=info(p.material);const h=inf.kind==='flat'?p.d:(p.h??p.d);const size=fmt(faceW(p))+'×'+fmt(h)+' 米';const k=p.material+'|'+size;
  const r=rows.get(k)||{material:p.material,size,finish:inf.finish,unit:p.unit,qty:0,points:[],print:!!inf.print};r.qty+=Number(p.qty);r.points.push(p.id);rows.set(k,r);}
 return [...rows.values()];}
const COLORS={wall:'#2f6fb0',floor:'#0b7f78',flat:'#d6a33a',hang:'#8a5cc2',carry:'#999'};
function esc(s){return String(s).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));}
// Scaled point map. opts: {px: pixels per metre, title, highlight}
// Scale drawing of the venue. Long, narrow venues (length > 1.25 × width) are turned 90° so the map reads landscape
// (venue x points up, y points right); opts.rotate forces either way. The root <svg> carries data-k/-pad/-rot/-w so
// the page can turn a drag in pixels back into metres.
function toSvg(venue,layout,opts={}){
 const W=Number(venue.width),L=Number(venue.length);const rot=opts.rotate!=null?!!opts.rotate:L>W*1.25;
 const DW=rot?L:W,DH=rot?W:L;const pad=56;const k=opts.px||Math.min(1100/DW,660/DH);const sw=DW*k+pad*2,sh=DH*k+pad*2+(opts.legend===false?0:(rot?56:44));
 // venue rectangle (x,y,w,d in metres) -> screen box
 const B=(x,y,w,d)=>rot?{x:pad+y*k,y:pad+(W-x-w)*k,w:d*k,h:w*k}:{x:pad+x*k,y:pad+y*k,w:w*k,h:d*k};
 const rect=(bx,extra)=>`<rect x="${r2(bx.x)}" y="${r2(bx.y)}" width="${r2(Math.max(bx.w,1))}" height="${r2(Math.max(bx.h,1))}" ${extra}/>`;
 const o=[];
 o.push(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${r2(sw)} ${r2(sh)}" width="${r2(sw)}" height="${r2(sh)}" data-k="${r2(k)}" data-pad="${pad}" data-rot="${rot?1:0}" data-w="${W}" data-l="${L}" font-family="PingFang SC, Microsoft YaHei, sans-serif">`);
 o.push(`<rect x="0" y="0" width="${r2(sw)}" height="${r2(sh)}" fill="#fff"/>`);
 // optional floor-plan underlay (opts.underlay = {href,x,y,w,h} in venue metres), clipped to the venue
 const U=opts.underlay;if(U&&U.href&&U.w>0&&U.h>0){const m=rot?[0,-k,k,0,pad,pad+W*k]:[k,0,0,k,pad,pad];const vb=B(0,0,W,L);
  o.push(`<clipPath id="ulc"><rect x="${r2(vb.x)}" y="${r2(vb.y)}" width="${r2(vb.w)}" height="${r2(vb.h)}"/></clipPath><g clip-path="url(#ulc)"><image href="${esc(U.href)}" x="${U.x}" y="${U.y}" width="${U.w}" height="${U.h}" preserveAspectRatio="none" opacity="${U.opacity??0.45}" transform="matrix(${m.map(r2).join(' ')})"/></g>`);}
 for(let i=0;i<=DW;i++)o.push(`<line x1="${r2(pad+i*k)}" y1="${pad}" x2="${r2(pad+i*k)}" y2="${r2(pad+DH*k)}" stroke="${i%5?'#f1f4f6':'#e2e8ec'}" stroke-width="1"/>`);
 for(let j=0;j<=DH;j++)o.push(`<line x1="${pad}" y1="${r2(pad+j*k)}" x2="${r2(pad+DW*k)}" y2="${r2(pad+j*k)}" stroke="${j%5?'#f1f4f6':'#e2e8ec'}" stroke-width="1"/>`);
 for(const z of layout.zones||[])if(z.w&&z.d)o.push(rect(B(z.x,z.y,z.w,z.d),'fill="#f3f8f8" stroke="#9cc9c6" stroke-dasharray="6 4"'));
 o.push(rect(B(0,0,W,L),'fill="none" stroke="#1c3145" stroke-width="3"'));
 // Labels are placed after all shapes; each tries centre/above/below/right/left and takes the first spot that does not
 // collide with a label already placed, so neighbouring points stay readable.
 const placed=[],labels=[];const tw=(t,fs)=>[...t].reduce((a,c)=>a+(c.charCodeAt(0)>255?fs:fs*0.62),0);
 const hit=b=>placed.some(a=>a.x<b.x+b.w&&b.x<a.x+a.w&&a.y<b.y+b.h&&b.y<a.y+a.h);
 function label(t,cx,cy,box,fs,attrs,force){const w=tw(t,fs)+4,h=fs+2;
  const cands=[[cx,cy],[cx,box.y-h/2-2],[cx,box.y+box.h+h/2+2],[box.x+box.w+w/2+3,cy],[box.x-w/2-3,cy],[cx,box.y-h*1.5-2],[cx,box.y+box.h+h*1.5+2],[box.x+box.w+w/2+3,cy-h],[box.x-w/2-3,cy+h]];
  for(const [x,y] of cands){const b={x:x-w/2,y:y-h/2,w,h};if(!hit(b)){placed.push(b);labels.push(`<text x="${r2(x)}" y="${r2(y+fs*0.36)}" font-size="${fs}" ${attrs} text-anchor="middle" pointer-events="none">${esc(t)}</text>`);return true;}}
  if(force){const [x,y]=cands[0];placed.push({x:x-w/2,y:y-h/2,w,h});labels.push(`<text x="${r2(x)}" y="${r2(y+fs*0.36)}" font-size="${fs}" ${attrs} text-anchor="middle" pointer-events="none">${esc(t)}</text>`);}return false;}
 const halo='stroke="#fff" stroke-width="3" paint-order="stroke"';
 for(const ob of venue.objects||[]){const r=rectOf(ob);const bx=B(r.x,r.y,r.w,r.d);const cx=bx.x+bx.w/2,cy=bx.y+bx.h/2;
  if(ob.type==='door'){o.push(rect({...bx,w:Math.max(bx.w,4),h:Math.max(bx.h,4)},'fill="#fff" stroke="#c0392b" stroke-width="3"'));label(ob.label||'入口',cx,cy,bx,12,'fill="#c0392b" '+halo,true);}
  else if(ob.type==='stage'){o.push(rect(bx,'fill="#e8e3f4" stroke="#7a6aa8"'));label(ob.label||'舞台',cx,cy,bx,12,'fill="#5d4f8c" '+halo,true);}
  else if(ob.type==='pillar'||ob.type==='fixed')o.push(rect(bx,'fill="#7f8c8d"'));
  else if(ob.type==='table'){const rr=Math.max(3,Math.min(bx.w,bx.h)/2);o.push(`<circle cx="${r2(cx)}" cy="${r2(cy)}" r="${r2(rr)}" fill="#f4efe6" stroke="#b39b74" stroke-width="1.2"/>`);
   const n=String(ob.label||'').replace(/^桌/,'');if(n&&rr>=8)o.push(`<text x="${r2(cx)}" y="${r2(cy+3.5)}" font-size="${rr>=13?10:8}" fill="#8a7350" text-anchor="middle" pointer-events="none">${esc(n)}</text>`);}
  else{o.push(rect({...bx,w:Math.max(bx.w,4),h:Math.max(bx.h,4)},'fill="#cfe3f7" stroke="#5b8fc7"'));label(ob.label||ob.type,cx,cy,bx,10,'fill="#3d6c9e" '+halo,false);}}
 // pillars are obstacles for labels but carry no text (the legend explains the grey squares)
 for(const ob of venue.objects||[])if(OBSTACLE[ob.type]){const r=rectOf(ob);placed.push(B(r.x,r.y,r.w,r.d));}
 const byId=new Map(layout.points.map(p=>[p.id,p]));
 for(const z of layout.zones||[])if(z.w&&z.d){const t=z.code+' '+z.name;const bx=B(z.x,z.y,z.w,z.d);const w=tw(t,13);label(t,bx.x+6+w/2,bx.y+11,bx,13,'fill="#4a7f7b" font-weight="600" '+halo,true);}
 const attached=new Map();for(const p of layout.points)if(p.with&&byId.get(p.with))attached.set(p.with,[...(attached.get(p.with)||[]),p.id]);
 const shapes=[];
 for(const p of layout.points){if(p.kind==='carry'||p.x==null||(p.with&&byId.get(p.with)))continue;const c=COLORS[p.kind]||'#0b7f78';const hl=opts.highlight===p.id;
  const fill=p.kind==='flat'?'rgba(214,163,58,.25)':p.kind==='hang'?'rgba(138,92,194,.25)':'rgba(11,127,120,.18)';const bx=B(p.x,p.y,p.w||0.1,p.d||0.1);
  shapes.push(`<g data-point="${esc(p.id)}">`+rect({...bx,w:Math.max(bx.w,4),h:Math.max(bx.h,4)},`fill="${fill}" stroke="${hl?'#e74c3c':c}" stroke-width="${hl?3:1.5}"`)+`</g>`);
  label([p.id,...(attached.get(p.id)||[])].join('+'),bx.x+bx.w/2,bx.y+bx.h/2,bx,11,`font-weight="600" fill="${hl?'#e74c3c':c}" ${halo}`,true);}
 o.push(...shapes,...labels);
 // dimensions + axes
 o.push(`<text x="${r2(pad+DW*k/2)}" y="${pad-24}" font-size="13" text-anchor="middle" fill="#1c3145">${fmt(DW)} 米</text><line x1="${pad}" y1="${pad-16}" x2="${r2(pad+DW*k)}" y2="${pad-16}" stroke="#1c3145"/>`);
 o.push(`<text x="${pad-26}" y="${r2(pad+DH*k/2)}" font-size="13" text-anchor="middle" fill="#1c3145" transform="rotate(-90 ${pad-26} ${r2(pad+DH*k/2)})">${fmt(DH)} 米</text><line x1="${pad-16}" y1="${pad}" x2="${pad-16}" y2="${r2(pad+DH*k)}" stroke="#1c3145"/>`);
 {const ax=r2(pad+DW*k+14),ay=pad;const arrow=(x1,y1,x2,y2,t,tx,ty)=>`<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="#7a8a99" stroke-width="1.5" marker-end="url(#ax)"/><text x="${tx}" y="${ty}" font-size="11" fill="#7a8a99">${t}</text>`;
  o.push(`<defs><marker id="ax" markerWidth="8" markerHeight="8" refX="6" refY="4" orient="auto"><path d="M0,0 L8,4 L0,8 z" fill="#7a8a99"/></marker></defs>`);
  if(rot)o.push(arrow(ax,ay+34,ax,ay+4,'x',ax+4,ay+10),arrow(ax,ay+34,ax+30,ay+34,'y',ax+24,ay+48));else o.push(arrow(ax,ay+4,ax+30,ay+4,'x',ax+24,ay+18),arrow(ax,ay+4,ax,ay+34,'y',ax+4,ay+44));}
 if(opts.legend!==false){const ly=DH*k+pad*2+8;const items=[['wall','靠墙/背景'],['floor','落地/家具'],['flat','地面铺装'],['hang','墙面张贴']];const tables=(venue.objects||[]).filter(x=>x.type==='table').length;const gap=Math.min(120,(sw-pad*2-k*5-140)/(tables?6:5));
  items.forEach(([kd,t],i)=>o.push(`<rect x="${r2(pad+i*gap)}" y="${ly}" width="14" height="14" fill="none" stroke="${COLORS[kd]}" stroke-width="2"/><text x="${r2(pad+i*gap+18)}" y="${ly+12}" font-size="${gap<100?11:12}" fill="#333">${t}</text>`));
  o.push(`<rect x="${r2(pad+4*gap)}" y="${ly+2}" width="10" height="10" fill="#7f8c8d"/><text x="${r2(pad+4*gap+16)}" y="${ly+12}" font-size="${gap<100?11:12}" fill="#333">柱／固定物</text>`);
  if(tables)o.push(`<circle cx="${r2(pad+5*gap+6)}" cy="${ly+7}" r="6" fill="#f4efe6" stroke="#b39b74"/><text x="${r2(pad+5*gap+16)}" y="${ly+12}" font-size="${gap<100?11:12}" fill="#333">圆桌 ${tables} 张（场地提供）</text>`);
  if(rot)o.push(`<text x="${pad}" y="${ly+32}" font-size="11" fill="#7a8a99">场地较长，已横向显示（x 向上、y 向右）</text>`);
  o.push(`<line x1="${r2(sw-pad-k*5)}" y1="${ly+7}" x2="${r2(sw-pad)}" y2="${ly+7}" stroke="#1c3145" stroke-width="3"/><text x="${r2(sw-pad-k*2.5)}" y="${ly-1}" font-size="11" text-anchor="middle">5 米</text>`);}
 o.push('</svg>');return o.join('');}
return {INFO,info,validate,quotePoints,materialList,toSvg,doorZone,r2,fmt,faceW};
});
