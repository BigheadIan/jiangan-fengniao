(function(root){
'use strict';
// Local file import for #27: xlsx / CSV / TSV / pasted cells -> staged rows -> preview -> explicit merge plan.
// No network, no external library. Nothing here touches the current quote or local storage; apply() returns a new object.
const Core=typeof module!=='undefined'?require('./core.js'):root.QuoteCore;
const LIMIT={fileBytes:5000000,unzippedBytes:40000000,entries:2000,scanRows:3000,cols:60,tableRows:500};

// ---------------- text decoding & delimited text ----------------
function decodeText(bytes){
 const b=bytes instanceof Uint8Array?bytes:new Uint8Array(bytes);
 const dec=(enc,from)=>new TextDecoder(enc,{fatal:true}).decode(b.subarray(from));
 if(b[0]===0xEF&&b[1]===0xBB&&b[2]===0xBF)return {text:dec('utf-8',3),encoding:'UTF-8'};
 if(b[0]===0xFF&&b[1]===0xFE)return {text:dec('utf-16le',2),encoding:'UTF-16LE'};
 if(b[0]===0xFE&&b[1]===0xFF)return {text:dec('utf-16be',2),encoding:'UTF-16BE'};
 try{return {text:dec('utf-8',0),encoding:'UTF-8'};}catch{}
 try{return {text:dec('gb18030',0),encoding:'GBK/GB18030'};}catch{}
 throw Error('无法识别文件编码；请在 Excel 中另存为“CSV UTF-8”或 xlsx');
}
function parseDelimited(text){
 text=String(text).replace(/^\uFEFF/,'');
 const sample=text.split(/\r\n|\n|\r/).filter(l=>l.trim()).slice(0,5).join('\n');
 const tabs=(sample.match(/\t/g)||[]).length,commas=(sample.match(/,/g)||[]).length;
 const sep=tabs&&tabs>=commas?'\t':',';
 const rows=[];let row=[],field='',q=false,line=1,quoteLine=0;
 for(let i=0;i<text.length;i++){
  const c=text[i];
  if(q){if(c==='"'){if(text[i+1]==='"'){field+='"';i++;}else q=false;}else{if(c==='\n')line++;field+=c;}continue;}
  if(c==='"'&&field===''){q=true;quoteLine=line;continue;}
  if(c===sep){row.push(field);field='';continue;}
  if(c==='\r'||c==='\n'){if(c==='\r'&&text[i+1]==='\n')i++;row.push(field);rows.push(row);row=[];field='';line++;if(rows.length>LIMIT.scanRows)throw Error('超过 '+LIMIT.scanRows+' 行，请拆分文件');continue;}
  field+=c;
 }
 if(q)throw Error('第 '+quoteLine+' 行的引号没有闭合，文件可能不完整');
 if(field!==''||row.length){row.push(field);rows.push(row);}
 // Undo this tool's own CSV formula guard ('=..., '-...) so exported files re-import as written.
 return {separator:sep==='\t'?'制表符':'逗号',grid:rows.map(r=>r.map(v=>({v:/^'[=+@\-\t\r]/.test(v)?v.slice(1):v})))};
}

// ---------------- xlsx (zip + SpreadsheetML) ----------------
const u16=(b,o)=>b[o]|b[o+1]<<8,u32=(b,o)=>(b[o]|b[o+1]<<8|b[o+2]<<16|b[o+3]<<24)>>>0;
async function inflate(data,limit){
 if(typeof DecompressionStream==='undefined')throw Error('此浏览器不支持读取 xlsx，请改用新版 Chrome／Edge，或另存为 CSV');
 const reader=new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();const parts=[];let n=0;
 for(;;){const {done,value}=await reader.read();if(done)break;n+=value.length;if(n>limit){await reader.cancel();throw Error('xlsx 解压后内容过大，已停止读取');}parts.push(value);}
 const out=new Uint8Array(n);let o=0;for(const p of parts){out.set(p,o);o+=p.length;}return out;
}
function unzip(bytes){
 const b=bytes;let e=-1;
 for(let i=b.length-22;i>=Math.max(0,b.length-65557);i--)if(u32(b,i)===0x06054b50){e=i;break;}
 if(e<0)throw Error('不是有效的 xlsx 文件（压缩结构缺失）');
 const count=u16(b,e+10),cdOff=u32(b,e+16);
 if(count===0xFFFF||cdOff===0xFFFFFFFF)throw Error('暂不支持超大 xlsx（ZIP64）');
 if(count>LIMIT.entries)throw Error('xlsx 内部文件过多');
 const map=new Map();let p=cdOff,declared=0;
 for(let k=0;k<count;k++){
  if(u32(b,p)!==0x02014b50)throw Error('xlsx 目录损坏');
  const flags=u16(b,p+8),method=u16(b,p+10),csize=u32(b,p+20),usize=u32(b,p+24),nl=u16(b,p+28),xl=u16(b,p+30),cl=u16(b,p+32),off=u32(b,p+42);
  const name=new TextDecoder().decode(b.subarray(p+46,p+46+nl));
  if(flags&1)throw Error('文件已加密或设置了打开密码，请先在 Excel 中取消密码后再导入');
  declared+=usize;map.set(name,{method,csize,usize,off});p+=46+nl+xl+cl;
 }
 if(declared>LIMIT.unzippedBytes)throw Error('xlsx 解压后内容过大');
 let used=0;
 return {has:n=>map.has(n),async text(name){
  const f=map.get(name);if(!f)return null;
  if(u32(b,f.off)!==0x04034b50)throw Error('xlsx 文件项损坏');
  const start=f.off+30+u16(b,f.off+26)+u16(b,f.off+28),data=b.subarray(start,start+f.csize);
  let raw;if(f.method===0)raw=data;else if(f.method===8)raw=await inflate(data,Math.min(f.usize+1024,LIMIT.unzippedBytes-used));else throw Error('xlsx 使用了不支持的压缩方式');
  used+=raw.length;if(used>LIMIT.unzippedBytes)throw Error('xlsx 解压后内容过大');
  return new TextDecoder('utf-8').decode(raw);
 }};
}
const NS='(?:[A-Za-z_][\\w.-]*:)?';
const ent=s=>s.replace(/&(#x[0-9a-fA-F]+|#\d+|amp|lt|gt|quot|apos);/g,(m,e)=>e[0]==='#'?String.fromCodePoint(e[1]==='x'||e[1]==='X'?parseInt(e.slice(2),16):parseInt(e.slice(1),10)):({amp:'&',lt:'<',gt:'>',quot:'"',apos:"'"})[e]);
function attrs(tag){const o={};for(const m of tag.matchAll(/([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g))o[m[1].replace(/^.*:/,'')]=ent(m[2]??m[3]);return o;}
function tags(xml,name){return [...xml.matchAll(new RegExp('<'+NS+name+'\\b([^>]*?)(?:/>|>([\\s\\S]*?)</'+NS+name+'>)','g'))].map(m=>({a:attrs(m[1]),body:m[2]??''}));}
function textOf(xml){xml=xml.replace(new RegExp('<'+NS+'rPh\\b[\\s\\S]*?</'+NS+'rPh>','g'),'');return [...xml.matchAll(new RegExp('<'+NS+'t(?:\\s[^>]*)?>([\\s\\S]*?)</'+NS+'t>','g'))].map(m=>ent(m[1])).join('');}
function resolve(base,target){if(target.startsWith('/'))return target.slice(1);const parts=base.split('/');parts.pop();for(const s of target.split('/')){if(s==='..')parts.pop();else if(s!=='.')parts.push(s);}return parts.join('/');}
function rels(xml,base){const m=new Map();if(xml)for(const r of tags(xml,'Relationship'))m.set(r.a.Id,{type:r.a.Type||'',target:resolve(base,r.a.Target||'')});return m;}
// Plain decimal text for an Excel double, at Excel's 15 significant digits (removes binary noise such as 748.8000000000001).
function plain(v){
 const x=Number(v);if(!Number.isFinite(x))return String(v);
 let [m,ex]=x.toPrecision(15).split('e');ex=Number(ex||0);
 let neg=m.startsWith('-');if(neg)m=m.slice(1);let [i,f='']=m.split('.');let digits=i+f,point=i.length+ex;
 if(point<=0)digits='0'.repeat(1-point)+digits,point=1;else if(point>digits.length)digits=digits.padEnd(point,'0');
 let s=digits.slice(0,point).replace(/^0+(?=\d)/,'')+(digits.slice(point)?'.'+digits.slice(point):'');
 if(s.includes('.'))s=s.replace(/0+$/,'').replace(/\.$/,'');return (neg&&s!=='0'?'-':'')+s;
}
function shift(s,k){ // move decimal point k places left (k may be negative); s is a canonical non-negative decimal
 let [i,f='']=s.split('.');let digits=i+f,point=i.length-k;
 if(point<=0)digits='0'.repeat(1-point)+digits,point=1;else if(point>digits.length)digits=digits.padEnd(point,'0');
 let out=digits.slice(0,point).replace(/^0+(?=\d)/,'')+(digits.slice(point)?'.'+digits.slice(point):'');
 if(out.includes('.'))out=out.replace(/0+$/,'').replace(/\.$/,'');return out;
}
const colIndex=ref=>{const m=/^([A-Z]+)/.exec(ref||'');if(!m)return -1;let n=0;for(const c of m[1])n=n*26+c.charCodeAt(0)-64;return n-1;};
const colName=i=>{let s='';i++;while(i>0){const r=(i-1)%26;s=String.fromCharCode(65+r)+s;i=Math.floor((i-1)/26);}return s;};
const DATE_IDS=new Set([14,15,16,17,18,19,20,21,22,27,30,36,45,46,47,50,57]);
async function readXlsx(bytes){
 const b=bytes instanceof Uint8Array?bytes:new Uint8Array(bytes);
 if(b[0]===0xD0&&b[1]===0xCF&&b[2]===0x11&&b[3]===0xE0)throw Error('这是旧版 .xls 或加密文件，请在 Excel 中另存为 .xlsx 或 CSV 后再导入');
 if(!(b[0]===0x50&&b[1]===0x4B))throw Error('不是 xlsx 文件');
 const z=unzip(b);
 const root=rels(await z.text('_rels/.rels'),'package-root'); // package relationships resolve from the package root
 const wbPath=[...root.values()].find(r=>/officeDocument$/.test(r.type))?.target||'xl/workbook.xml';
 const wb=await z.text(wbPath);if(!wb)throw Error('xlsx 缺少工作簿内容');
 const wbRels=rels(await z.text(resolve(wbPath,'_rels/'+wbPath.split('/').pop()+'.rels')),wbPath);
 const find=t=>[...wbRels.values()].find(r=>r.type.endsWith('/'+t))?.target;
 const ssXml=find('sharedStrings')?await z.text(find('sharedStrings')):null;
 const shared=ssXml?tags(ssXml,'si').map(s=>textOf(s.body)):[];
 const stXml=find('styles')?await z.text(find('styles')):null;
 const fmts=new Map(stXml?tags(stXml,'numFmt').map(n=>[Number(n.a.numFmtId),n.a.formatCode||'']):[]);
 const xfs=stXml?tags((tags(stXml,'cellXfs')[0]||{body:''}).body,'xf').map(x=>Number(x.a.numFmtId||0)):[];
 const styleKind=s=>{const id=xfs[Number(s)]??0,code=(fmts.get(id)||'').replace(/"[^"]*"|\\.|\[[^\]]*\]/g,'');if(id===9||id===10||code.includes('%'))return 'percent';if(DATE_IDS.has(id)||(id>=164&&/[ymdhs]/i.test(code)&&!/[#0]/.test(code)))return 'date';return '';};
 const sheets=tags(wb,'sheet').map(s=>({name:s.a.name||'工作表',hidden:!!s.a.state&&s.a.state!=='visible',path:wbRels.get(s.a.id)?.target}));
 if(!sheets.length)throw Error('xlsx 中没有工作表');
 return {sheets:sheets.map(({name,hidden})=>({name,hidden})),async sheet(index){
  const sh=sheets[index];if(!sh?.path)throw Error('找不到该工作表');const xml=await z.text(sh.path);if(xml==null)throw Error('工作表内容缺失');
  if(!/<(?:\w+:)?worksheet\b/.test(xml))throw Error('“'+sh.name+'”不是普通工作表（可能是图表页）');
  const grid=[];let rIdx=-1;
  const data=(xml.match(new RegExp('<'+NS+'sheetData\\b[\\s\\S]*?</'+NS+'sheetData>'))||[''])[0];
  for(const row of tags(data,'row')){
   rIdx=row.a.r?Number(row.a.r)-1:rIdx+1;if(rIdx>=LIMIT.scanRows)throw Error('工作表超过 '+LIMIT.scanRows+' 行，请拆分或只保留要导入的表格');
   const cells=[];let cIdx=-1;
   for(const c of tags(row.body,'c')){
    cIdx=c.a.r?colIndex(c.a.r):cIdx+1;if(cIdx<0||cIdx>=LIMIT.cols)continue;
    const t=c.a.t||'n',vm=new RegExp('<'+NS+'v>([\\s\\S]*?)</'+NS+'v>').exec(c.body),hasF=new RegExp('<'+NS+'f\\b').test(c.body);
    let v=vm?ent(vm[1]):'';const cell={};
    if(t==='s')v=shared[Number(v)]??'';else if(t==='inlineStr')v=textOf(c.body);else if(t==='b')v=v==='1'?'TRUE':'FALSE';
    else if(t==='e')cell.error=true;else if(t==='d')cell.date=true;
    else if(t==='n'&&v!==''){const k=styleKind(c.a.s);if(k==='date')cell.date=true;else{v=plain(v);if(k==='percent'){cell.percent=true;v=(v.startsWith('-')?'-'+shift(v.slice(1),-2):shift(v,-2))+'%';}}}
    if(hasF){cell.formula=true;if(!vm||(vm[1]===''&&t!=='str'))cell.noCache=true;}
    cell.v=v;cells[cIdx]=cell;
   }
   grid[rIdx]=cells;
  }
  for(let i=0;i<grid.length;i++)grid[i]=Array.from(grid[i]||[],c=>c||{v:''});
  let merged=0;
  for(const m of tags(xml,'mergeCell')){
   const [a,bRef]=(m.a.ref||'').split(':');if(!bRef)continue;const r1=Number(/\d+/.exec(a)[0])-1,r2=Number(/\d+/.exec(bRef)[0])-1,c1=colIndex(a),c2=colIndex(bRef);
   if(r2-r1>LIMIT.scanRows||c2-c1>LIMIT.cols)continue;const top=grid[r1]?.[c1];if(!top||top.v==='')continue;
   for(let r=r1;r<=Math.min(r2,grid.length-1);r++)for(let c=c1;c<=Math.min(c2,LIMIT.cols-1);c++){if(r===r1&&c===c1)continue;grid[r]=grid[r]||[];while(grid[r].length<=c)grid[r].push({v:''});if(grid[r][c].v===''){grid[r][c]={...top,merged:true};merged++;}}
  }
  return {name:sh.name,grid,merged};
 }};
}
async function readFile(name,bytes){
 const b=bytes instanceof Uint8Array?bytes:new Uint8Array(bytes);
 if(b.length>LIMIT.fileBytes)throw Error('文件超过 5 MB，请只保留要导入的表格');
 if(!b.length)throw Error('文件是空的');
 const lower=String(name).toLowerCase();
 if(/\.(xlsx|xlsm)$/.test(lower)||(b[0]===0x50&&b[1]===0x4B))return {format:'xlsx',book:await readXlsx(b)};
 if(/\.xls$/.test(lower)||(b[0]===0xD0&&b[1]===0xCF))throw Error('这是旧版 .xls 或加密文件，请在 Excel 中另存为 .xlsx 或 CSV 后再导入');
 if(/\.(et|numbers|ods)$/.test(lower))throw Error('暂不支持此格式（'+lower.split('.').pop()+'），请另存为 .xlsx 或 CSV 后再导入');
 const {text,encoding}=decodeText(b);const {separator,grid}=parseDelimited(text);
 return {format:'csv',encoding,separator,book:{sheets:[{name:'（文本表格）',hidden:false}],sheet:async()=>({name:'（文本表格）',grid,merged:0})}};
}
function readPasted(text){const {separator,grid}=parseDelimited(text);return {format:'paste',separator,book:{sheets:[{name:'（粘贴内容）',hidden:false}],sheet:async()=>({name:'（粘贴内容）',grid,merged:0})}};}

// ---------------- mapping ----------------
const TARGETS={
 prices:{label:'物料表（价目）',fields:{material:{label:'物料名称',req:true,al:['物料名称','物料','材料名称','材料','品名','名称','项目名称','项目','品项','物料/工艺']},unit:{label:'单位',req:true,al:['单位','计价单位','计量单位']},price:{label:'单价',req:true,al:['单价','参考单价','价格','报价单价','综合单价','含税单价','未税单价','不含税单价']}}},
 points:{label:'点位需求',fields:{id:{label:'点位编号（每行唯一）',req:true,al:['明细编号','点位编号','编号','点位号','点位','位置编号','位置']},material:{label:'物料',req:true,al:['物料名称','物料','材料名称','材料','品名','名称','项目']},size:{label:'尺寸（宽×高）',al:['尺寸','规格尺寸','尺寸规格','画面尺寸','尺寸(宽×高)','宽×高']},width:{label:'宽',al:['宽','宽度','w']},height:{label:'高',al:['高','高度','h']},qty:{label:'数量',req:true,al:['数量','数','个数','件数','qty']}}},
 items:{label:'报价明细（近期报价单）',fields:{pointId:{label:'点位编号（每行唯一）',al:['明细编号','点位编号','编号','点位号','点位','位置编号','位置']},material:{label:'物料',req:true,al:['物料名称','物料','材料名称','材料','品名','名称','项目名称','项目','品项']},unit:{label:'单位',al:['单位','计价单位','计量单位']},size:{label:'尺寸（宽×高）',al:['尺寸','规格尺寸','尺寸规格','画面尺寸','尺寸(宽×高)','宽×高']},width:{label:'宽',al:['宽','宽度','w']},height:{label:'高',al:['高','高度','h']},qty:{label:'数量',req:true,al:['数量','数','个数','件数','qty']},price:{label:'单价',req:true,al:['单价','报价单价','价格','综合单价','含税单价','未税单价','不含税单价']},claimedAmount:{label:'原填金额',al:['金额','原填金额','小计','合价','总价','行金额','金额(元)','报价金额','合计金额']}}}
};
const SUMMARY=[['claimedUpper',/大写(?:金额)?$|^大写/],['claimedTotal',/^(?:含税|价税)?(?:合计|总计|总价)(?:金额)?$|^报价合计$/],['claimedTax',/^(?:增值)?(?:税额|税金)$/],['taxRate',/^(?:增值)?(?:税点|税率)%?$/],['subtotal',/^(?:小计|(?:未税|不含税)(?:合计|金额|小计)?)$/]];
const labelKey=s=>String(s??'').replace(/\s+/g,'').replace(/[：:]$/,'').replace(/[（(][^)）]*[)）]/g,'').replace(/^(?:示例|本单|本次|报价|适用)/,'');
function headerKey(s){
 const raw=String(s??'').replace(/\s+/g,'').replace(/（/g,'(').replace(/）/g,')').replace(/[：:]$/,'').toLowerCase();
 const hint=/\((cm|厘米|mm|毫米|m|米)\)/.exec(raw)?.[1]||/(cm|厘米|mm|毫米)$/.exec(raw)?.[1]||'';
 const base=raw.replace(/\([^)]*\)/g,'').replace(/(cm|厘米|mm|毫米|\/m|\/元)$/,'');
 return {base,hint:{cm:'cm',厘米:'cm',mm:'mm',毫米:'mm',m:'m',米:'m'}[hint]||''};
}
function scoreRow(cells,target){let n=0;const f=TARGETS[target].fields;for(const c of cells){const {base}=headerKey(c?.v);if(base&&Object.values(f).some(x=>x.al.includes(base)))n++;}return n;}
function detect(grid){
 let best={target:'items',header:0,score:-1};
 for(let r=0;r<Math.min(grid.length,15);r++){
  const cells=grid[r]||[];
  for(const target of ['items','points','prices']){
   let s=scoreRow(cells,target);const keys=cells.map(c=>headerKey(c?.v).base);
   const hasQty=keys.some(k=>TARGETS.points.fields.qty.al.includes(k)),hasPrice=keys.some(k=>TARGETS.prices.fields.price.al.includes(k));
   if(target==='prices'&&hasQty)s-=2;if(target==='points'&&hasPrice)s-=2;if(target==='items'&&!(hasQty&&hasPrice))s-=2;
   if(s>best.score)best={target,header:r,score:s};
  }
 }
 return best.score>=2?best:{target:'items',header:0,score:best.score};
}
const NOT={material:/号$|编码|代码|点位|位置|规格|材质|单位|方式/,id:/名称|物料/,pointId:/名称|物料/,size:/^(?!.*尺寸)/,unit:/方式/,price:/依据|参考/,claimedAmount:/单价/};
const BAD=/面积|税额|税点|税率|税金|大写|计算量|参考号|依据|校验/;
const fits=(name,base,a,pass)=>pass==='exact'?base===a:a.length>=2&&base.includes(a)&&!BAD.test(base)&&!(NOT[name]&&NOT[name].test(base));
function autoMap(grid,header,target){
 const cells=grid[header]||[],fields=TARGETS[target].fields,map={},used=new Set();let dimUnit='m';
 const keys=cells.map(c=>headerKey(c?.v));
 for(const pass of ['exact','contains'])for(const [name,f]of Object.entries(fields)){
  if(map[name]!=null)continue;
  for(const alias of f.al){const i=keys.findIndex((k,ix)=>!used.has(ix)&&k.base&&fits(name,k.base,alias,pass));if(i>=0){map[name]=i;used.add(i);if(['width','height','size'].includes(name)&&keys[i].hint)dimUnit=keys[i].hint;break;}}
 }
 const notes=[];
 const L=keys.findIndex(k=>['长','长度','l'].includes(k.base));
 if(target!=='prices'&&L>=0&&!used.has(L)&&map.height==null&&map.width!=null&&headerKey(cells[map.width]?.v).base.startsWith('宽')){map.height=map.width;map.width=L;used.add(L);if(keys[L].hint)dimUnit=keys[L].hint;notes.push('表头为“长×宽”：长对应宽、宽对应高，面积不变');}
 else if(target!=='prices'&&L>=0&&!used.has(L)&&map.width==null&&map.size==null){map.width=L;used.add(L);}
 const alternatives={};for(const [name,f]of Object.entries(fields)){if(map[name]==null)continue;const alt=keys.map((k,ix)=>ix).filter(ix=>ix!==map[name]&&!Object.values(map).includes(ix)&&keys[ix].base&&f.al.some(a=>fits(name,keys[ix].base,a,'exact')||fits(name,keys[ix].base,a,'contains')));if(alt.length){alternatives[name]=alt;notes.push(f.label+'有多列可选（'+[map[name],...alt].map(ix=>colName(ix)+' '+String(cells[ix]?.v??'').trim()).join('、')+'），当前用 '+colName(map[name])+' 列，请确认');}}
 let taxMode='';const priceHead=map.price!=null?String(cells[map.price]?.v??''):'';if(/不含税|未税/.test(priceHead))taxMode='exclusive';else if(/含税/.test(priceHead))taxMode='inclusive';
 return {map,dimUnit,taxMode,notes,alternatives};
}
function columns(grid,header){const width=Math.min(LIMIT.cols,Math.max(0,...grid.slice(header,header+200).map(r=>r?.length||0)));return Array.from({length:width},(_,i)=>({index:i,name:colName(i),header:String(grid[header]?.[i]?.v??'').trim()}));}

// ---------------- staging & validation ----------------
const AREA=new Set(['㎡','m²','m2','m^2','平方米','平米','平方','sqm','㎡(m²)']);
const COUNT=new Set(['件','个','張','张','块','套','组','只','项','处','樘','面','幅','台','座','根','条','卷','批','次','式','把','盏','本','册','份','袋','双','对','箱','包','盒','瓶','桶','顶','扇','付','副','pcs','pc','ea','set']);
function unitOf(v){const s=String(v??'').trim(),l=s.toLowerCase();if(!s)return {unit:''};if(AREA.has(l)||AREA.has(s))return {unit:'㎡',from:s==='㎡'?'':s};if(COUNT.has(l)||COUNT.has(s))return {unit:'件',from:s==='件'?'':s};return {unit:s,bad:true};}
const DIM={m:0,cm:2,mm:3};
function toMeters(raw,unit){ // exact decimal conversion; returns {value} or {error}
 let s=String(raw??'').trim();if(!s)return {value:''};
 let u=unit;const m=/^(.*?)\s*(cm|厘米|mm|毫米|m|米)$/i.exec(s);if(m){s=m[1];u={cm:'cm',厘米:'cm',mm:'mm',毫米:'mm',m:'m',米:'m'}[m[2].toLowerCase()];}
 try{const c=Core.clean(s,null);return {value:shift(c,DIM[u]),converted:u!=='m'};}catch(e){return {error:e.message};}
}
function splitSize(raw){const s=String(raw??'').trim().replace(/\s+/g,'');if(!s)return null;const parts=s.split(/[×xX*＊✕]/);if(parts.length!==2||!parts[0]||!parts[1])return {error:'尺寸“'+s+'”无法拆成宽×高'};
 const tail=/(cm|厘米|mm|毫米|m|米)$/i.exec(parts[1])?.[1]||'';return {width:/(cm|厘米|mm|毫米|m|米)$/i.test(parts[0])?parts[0]:parts[0]+tail,height:parts[1]};}
const NUM={price:['money',2],width:['length',3],height:['length',3],qty:['count',3],claimedAmount:['money',2]};
// A summary row has no material in the mapped column and one or more "label | value" pairs anywhere in the row.
function summaryOf(cells,materialCol){
 if(materialCol!=null&&String(cells[materialCol]?.v??'').trim())return null;
 const vals=cells.map(c=>String(c?.v??'').trim()),pairs=[];
 for(let i=0;i<vals.length;i++){if(!vals[i])continue;const hit=SUMMARY.find(([,re])=>re.test(labelKey(vals[i])));if(!hit)continue;let j=i+1;while(j<vals.length&&!vals[j])j++;pairs.push({field:hit[0],label:vals[i],value:vals[j]??'',cell:cells[j]});i=j;}
 return pairs.length?pairs:null;
}
function stage(grid,opt){
 const {target,header,map,dimUnit='m',priceTable=[]}=opt,fields=TARGETS[target].fields,rows=[],summary={},skipped={blank:0,summary:0,afterTotal:0},stats={formula:0,merged:0,units:{}};
 const missing=Object.entries(fields).filter(([k,f])=>f.req&&map[k]==null&&!(k==='unit'&&target==='items')).map(([,f])=>f.label);
 const mapErrors=[];if(missing.length)mapErrors.push('缺少必需列：'+missing.join('、'));
 if(target!=='prices'&&map.size==null&&(map.width==null)!==(map.height==null))mapErrors.push('宽和高要同时对应到列，或改用“尺寸（宽×高）”列');
 const seen=new Set(Object.values(map).filter(v=>v!=null));if(seen.size!==Object.values(map).filter(v=>v!=null).length)mapErrors.push('同一列被对应到多个字段');
 const priceUnits=new Map(priceTable.map(p=>[p.material,p.unit]));let ended=false;
 for(let r=header+1;r<grid.length;r++){
  const cells=grid[r]||[];const get=k=>map[k]==null?undefined:cells[map[k]];
  const mappedVals=Object.keys(fields).map(k=>String(get(k)?.v??'').trim());
  const sm=summaryOf(cells,map.material);
  if(sm){skipped.summary++;for(const x of sm){if(x.cell?.noCache){summary[x.field]={label:x.label,value:'',source:r+1,error:'公式没有保存计算结果'};continue;}if(!(x.field in summary))summary[x.field]={label:x.label,value:x.value,source:r+1};if(x.field==='claimedTotal')ended=true;}continue;}
  if(mappedVals.every(v=>!v)){skipped.blank++;continue;}
  if(ended){skipped.afterTotal++;continue;}
  const row={},msgs=[];let level='ok';const err=m=>{msgs.push(m);level='error';},warn=m=>{msgs.push(m);if(level==='ok')level='warn';};
  for(const k of Object.keys(fields)){if(k==='size')continue;const c=get(k);let v=String(c?.v??'').trim();
   if(c?.noCache)err(fields[k].label+'是公式但文件没有保存计算结果，请在 Excel 打开并保存后再导入');
   else if(c?.error)err(fields[k].label+'单元格显示错误值 '+v);
   else if(c?.date&&NUM[k])err(fields[k].label+'单元格是日期格式，不能当作数字');
   if(c?.formula&&!c.noCache&&v)stats.formula++;
   if(c?.merged&&v)stats.merged++;
   row[k]=v;}
  if(map.size!=null&&(map.width==null||(!row.width&&!row.height))){const sz=splitSize(get('size')?.v);if(sz?.error)err(sz.error);else if(sz){row.width=sz.width;row.height=sz.height;}}
  for(const k of ['width','height']){if(!(k in fields)||!row[k])continue;const mtr=toMeters(row[k],dimUnit);if(mtr.error){err(fields[k].label+'“'+row[k]+'”'+mtr.error);continue;}if(mtr.converted)warn(fields[k].label+' '+row[k]+(/[a-z米]$/i.test(row[k])?'':' '+dimUnit)+' 换算为 '+mtr.value+' m');row[k]=mtr.value;}
  if('unit' in fields){
   if(map.unit==null||!row.unit){const u=priceUnits.get(row.material);if(target==='items'&&u){row.unit=u;warn('单位按物料表取“'+u+'”');}else err('缺少单位');}
   else{const u=unitOf(row.unit);if(u.bad)err('单位“'+row.unit+'”不支持（本工具只按㎡或件计价）');else{if(u.from)stats.units[u.from]=u.unit;row.unit=u.unit;}}
  }
  for(const [k,f]of Object.entries(fields)){if(f.req&&k!=='unit'&&!row[k])err(f.label+'为空');}
  for(const [k,[kind,d]]of Object.entries(NUM)){if(!(k in fields)||!row[k])continue;try{const n=Core.fixed(row[k],d,kind);if(k==='qty'&&n===0n)err('数量必须大于 0');else if((k==='width'||k==='height')&&n===0n)err(fields[k].label+'必须大于 0');}catch(e){(k==='claimedAmount'?warn:err)(fields[k].label+'“'+row[k]+'”'+e.message+(k==='claimedAmount'?'（原文保留，导入后核对会标出）':''));}}
  const unit=target==='points'?priceUnits.get(row.material):row.unit;
  if(target!=='prices'&&unit==='㎡'&&(!row.width||!row.height))err('按㎡计价需要宽和高');
  if(target!=='prices'&&row.material&&!priceUnits.has(row.material))warn('物料表中没有“'+row.material+'”');
  rows.push({source:r+1,row,level,msgs});
 }
 const keyName=target==='prices'?'material':target==='points'?'id':null;
 if(keyName){const count=new Map();for(const x of rows)if(x.row[keyName])count.set(x.row[keyName],(count.get(x.row[keyName])||0)+1);for(const x of rows)if(count.get(x.row[keyName])>1){x.msgs.push((keyName==='material'?'物料名称':'点位编号')+'“'+x.row[keyName]+'”在文件中重复');x.level='error';}}
 const cnt={ok:0,warn:0,error:0};for(const x of rows)cnt[x.level]++;
 for(const [k,s]of Object.entries(summary)){if(s.error)continue;if(k==='taxRate'){try{Core.fixed(s.value,2,'rate');}catch(e){s.error=e.message;}}else if(k!=='claimedUpper'){try{Core.fixed(s.value,2,'money');}catch(e){s.warn=e.message+'（原文保留，导入后核对会标出）';}}}
 return {target,rows,summary,skipped,stats,counts:cnt,mapErrors};
}

// ---------------- apply (pure; never mutates the current quote) ----------------
const FIELDS={prices:['material','unit','price'],points:['id','material','width','height','qty'],items:['pointId','material','unit','width','height','qty','price','claimedAmount']};
function pick(row,target){const o={};for(const k of FIELDS[target])o[k]=row[k]??'';return o;}
function apply(doc,staged,opt){
 const {mode,includeErrors=false,useSummary=true,taxMode='',name=''}=opt,target=staged.target;
 if(staged.mapErrors.length)throw Error(staged.mapErrors.join('；'));
 const incoming=staged.rows.filter(x=>includeErrors||x.level!=='error').map(x=>pick(x.row,target));
 if(!incoming.length)throw Error('没有可导入的行');
 const next=structuredClone(doc),report={target,mode,added:0,updated:[],unchanged:0,conflicts:[],replacedRows:0,excludedErrors:staged.rows.filter(x=>x.level==='error').length*(includeErrors?0:1),fields:[]};
 const same=(a,b)=>FIELDS[target].every(k=>String(a[k]??'')===String(b[k]??''));
 if(target==='items'||mode==='replace'){report.replacedRows=next[target].length;next[target]=incoming;report.added=incoming.length;}
 else{
  const key=target==='prices'?'material':'id',index=new Map(next[target].map((r,i)=>[r[key],i]));
  for(const r of incoming){const i=index.get(r[key]);
   if(i==null){next[target].push(r);index.set(r[key],next[target].length-1);report.added++;}
   else if(same(next[target][i],r))report.unchanged++;
   else if(mode==='update'&&target==='prices'){report.updated.push({key:r[key],from:next[target][i].unit+' '+next[target][i].price,to:r.unit+' '+r.price});next[target][i]=r;}
   else report.conflicts.push({key:r[key],existing:FIELDS[target].map(k=>next[target][i][k]).join(' / '),incoming:FIELDS[target].map(k=>r[k]).join(' / ')});}
 }
 if(next[target].length>LIMIT.tableRows)throw Error('导入后'+TARGETS[target].label+'超过 '+LIMIT.tableRows+' 行，未导入');
 if(target==='items'){
  for(const k of ['claimedTax','claimedTotal','claimedUpper']){const s=staged.summary[k];const v=useSummary&&s?s.value:'';if(next[k]!==v)report.fields.push([k,next[k],v]);next[k]=v;}
  const tr=staged.summary.taxRate;if(useSummary&&tr&&!tr.error){const v=Core.clean(tr.value,'rate');if(next.taxRate!==v)report.fields.push(['taxRate',next.taxRate,v]);next.taxRate=v;}
  if(taxMode&&taxMode!==next.taxMode){report.fields.push(['taxMode',next.taxMode,taxMode]);next.taxMode=taxMode;}
  if(name){const n=String(name).slice(0,200);if(n!==next.name){report.fields.push(['name',next.name,n]);next.name=n;}}
 }
 return {doc:next,report};
}

// ---------------- xlsx writer (stored zip, inline strings; text never becomes a formula) ----------------
const CRC=(()=>{const t=new Uint32Array(256);for(let n=0;n<256;n++){let c=n;for(let k=0;k<8;k++)c=c&1?0xEDB88320^(c>>>1):c>>>1;t[n]=c>>>0;}return t;})();
function crc32(b){let c=0xFFFFFFFF;for(let i=0;i<b.length;i++)c=CRC[(c^b[i])&255]^(c>>>8);return (c^0xFFFFFFFF)>>>0;}
function zip(files){
 const enc=new TextEncoder(),parts=[],central=[];let off=0;
 const le=(n,len)=>{const a=new Uint8Array(len);for(let i=0;i<len;i++)a[i]=(n>>>(8*i))&255;return a;};
 for(const [name,content]of files){const nb=enc.encode(name),data=typeof content==='string'?enc.encode(content):content,crc=crc32(data);
  const head=[le(0x04034b50,4),le(20,2),le(0x0800,2),le(0,2),le(0,2),le(0x5821,2),le(crc,4),le(data.length,4),le(data.length,4),le(nb.length,2),le(0,2),nb];
  central.push([le(0x02014b50,4),le(20,2),le(20,2),le(0x0800,2),le(0,2),le(0,2),le(0x5821,2),le(crc,4),le(data.length,4),le(data.length,4),le(nb.length,2),le(0,2),le(0,2),le(0,2),le(0,2),le(0,4),le(off,4),nb]);
  for(const p of head){parts.push(p);off+=p.length;}parts.push(data);off+=data.length;}
 const cdStart=off;let cdLen=0;for(const c of central)for(const p of c){parts.push(p);cdLen+=p.length;}
 parts.push(le(0x06054b50,4),le(0,2),le(0,2),le(files.length,2),le(files.length,2),le(cdLen,4),le(cdStart,4),le(0,2));
 const out=new Uint8Array(parts.reduce((n,p)=>n+p.length,0));let o=0;for(const p of parts){out.set(p,o);o+=p.length;}return out;
}
const xesc=s=>String(s??'').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g,'').replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
function writeXlsx(sheets){
 const safeName=(n,i)=>(String(n).replace(/[\\/?*[\]:]/g,' ').slice(0,31)||'Sheet'+(i+1));
 const sheetXml=s=>{const w=s.widths||[];return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'+(w.length?'<cols>'+w.map((x,i)=>'<col min="'+(i+1)+'" max="'+(i+1)+'" width="'+x+'" customWidth="1"/>').join('')+'</cols>':'')+'<sheetData>'+s.rows.map((row,r)=>'<row r="'+(r+1)+'">'+row.map((v,c)=>{if(v==null||v==='')return '';const ref=colName(c)+(r+1);if(typeof v==='object'&&v.n!=null)return '<c r="'+ref+'"'+(v.bold?' s="1"':'')+'><v>'+xesc(v.n)+'</v></c>';const t=typeof v==='object'?v.t:v;return '<c r="'+ref+'" t="inlineStr"'+(typeof v==='object'&&v.bold?' s="1"':'')+'><is><t xml:space="preserve">'+xesc(t)+'</t></is></c>';}).join('')+'</row>').join('')+'</sheetData></worksheet>';};
 const files=[['[Content_Types].xml','<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>'+sheets.map((s,i)=>'<Override PartName="/xl/worksheets/sheet'+(i+1)+'.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>').join('')+'</Types>'],
  ['_rels/.rels','<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>'],
  ['xl/workbook.xml','<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>'+sheets.map((s,i)=>'<sheet name="'+xesc(safeName(s.name,i))+'" sheetId="'+(i+1)+'" r:id="rId'+(i+1)+'"/>').join('')+'</sheets></workbook>'],
  ['xl/_rels/workbook.xml.rels','<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'+sheets.map((s,i)=>'<Relationship Id="rId'+(i+1)+'" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet'+(i+1)+'.xml"/>').join('')+'<Relationship Id="rId'+(sheets.length+1)+'" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>'],
  ['xl/styles.xml','<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/></cellXfs></styleSheet>']];
 sheets.forEach((s,i)=>files.push(['xl/worksheets/sheet'+(i+1)+'.xml',sheetXml(s)]));
 return zip(files);
}
const num=v=>/^\d{1,13}(?:\.\d{1,6})?$/.test(String(v??''))?{n:String(v)}:(v==='—'?'':String(v??''));
function quoteWorkbook(d,r){
 const H=s=>({t:s,bold:true});
 const priceHead=d.taxMode==='inclusive'?'含税单价(元)':'未税单价(元)';
 const items=[[H('点位编号'),H('物料'),H('单位'),H('宽(m)'),H('高(m)'),H('数量'),H(priceHead),H('原填金额'),H('面积(㎡)'),H('重算金额')]];
 d.items.forEach((x,i)=>{const l=r.lines.find(y=>y.index===i);items.push([x.pointId,x.material,x.unit,num(x.width),num(x.height),num(x.qty),num(x.price),num(x.claimedAmount),l?num(l.area):'',l?num(l.amount):'无效']);});
 // Summary sits in the two right-hand columns so a re-import reads it as "label | value" and never as a quote line.
 const pad=(label,value)=>['','','','','','','','',H(label),value];
 items.push([],pad('税点%',num(d.taxRate)),pad(d.taxMode==='inclusive'?'不含税金额':'未税金额',r.totals?{n:r.totals.net}:'不可计算'),pad('税额',r.totals?{n:r.totals.tax}:'不可计算'),pad('价税合计',r.totals?{n:r.totals.total}:'不可计算'),pad('大写',r.totals?.upper??'不可计算'),[],pad('原报价填写的税额',num(d.claimedTax)),pad('原报价填写的合计',num(d.claimedTotal)),pad('原报价填写的大写',d.claimedUpper));
 const info=[[H('报价名称'),d.name],[H('计税口径'),d.taxMode==='exclusive'?'未税单价，另加税':'含税单价，拆出税'],[H('报价税点%'),num(d.taxRate)],[H('约定税点%'),d.referenceTaxRate?num(d.referenceTaxRate):'未设置'],[H('税点核验'),r.taxRateCheck?.message??''],[H('提示数量'),{n:String(r.issues.length)}],[],[H('代码'),H('位置'),H('说明')],...r.issues.map(x=>[x.code,x.where,x.message]),...(r.notes||[]).map(n=>['说明','',n])];
 return writeXlsx([{name:'报价明细',rows:items,widths:[12,18,8,10,10,10,12,12,12,12]},{name:'物料表',rows:[[H('物料名称'),H('单位'),H('单价')],...d.prices.map(p=>[p.material,p.unit,num(p.price)])],widths:[20,8,12]},{name:'点位需求',rows:[[H('点位编号'),H('物料'),H('宽(m)'),H('高(m)'),H('数量')],...d.points.map(p=>[p.id,p.material,num(p.width),num(p.height),num(p.qty)])],widths:[12,20,10,10,10]},{name:'核对结果',rows:info,widths:[14,22,70]}]);
}
function templateWorkbook(){
 const H=s=>({t:s,bold:true});
 return writeXlsx([{name:'物料表',rows:[[H('物料名称'),H('单位'),H('单价')],['喷绘画面','㎡',{n:'38'}],['桁架','件',{n:'260'}]],widths:[20,8,12]},
  {name:'点位需求',rows:[[H('点位编号'),H('物料'),H('宽(m)'),H('高(m)'),H('数量')],['S01','喷绘画面',{n:'8'},{n:'3'},{n:'1'}],['S03','桁架','','',{n:'2'}]],widths:[12,20,10,10,10]},
  {name:'报价明细',rows:[[H('点位编号'),H('物料'),H('单位'),H('宽(m)'),H('高(m)'),H('数量'),H('单价'),H('金额')],['S01','喷绘画面','㎡',{n:'8'},{n:'3'},{n:'1'},{n:'38'},{n:'912'}],['S03','桁架','件','','',{n:'2'},{n:'260'},{n:'520'}],[],['','','','','','',{t:'税点',bold:true},{n:'6'}],['','','','','','',{t:'税额',bold:true},{n:'85.92'}],['','','','','','',{t:'合计',bold:true},{n:'1517.92'}],['','','','','','',{t:'大写',bold:true},'壹仟伍佰壹拾柒元玖角贰分']],widths:[12,20,8,10,10,10,12,12]},
  {name:'说明',rows:[[H('导入说明（示例为虚构资料）')],['每张表第一行写表头；列顺序不限，导入时可以重新对应。'],['单位只支持㎡和件；个、张、套等按件计价，导入预览会标出。'],['尺寸默认按米；表头写“宽(cm)”或单元格写“120cm”会换算成米。'],['合计、税额、税点、大写写在表格下方任意列，左格写项目名、右格写数值即可识别；所在行的物料列要留空。']],widths:[80]}]);
}

const api={LIMIT,TARGETS,decodeText,parseDelimited,readXlsx,readFile,readPasted,detect,autoMap,columns,stage,apply,writeXlsx,quoteWorkbook,templateWorkbook,plain,shift,toMeters,splitSize,unitOf,colName,crc32};
if(typeof module!=='undefined')module.exports=api;else root.QuoteImport=api;
})(typeof globalThis!=='undefined'?globalThis:this);
