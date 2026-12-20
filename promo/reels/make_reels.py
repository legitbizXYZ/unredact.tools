"""Render vertical promo reels (1080x1920, 30fps MP4) for Reels / TikTok / Shorts.

Usage:  python promo/reels/make_reels.py [OUTDIR] [reel-name ...]
        python promo/reels/make_reels.py --stills OUTDIR   # contact-sheet PNGs only

Silent on purpose: add a trending sound in-app. Every frame keeps text inside the
Reels/TikTok safe area (top 220px, bottom 380px and right 140px are covered by UI).
Findings shown are the real finding types and wording from `unredact.tools scan`
on tests/make_fixtures.py samples; names/serials are the fixtures' fake values.
"""
import math
import os
import subprocess
import sys

from PIL import Image, ImageDraw, ImageFilter, ImageFont

W, H, FPS = 1080, 1920, 30
FONTDIR = os.path.expanduser("~/Library/Fonts")


def font(weight, size):
    return ImageFont.truetype(os.path.join(FONTDIR, f"JetBrainsMono-{weight}.ttf"), size)


# brand tokens (site/assets/site.css)
BG = (13, 13, 15)
PANEL = (21, 21, 24)
PANEL2 = (28, 28, 32)
LINE = (42, 42, 48)
TEXT = (242, 239, 233)
MUTED = (155, 151, 143)
DIM = (107, 104, 98)
ACCENT = (255, 138, 31)
MARK = (122, 69, 18)  # highlighter bar behind headline words
CRIT = (196, 39, 27)
HIGH = (255, 90, 74)
MED = (240, 180, 41)
OK = (74, 222, 128)
PAPER = (241, 238, 231)
INK = (30, 28, 26)

X0, X1 = 72, 1008  # side margins
TOP = 230           # first safe line


# ---------- timing helpers ----------
def p(t, start, dur):
    """0..1 progress of t through [start, start+dur]."""
    if dur <= 0:
        return 1.0 if t >= start else 0.0
    return max(0.0, min(1.0, (t - start) / dur))


def out_cubic(x):
    return 1 - (1 - x) ** 3


def out_back(x, s=1.6):
    x -= 1
    return x * x * ((s + 1) * x + s) + 1


def in_out(x):
    return 3 * x * x - 2 * x * x * x


def mix(a, b, k):
    k = max(0.0, min(1.0, k))
    return tuple(round(a[i] + (b[i] - a[i]) * k) for i in range(3))


# ---------- drawing primitives ----------
class Frame:
    def __init__(self):
        self.im = Image.new("RGB", (W, H), BG)
        self.d = ImageDraw.Draw(self.im)

    def text(self, xy, s, f, fill, a=1.0, under=BG, anchor="la"):
        if a <= 0:
            return
        self.d.text(xy, s, font=f, fill=mix(under, fill, a), anchor=anchor)

    def rrect(self, box, r, fill, a=1.0, under=BG, outline=None, width=2):
        if a <= 0:
            return
        self.d.rounded_rectangle(box, r, fill=mix(under, fill, a),
                                 outline=mix(under, outline, a) if outline else None, width=width)

    def badge(self, x, y, label, color, a=1.0, under=PANEL, size=30):
        f = font("Bold", size)
        tw = f.getlength(label)
        padx, h = 12, size + 16
        fg = TEXT if color != MED else INK
        self.rrect((x, y, x + tw + padx * 2, y + h), 7, color, a, under)
        self.text((x + padx, y + h / 2), label, f, fg, a, under=mix(under, color, a), anchor="lm")
        return tw + padx * 2


def brand_header(fr, a=1.0):
    f = font("Regular", 40)
    x, y = X0, TOP - 110
    for s, c in (("[", DIM), ("unredact", TEXT), (".", ACCENT), ("tools", TEXT), ("]", DIM)):
        fr.text((x, y), s, f, c, a)
        x += f.getlength(s)


def headline(fr, lines, y, t, start, size=104, marks=(), step=0.18, lh=None):
    """lines: list of strings; marks: set of (line_idx) whose text gets the highlighter bar."""
    f = font("ExtraBold", size)
    lh = lh or int(size * 1.18)
    for i, s in enumerate(lines):
        k = out_cubic(p(t, start + i * step, 0.45))
        if k <= 0:
            continue
        yy = y + i * lh + (1 - k) * 40
        if i in marks:
            mk = out_cubic(p(t, start + i * step + 0.3, 0.4))
            tw = f.getlength(s)
            fr.d.rectangle((X0 - 8, yy + size * 0.52, X0 - 8 + (tw + 16) * mk, yy + size * 0.98), fill=MARK)
        fr.text((X0, yy), s, f, TEXT, k)
    return y + len(lines) * lh


def wrap(s, f, width):
    out, cur = [], ""
    for w in s.split(" "):
        nxt = (cur + " " + w).strip()
        if f.getlength(nxt) <= width:
            cur = nxt
        else:
            out.append(cur)
            cur = w
    out.append(cur)
    return out


def caption(fr, s, y, t, start, size=44, color=MUTED, width=X1 - X0):
    f = font("Regular", size)
    k = out_cubic(p(t, start, 0.4))
    for i, line in enumerate(wrap(s, f, width)):
        fr.text((X0, y + i * int(size * 1.35) + (1 - k) * 20), line, f, color, k)


def finding_row(fr, x, y, sev, title, detail, t, start, width=X1 - X0 - 80, under=PANEL):
    k = out_back(p(t, start, 0.35))
    a = p(t, start, 0.2)
    if a <= 0:
        return 0
    color = {"CRITICAL": CRIT, "HIGH": HIGH, "MEDIUM": MED}[sev]
    xo = x + (1 - k) * 60
    bw = fr.badge(xo, y, sev, color, a, under, size=26)
    ft, fd = font("Bold", 36), font("Regular", 31)
    fr.text((xo, y + 52), title, ft, TEXT, a, under)
    lines = wrap(detail, fd, width)
    for i, ln in enumerate(lines):
        fr.text((xo, y + 98 + i * 40), ln, fd, MUTED, a, under)
    return 98 + len(lines) * 40 + 20


def counter(fr, y, t, start, counts, under=PANEL):
    """counts: list of (n, label, color); numbers roll up."""
    f = font("Bold", 34)
    x = X0 + 40
    k = p(t, start, 0.9)
    for n, lab, c in counts:
        s = f"{round(n * out_cubic(k))} {lab}"
        fr.text((x, y), s, f, c, min(1, k * 3), under)
        x += f.getlength(s) + 34


def end_card(fr, t, start, tagline):
    k = out_cubic(p(t, start, 0.6))
    if k <= 0:
        return
    # wipe the frame to bg
    fr.d.rectangle((0, 0, W, H), fill=mix(fr.im.getpixel((5, 5)), BG, 1))
    icon_s = int(300 * (0.8 + 0.2 * out_back(p(t, start, 0.6))))
    cx, cy = W // 2, 620
    icon = draw_icon(icon_s)
    fr.im.paste(icon, (cx - icon_s // 2, cy - icon_s // 2), icon)
    f = font("ExtraBold", 92)
    s1, s2 = "unredact", ".tools"
    tw = f.getlength(s1 + s2)
    x = cx - tw / 2
    y = 860
    fr.text((x, y), s1, f, TEXT, k)
    fr.text((x + f.getlength(s1), y), s2, f, ACCENT, k)
    k2 = out_cubic(p(t, start + 0.4, 0.5))
    ft = font("Bold", 56)
    for i, line in enumerate(tagline):
        fr.text((cx, 1060 + i * 76), line, ft, TEXT, k2, anchor="ma")
    k3 = out_cubic(p(t, start + 0.8, 0.5))
    fm = font("Regular", 38)
    fr.text((cx, 1300), "free · open source · nothing stored", fm, MUTED, k3, anchor="ma")
    fr.text((cx, 1360), "no account · runs offline too", fm, MUTED, k3, anchor="ma")
    # pulsing URL pill
    k4 = out_cubic(p(t, start + 1.1, 0.5))
    if k4 > 0:
        pulse = 0.5 + 0.5 * math.sin((t - start) * 4)
        fu = font("Bold", 50)
        uw = fu.getlength("unredact.tools")
        bx = (cx - uw / 2 - 40, 1450, cx + uw / 2 + 40, 1450 + 96)
        fr.rrect(bx, 48, mix(ACCENT, (255, 170, 90), pulse * 0.4), k4)
        fr.text((cx, 1450 + 48), "unredact.tools", fu, BG, k4, under=ACCENT, anchor="mm")


_icon_cache = {}


def draw_icon(s):
    if s in _icon_cache:
        return _icon_cache[s]
    S = 4 * s
    im = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    u = S / 32
    d.rounded_rectangle((0, 0, S, S), 6 * u, fill=(0, 0, 0, 255), outline=(60, 60, 66, 255), width=int(u * .5))
    d.polygon([(7 * u, 3 * u), (20 * u, 3 * u), (26 * u, 9 * u), (26 * u, 29 * u), (7 * u, 29 * u)], fill=(255, 255, 255, 255))
    d.polygon([(20 * u, 3 * u), (20 * u, 9 * u), (26 * u, 9 * u)], fill=(178, 178, 178, 255))
    for x, y, w in ((9.5, 11, 13), (9.5, 16.5, 14), (9.5, 22, 8)):
        d.rectangle((x * u, y * u, (x + w) * u, (y + 3.5) * u), fill=(0, 0, 0, 255))
    im = im.resize((s, s), Image.LANCZOS)
    _icon_cache[s] = im
    return im


def sanitize_button(fr, y, t, start, label="sanitize"):
    """Button appears, gets 'tapped' (press + ripple)."""
    a = out_cubic(p(t, start, 0.3))
    if a <= 0:
        return
    press = p(t, start + 0.6, 0.12) - p(t, start + 0.72, 0.15)
    f = font("Bold", 48)
    tw = f.getlength(label)
    cx = W // 2
    s = 1 - 0.06 * press
    bw, bh = (tw + 120) * s, 104 * s
    fr.rrect((cx - bw / 2, y - bh / 2, cx + bw / 2, y + bh / 2), 52, OK, a)
    fr.text((cx, y), label, f, BG, a, under=OK, anchor="mm")
    rp = p(t, start + 0.62, 0.5)
    if 0 < rp < 1:
        r = 60 + rp * 160
        fr.d.ellipse((cx - r, y - r * .6, cx + r, y + r * .6), outline=mix(BG, OK, 1 - rp), width=4)
    # fingertip
    ft = p(t, start + 0.2, 0.4)
    if 0 < ft and t < start + 1.2:
        fx, fy = cx + 160 - 130 * out_cubic(ft), y + 140 - 120 * out_cubic(ft)
        rr = 34 - 6 * press
        fr.d.ellipse((fx - rr, fy - rr, fx + rr, fy + rr), fill=mix(BG, (255, 255, 255), 0.35 * (1 - p(t, start + 0.9, 0.3))))


def big_before_after(fr, y, t, start, before, label="leaks"):
    k = p(t, start, 1.1)
    if k <= 0:
        return
    n = round(before * (1 - in_out(k)))
    f = font("ExtraBold", 230)
    c = mix(HIGH, OK, in_out(k))
    fr.text((W // 2, y), str(n), f, c, out_cubic(p(t, start, 0.25)), anchor="ma")
    fl = font("Bold", 52)
    fr.text((W // 2, y + 270), f"{label}  {before} → {n}", fl, TEXT, out_cubic(p(t, start, 0.3)), anchor="ma")
    if k >= 1:
        kk = out_back(p(t, start + 1.1, 0.4))
        fr.badge(W // 2 - 190 * kk, y + 370, "  RE-SCANNED · CLEAN  ", OK, kk, BG, size=36) if kk > 0.05 else None


# ---------- props ----------
def photo_prop(size):
    """A stylised evening phone photo: sky gradient, hills, houses with lit windows."""
    w, h = size
    im = Image.new("RGB", size)
    d = ImageDraw.Draw(im)
    for y in range(h):
        k = y / h
        d.line((0, y, w, y), fill=mix((38, 52, 112), (250, 150, 90), k ** 1.6))
    d.ellipse((w * .62, h * .34, w * .78, h * .50), fill=(255, 214, 150))
    d.polygon([(0, h * .66), (w * .3, h * .55), (w * .6, h * .64), (w, h * .52), (w, h), (0, h)], fill=(52, 44, 66))
    d.polygon([(0, h * .78), (w * .45, h * .70), (w, h * .80), (w, h), (0, h)], fill=(30, 26, 40))
    for i, (hx, hw, hh) in enumerate(((.08, .2, .16), (.33, .16, .12), (.55, .24, .2), (.82, .14, .11))):
        x0, x1 = w * hx, w * (hx + hw)
        yb = h * .86
        d.rectangle((x0, yb - h * hh, x1, yb), fill=(18, 16, 24))
        d.polygon([(x0 - 8, yb - h * hh), ((x0 + x1) / 2, yb - h * hh - h * .07), (x1 + 8, yb - h * hh)], fill=(18, 16, 24))
        for j in range(2):
            wx = x0 + (x1 - x0) * (.22 + .4 * j)
            d.rectangle((wx, yb - h * hh * .7, wx + (x1 - x0) * .18, yb - h * hh * .45), fill=(255, 200, 110))
    d.rectangle((0, h * .86, w, h), fill=(14, 12, 18))
    return im


# ---------- REEL 1: photo ----------
def reel_photo(t):
    fr = Frame()
    brand_header(fr)
    y = headline(fr, ["Your photo", "knows where", "you live."], TOP + 10, t, 0.1, size=100, marks={2})
    # photo card
    card_in = out_cubic(p(t, 1.3, 0.6))
    cy0 = 640 + (1 - card_in) * 200
    if card_in > 0:
        fr.rrect((X0, cy0, X1, cy0 + 520), 22, PANEL, card_in, outline=LINE)
        ph = photo_prop((X1 - X0 - 48, 400))
        if card_in < 1:
            ph = Image.blend(Image.new("RGB", ph.size, PANEL), ph, card_in)
        fr.im.paste(ph, (X0 + 24, int(cy0 + 24)))
        fr.text((X0 + 28, cy0 + 446), "IMG_4471.jpg", font("Bold", 38), TEXT, card_in, PANEL)
        fr.text((X1 - 28, cy0 + 452), "looks harmless", font("Regular", 30), DIM, card_in, PANEL, anchor="ra")
        # scan sweep
        sp = p(t, 2.3, 1.1)
        if 0 < sp < 1:
            sy = cy0 + 24 + 400 * in_out(sp)
            glow = Image.new("RGB", (X1 - X0 - 48, 60), ACCENT)
            region = fr.im.crop((X0 + 24, int(sy) - 60, X1 - 24, int(sy)))
            fr.im.paste(Image.blend(region, glow, 0.25), (X0 + 24, int(sy) - 60))
            fr.d.rectangle((X0 + 24, sy - 3, X1 - 24, sy + 3), fill=ACCENT)
            fr.rrect((X0 + 24, cy0 + 440, X1 - 24, cy0 + 500), 0, PANEL)
            fr.text((X0 + 28, cy0 + 446), "scanning…", font("Bold", 38), ACCENT, 1, PANEL)
    # results panel slides over the photo
    rp = out_cubic(p(t, 3.5, 0.5))
    if rp > 0 and t < 11.4:
        top = 620 + (1 - rp) * 1000
        fr.rrect((X0 - 20, top, X1 + 20, top + 860), 26, PANEL, 1, outline=LINE)
        fr.text((X0 + 20, top + 36), "IMG_4471.jpg", font("Bold", 40), TEXT, 1, PANEL)
        counter(fr, top + 98, t, 3.9, [(2, "critical", CRIT), (7, "high", HIGH), (8, "medium", MED)])
        fr.d.line((X0 + 20, top + 160, X1 - 20, top + 160), fill=LINE, width=2)
        yy = top + 192
        rows = [
            ("CRITICAL", "Exact GPS coordinates", "41.0975, -80.6534 → opens in Maps", 4.4),
            ("HIGH", "Phone serial number", "iPhone 15 Pro · F2LXK9ABC123", 5.6),
            ("HIGH", "Uncropped original", "the thumbnail still shows what you cropped out", 6.8),
            ("CRITICAL", "Hidden motion-photo video", "a few seconds of video + audio around the shot", 8.0),
        ]
        for sev, ti, de, st in rows:
            yy += finding_row(fr, X0 + 20, yy, sev, ti, de, t, st)
    caption(fr, "Every photo carries this. Nobody checks.", 1505, t, 9.2, size=36, color=ACCENT) if 9.2 < t < 11.4 else None
    # sanitize
    if 11.4 <= t < 15.4:
        fr.d.rectangle((0, 600, W, H), fill=BG)
        sanitize_button(fr, 760, t, 11.4)
        big_before_after(fr, 920, t, 12.4, 20)
    end_card(fr, t, 15.4, ["Scan it before", "you post it."])
    return fr.im


REEL_PHOTO = (reel_photo, 19.5)


# ---------- REEL 2: redaction ----------
def reel_redact(t):
    fr = Frame()
    brand_header(fr)
    headline(fr, ["That black box", "didn't hide", "anything."], TOP + 10, t, 0.1, size=96, marks={1, 2})
    k = out_cubic(p(t, 1.2, 0.6))
    top = 650 + (1 - k) * 200
    doc_active = t < 10.6
    if k > 0 and doc_active:
        fr.rrect((X0, top, X1, top + 640), 18, PAPER, k)
        fh, fb = font("Bold", 36), font("Regular", 32)
        U = mix(BG, PAPER, k)
        lx = X0 + 50
        fr.text((lx, top + 50), "IN THE DISTRICT COURT", fh, INK, k, U)
        fr.text((lx, top + 100), "Case No. 26-cv-0419 · Exhibit B", fb, mix(INK, PAPER, .35), k, U)
        body = [(top + 200, "The statement was given by"), (top + 330, "who confirmed the transfer on"),
                (top + 460, "14 March, at the committee's request.")]
        for yy, s in body:
            fr.text((lx, yy), s, fb, INK, k, U)
        secret = [(top + 262, "Witness name: Jane Doe, SSN 123-45-6789"), (top + 392, "the BLUEBIRD account, ref 4471")]
        # reveal progress: selection drag then box fades
        sel = p(t, 3.4, 1.2)
        reveal = in_out(p(t, 4.8, 0.8))
        fs = font("Bold", 31)
        SEL = (150, 190, 255)
        for i, (yy, s) in enumerate(secret):
            tw = fs.getlength(s)
            box = (lx - 10, yy - 8, lx + tw + 10, yy + 46)
            under = PAPER
            frac = max(0.0, min(1.0, sel * 2 - i))
            if frac > 0:
                fr.d.rectangle((box[0], box[1], box[0] + (box[2] - box[0]) * frac, box[3]), fill=SEL)
            fr.d.rectangle(box, fill=mix(SEL if frac >= 1 else PAPER, (0, 0, 0), (1 - reveal) * k))
            under = mix(SEL if frac >= 1 else PAPER, (0, 0, 0), (1 - reveal) * k)
            if reveal > 0:
                fr.text((lx, yy), s, fs, CRIT, reveal, under)
        # cursor (I-beam) dragging
        if 2.8 < t < 5.0:
            cp = in_out(p(t, 3.4, 1.2))
            cx = lx + 40 + cp * 760
            cy = top + 262 + 23 + cp * 130
            fr.d.line((cx, cy - 30, cx, cy + 30), fill=(20, 20, 20), width=5)
            fr.d.line((cx - 12, cy - 30, cx + 12, cy - 30), fill=(20, 20, 20), width=5)
            fr.d.line((cx - 12, cy + 30, cx + 12, cy + 30), fill=(20, 20, 20), width=5)
        if t > 5.2:
            caption(fr, "Copy. Paste. It's all still there.", top + 690, t, 5.2, size=44, color=ACCENT)
    # scan result
    if 7.2 <= t < 10.6:
        rp = out_cubic(p(t, 7.2, 0.5))
        rtop = 650 + (1 - rp) * 1100
        fr.rrect((X0 - 20, rtop, X1 + 20, rtop + 860), 26, PANEL, 1, outline=LINE)
        fr.text((X0 + 20, rtop + 36), "exhibit_b.pdf", font("Bold", 40), TEXT, 1, PANEL)
        counter(fr, rtop + 98, t, 7.5, [(3, "critical", CRIT), (12, "high", HIGH), (8, "medium", MED)])
        fr.d.line((X0 + 20, rtop + 160, X1 - 20, rtop + 160), fill=LINE, width=2)
        yy = rtop + 192
        for sev, ti, de, st in [
            ("CRITICAL", "FAILED REDACTION", "text still present under the box", 7.9),
            ("CRITICAL", "Earlier version still inside", "deleted text: BLUEBIRD Project codename", 8.6),
            ("HIGH", "Author · annotation author", "John Smith · Jane Paralegal", 9.3),
        ]:
            yy += finding_row(fr, X0 + 20, yy, sev, ti, de, t, st)
    if 10.6 <= t < 15.0:
        caption(fr, "Sanitize rebuilds the file from what's visible. Nothing underneath survives.", 640, t, 10.6, size=40)
        sanitize_button(fr, 900, t, 11.0)
        big_before_after(fr, 1040, t, 12.0, 30)
    end_card(fr, t, 15.0, ["Check it before", "you file it."])
    return fr.im


REEL_REDACT = (reel_redact, 19.0)


# ---------- REEL 3: printer dots ----------
# 15x8 DocuColor-style grid (fixed pseudo-random pattern; illustrative)
DOTS = [[(r * 7 + c * 13 + (r * c) % 5) % 3 == 0 for c in range(15)] for r in range(8)]
for c in range(15):
    DOTS[0][c] = c % 2 == 0  # row 0 is parity/marker row in the real layout


def reel_dots(t):
    fr = Frame()
    brand_header(fr)
    headline(fr, ["Your printer", "signs every", "page."], TOP + 10, t, 0.1, size=100, marks={1, 2})
    k = out_cubic(p(t, 1.2, 0.6))
    top = 640 + (1 - k) * 200
    zoom = in_out(p(t, 3.2, 1.4))
    if k > 0 and t < 11.0:
        # printed page
        pw, ph = X1 - X0, 600
        PAPERW = (252, 251, 247)
        page = Image.new("RGB", (pw, ph), PAPERW)
        pd = ImageDraw.Draw(page)
        pd.text((50, 50), "CONFIDENTIAL", font=font("Bold", 34), fill=INK)
        for i in range(7):
            w = 760 if i % 4 != 3 else 420
            pd.rectangle((50, 130 + i * 48, 50 + w, 130 + i * 48 + 16), fill=(205, 203, 198))
        # faint dot grid tiled over the whole page
        for gy in range(0, ph, 120):
            for gx in range(0, pw, 180):
                for r in range(8):
                    for c in range(15):
                        if DOTS[r][c]:
                            x, y = gx + c * 10 + 10, gy + r * 10 + 10
                            pd.ellipse((x - 1.6, y - 1.6, x + 1.6, y + 1.6), fill=(244, 236, 140))
        # zoom into the tile at (360, 480) so it lands on the crisp grid below
        Z = 5.5
        tx, ty = 440, 479.1 + ph / Z / 2
        if zoom > 0:
            z = 1 + zoom * (Z - 1)
            cx = pw / 2 + (tx - pw / 2) * zoom
            cy = ph / 2 + (ty - ph / 2) * zoom
            cw, ch = pw / z, ph / z
            page = page.crop((int(cx - cw / 2), int(cy - ch / 2), int(cx + cw / 2), int(cy + ch / 2))).resize((pw, ph), Image.BICUBIC)
        gx0, gy0, cs = 82.6, 60, 55
        bright = p(t, 4.6, 0.6)
        if bright > 0:
            crisp = Image.new("RGB", (pw, ph), PAPERW)
            cd = ImageDraw.Draw(crisp)
            for r in range(8):
                for c in range(15):
                    if DOTS[r][c]:
                        x, y = gx0 + c * cs, gy0 + r * cs
                        cd.ellipse((x - 12, y - 12, x + 12, y + 12), fill=(232, 205, 30))
            dp = p(t, 6.0, 1.6)
            if 0 < dp < 1:
                x = gx0 + int(dp * 15) * cs
                cd.rectangle((x - 24, gy0 - 28, x + 24, gy0 + 7 * cs + 28), outline=ACCENT, width=4)
            page = Image.blend(page, crisp, bright)
        if k < 1:
            page = Image.blend(Image.new("RGB", page.size, BG), page, k)
        fr.im.paste(page, (X0, int(top)))
        if t < 4.6:
            caption(fr, "Tiny yellow dots. On every colour laser print.", top + ph + 40, t, 2.0, size=40, color=ACCENT)
        elif t < 7.8:
            caption(fr, "They encode the printer's serial number and the time you printed.", top + ph + 40, t, 4.8, size=40, color=ACCENT)
        else:
            rp = out_cubic(p(t, 7.8, 0.5))
            rtop = top + 470 + (1 - rp) * 800
            fr.rrect((X0 - 20, rtop, X1 + 20, rtop + 440), 26, PANEL, 1, outline=LINE)
            fr.badge(X0 + 20, rtop + 30, "CRITICAL", CRIT, 1, PANEL, size=26)
            fr.text((X0 + 20, rtop + 86), "Printer tracking dots DECODED", font("Bold", 38), TEXT, 1, PANEL)
            fr.text((X0 + 20, rtop + 134), "Xerox DocuColor pattern", font("Regular", 32), MUTED, 1, PANEL)
            fm, fv = font("Regular", 34), font("Bold", 54)
            k1, k2 = out_cubic(p(t, 8.4, 0.4)), out_cubic(p(t, 9.1, 0.4))
            fr.text((X0 + 20, rtop + 210), "printer serial", fm, MUTED, k1, PANEL)
            fr.text((X0 + 20, rtop + 254), "21052857", fv, ACCENT, k1, PANEL)
            fr.text((X0 + 470, rtop + 210), "printed", fm, MUTED, k2, PANEL)
            fr.text((X0 + 470, rtop + 254), "2026-11-12", fv, ACCENT, k2, PANEL)
            fr.text((X0 + 470, rtop + 320), "13:45", fv, ACCENT, k2, PANEL)
    if 11.0 <= t < 15.0:
        caption(fr, "Scan your scans. Sanitize strips the dots from images and scanned PDFs.", 640, t, 11.0, size=40)
        sanitize_button(fr, 920, t, 11.4)
        # dots fading away
        fa = p(t, 12.2, 1.2)
        gx0, gy0, cs = 150, 1080, 52
        for r in range(8):
            for c in range(15):
                if DOTS[r][c]:
                    x, y = gx0 + c * cs, gy0 + r * cs
                    a = (1 - fa) * out_cubic(p(t, 11.0, 0.4))
                    if a > 0:
                        rr = 12 * (1 - fa * .5)
                        fr.d.ellipse((x - rr, y - rr, x + rr, y + rr), fill=mix(BG, (232, 205, 30), a))
        if fa >= 1:
            kk = out_back(p(t, 13.4, 0.4))
            if kk > 0.05:
                fr.badge(W // 2 - 190 * kk, 1220, "  DOTS REMOVED  ", OK, kk, BG, size=40)
    end_card(fr, t, 15.0, ["Know what your", "paper says."])
    return fr.im


REEL_DOTS = (reel_dots, 19.0)


# ---------- REEL 4: montage ----------
MONTAGE = [
    ("photo.jpg", "GPS · phone serial · the part you cropped", 20),
    ("memo.docx", "deleted tracked changes · every editor's name", 39),
    ("filing.pdf", "text under the black box · earlier drafts", 30),
    ("budget.xlsx", "a hidden sheet called 'RealNumbers'", 10),
    ("clip.mp4", "where it was recorded, to 4 decimal places", 8),
    ("deck.pptx", "speaker notes you forgot were there", 12),
]


def reel_montage(t):
    fr = Frame()
    brand_header(fr)
    headline(fr, ["Before you", "hit send:"], TOP + 10, t, 0.1, size=110, marks={1})
    caption(fr, "what your files tell the person who opens them", TOP + 300, t, 0.6, size=40)
    step = 1.25
    y0 = 720
    for i, (name, leak, n) in enumerate(MONTAGE):
        st = 1.4 + i * step
        if t < st or t >= 10.4:
            continue
        k = out_back(p(t, st, 0.35))
        a = p(t, st, 0.2)
        yy = y0 + i * 132
        x = X0 + (1 - k) * 120
        fr.rrect((x - 20, yy, X1 + 20 - (1 - k) * 0, yy + 116), 18, PANEL, a, outline=LINE)
        fr.text((x + 10, yy + 18), name, font("Bold", 38), TEXT, a, PANEL)
        fr.text((x + 10, yy + 68), leak, font("Regular", 28), MUTED, a, PANEL)
        cnt = round(n * out_cubic(p(t, st + 0.1, 0.6)))
        fr.text((X1 - 10, yy + 22), f"{cnt}", font("ExtraBold", 44), HIGH, a, PANEL, anchor="ra")
    if 9.2 <= t < 10.4:
        caption(fr, "Your clients. Your sources. You.", 1540 - 30, t, 9.2, size=44, color=ACCENT)
    if 10.4 <= t < 14.0:
        f = font("ExtraBold", 84)
        lines = [("Drop a file.", 10.5), ("See every leak.", 11.0), ("Get a clean copy,", 11.5), ("re-scanned to", 11.9), ("prove it.", 12.3)]
        for i, (s, st) in enumerate(lines):
            k = out_cubic(p(t, st, 0.4))
            col = OK if i >= 2 else TEXT
            fr.text((X0, 700 + i * 112 + (1 - k) * 30), s, f, col, k)
        k = out_cubic(p(t, 12.8, 0.4))
        fr.text((X0, 1300), "photos · PDFs · Office · video · audio", font("Bold", 38), ACCENT, k)
    end_card(fr, t, 14.0, ["See what your files", "give away."])
    return fr.im


REEL_MONTAGE = (reel_montage, 18.5)

REELS = {
    "01-photo-gps": REEL_PHOTO,
    "02-failed-redaction": REEL_REDACT,
    "03-printer-dots": REEL_DOTS,
    "04-before-you-send": REEL_MONTAGE,
}


def render(name, fn, dur, outdir):
    path = os.path.join(outdir, f"{name}.mp4")
    ff = subprocess.Popen(
        ["ffmpeg", "-y", "-loglevel", "error", "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{W}x{H}",
         "-r", str(FPS), "-i", "-", "-c:v", "libx264", "-preset", "slow", "-crf", "17",
         "-pix_fmt", "yuv420p", "-movflags", "+faststart", path],
        stdin=subprocess.PIPE)
    n = int(dur * FPS)
    for i in range(n):
        ff.stdin.write(fn(i / FPS).tobytes())
    ff.stdin.close()
    ff.wait()
    # cover frame for the reel thumbnail
    fn(2.4).save(os.path.join(outdir, f"{name}-cover.png"))
    print(path)


def stills(outdir, times=(1.0, 3.0, 5.0, 8.5, 10.0, 13.5, 16.5)):
    os.makedirs(outdir, exist_ok=True)
    for name, (fn, dur) in REELS.items():
        frames = [fn(min(tt, dur - .05)).resize((270, 480)) for tt in times]
        sheet = Image.new("RGB", (270 * len(frames) + 10 * (len(frames) - 1), 480), (60, 60, 60))
        for i, f in enumerate(frames):
            sheet.paste(f, (i * 280, 0))
        sheet.save(os.path.join(outdir, f"{name}-sheet.png"))


if __name__ == "__main__":
    args = sys.argv[1:]
    if args and args[0] == "--stills":
        stills(args[1])
        sys.exit()
    outdir = args[0] if args else os.path.dirname(os.path.abspath(__file__))
    pick = args[1:] or list(REELS)
    os.makedirs(outdir, exist_ok=True)
    for name in pick:
        fn, dur = REELS[name]
        render(name, fn, dur, outdir)
