# -*- coding: utf-8 -*-
"""Build the Fengniao service pages into dist/ (Python standard library only).

dist/<entry>/index.html  <- src/fn/page.html + fn.css + libs + page script + common.js   (single file, inline only)
dist/material-quote-audit/app/index.html <- site/app/index.html (the #27 page, built by scripts/build.py)
The layout under dist/ mirrors the public paths below /jiangan-fengniao/. --check compares with files on disk.
"""
from pathlib import Path
import argparse, hashlib, sys, shutil
root = Path(__file__).resolve().parents[1]
read = lambda p: (root / p).read_text(encoding='utf-8')
safe = lambda s: s.replace('</script', '<\\/script')
ENTRIES = [
    # path, title, page script, libraries
    ('workbench', '工作台 · 蜂鸟创意活动制作平台', 'src/fn/workbench.js', []),
    ('event-plan', '活动方案 · 布置方案智能体', 'src/fn/plan.js', ['src/layout.js']),
    ('print-files', '印刷文件 · 设计稿一键出印刷 PDF', 'src/fn/printfiles.js', []),
    ('site-progress', '施工进度 · 现场验收看板', 'src/fn/progress.js', []),
]
CHECKIN = ('site-checkin', 'src/fn/checkin.html')

def put(page, marker, text):
    token = '/* ' + marker + ' */'
    if page.count(token) != 1:
        sys.exit('Missing or duplicate marker: ' + marker)
    return page.replace(token, text)

def page(title, script, libs):
    s = read('src/fn/page.html')
    s = put(s, 'TITLE', title)
    s = put(s, 'CSS', read('src/fn/fn.css'))
    s = put(s, 'LIBS', safe('\n'.join(read(l) for l in libs)))
    s = put(s, 'PAGE', safe(read(script)))
    return put(s, 'COMMON', safe(read('src/fn/common.js')))

def outputs():
    out = {}
    for path, title, script, libs in ENTRIES:
        if (root / script).is_file():
            out['dist/' + path + '/index.html'] = page(title, script, libs).encode('utf-8')
    if (root / CHECKIN[1]).is_file():
        out['dist/' + CHECKIN[0] + '/index.html'] = read(CHECKIN[1]).encode('utf-8')
    out['dist/material-quote-audit/app/index.html'] = (root / 'site/app/index.html').read_bytes()
    return out

ap = argparse.ArgumentParser(); ap.add_argument('--check', action='store_true'); args = ap.parse_args()
for rel, data in outputs().items():
    target = root / rel
    if args.check:
        if not target.is_file() or target.read_bytes() != data:
            sys.exit('Source/build mismatch: ' + rel)
    else:
        target.parent.mkdir(parents=True, exist_ok=True); target.write_bytes(data)
    print(('Verified ' if args.check else 'Built ') + rel + ' ' + str(len(data)) + ' bytes SHA256 ' + hashlib.sha256(data).hexdigest()[:16])
