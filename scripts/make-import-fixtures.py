# -*- coding: utf-8 -*-
"""Generate import fixtures with writers independent of the tool (openpyxl, LibreOffice, Python codecs).

All data is fictional. Run with a Python that has openpyxl (it is not needed by the web page itself):
  python3 scripts/make-import-fixtures.py [--wh27 path/to/WH27.xlsx]
LibreOffice (soffice) is optional: when present it recalculates formulas so files carry cached values like real Excel files.
Outputs:
  fixtures/import/*                 hand-written edge cases (xlsx / csv / tsv)
  regression/import-oracle/*        random fictional quotes written as xlsx and GBK CSV (oracle values in oracle.json)
  inbound-wh27/derived/*            copies of the user's fictional WH27 workbook with the test-sheet mutations (if --wh27 given)
"""
import argparse, datetime, json, random, shutil, subprocess, tempfile
from pathlib import Path
import openpyxl
from openpyxl.cell.rich_text import CellRichText, TextBlock
from openpyxl.cell.text import InlineFont

R = Path(__file__).resolve().parents[1]
SOFFICE = Path('/Applications/LibreOffice.app/Contents/MacOS/soffice')
ap = argparse.ArgumentParser(); ap.add_argument('--wh27'); args = ap.parse_args()
FX = R / 'fixtures/import'; FX.mkdir(parents=True, exist_ok=True)

def lo_recalc(src: Path, out_dir: Path):
    """Open and re-save with LibreOffice so formula cells get cached results (like a file saved by Excel)."""
    if not SOFFICE.exists():
        return None
    tmp = Path(tempfile.mkdtemp(prefix='saig27-lo-'))
    subprocess.run([str(SOFFICE), '--headless', '--norestore', '-env:UserInstallation=file:///tmp/lo-profile-saig27',
                    '--convert-to', 'xlsx:Calc Office Open XML', '--outdir', str(tmp), str(src)], check=True, capture_output=True, timeout=180)
    out = out_dir / src.name; shutil.move(str(tmp / src.name), out); shutil.rmtree(tmp, ignore_errors=True); return out

# ---------- 1. messy quote workbook ----------
wb = openpyxl.Workbook(); ws = wb.active; ws.title = '报价'
ws['A1'] = '冬季虚构展会 · 布置报价（示例资料）'
ws.append([]); ws.append(['序号', '点位', '品名', '规格尺寸', '单位', '数量', '单价(元)', '金额'])
rows = [
    [1, 'A01', '喷绘', '120×240cm', '平方米', 2, '¥38.00', 218.88],
    [2, 'A02', '桁架', None, '个', 3, 260, 780],
    [3, 'A03', '地贴', '0.8x0.8', '㎡', 10, 55, 352],
    [4, 'A04', 'KT板', '1.2*2.4m', 'm²', 4, 65, 748.8000000000001],
    [5, 'A05', '横幅', '5×0.7', '米', 1, 64, 64],
    [6, 'A06', '签到台', None, '张', datetime.date(2026, 12, 20), 380, 380],
    [7, 'A07', '地贴', '1×1', '㎡', 2, 55, '=F10*G10'],
    [8, 'A08', '导视牌', None, '块', 6, 120, '23,69.10'],
]
for r in rows: ws.append(r)
ws.append([]); ws.append([None, None, None, None, None, '小计', None, 2542.68])
ws.append([None, None, None, None, None, '税率', 0.06]); ws['G14'].number_format = '0%'
ws.append([None, None, None, None, None, '税额', None, 152.56]); ws.append([None, None, None, None, None, '合计', None, '2,695.24'])
ws.append(['大写', '贰仟陆佰玖拾伍元贰角肆分']); ws.append(['备注：示例数据，非真实报价'])
ws['F9'].number_format = 'yyyy-mm-dd'
pr = wb.create_sheet('物料表'); pr.append(['物料名称', '单位', '单价'])
pr.append([CellRichText([TextBlock(InlineFont(b=True), '喷'), '绘']), '㎡', 38])
for r in [['桁架', '件', 260], ['地贴', '㎡', 55], ['KT板', '㎡', 65], ['签到台', '件', 380], ['导视牌', '件', 120], ['地贴', '㎡', 50]]: pr.append(r)
mg = wb.create_sheet('点位（合并）'); mg.append(['点位编号', '物料', '宽', '高', '数量'])
for r in [['A01', '喷绘', 1.2, 2.4, 2], ['A03', '地贴', 0.8, 0.8, 10], ['A03-2', None, 1, 1, 2], ['A02', '桁架', None, None, 3]]: mg.append(r)
mg.merge_cells('B3:B4')
hid = wb.create_sheet('隐藏备查'); hid.append(['内部备查（虚构）']); hid.sheet_state = 'hidden'
wb.save(FX / 'messy-quote.xlsx')

# ---------- 2. text tables ----------
(FX / 'prices-gbk.csv').write_bytes('物料名称,单位,参考单价,备注\r\n喷绘画面,㎡,38.00,"含打孔，穿绳"\r\nKT板,平方米,65,"多行\r\n备注"\r\n桁架,件,"1,260.00",\r\n'.encode('gbk'))
(FX / 'points-utf16.txt').write_bytes('﻿点位编号\t物料名称\t宽(cm)\t高(cm)\t数量\r\nS01\t喷绘画面\t800\t300\t1\r\nS02\tKT板\t120\t240\t4\r\nS03\t桁架\t\t\t2\r\n'.encode('utf-16-le'))
(FX / 'items-utf8bom.csv').write_bytes('﻿点位编号,物料,单位,宽,高,数量,单价,金额\nS01,喷绘画面,㎡,8,3,1,¥38.00,912.00\nS02,KT板,㎡,1.2,2.4,4,65,"23,69.10"\nS03,桁架,件,,,2,"1,260.00",2520\n\n,,,,,税额,,\n合计,,,,,,,"4,180.80"\n'.encode('utf-8'))
(FX / 'unterminated.csv').write_text('物料名称,单位,单价\n"喷绘,㎡,38\n', encoding='utf-8')
(FX / 'old-format.xls').write_bytes(bytes.fromhex('D0CF11E0A1B11AE1') + b'\0' * 504)

# ---------- 3. random oracle quotes (independent writer + GBK CSV) ----------
OR = R / 'regression/import-oracle'; shutil.rmtree(OR, ignore_errors=True); OR.mkdir(parents=True)
docs = json.loads((R / 'regression/random-docs.json').read_text(encoding='utf-8'))
rng = random.Random(27); pick = rng.sample(range(len(docs)), 120); oracle = []
def num(v):
    if v in ('', None): return None
    f = float(v); return int(f) if f == int(f) and '.' not in str(v) else f
for n, i in enumerate(pick):
    d = docs[i]; fmt = 'xlsx' if n % 2 == 0 else 'csv'
    P = [['物料名称', '计价单位', '单价']] + [[p['material'], p['unit'], num(p['price'])] for p in d['prices']]
    Q = [['点位编号', '物料', '宽(m)', '高(m)', '数量']] + [[p['id'], p['material'], num(p['width']), num(p['height']), num(p['qty'])] for p in d['points']]
    I = [['点位编号', '物料名称', '单位', '宽(m)', '高(m)', '数量', ('含税单价' if d['taxMode'] == 'inclusive' else '未税单价'), '金额']] + \
        [[x['pointId'], x['material'], x['unit'], num(x['width']), num(x['height']), num(x['qty']), num(x['price']), None] for x in d['items']] + \
        [[], [None, None, None, None, None, '税点', d['taxRate'] + '%']]
    if fmt == 'xlsx':
        w = openpyxl.Workbook(); a = w.active; a.title = '物料表'
        for r in P: a.append(r)
        b = w.create_sheet('点位需求'); [b.append(r) for r in Q]
        c = w.create_sheet('报价明细'); [c.append(r) for r in I]
        w.save(OR / f'q{n:03d}.xlsx'); files = [f'q{n:03d}.xlsx']
    else:
        def csv(rows):
            out = []
            for r in rows:
                cells = []
                for v in r:
                    s = '' if v is None else (repr(v) if isinstance(v, float) else str(v))
                    cells.append('"' + s.replace('"', '""') + '"' if any(ch in s for ch in ',"\n') else s)
                out.append(','.join(cells))
            return ('\r\n'.join(out) + '\r\n').encode('gb18030')
        files = []
        for tag, rows in [('prices', P), ('points', Q), ('items', I)]:
            (OR / f'q{n:03d}-{tag}.csv').write_bytes(csv(rows)); files.append(f'q{n:03d}-{tag}.csv')
    oracle.append({'n': n, 'source': i, 'format': fmt, 'files': files, 'taxMode': d['taxMode'], 'expect': d['_expect']})
(OR / 'oracle.json').write_text(json.dumps(oracle, ensure_ascii=False, indent=1), encoding='utf-8')

# ---------- 4. WH27 copies with the workbook's own test-sheet mutations ----------
if args.wh27:
    src = Path(args.wh27); D = R / 'inbound-wh27/derived'; shutil.rmtree(D, ignore_errors=True); D.mkdir(parents=True)
    raw = D / 'raw'; raw.mkdir()
    def mutate(name, fn):
        w = openpyxl.load_workbook(src); fn(w); w.save(raw / name); return lo_recalc(raw / name, D)
    def clear_row(ws, r):
        for c in ws[r]: c.value = None
    muts = {
        'm1-qty-P03-08-20.xlsx': lambda w: w['当前模拟'].__setitem__('I22', 20),
        'm2-price-P07-02-25.5.xlsx': lambda w: w['当前模拟'].__setitem__('L33', 25.5),
        'm3-unit-P01-03-sqm.xlsx': lambda w: w['当前模拟'].__setitem__('J10', '㎡'),
        'm4-delete-P12-04.xlsx': lambda w: clear_row(w['当前模拟'], 51),
        'm5-history-upper-7fen.xlsx': lambda w: w['虚构历史'].__setitem__('C56', '人民币壹万叁仟肆佰叁拾玖元肆角柒分'),
        'm6-tax-0.xlsx': lambda w: w['核验总览'].__setitem__('C12', 0),
        'm7-tax-blank.xlsx': lambda w: w['核验总览'].__setitem__('C12', None),
        'm0-unchanged.xlsx': lambda w: None,
    }
    made = {k: ('LibreOffice 重算' if mutate(k, f) else '未重算（本机无 LibreOffice）') for k, f in muts.items()}
    shutil.rmtree(raw)
    (D / 'README.md').write_text('由用户提供的 WH27 虚构工作簿复制后修改，用于测试；保留模拟标识。原件 inbound-wh27/WH27-sample.xlsx 不改动。\n'
                                 '修改依据原件“测试用例”表；用 LibreOffice 重新计算公式后保存。\n' + json.dumps(made, ensure_ascii=False, indent=1), encoding='utf-8')
print('fixtures written')
