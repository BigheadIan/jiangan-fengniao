# -*- coding: utf-8 -*-
"""Build both single-file pages from one shared core (Python standard library only).

site/app/index.html  <- src/page.html + style.css + core.js + live-sample.json + model.js + importer.js + ui.js + import-ui.js
site/demo/index.html <- demo-src/page.html + demo.css + demo-panel.html + core.js + clean.json + demo-src/ui.js + demo.js
Use --check to rebuild in memory and compare with the files on disk.
"""
from pathlib import Path
import argparse, hashlib, json, sys
VERSION = 'saig27-r4-20261218'
root = Path(__file__).resolve().parents[1]
read = lambda p: (root / p).read_text(encoding='utf-8')
safe = lambda s: s.replace('</script', '<\\/script')

def put(page, marker, text):
    token = '/* ' + marker + ' */'
    if page.count(token) != 1:
        sys.exit('Missing or duplicate marker: ' + marker)
    return page.replace(token, text)

def app():
    s = read('src/page.html')
    s = put(s, 'CSS', read('src/style.css'))
    s = put(s, 'CORE', safe(read('src/core.js')))
    sample = json.loads(read('fixtures/live-sample.json'))
    event = json.loads(read('fixtures/event-sample.json'))
    s = put(s, 'SAMPLE', safe('const SAMPLE=' + json.dumps(sample, ensure_ascii=False) + ';const SAMPLE_EVENT=' + json.dumps(event, ensure_ascii=False) + ';'))
    s = put(s, 'MODEL', safe(read('src/model.js')))
    s = put(s, 'IMPORTER', safe(read('src/importer.js')))
    s = put(s, 'ESTIMATE', safe(read('src/estimate.js')))
    s = put(s, 'UI', safe(read('src/ui.js') + '\n' + read('src/import-ui.js')))
    s = put(s, 'CONSOLE', safe(read('src/console.js')))
    return put(s, 'VERSION', VERSION)

def demo():
    s = read('demo-src/page.html')
    old = '<title>#27 物料报价核算 · 离线原型</title>'
    if s.count(old) != 1:
        sys.exit('Demo title marker missing')
    s = s.replace(old, '<title>#27 物料核价 · 自动演示</title>')
    s = s.replace('</style>', '\n' + read('demo-src/demo.css') + '</style>', 1)
    s = s.replace('<main>', '<main>' + read('demo-src/demo-panel.html'), 1)
    s = put(s, 'CORE', safe(read('src/core.js')))
    clean = json.loads(read('fixtures/clean.json'))
    s = put(s, 'DATA', safe('const CLEAN=' + json.dumps(clean, ensure_ascii=False) + ';'))
    s = put(s, 'UI', safe(read('demo-src/ui.js') + '\n' + read('demo-src/demo.js')))
    return s

ap = argparse.ArgumentParser(); ap.add_argument('--check', action='store_true'); args = ap.parse_args()
for rel, build in [('site/app/index.html', app), ('site/demo/index.html', demo)]:
    data = build().encode('utf-8'); target = root / rel
    if args.check:
        if not target.is_file() or target.read_bytes() != data:
            sys.exit('Source/build mismatch: ' + rel)
    else:
        target.parent.mkdir(parents=True, exist_ok=True); target.write_bytes(data)
    print(('Verified ' if args.check else 'Built ') + rel + ' ' + str(len(data)) + ' bytes SHA256 ' + hashlib.sha256(data).hexdigest())
