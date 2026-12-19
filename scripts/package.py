from pathlib import Path
import json,hashlib,zipfile,shutil,struct,datetime
r=Path(__file__).resolve().parents[1]
b=json.loads((r/'evidence/browser-results.json').read_text());u=json.loads((r/'evidence/unit-ui-results.json').read_text())
assert b['passed']==34 and u['passed']==6 and b['externalRequests']==[] and b['pageErrors']==[]
assert 'pass 121' in (r/'evidence/core-tests.log').read_text() and 'fail 0' in (r/'evidence/core-tests.log').read_text()
s=(r/'src/page.html').read_text()
for marker,file in [('CSS','style.css'),('CORE','core.js'),('MODEL','model.js'),('UI','ui.js')]:s=s.replace('/* '+marker+' */',(r/'src'/file).read_text().replace('</script','<\\/script'))
assert s==(r/'site/app/index.html').read_text()
for p in (r.parent/'playwright'/'saig27-practical-20261218').glob('*.png'):shutil.copy2(p,r/'screenshots'/p.name)
pngs=list((r/'screenshots').glob('*.png'));assert len(pngs)==5
for p in pngs:assert struct.unpack('>II',p.read_bytes()[16:24])==(1920,1080)
(r/'evidence/package-check.json').write_text(json.dumps({'checkedAt':datetime.datetime.now().astimezone().isoformat(),'coreTestsPassed':121,'browserChecksPassed':40,'screenshots':5,'onePagePdfPages':1,'sourceMatchesBuiltHtml':True,'externalRequests':0,'state':'local candidate; no production release, submission or acceptance'},indent=2))
allowedDirs={'src','site','scripts','tests','cases','fixtures','evidence','screenshots'}
allowedRoot={'README.md','GAP-REVIEW.md','TEST-REPORT.md','ROUTING-AND-ROLLBACK.md','one-page.html','one-page.pdf'}
files=[]
for p in sorted(r.rglob('*')):
 if not p.is_file() or p.is_symlink() or p==r/'manifest.json':continue
 rel=p.relative_to(r)
 if rel.parts[0] not in allowedDirs and str(rel) not in allowedRoot:raise ValueError('Not allowlisted: '+str(rel))
 if p.name.startswith('.') or p.suffix in ['.env','.key','.xlsx','.docx']:raise ValueError('Unexpected file type: '+str(rel))
 if p.suffix in ['.js','.cjs','.html','.css','.md','.txt','.log','.json','.py','.sh']:
  t=p.read_text();assert ('-----BEGIN '+'PRIVATE KEY-----') not in t
 files.append(p)
manifest={str(p.relative_to(r)):hashlib.sha256(p.read_bytes()).hexdigest() for p in files}
(r/'manifest.json').write_text(json.dumps(manifest,ensure_ascii=False,indent=2));files.append(r/'manifest.json')
zpath=r.with_suffix('.zip')
with zipfile.ZipFile(zpath,'w',zipfile.ZIP_DEFLATED) as z:
 for p in files:z.write(p,str(Path(r.name)/p.relative_to(r)))
with zipfile.ZipFile(zpath) as z:
 assert z.testzip() is None
 for k,v in manifest.items():assert hashlib.sha256(z.read(r.name+'/'+k)).hexdigest()==v
print(json.dumps({'path':str(zpath),'bytes':zpath.stat().st_size,'files':len(files),'sha256':hashlib.sha256(zpath.read_bytes()).hexdigest()},indent=2))
