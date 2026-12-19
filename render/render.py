"""Fengniao render service: watermark renderings, build print-ready PDFs (bleed, crop marks, material label).
Internal only: listens on the container network, no file system state, one JSON request in, JSON out.
Endpoints: GET /health, POST /watermark, POST /print. Optional shared token via FN_RENDER_TOKEN."""
import base64, io, json, math, os, re, sys
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import fitz
from PIL import Image, ImageOps

MM = 72 / 25.4
MAX_BODY = 40 * 1024 * 1024
PDF_MAX_MM = 5000          # PDF page limit is 200 in (5080 mm); larger items are output at reduced scale
TOKEN = os.environ.get('FN_RENDER_TOKEN', '')
CJK = fitz.Font('cjk')


class InputError(ValueError):
    pass


def b64(data):
    try:
        return base64.b64decode(data, validate=True)
    except Exception:
        raise InputError('文件编码不正确')


def open_image(raw):
    if len(raw) > 30 * 1024 * 1024:
        raise InputError('图片超过 30MB')
    try:
        im = Image.open(io.BytesIO(raw))
        im.load()
    except Exception:
        raise InputError('无法读取图片')
    if im.format not in ('PNG', 'JPEG', 'WEBP'):
        raise InputError('只支持 PNG、JPEG、WEBP')
    if im.width * im.height > 60_000_000:
        raise InputError('图片像素过大')
    im = ImageOps.exif_transpose(im)
    if im.mode in ('RGBA', 'LA', 'P'):
        bg = Image.new('RGB', im.size, (255, 255, 255))
        im = im.convert('RGBA')
        bg.paste(im, mask=im.split()[-1])
        im = bg
    elif im.mode not in ('RGB', 'CMYK', 'L'):
        im = im.convert('RGB')
    return im


def watermark(req):
    """Stamp '示意图，非实景' on a generated rendering so it is never mistaken for a real photo."""
    im = open_image(b64(req.get('image', '')))
    if im.mode != 'RGB':
        im = im.convert('RGB')
    text = str(req.get('text') or '示意图，非实景')[:60]
    sub = str(req.get('sub') or '')[:40]
    w, h = im.size
    buf = io.BytesIO(); im.save(buf, 'PNG')
    doc = fitz.open(); page = doc.new_page(width=w, height=h)
    page.insert_image(page.rect, stream=buf.getvalue())
    page.insert_font(fontname='cjk', fontbuffer=CJK.buffer)
    fs = max(14, round(h * 0.034))
    band = fs * 2.2
    shape = page.new_shape()
    shape.draw_rect(fitz.Rect(0, h - band, w, h)); shape.finish(color=None, fill=(0, 0, 0), fill_opacity=0.55); shape.commit()
    page.insert_text((fs * 0.8, h - band / 2 + fs * 0.36), text, fontname='cjk', fontsize=fs, color=(1, 1, 1))
    if sub:
        sw = CJK.text_length(sub, fontsize=fs * 0.8)
        page.insert_text((w - sw - fs * 0.8, h - band / 2 + fs * 0.3), sub, fontname='cjk', fontsize=fs * 0.8, color=(1, 1, 1))
    # repeated faint diagonal mark across the picture
    big = max(28, round(min(w, h) * 0.09))
    tl = CJK.text_length('示意图', fontsize=big)
    for gy in range(0, int(h - band), int(big * 4.2)):
        for gx in range(-int(tl), w, int(tl * 2.4)):
            ox = gx + (big * 1.6 if (gy // int(big * 4.2)) % 2 else 0)
            page.insert_text((ox, gy + big * 2), '示意图', fontname='cjk', fontsize=big, color=(1, 1, 1),
                             fill_opacity=0.16, morph=(fitz.Point(ox, gy + big * 2), fitz.Matrix(-18)))
    pix = page.get_pixmap(alpha=False)
    out = Image.frombytes('RGB', (pix.width, pix.height), pix.samples)
    res = io.BytesIO(); out.save(res, 'JPEG', quality=88, optimize=True)
    return {'image': base64.b64encode(res.getvalue()).decode(), 'width': w, 'height': h}


def source_doc(kind, raw):
    if kind == 'pdf':
        try:
            doc = fitz.open(stream=raw, filetype='pdf')
        except Exception:
            raise InputError('无法读取 PDF')
        if doc.needs_pass or len(doc) != 1:
            doc.close(); raise InputError('PDF 须未加密且只有一页')
        if doc[0].first_annot or doc[0].first_widget:
            doc.close(); raise InputError('PDF 含注释或表单，请先拼合')
        for font in doc[0].get_fonts(full=True):
            if font[0] and not doc.extract_font(font[0])[3]:
                doc.close(); raise InputError('PDF 含未嵌入字体，请嵌入或转曲')
        if doc[0].rotation:
            doc[0].remove_rotation()
        return doc, pdf_color(doc[0])
    im = open_image(raw)
    buf = io.BytesIO()
    im.save(buf, format='JPEG' if im.mode == 'CMYK' else 'PNG')
    doc = fitz.open(); page = doc.new_page(width=im.width, height=im.height)
    page.insert_image(page.rect, stream=buf.getvalue())
    return doc, {'CMYK': 'CMYK', 'L': 'gray'}.get(im.mode, 'RGB')

# Colour mode of a one-page PDF: image colour spaces plus vector colour operators in the content stream.
def pdf_color(page):
    seen = set()
    for im in page.get_images(full=True):
        cs = (im[5] or '') + ' ' + (im[6] or '')
        seen.add('CMYK' if 'CMYK' in cs else 'RGB' if ('RGB' in cs or 'ICC' in cs) else 'gray' if 'Gray' in cs else 'RGB')
    try:
        ops = page.read_contents().decode('latin-1')
    except Exception:
        ops = ''
    if re.search(r'(^|\s)(rg|RG)(\s|$)', ops): seen.add('RGB')
    if re.search(r'(^|\s)(k|K)(\s|$)', ops): seen.add('CMYK')
    if re.search(r'/(DeviceRGB|CalRGB)', ops): seen.add('RGB')
    seen.discard('gray')
    return 'mixed' if len(seen) > 1 else (seen.pop() if seen else 'gray')


def marks(trim, bleed, gap, length):
    seg = []
    for x in (trim.x0, trim.x1):
        seg += [((x, bleed.y0 - gap - length), (x, bleed.y0 - gap)), ((x, bleed.y1 + gap), (x, bleed.y1 + gap + length))]
    for y in (trim.y0, trim.y1):
        seg += [((bleed.x0 - gap - length, y), (bleed.x0 - gap, y)), ((bleed.x1 + gap, y), (bleed.x1 + gap + length, y))]
    return seg


def num(req, key, low, high):
    try:
        v = float(req.get(key))
    except (TypeError, ValueError):
        raise InputError(key + ' 必须是数字')
    if not math.isfinite(v) or not low <= v <= high:
        raise InputError(f'{key} 必须在 {low:g}–{high:g} 之间')
    return v


def make_print(req):
    ident = str(req.get('id', ''))
    if not re.fullmatch(r'[A-Za-z0-9][A-Za-z0-9_-]{0,39}', ident):
        raise InputError('物料编码只能是字母、数字、下划线、连字号，最长 40 位')
    material = str(req.get('material', '')).strip()
    finish = str(req.get('finish', '')).strip()
    if not material or len(material) > 30 or len(finish) > 40 or any(ord(c) < 32 for c in material + finish):
        raise InputError('物料名称必填（30 字内），材质 40 字内')
    wmm, hmm = num(req, 'width_mm', 20, 30000), num(req, 'height_mm', 20, 30000)
    bmm = num(req, 'bleed_mm', 0, 50)
    min_dpi = num(req, 'min_dpi', 20, 1200)
    fit = req.get('fit', 'cover')
    if fit not in ('strict', 'cover'):
        raise InputError('fit 只能是 strict 或 cover')
    point = str(req.get('point', ''))[:20]
    project = str(req.get('project', ''))[:60]
    # scale: real size when it fits a PDF page, otherwise 1:10 (large-format printers scale up on output)
    scale = 1 if max(wmm, hmm) + 2 * bmm + 60 <= PDF_MAX_MM else 10
    w, h, b = wmm * MM / scale, hmm * MM / scale, bmm * MM / scale
    margin = 18 * MM
    bleed = fitz.Rect(margin, margin, margin + w + 2 * b, margin + h + 2 * b)
    trim = fitz.Rect(margin + b, margin + b, margin + b + w, margin + b + h)
    kind = 'pdf' if req.get('type') == 'pdf' else 'image'
    out = fitz.open()
    try:
        src, color = source_doc(kind, b64(req.get('data', '')))
        with src:
            area = src[0].rect
            ratio = bleed.width / bleed.height
            mismatch = abs(area.width / area.height / ratio - 1)
            if mismatch > .002 and fit == 'strict':
                raise InputError('设计稿比例与含出血尺寸不符（差 %.1f%%），请改尺寸或选择裁切适配' % (mismatch * 100))
            clip = fitz.Rect(area)
            if area.width / area.height > ratio:
                d = (area.width - area.height * ratio) / 2; clip.x0 += d; clip.x1 -= d
            else:
                d = (area.height - area.width / ratio) / 2; clip.y0 += d; clip.y1 -= d
            p = out.new_page(width=bleed.x1 + margin, height=bleed.y1 + margin)
            p.show_pdf_page(bleed, src, 0, clip=clip)
            p.set_cropbox(p.mediabox); p.set_bleedbox(bleed); p.set_trimbox(trim)
            for a, z in marks(trim, bleed, MM, 4 * MM):
                p.draw_line(a, z, color=(0, 0, 0), width=.25)
            p.insert_font(fontname='label', fontbuffer=CJK.buffer)
            l1 = f'{ident}｜{material}' + (f'｜{finish}' if finish else '')
            l2 = f'成品 {wmm:g}×{hmm:g} mm｜出血 {bmm:g} mm' + (f'｜按 1:{scale} 输出，印刷时放大 {scale} 倍' if scale > 1 else '｜1:1')
            qty = int(req.get('qty') or 1)
            l3 = '｜'.join(x for x in [project, ('点位 ' + point) if point else '', f'数量 {qty}'] if x)
            avail = p.rect.width - 4 * MM
            for y, t in [(5 * MM, l1), (9 * MM, l2)] + ([(p.rect.height - 4 * MM, l3)] if l3 else []):
                fs = min(8, avail / max(1, CJK.text_length(t, fontsize=1)))
                if fs < 3:
                    raise InputError('标注过长，请缩短')
                p.insert_text((2 * MM, y), t, fontname='label', fontsize=fs, color=(0, 0, 0))
            imgs, low = [], None
            for info in p.get_image_info(xrefs=True):
                a, bb, c, d, e, f = info['transform']
                pw, ph = math.hypot(a, bb) * scale, math.hypot(c, d) * scale   # physical size on the printed piece
                if min(pw, ph) <= 0:
                    raise InputError('无法判断图像分辨率')
                dx, dy = info['width'] * 72 / pw, info['height'] * 72 / ph
                imgs.append({'pixels': [info['width'], info['height']], 'dpi': [round(dx, 1), round(dy, 1)]})
                if min(dx, dy) + .01 < min_dpi:
                    low = min(dx, dy)
            if low is not None and req.get('allowLowDpi') is not True:
                raise InputError(f'有效分辨率 {low:.0f} DPI，低于该物料要求的 {min_dpi:g} DPI，请换更高清的设计稿')
            out.set_metadata({'title': ident, 'subject': l1 + '; ' + l2, 'author': 'Fengniao print service'})
            out.subset_fonts()
            pdf = out.tobytes(garbage=4, deflate=True)
            prev = fitz.open(stream=pdf, filetype='pdf')
            pg = prev[0]; s = min(900 / pg.rect.width, 700 / pg.rect.height)
            png = pg.get_pixmap(matrix=fitz.Matrix(s, s), alpha=False).tobytes('png'); prev.close()
            return {'pdf': base64.b64encode(pdf).decode(), 'preview': base64.b64encode(png).decode(),
                    'report': {'id': ident, 'file': ident + '.pdf', 'material': material, 'finish': finish,
                               'width_mm': wmm, 'height_mm': hmm, 'bleed_mm': bmm, 'scale': scale, 'fit': fit,
                               'cropped': mismatch > .002, 'crop_pct': round(mismatch * 100, 2), 'min_dpi': min_dpi,
                               'images': imgs, 'dpi': round(min(min(i['dpi']) for i in imgs), 1) if imgs else None,
                               'lowDpi': low is not None, 'color': color,
                               'colorNote': '' if color in ('CMYK', 'gray') else ('设计稿含 RGB 颜色，已按原色输出；送印前建议由设计转 CMYK 并确认色差' if color == 'mixed' else '设计稿为 RGB，已按原色输出；送印前建议由设计转 CMYK 并确认色差'),
                               'boxes_mm': {k: [round(v / MM * scale, 2) for v in getattr(p, k)] for k in ('mediabox', 'bleedbox', 'trimbox')},
                               'marks': 8}}
    finally:
        out.close()


PALETTE = [((0.10, 0.25, 0.45), (0.95, 0.62, 0.15)), ((0.05, 0.42, 0.40), (0.98, 0.85, 0.30)), ((0.35, 0.18, 0.45), (0.30, 0.80, 0.85)), ((0.60, 0.12, 0.15), (0.98, 0.90, 0.75))]


def cmyk(rgb):
    # print-oriented demo colours: plain RGB -> CMYK conversion (no ICC profile)
    r, g, b = rgb; k = 1 - max(rgb)
    return (0, 0, 0, 1) if k >= 1 else tuple(round((1 - x - k) / (1 - k), 4) for x in (r, g, b)) + (round(k, 4),)

def sample(req):
    """Vector demo design at the exact bleed size (no raster, so resolution is never the bottleneck). Marked 演示."""
    ident = str(req.get('code', ''))[:40]
    material = str(req.get('material', ''))[:30]
    project = str(req.get('project', ''))[:40]
    wmm, hmm = num(req, 'width_mm', 20, 30000), num(req, 'height_mm', 20, 30000)
    bmm = num(req, 'bleed_mm', 0, 50)
    scale = 1 if max(wmm, hmm) + 2 * bmm + 60 <= PDF_MAX_MM else 10
    W, H = (wmm + 2 * bmm) * MM / scale, (hmm + 2 * bmm) * MM / scale
    bg, ac = (cmyk(c) for c in PALETTE[sum(map(ord, ident)) % len(PALETTE)])
    white = (0, 0, 0, 0)
    doc = fitz.open(); p = doc.new_page(width=W, height=H)
    p.draw_rect(p.rect, color=None, fill=bg)
    s = min(W, H)
    p.draw_circle(fitz.Point(W * 0.85, H * 0.2), s * 0.45, color=None, fill=ac, fill_opacity=0.35)
    p.draw_circle(fitz.Point(W * 0.1, H * 0.95), s * 0.35, color=None, fill=white, fill_opacity=0.12)
    b = bmm * MM / scale
    safe = fitz.Rect(b, b, W - b, H - b)
    p.draw_rect(fitz.Rect(safe.x0, safe.y1 - s * 0.06, safe.x1, safe.y1 - s * 0.045), color=None, fill=ac)
    p.insert_font(fontname='cjk', fontbuffer=CJK.buffer)
    pad = s * 0.08
    lines = [(project or '江城灵感日', 0.11, white), (material, 0.075, ac), ('演示设计稿 · ' + ident, 0.045, white)]
    y = safe.y0 + pad
    for text, k, col in lines:
        fs = s * k
        fs = min(fs, (safe.width - 2 * pad) / max(1, CJK.text_length(text, fontsize=1)))
        y += fs * 1.25
        p.insert_text((safe.x0 + pad, y), text, fontname='cjk', fontsize=fs, color=col)
    doc.subset_fonts()
    return {'pdf': base64.b64encode(doc.tobytes(garbage=4, deflate=True)).decode()}


def raster(req):
    """First page of a floor-plan PDF -> PNG (longest side about 2400 px), for the venue editor underlay."""
    raw = b64(req.get('data', ''))
    if len(raw) > 30 * 1024 * 1024:
        raise InputError('PDF 超过 30MB')
    try:
        doc = fitz.open(stream=raw, filetype='pdf')
    except Exception:
        raise InputError('无法读取 PDF')
    with doc:
        if doc.needs_pass or not len(doc):
            raise InputError('PDF 加密或没有页面')
        pg = doc[0]; s = min(8.0, 2400 / max(pg.rect.width, pg.rect.height))
        pix = pg.get_pixmap(matrix=fitz.Matrix(s, s), alpha=False)
        return {'png': base64.b64encode(pix.tobytes('png')).decode(), 'width': pix.width, 'height': pix.height}


def qr_sheet(req):
    """A4 sheet of check-in QR labels, one per point (point id, material, size), 2 x 4 per page."""
    import qrcode
    items = req.get('items') or []
    if not isinstance(items, list) or not 1 <= len(items) <= 200:
        raise InputError('点位数量须在 1–200 之间')
    title = str(req.get('title', ''))[:60]
    doc = fitz.open(); W, H = 595, 842; cols, rows = 2, 4; cw, ch = (W - 60) / cols, (H - 90) / rows
    for i, it in enumerate(items):
        if i % (cols * rows) == 0:
            page = doc.new_page(width=W, height=H); page.insert_font(fontname='cjk', fontbuffer=CJK.buffer)
            page.insert_text((30, 40), (title + '｜现场打卡二维码（仅限项目内部使用）')[:70], fontname='cjk', fontsize=11)
        k = i % (cols * rows); x0 = 30 + (k % cols) * cw; y0 = 60 + (k // cols) * ch
        box = fitz.Rect(x0 + 6, y0 + 6, x0 + cw - 6, y0 + ch - 6)
        page.draw_rect(box, color=(0.6, 0.6, 0.6), width=0.6, dashes='[3 3] 0')
        url = str(it.get('url', ''))[:400]
        img = qrcode.make(url, border=1, box_size=8, error_correction=qrcode.constants.ERROR_CORRECT_M)
        buf = io.BytesIO(); img.save(buf, format='PNG')
        q = min(box.height - 40, box.width * 0.55)
        page.insert_image(fitz.Rect(box.x0 + 8, box.y0 + 8, box.x0 + 8 + q, box.y0 + 8 + q), stream=buf.getvalue())
        tx = box.x0 + q + 18
        page.insert_text((tx, box.y0 + 34), str(it.get('id', ''))[:12], fontname='cjk', fontsize=22)
        yy = box.y0 + 56
        for t in [str(it.get('material', ''))[:14], str(it.get('size', ''))[:18], str(it.get('zone', ''))[:14]]:
            if t:
                page.insert_text((tx, yy), t, fontname='cjk', fontsize=9.5); yy += 15
        page.insert_text((box.x0 + 8, box.y1 - 10), '扫码 → 拍照 → 提交', fontname='cjk', fontsize=9, color=(0.3, 0.3, 0.3))
    doc.subset_fonts()
    return {'pdf': base64.b64encode(doc.tobytes(garbage=4, deflate=True)).decode(), 'pages': len(doc)}


class Handler(BaseHTTPRequestHandler):
    server_version = 'fn-render'
    def log_message(self, fmt, *args):
        sys.stderr.write('%s %s\n' % (self.command, self.path))

    def reply(self, code, data):
        body = json.dumps(data, ensure_ascii=False).encode()
        self.send_response(code)
        self.send_header('Content-Type', 'application/json; charset=utf-8')
        self.send_header('Content-Length', str(len(body)))
        self.end_headers(); self.wfile.write(body)

    def do_GET(self):
        if self.path == '/health':
            return self.reply(200, {'ok': True, 'pymupdf': fitz.VersionBind})
        self.reply(404, {'error': 'not found'})

    def do_POST(self):
        if TOKEN and self.headers.get('X-Render-Token') != TOKEN:
            return self.reply(403, {'error': 'forbidden'})
        fn = {'/watermark': watermark, '/print': make_print, '/sample': sample, '/qr-sheet': qr_sheet, '/raster': raster}.get(self.path)
        if not fn:
            return self.reply(404, {'error': 'not found'})
        try:
            n = int(self.headers.get('Content-Length', '0'))
            if not 0 < n <= MAX_BODY:
                raise InputError('请求过大')
            self.reply(200, fn(json.loads(self.rfile.read(n))))
        except InputError as e:
            self.reply(400, {'error': str(e)})
        except Exception as e:
            sys.stderr.write('error %r\n' % e)
            self.reply(500, {'error': '渲染失败'})


if __name__ == '__main__':
    host = os.environ.get('FN_RENDER_HOST', '127.0.0.1'); port = int(os.environ.get('FN_RENDER_PORT', '8790'))
    srv = ThreadingHTTPServer((host, port), Handler)
    print(f'fn-render on {host}:{port}', flush=True)
    srv.serve_forever()
