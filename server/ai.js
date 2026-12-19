'use strict';
// AI price reference over an OpenAI-compatible Chat Completions endpoint (environment variables only; the key is never
// returned to clients, logged or stored).
// Mode "extract" (default): a manager supplies public quote page links; the server fetches each page (public addresses
// only), the model extracts prices from the page text, and the server keeps an item only if its price and evidence
// sentence appear verbatim in that page and its date is within the last 365 days.
// Mode "search" (SAIG27_AI_MODE=search): the model's web search supplies the source pages (real URLs from the search
// engine, not model-written links); every page is then read and verified exactly as in extract mode.
// Nothing here changes a material price; a manager must adopt a reference explicitly.
const dns=require('node:dns').promises,net=require('node:net');
// Long-haul links (e.g. to Beijing endpoints) can exceed Node's 250 ms per-address connect attempt; allow 2 s.
net.setDefaultAutoSelectFamilyAttemptTimeout?.(2000);
const E=require('../src/estimate.js');
function config(){
 const c={base:process.env.SAIG27_AI_BASE_URL||'',model:process.env.SAIG27_AI_MODEL||'',key:process.env.SAIG27_AI_KEY||'',mode:process.env.SAIG27_AI_MODE==='search'?'search':'extract'};
 try{c.extra=process.env.SAIG27_AI_EXTRA?JSON.parse(process.env.SAIG27_AI_EXTRA):{};}catch{c.extra={};}
 c.ready=!!(c.base&&c.model&&c.key);return c;
}
const MAX_PAGES=5;
const err=(status,msg)=>Object.assign(Error(msg),{status});
// ---- outbound fetch guard (no private, loopback, link-local or internal addresses; ports 80/443 only) ----
function privateIp(ip){
 if(net.isIPv4(ip)){const [a,b]=ip.split('.').map(Number);return a===0||a===10||a===127||(a===100&&b>=64&&b<=127)||(a===169&&b===254)||(a===172&&b>=16&&b<=31)||(a===192&&b===168)||(a===198&&(b===18||b===19))||a>=224;}
 const s=ip.toLowerCase();if(s==='::'||s==='::1')return true;if(s.startsWith('::ffff:'))return privateIp(s.slice(7));return /^(fc|fd|fe8|fe9|fea|feb|ff)/.test(s);
}
async function assertPublic(u,lookup=dns.lookup){
 let url;try{url=new URL(u);}catch{throw err(400,'网址格式不正确');}
 if(!['http:','https:'].includes(url.protocol))throw err(400,'只支持 http/https 网址');
 if(url.username||url.password)throw err(400,'网址不能包含账号密码');
 if(url.port&&!['80','443'].includes(url.port))throw err(400,'只支持 80/443 端口');
 const host=url.hostname.replace(/^\[|\]$/g,'');
 const addrs=net.isIP(host)?[{address:host}]:await lookup(host,{all:true}).catch(()=>{throw err(400,'无法解析网址域名');});
 if(!addrs.length||addrs.some(a=>privateIp(a.address)))throw err(400,'不允许访问内网或保留地址');
 return url;
}
async function fetchPage(u,{fetchImpl=fetch,lookup}={}){
 let url=await assertPublic(u,lookup);
 for(let hop=0;hop<4;hop++){
  const res=await fetchImpl(url.href,{redirect:'manual',headers:{'User-Agent':'Mozilla/5.0 (compatible; quote-reference/1.0)','Accept':'text/html,text/plain;q=0.9,*/*;q=0.5'},signal:AbortSignal.timeout(12000)});
  if(res.status>=300&&res.status<400&&res.headers?.get?.('location')){url=await assertPublic(new URL(res.headers.get('location'),url).href,lookup);continue;}
  if(res.status>=400)throw err(502,'网页返回 '+res.status);
  const type=res.headers?.get?.('content-type')||'text/html';if(!/text\/|html|xml|json/i.test(type))throw err(415,'不是网页内容');
  const buf=Buffer.from(await res.arrayBuffer());if(buf.length>3_000_000)throw err(413,'网页过大');
  const cs=(/charset=([\w-]+)/i.exec(type)||/<meta[^>]+charset=["']?([\w-]+)/i.exec(buf.subarray(0,4096).toString('latin1'))||[])[1]||'utf-8';
  let html;try{html=new TextDecoder(cs.toLowerCase()==='gb2312'?'gbk':cs).decode(buf);}catch{html=buf.toString('utf8');}
  return {url:url.href,html};
 }
 throw err(502,'跳转次数过多');
}
function pageText(html){
 const title=(/<title[^>]*>([\s\S]*?)<\/title>/i.exec(html)||[])[1]||'';
 const meta=[...html.matchAll(/<meta[^>]+(?:property|name)=["'](?:article:published_time|og:updated_time|publishdate|pubdate|date)["'][^>]*content=["']([^"']+)/gi)].map(m=>m[1]);
 const ent={amp:'&',lt:'<',gt:'>',quot:'"',apos:"'",nbsp:' ',yen:'¥'};
 const text=html.replace(/<(script|style|noscript|svg|template)[\s\S]*?<\/\1>/gi,' ').replace(/<br\s*\/?>|<\/(p|div|li|tr|h\d|td|th)>/gi,'\n').replace(/<[^>]+>/g,' ')
  .replace(/&(#x?[0-9a-f]+|\w+);/gi,(m,e)=>e[0]==='#'?String.fromCodePoint(parseInt(e[1]==='x'||e[1]==='X'?e.slice(2):e.slice(1),e[1]==='x'||e[1]==='X'?16:10)):(ent[e.toLowerCase()]??m))
  .replace(/[ \t\r\f\v]+/g,' ').replace(/\s*\n\s*/g,'\n').trim();
 return {title:title.replace(/\s+/g,' ').trim().slice(0,200),meta,text};
}
const norm=s=>String(s||'').replace(/\s+/g,'').replace(/[，]/g,',');
async function chat(c,content,fetchImpl){
 let res;try{res=await fetchImpl(c.base.replace(/\/+$/,'')+'/chat/completions',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+c.key},body:JSON.stringify({model:c.model,temperature:0.1,messages:[{role:'user',content}],...c.extra}),signal:AbortSignal.timeout(120000)});}
 catch{throw err(502,'AI 接口连接失败或超时');}
 if(!res.ok)throw err(res.status===429?429:502,res.status===429?'AI 接口繁忙或额度不足，请稍后再试':'AI 接口返回 '+res.status);
 const data=await res.json().catch(()=>null);const parsed=extractJson(data?.choices?.[0]?.message?.content);
 if(!parsed)throw err(502,'AI 回复不是约定格式，未采用');return parsed;
}
function extractJson(text){
 const s=String(text||'').replace(/^```(?:json)?\s*/i,'').replace(/```\s*$/,'').trim();
 try{return JSON.parse(s);}catch{}
 const a=s.indexOf('{'),b=s.lastIndexOf('}');if(a>=0&&b>a){try{return JSON.parse(s.slice(a,b+1));}catch{}}
 return null;
}
function withinYear(date,today){if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||isNaN(Date.parse(date+'T00:00:00Z')))return '缺少明确日期';const d=Date.parse(date+'T00:00:00Z'),t=Date.parse(today+'T00:00:00Z');if(d>t)return '日期晚于今天';if(t-d>365*864e5)return '超过一年';return '';}
function cleanPrice(p){const s=String(p??'').replace(/[¥￥,元\s]/g,'');try{return E.dec(s,2,'价格')>0n?s:null;}catch{return null;}}
function extractPrompt(m,today,page){
 return ['你是活动物料采购询价助手。下面是一个公开网页的文字内容。请只根据这段文字，找出与该物料相关的报价或成交价。',
 '物料：'+m.name+(m.spec?'；规格：'+m.spec:'')+'；本公司计价单位：'+(m.unit==='㎡'?'元/平方米':'元/件')+'。今天是 '+today+'。',
 '规则：1) 价格必须是网页原文中出现的数字，不要换算、估算或补全；2) evidence 必须逐字复制网页中包含该价格的一句话（不超过 80 字）；3) date 填网页写明的发布或报价日期（YYYY-MM-DD）；网页没写日期但明显是在售商品的当前标价时 date 留空、dateType 填 "listing"；4) 找不到就返回空数组。',
 '只输出 JSON：{"items":[{"title":"商品或公告名称","price":"原文数字","unit":"原文单位","date":"YYYY-MM-DD或空","dateType":"published|listing","spec":"规格","note":"含税/起订量等条件","evidence":"原文句子"}],"summary":"一句话说明"}',
 '网页标题：'+page.title,(page.meta.length?'网页元数据日期：'+page.meta.join('、'):''),'网页文字：\n'+page.text.slice(0,14000)].join('\n');
}
async function extract(m,urls,{fetchImpl=fetch,today=new Date().toISOString().slice(0,10),lookup}={}){
 const c=config();if(!c.ready)throw err(503,'AI 接口未配置');
 const list=[...new Set((urls||[]).map(u=>String(u).trim()).filter(Boolean))].slice(0,MAX_PAGES);if(!list.length)throw err(400,'请至少填写一个报价网页网址');
 const items=[],rejected=[],summaries=[];
 const per=await Promise.all(list.map(async u=>{const items=[],rejected=[],summaries=[];
  let page;try{const f=await fetchPage(u,{fetchImpl,lookup});page={...pageText(f.html),url:f.url};}catch(e){rejected.push({title:u,url:u,reason:'网页无法读取：'+e.message});return {items,rejected,summaries};}
  if(page.text.length<30){rejected.push({title:page.title||u,url:u,reason:'网页没有可读文字（可能需要登录或由脚本生成）'});return {items,rejected,summaries};}
  let r;try{r=await chat(c,extractPrompt(m,today,page),fetchImpl);}catch(e){if(e.status===503||e.status===429)throw e;rejected.push({title:page.title||u,url:u,reason:e.message});return {items,rejected,summaries};}
  if(r.summary)summaries.push(String(r.summary).slice(0,200));
  const hay=norm(page.text);
  if(!(Array.isArray(r.items)&&r.items.length))rejected.push({title:page.title||u,url:page.url,reason:'网页中没有找到该物料的明确报价'});
  for(const raw of Array.isArray(r.items)?r.items:[]){
   const it={title:String(raw.title||page.title).slice(0,200),price:cleanPrice(raw.price),unit:String(raw.unit||'').slice(0,20),date:String(raw.date||'').trim(),dateType:raw.dateType==='listing'&&!raw.date?'listing':'published',url:page.url,region:String(raw.region||'').slice(0,40),spec:String(raw.spec||'').slice(0,120),note:String(raw.note||'').slice(0,200),evidence:String(raw.evidence||'').slice(0,200)};
   let reason='';
   if(!it.price)reason='价格不是有效数字';
   else if(!it.evidence||!hay.includes(norm(it.evidence)))reason='原文中找不到 AI 引用的句子';
   else if(!norm(it.evidence).includes(it.price.replace(/\.0+$/,''))&&!hay.includes(it.price))reason='价格未在原文中出现';
   else if(it.dateType==='listing'){it.date=today;it.note=[it.note,'网页未写日期，按读取当天的在售标价'].filter(Boolean).join('；');}
   else reason=withinYear(it.date,today);
   (reason?rejected:items).push(reason?{...it,reason}:{...it,link:'已读取'});
  }
 return {items,rejected,summaries};}));
 for(const x of per){items.push(...x.items);rejected.push(...x.rejected);summaries.push(...x.summaries);}
 return {model:c.model,mode:'extract',query:m.name,items,rejected,summary:summaries.join(' ').slice(0,300)};
}
// ---- search mode: model web search returns the real source list (DashScope native API, search_info.search_results);
// the server then reads each source page itself and applies the same verbatim/date checks as extract mode ----
function searchEndpoint(c){return process.env.SAIG27_AI_SEARCH_URL||c.base.replace(/\/+$/,'').replace(/\/compatible-mode\/v1$/,'')+'/api/v1/services/aigc/multimodal-generation/generation';}
function searchQuery(m,today){return [m.name,m.spec,'活动展会用',m.unit==='㎡'?'每平方米':'每件','价格 报价',today.slice(0,4)].filter(Boolean).join(' ');}
async function searchSources(c,m,today,fetchImpl){
 const query=searchQuery(m,today);let res;
 try{res=await fetchImpl(searchEndpoint(c),{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+c.key},body:JSON.stringify({model:c.model,input:{messages:[{role:'user',content:[{text:'请联网搜索并列出相关网页：'+query}]}]},parameters:{result_format:'message',enable_search:true,enable_thinking:false,search_options:{forced_search:true,enable_source:true}}}),signal:AbortSignal.timeout(90000)});}
 catch{throw err(502,'AI 联网检索连接失败或超时');}
 if(!res.ok)throw err(res.status===429?429:502,res.status===429?'AI 接口繁忙或额度不足，请稍后再试':'AI 联网检索返回 '+res.status);
 const data=await res.json().catch(()=>null);const seen=new Set(),sources=[];
 for(const s of data?.output?.search_info?.search_results||[]){const url=String(s?.url||'').trim();if(!/^https?:\/\/[^\s]+$/i.test(url)||seen.has(url))continue;seen.add(url);sources.push({title:String(s.title||'').slice(0,200),site:String(s.site_name||'').slice(0,60),url});}
 return {query,sources};
}
async function lookup(m,opts={}){
 const c=config();if(!c.ready)throw err(503,'AI 接口未配置');const today=opts.today||new Date().toISOString().slice(0,10);
 const {query,sources}=await searchSources(c,m,today,opts.fetchImpl||fetch);
 if(!sources.length)return {model:c.model,mode:'search',query,sources:[],items:[],rejected:[],summary:'联网检索没有找到相关网页。'};
 const r=await extract(m,sources.slice(0,MAX_PAGES).map(s=>s.url),{...opts,today});
 return {...r,mode:'search',query,sources:sources.slice(0,MAX_PAGES)};
}
module.exports={config,lookup,extract,extractJson,pageText,privateIp,assertPublic,searchEndpoint};
