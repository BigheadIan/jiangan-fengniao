// Dev-only: forwards to the dev server and adds the production CSP from deployment/fn/saig.conf.proposed to page responses.
const http=require('http'),fs=require('fs');const conf=fs.readFileSync(__dirname+'/../deployment/fn/saig.conf.proposed','utf8');
const csp={};for(const b of conf.split('location = ').slice(1)){const m=b.match(/^(\/jiangan-fengniao\/\S+\/) \{[^}]*?Content-Security-Policy "([^"]+)"/);if(m)csp[m[1]]=m[2];}
const UP=+process.argv[2]||8790,PORT=+process.argv[3]||8791;
http.createServer((req,res)=>{const r=http.request({host:'127.0.0.1',port:UP,path:req.url,method:req.method,headers:req.headers},u=>{const h={...u.headers};const p=req.url.split('?')[0];
 if(csp[p]){h['content-security-policy']=csp[p];}res.writeHead(u.statusCode,h);u.pipe(res);});req.pipe(r);r.on('error',()=>{res.writeHead(502);res.end();});}).listen(PORT,()=>console.log('csp proxy',PORT,Object.keys(csp).join(' ')));
