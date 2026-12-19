# 10 example designs for #29 (江城科技 2027 年会). Vector PDFs in CMYK with embedded CJK font, plus two raster images.
# Each file is trim + bleed in size (1:10 when the piece is larger than a PDF page) and named "<code> <name>.<ext>".
import fitz, io, csv
from PIL import Image, ImageDraw, ImageFont
MM = 72 / 25.4; F = fitz.Font('cjk')
RED, GOLD, CREAM, DARK, WHITE = (0, .95, .85, .15), (0, .25, .75, .05), (0, .04, .15, 0), (0, .8, .7, .55), (0, 0, 0, 0)
ITEMS = [  # code, name, material, w, h (mm), qty, bleed, kind
 ('BG-01', '主舞台背景', '喷绘背景画面', 8000, 4000, 1, 50, 'stage'),
 ('PH-01', '合影拍照墙', '合影区喷绘', 4000, 2500, 1, 50, 'photo'),
 ('HF-01', '入口横幅', '彩印横幅', 6000, 900, 1, 30, 'banner'),
 ('HW-01', '优秀员工荣誉墙', '展区标题画面', 3000, 2000, 1, 3, 'honor'),
 ('YL-01', '晚宴流程易拉宝', '铝合金易拉宝', 800, 2000, 2, 3, 'rollup'),
 ('DT-01', '地面导视箭头', '地面箭头贴', 400, 200, 8, 3, 'arrow'),
 ('GZ-01', '工作人员证', '工作证', 90, 130, 30, 3, 'badge'),
 ('CD-01', '晚宴菜单', '活动折页', 210, 285, 28, 3, 'menu'),
 ('ZP-01', '桌号牌', '分流桌牌', 210, 100, 28, 3, 'table'),   # raster PNG (RGB) -> CMYK reminder
 ('XK-01', '来宾胸卡', '来宾胸卡', 70, 110, 280, 3, 'guest'),  # raster JPEG (CMYK)
]
def page(w, h, b):
    s = 1 if max(w, h) + 2 * b + 60 <= 5000 else 10
    d = fitz.open(); p = d.new_page(width=(w + 2 * b) * MM / s, height=(h + 2 * b) * MM / s); p.insert_font(fontname='cjk', fontbuffer=F.buffer)
    return d, p, s, b * MM / s
def text(p, t, x, y, size, col, center=False, width=None):
    if width and F.text_length(t, fontsize=size) > width: size = width / max(1, F.text_length(t, fontsize=1))
    if center: x -= F.text_length(t, fontsize=size) / 2
    p.insert_text((x, y), t, fontname='cjk', fontsize=size, color=col); return size
def deco(p, W, H):
    p.draw_rect(p.rect, color=None, fill=RED)
    for i in range(6): p.draw_circle(fitz.Point(W * (0.08 + i * 0.17), H * 1.02), min(W, H) * (0.25 + 0.05 * (i % 2)), color=None, fill=GOLD, fill_opacity=0.12)
    p.draw_rect(fitz.Rect(0, H * 0.86, W, H * 0.875), color=None, fill=GOLD)
def vector(code, name, mat, w, h, qty, bleed, kind):
    d, p, s, b = page(w, h, bleed); W, H = p.rect.width, p.rect.height; safe = fitz.Rect(b, b, W - b, H - b); m = min(safe.width, safe.height)
    if kind in ('stage', 'photo', 'banner', 'honor'):
        deco(p, W, H)
        t = {'stage': '奋进新程 · 共赴未来', 'photo': '2027 · 我们在一起', 'banner': '热烈欢迎各位嘉宾莅临 江城科技 2027 年会答谢晚宴', 'honor': '2026 年度优秀员工'}[kind]
        ty = {'banner': 0.62, 'honor': 0.24}.get(kind, 0.5)
        fs = text(p, t, W / 2, safe.y0 + safe.height * ty, m * (0.42 if kind == 'banner' else 0.13 if kind == 'honor' else 0.16), GOLD, True, safe.width * 0.86)
        if kind != 'banner': text(p, '江城科技 2027 年会答谢晚宴', W / 2, safe.y0 + safe.height * ty + fs * 1.0, fs * 0.42, CREAM, True, safe.width * 0.8)
        if kind == 'honor':
            cw, ch, gap = safe.width * 0.19, safe.height * 0.17, safe.width * 0.0333
            for i in range(8):
                cx = safe.x0 + safe.width * 0.08 + (i % 4) * (cw + gap); cy = safe.y0 + safe.height * (0.44 + (i // 4) * 0.2)
                p.draw_rect(fitz.Rect(cx, cy, cx + cw, cy + ch), color=GOLD, width=m * 0.004, fill=CREAM)
                p.draw_rect(fitz.Rect(cx + ch * 0.12, cy + ch * 0.12, cx + ch * 0.88, cy + ch * 0.88), color=None, fill=(0, .1, .25, .1))
                text(p, '姓名', cx + ch, cy + ch * 0.45, ch * 0.2, RED); text(p, '部门 · 岗位', cx + ch, cy + ch * 0.75, ch * 0.13, DARK)
    elif kind == 'rollup':
        deco(p, W, H); text(p, '晚宴流程', W / 2, safe.y0 + safe.height * 0.14, safe.width * 0.16, GOLD, True)
        for i, t in enumerate(['17:30  嘉宾签到 · 合影', '18:30  开场致辞', '19:00  晚宴开始', '19:40  年度颁奖', '20:30  幸运抽奖', '21:30  合影留念']):
            text(p, t, safe.x0 + safe.width * 0.12, safe.y0 + safe.height * (0.26 + i * 0.09), safe.width * 0.07, CREAM)
    elif kind == 'arrow':
        p.draw_rect(p.rect, color=None, fill=RED); cy = H / 2
        p.draw_polyline([fitz.Point(safe.x0 + safe.width * .08, cy - safe.height * .12), fitz.Point(safe.x0 + safe.width * .55, cy - safe.height * .12), fitz.Point(safe.x0 + safe.width * .55, cy - safe.height * .3),
                         fitz.Point(safe.x0 + safe.width * .92, cy), fitz.Point(safe.x0 + safe.width * .55, cy + safe.height * .3), fitz.Point(safe.x0 + safe.width * .55, cy + safe.height * .12),
                         fitz.Point(safe.x0 + safe.width * .08, cy + safe.height * .12), fitz.Point(safe.x0 + safe.width * .08, cy - safe.height * .12)], color=None, fill=GOLD, closePath=True)
        text(p, '宴会厅', safe.x0 + safe.width * .1, safe.y1 - safe.height * .08, safe.height * .16, CREAM)
    elif kind in ('badge', 'menu'):
        p.draw_rect(p.rect, color=None, fill=CREAM); p.draw_rect(fitz.Rect(0, 0, W, H * 0.3), color=None, fill=RED)
        text(p, '江城科技 2027 年会', W / 2, H * 0.17, safe.width * 0.1, GOLD, True, safe.width * 0.9)
        if kind == 'badge':
            text(p, 'STAFF 工作人员', W / 2, H * 0.55, safe.width * 0.12, RED, True, safe.width * 0.9); text(p, '姓名：__________', W / 2, H * 0.72, safe.width * 0.08, DARK, True)
        else:
            text(p, '晚宴菜单', W / 2, H * 0.4, safe.width * 0.09, RED, True)
            for i, t in enumerate(['鸿运乳猪全体', '金汤花胶鸡', '清蒸东星斑', '蒜蓉粉丝蒸扇贝', '黑椒牛仔骨', '上汤时蔬', '武昌鱼（清蒸）', '团圆汤圆', '时令水果拼盘']):
                text(p, t, W / 2, H * (0.48 + i * 0.05), safe.width * 0.055, DARK, True)
    d.subset_fonts(); return d.tobytes(garbage=4, deflate=True)
def raster(code, name, w, h, bleed, mode):
    dpi = 320; W, H = round((w + 2 * bleed) / 25.4 * dpi), round((h + 2 * bleed) / 25.4 * dpi)
    im = Image.new('RGB', (W, H), (200, 30, 40)); dr = ImageDraw.Draw(im); f = lambda n: ImageFont.truetype('/System/Library/Fonts/Hiragino Sans GB.ttc', n)
    dr.rectangle([0, int(H * .78), W, int(H * .8)], fill=(222, 170, 60))
    if code == 'ZP-01':
        dr.text((W / 2, H * .42), '第 8 桌', font=f(int(H * .34)), fill=(240, 200, 90), anchor='mm'); dr.text((W / 2, H * .7), '江城科技 2027 年会答谢晚宴', font=f(int(H * .07)), fill=(255, 240, 220), anchor='mm')
    else:
        dr.text((W / 2, H * .25), '江城科技 2027 年会', font=f(int(W * .075)), fill=(240, 200, 90), anchor='mm'); dr.text((W / 2, H * .5), '嘉宾', font=f(int(W * .2)), fill=(255, 240, 220), anchor='mm')
        dr.text((W / 2, H * .66), '姓名：__________', font=f(int(W * .07)), fill=(255, 240, 220), anchor='mm')
    out = io.BytesIO()
    if mode == 'CMYK': im.convert('CMYK').save(out, 'JPEG', quality=92, dpi=(dpi, dpi)); return out.getvalue(), 'jpg'
    im.save(out, 'PNG', dpi=(dpi, dpi)); return out.getvalue(), 'png'
rows = []
for code, name, mat, w, h, qty, bleed, kind in ITEMS:
    if code == 'ZP-01': data, ext = raster(code, name, w, h, bleed, 'RGB')
    elif code == 'XK-01': data, ext = raster(code, name, w, h, bleed, 'CMYK')
    else: data, ext = vector(code, name, mat, w, h, qty, bleed, kind), 'pdf'
    fn = f'{code} {name}.{ext}'; open('designs/' + fn, 'wb').write(data); rows.append([code, mat, '', w, h, qty, bleed, fn]); print(fn, len(data))
with open('尺寸表-江城科技年会.csv', 'w', newline='', encoding='utf-8-sig') as f:
    c = csv.writer(f); c.writerow(['物料编码', '物料', '材质', '成品宽mm', '成品高mm', '数量', '出血mm', '设计稿文件'])
    for r in rows: c.writerow(r)
