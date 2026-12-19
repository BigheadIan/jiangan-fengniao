// Render submission/one-page.html to PDF + PNG preview (local file, offline).
const {chromium}=require(process.env.PLAYWRIGHT_MODULE),path=require('node:path'),{pathToFileURL}=require('node:url');
(async()=>{const root=path.resolve(__dirname,'..');const b=await chromium.launch({channel:'chrome',headless:true});const ctx=await b.newContext({offline:true,viewport:{width:794,height:1123}});const p=await ctx.newPage();
await p.goto(pathToFileURL(path.join(root,'submission/one-page.html')).href);await p.pdf({path:path.join(root,'submission/one-page.pdf'),format:'A4',printBackground:true});
await p.screenshot({path:path.join(root,'evidence/one-page-preview.png'),fullPage:true});const h=await p.evaluate(()=>document.body.scrollHeight);console.log('height',h);await b.close();})();
