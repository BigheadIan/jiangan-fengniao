// Local mock of an OpenAI-compatible endpoint for browser tests (no network). Returns one recent sourced item, one stale item.
const http=require('node:http');const port=+process.argv[2]||8799;
http.createServer((q,s)=>{let b='';q.on('data',c=>b+=c);q.on('end',()=>{const body=JSON.parse(b||'{}');const m=/物料：([^；]+)/.exec(body.messages?.[0]?.content||'')?.[1]||'物料';
 const content=JSON.stringify({items:[{title:m+' 公开报价页（模拟）',price:'21.5',unit:'元/平方米',date:'2026-10-15',url:'http://127.0.0.1:'+port+'/src/a',region:'武汉',spec:'4 米宽',note:'不含税（模拟）'},{title:'旧报价',price:'18',unit:'元/平方米',date:'2025-03-01',url:'http://127.0.0.1:'+port+'/src/b'}],summary:'模拟测试数据：近一年参考约 21.5 元/平方米'});
 s.writeHead(200,{'Content-Type':'application/json'});s.end(q.url.endsWith('/chat/completions')?JSON.stringify({choices:[{message:{content}}]}):'{}');});}).listen(port,'127.0.0.1');
