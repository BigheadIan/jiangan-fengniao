'use strict';
// First-run seed: demo accounts, company parameters, the simulated event material library and two simulated quotes.
// All data is simulated (not real quotes or market prices). Passwords are random unless supplied, and are written
// only to a local file with mode 0600 next to the database; they are never logged.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const {now}=require('./db.js');const E=require('../src/estimate.js'),M=require('../src/model.js');
const EVENT=require('../fixtures/event-sample.json');
const RULES={'导视牌':{type:'per_area',coverage:'60',min:'2'},'铝合金易拉宝':{type:'per_area',coverage:'80',min:'1'},'门型展架':{type:'per_area',coverage:'100',min:'1'},'X展架':{type:'per_area',coverage:'120',min:'1'},
 '签到台':{type:'fixed',qty:'1'},'分流桌牌':{type:'per_area',coverage:'40',min:'1'},'地面箭头贴':{type:'per_area',coverage:'20',min:'2'},'临时墙贴':{type:'perimeter',spacing:'6',min:'1'},'产品展签':{type:'per_area',coverage:'10',min:'1'},
 '议程展板':{type:'fixed',qty:'1'},'迎宾地毯':{type:'cover',rollWidth:'4'},'彩印横幅':{type:'perimeter',spacing:'15',min:'1'},'咨询桌':{type:'fixed',qty:'1'},'签到簿':{type:'fixed',qty:'1'},'手持拍照牌':{type:'fixed',qty:'4'}};
const CATEGORY=n=>/地毯|贴|画面|喷绘|横幅/.test(n)?'画面与铺装':/展架|易拉宝|展板|桁架|牌|签/.test(n)?'展架与导视':/台|桌/.test(n)?'家具':'印刷与物料';
const PARAMS={companyName:'示例活动制作公司（模拟）',taxMode:'exclusive',taxRate:'6',defaultLoss:'5',serviceFeeRate:'8',serviceFeeName:'安装搭建服务费',transportFee:'300',transportFeeName:'运输费',validDays:'30'};
const ACCOUNTS=[['admin','系统管理员','admin'],['manager','项目经理','manager'],['designer','方案设计师','designer'],['estimator','报价员','estimator'],['producer','印刷制作','producer'],['sitelead','现场负责人','site_lead'],['worker','施工师傅','worker'],['judge','评审账号','viewer']];
function seed(app,{passwords}={}){
 const db=app.db;if(db.prepare('SELECT COUNT(*) n FROM users').get().n)return null;
 const run=(s,...a)=>db.prepare(s).run(...a);const created={};
 for(const [u,display,role] of ACCOUNTS){const pw=passwords?.[u]||crypto.randomBytes(9).toString('base64url');const h=app.hashPassword(pw);run('INSERT INTO users(username,display,role,salt,hash,created_at) VALUES(?,?,?,?,?,?)',u,display,role,h.salt,h.hash,now());created[u]=pw;}
 const admin=db.prepare("SELECT id FROM users WHERE username='admin'").get().id,est=db.prepare("SELECT id FROM users WHERE username='estimator'").get().id;
 run('INSERT INTO params_versions(data,user_id,created_at,note) VALUES(?,?,?,?)',JSON.stringify(PARAMS),admin,now(),'初始参数（模拟）');
 const dims=new Map();for(const p of EVENT.points)if(!dims.has(p.material))dims.set(p.material,p);
 for(const p of EVENT.prices){const d=dims.get(p.material)||{};const sw=p.unit==='件'?String(d.width||''):'',sh=p.unit==='件'?String(d.height||''):'';
  const r=run('INSERT INTO materials(name,unit,price,category,spec,spec_width,spec_height,rule,source,updated_by,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)',p.material,p.unit,p.price,CATEGORY(p.material),sw&&sh?sw+'×'+sh+' 米':'',sw,sh,JSON.stringify(RULES[p.material]||{type:'manual'}),'模拟资料（活动物料示例）',admin,now());
  run('INSERT INTO material_history(material_id,before,after,user_id,reason,created_at) VALUES(?,?,?,?,?,?)',r.lastInsertRowid,null,JSON.stringify({name:p.material,unit:p.unit,price:p.price}),admin,'导入模拟物料表',now());}
 const addQuote=(title,client,doc,zones,note)=>{const q=run('INSERT INTO quotes(title,client,owner_id,created_at,updated_at) VALUES(?,?,?,?,?)',title,client,est,now(),now());const res=M.analyze(structuredClone(doc));
  run('INSERT INTO quote_versions(quote_id,version,doc,result,params_version,zones,note,user_id,created_at) VALUES(?,?,?,?,?,?,?,?,?)',q.lastInsertRowid,1,JSON.stringify(doc),JSON.stringify(res),1,zones?JSON.stringify(zones):null,note,est,now());return q.lastInsertRowid;};
 addQuote('江城灵感日 · 活动物料（模拟）','模拟客户 A',M.normalize(structuredClone(EVENT)),null,'导入近期报价单（模拟）');
 const lib=app.library();const zones=[{code:'A',name:'入口签到区',length:'12',width:'8',materials:['迎宾地毯','导视牌','签到台','彩印横幅','地面箭头贴']},{code:'B',name:'主展区',length:'20',width:'15',materials:['导视牌','产品展签','X展架','临时墙贴','咨询桌']}];
 const e=E.estimate(lib,PARAMS,zones);const b=E.buildQuote(lib,PARAMS,e.points,{name:'春季新品体验会 · 面积测算报价（模拟）'});
 addQuote('春季新品体验会 · 面积测算（模拟）','模拟客户 B',b.doc,zones,'按面积测算生成');
 return created;
}
function seedAndStore(app,dir){const created=seed(app);if(created){const f=path.join(dir,'demo-accounts.local.json');fs.writeFileSync(f,JSON.stringify(created,null,1),{mode:0o600});return f;}return null;}
module.exports={seed:(app)=>seedAndStore(app,path.dirname(process.env.SAIG27_DB||path.join(__dirname,'../data/quote27.db'))),seedRaw:seed,PARAMS};
