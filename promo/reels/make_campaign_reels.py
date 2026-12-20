"""Render the 5 narrative campaign reels (1080x1920, 30fps MP4) for unredact.tools.

Reuses brand tokens, safe-area layout, and rendering pipeline from make_reels.py.
Usage:  python promo/reels/make_campaign_reels.py [OUTDIR] [reel-name ...]
        python promo/reels/make_campaign_reels.py --stills OUTDIR
"""
import math
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import make_reels as mr
from make_reels import (
    W, H, BG, PANEL, PANEL2, LINE, TEXT, MUTED, DIM, ACCENT, MARK,
    CRIT, HIGH, MED, OK, PAPER, INK, X0, X1, TOP,
    Frame, font, p, out_cubic, out_back, in_out, mix,
    brand_header, headline, wrap, caption, finding_row,
    sanitize_button, big_before_after, end_card, render,
)
from PIL import Image


# ---------- shared narrative UI helpers ----------
def window_card(fr, x, y, w, h, title, t, start, accent=LINE, under=BG):
    """Rounded app/browser window with traffic-light dots and title bar."""
    a = out_cubic(p(t, start, 0.3))
    if a <= 0:
        return 0.0
    yy = y + (1 - a) * 24
    fr.rrect((x, yy, x + w, yy + h), 20, PANEL, a, under, outline=accent, width=2)
    fr.d.rectangle((x + 2, yy + 62, x + w - 2, yy + 64), fill=mix(PANEL, LINE, a))
    for i, c in enumerate(((255, 95, 86), (255, 189, 46), (39, 201, 63))):
        fr.d.ellipse((x + 24 + i * 28, yy + 22, x + 42 + i * 28, yy + 40), fill=mix(PANEL, c, a))
    fr.text((x + 124, yy + 31), title, font("Bold", 26), MUTED, a, PANEL, anchor="lm")
    return a


def chat_bubble(fr, x, y, w, sender, lines, is_me, t, start, accent=ACCENT, under=PANEL):
    """Draw a chat message bubble; returns height consumed."""
    a = out_cubic(p(t, start, 0.28))
    if a <= 0:
        return 0
    f_sender = font("Bold", 24)
    f_body = font("Regular", 32)
    pad = 22
    wrapped = []
    for ln in lines:
        wrapped.extend(wrap(ln, f_body, w - pad * 2))
    bh = pad * 2 + 34 + len(wrapped) * 42
    bx = x + (1 - a) * (40 if is_me else -40)
    bg_col = mix(PANEL2, accent, 0.16) if is_me else PANEL2
    ol_col = accent if is_me else LINE
    fr.rrect((bx, y, bx + w, y + bh), 18, bg_col, a, under, outline=ol_col, width=2)
    fr.text((bx + pad, y + pad), sender, f_sender, accent if is_me else MUTED, a, bg_col)
    for i, ln in enumerate(wrapped):
        fr.text((bx + pad, y + pad + 38 + i * 42), ln, f_body, TEXT, a, bg_col)
    return bh + 18


def kv_inspector(fr, x, y, w, title, rows, t, start, clean=False, under=BG):
    """Generic OS/app metadata inspector (Get Info / File > Properties / EXIF)."""
    row_h = 68
    h = 92 + len(rows) * row_h + 24
    a = window_card(fr, x, y, w, h, title, t, start, accent=OK if clean else HIGH, under=under)
    if a <= 0:
        return h
    fk = font("Bold", 26)
    fv = font("Regular", 28)
    for i, (k, v) in enumerate(rows):
        ra = out_cubic(p(t, start + 0.25 + i * 0.18, 0.28))
        if ra <= 0:
            continue
        ry = y + 84 + i * row_h
        fr.text((x + 28, ry), k, fk, MUTED, ra, PANEL)
        val_col = OK if clean else HIGH
        val_txt = "—" if clean else v
        fr.text((x + w - 28, ry), val_txt, fv, val_col, ra, PANEL, anchor="ra")
        if i < len(rows) - 1:
            fr.d.line((x + 28, ry + 48, x + w - 28, ry + 48), fill=mix(PANEL, LINE, ra), width=1)
    return h


def rewind_cut(fr, t, start, dur=1.2):
    """Full-frame rewind transition with scanlines and << REWIND badge."""
    k = p(t, start, dur)
    if k <= 0 or k >= 1:
        return False
    fr.d.rectangle((0, 0, W, H), fill=(18, 18, 22))
    offset = int((t * 900) % 28)
    for yy in range(offset, H, 28):
        fr.d.line((0, yy, W, yy), fill=(32, 32, 40), width=2)
    fr.rrect((W // 2 - 260, H // 2 - 70, W // 2 + 260, H // 2 + 70), 22, PANEL, 1.0, (18, 18, 22), outline=ACCENT, width=3)
    fr.text((W // 2, H // 2), "◀◀  REWIND", font("ExtraBold", 56), ACCENT, 1.0, PANEL, anchor="mm")
    return True


def hard_black_card(fr, lines, t, start, dur, color=TEXT):
    """Stark full-screen black statement card."""
    if t < start or t >= start + dur:
        return False
    fr.d.rectangle((0, 0, W, H), fill=(5, 5, 7))
    a = out_cubic(p(t, start, 0.25))
    f = font("ExtraBold", 68)
    lh = 92
    y0 = H // 2 - (len(lines) * lh) // 2
    for i, ln in enumerate(lines):
        fr.text((W // 2, y0 + i * lh), ln, f, color, a, (5, 5, 7), anchor="mm")
    return True


# ==============================================================================
# REEL 01: THE SOURCE
# ==============================================================================
def reel_the_source(t):
    fr = Frame()
    brand_header(fr)

    # 0..3.0s: Hook
    if t < 3.0:
        headline(fr, ["He was 1 click", "away from", "getting caught."], TOP + 120, t, 0.15, size=94, marks={2})
        caption(fr, "Tor hides your IP. Not your file.", TOP + 560, t, 1.1, size=42, color=MUTED)
        return fr.im

    # 3.0..8.5s: Tor Browser + .onion email draft
    if 3.0 <= t < 8.5:
        caption(fr, "1 / THE LEAKY DROP", TOP, t, 3.0, size=34, color=ACCENT)
        window_card(fr, X0, TOP + 70, X1 - X0, 420, "Tor Browser · Circuit Ready", t, 3.1, accent=ACCENT)
        prog = out_cubic(p(t, 3.2, 1.4))
        fr.rrect((X0 + 36, TOP + 165, X1 - 36, TOP + 195), 14, PANEL2, 1.0, PANEL)
        fr.rrect((X0 + 36, TOP + 165, X0 + 36 + (X1 - X0 - 72) * prog, TOP + 195), 14, OK, 1.0, PANEL)
        fr.text((X0 + 36, TOP + 220), f"Bootstrapping... {int(prog * 100)}%", font("Bold", 30), OK, 1.0, PANEL)
        nodes = ["Guard (NL)", "Middle (CH)", "Exit (SE)"]
        for i, nd in enumerate(nodes):
            na = out_cubic(p(t, 3.5 + i * 0.35, 0.3))
            nx = X0 + 36 + i * 290
            fr.rrect((nx, TOP + 285, nx + 265, TOP + 360), 12, PANEL2, na, PANEL, outline=LINE)
            fr.text((nx + 132, TOP + 322), nd, font("Bold", 26), TEXT, na, PANEL2, anchor="mm")
        fr.text((X0 + 36, TOP + 405), "To: tips@proton...onion   [internal_memo.pdf queued]", font("Regular", 26), MED, out_cubic(p(t, 4.7, 0.4)), PANEL)

        # Journalist warning bubble
        chat_bubble(fr, X0, TOP + 540, X1 - X0, "JOURNALIST (SIGNAL)",
                    ["STOP. Don't send raw files.", "Run it through unredact.tools first."],
                    False, t, 5.6, accent=HIGH, under=BG)
        return fr.im

    # 8.5..15.5s: unredact.tools scan reveals 5 red fields
    if 8.5 <= t < 15.5:
        caption(fr, "2 / WHAT THE PDF WAS CARRYING", TOP, t, 8.5, size=34, color=HIGH)
        fr.text((X0, TOP + 60), "$ unredact.tools scan internal_memo.pdf", font("Bold", 30), ACCENT, out_cubic(p(t, 8.6, 0.3)))
        kv_inspector(fr, X0, TOP + 130, X1 - X0, "5 METADATA LEAKS FOUND", [
            ("Author", "m.vance (Staff)"),
            ("Company", "Apex Logistics Corp"),
            ("Device", "MacBookPro18,3 · macOS"),
            ("GPS / Location", "40.7128° N, 74.0060° W"),
            ("Last Modified", "2026-11-26 09:14 EST"),
        ], t, 9.0, clean=False)
        caption(fr, "One click would have burned his identity.", TOP + 700, t, 12.2, size=40, color=HIGH)
        return fr.im

    # 15.5..21.5s: Scrub -> Clean -> Send
    if 15.5 <= t < 21.5:
        caption(fr, "3 / SCRUBBED LOCALLY IN BROWSER", TOP, t, 15.5, size=34, color=OK)
        sanitize_button(fr, TOP + 200, t, 15.7, label="sanitize internal_memo.pdf")
        big_before_after(fr, TOP + 370, t, 17.0, 5, label="leaks")
        if t >= 19.2:
            fr.rrect((X0, TOP + 880, X1, TOP + 1000), 18, PANEL, out_cubic(p(t, 19.2, 0.3)), BG, outline=OK, width=2)
            fr.text((W // 2, TOP + 940), "✓  SENT CLEAN · 0 METADATA", font("Bold", 38), OK, 1.0, PANEL, anchor="mm")
        return fr.im

    end_card(fr, t, 21.5, ["Scrub before", "you send."])
    return fr.im


# ==============================================================================
# REEL 02: TOE MUCH INFORMATION
# ==============================================================================
def reel_toe_much(t):
    fr = Frame()
    brand_header(fr)

    # 0..3.0s: Hook
    if t < 3.0:
        headline(fr, ["She sold", "3 foot pics.", "He bought", "her address."], TOP + 80, t, 0.15, size=92, marks={3})
        return fr.im

    # 3.0..8.5s: DM + Fan opens generic Photo Info
    if 3.0 <= t < 8.5:
        caption(fr, "1 / DIRECT FILE SEND", TOP, t, 3.0, size=34, color=ACCENT)
        y = TOP + 70
        y += chat_bubble(fr, X0, y, X1 - X0 - 80, "FAN_99", ["Sent $75. Send the raw files, not compressed."], False, t, 3.1, under=BG)
        y += chat_bubble(fr, X0 + 80, y, X1 - X0 - 80, "CREATOR", ["Gotchu! Sending IMG_4410.HEIC x3"], True, t, 4.1, under=BG)
        kv_inspector(fr, X0, y + 20, X1 - X0, "Photo Info (Generic Viewer)", [
            ("Camera", "iPhone 15 Pro"),
            ("GPS Latitude", "39.7392° N (Denver)"),
            ("GPS Longitude", "104.9903° W"),
            ("Timestamp", "Today · 11:42 AM"),
        ], t, 5.2, clean=False)
        return fr.im

    # 8.5..13.5s: 4-tab cyberstalking montage
    if 8.5 <= t < 13.5:
        caption(fr, "2 / FOUR BROWSER TABS LATER", TOP, t, 8.5, size=34, color=HIGH)
        tabs = [
            ("TAB 1 · MAPS", "Pinned: [BLURRED] Civic Center Area", HIGH),
            ("TAB 2 · PROPERTY RECORDS", "Parcel lookup · Owner match", HIGH),
            ("TAB 3 · OSINT SEARCH", "Address -> Phone -> Socials", CRIT),
            ("TAB 4 · DMs", "\"Hey, love the neighborhood.\"", CRIT),
        ]
        for i, (title, sub, col) in enumerate(tabs):
            st = 8.7 + i * 0.85
            a = out_back(p(t, st, 0.35))
            if a <= 0:
                continue
            yy = TOP + 80 + i * 180
            fr.rrect((X0, yy, X1, yy + 150), 18, PANEL, a, BG, outline=col, width=2)
            fr.text((X0 + 28, yy + 32), title, font("Bold", 28), col, a, PANEL)
            fr.text((X0 + 28, yy + 82), sub, font("Regular", 32), TEXT, a, PANEL)
        return fr.im

    # 13.5..16.2s: Hard tonal drop
    if hard_black_card(fr, ["This isn't funny", "when it's real."], t, 13.5, 2.7, color=HIGH):
        return fr.im

    # 16.2..17.4s: Rewind
    if rewind_cut(fr, t, 16.2, 1.2):
        return fr.im

    # 17.4..23.5s: unredact.tools scrub -> Fan rescans (all —)
    if 17.4 <= t < 23.5:
        caption(fr, "3 / SCRUBBED BEFORE SENDING", TOP, t, 17.4, size=34, color=OK)
        sanitize_button(fr, TOP + 160, t, 17.5, label="sanitize IMG_4410.HEIC")
        kv_inspector(fr, X0, TOP + 300, X1 - X0, "Photo Info (Re-scanned)", [
            ("Camera", "—"),
            ("GPS Latitude", "—"),
            ("GPS Longitude", "—"),
            ("Timestamp", "—"),
        ], t, 19.0, clean=True)
        caption(fr, "0 leaks. Zero uploads.", TOP + 780, t, 20.6, size=44, color=OK)
        return fr.im

    end_card(fr, t, 23.5, ["Sell the content.", "Not your address."])
    return fr.im


# ==============================================================================
# REEL 03: THE $40 COUCH
# ==============================================================================
def reel_forty_couch(t):
    fr = Frame()
    brand_header(fr)

    if t < 3.0:
        headline(fr, ["He listed", "a $40 couch.", "He gave away", "his garage."], TOP + 80, t, 0.15, size=92, marks={3})
        return fr.im

    if 3.0 <= t < 8.5:
        caption(fr, "1 / MARKETPLACE CHAT", TOP, t, 3.0, size=34, color=ACCENT)
        y = TOP + 70
        y += chat_bubble(fr, X0, y, X1 - X0 - 60, "BUYER", ["Can you text me the full-res photo? App is blurry."], False, t, 3.1, under=BG)
        y += chat_bubble(fr, X0 + 60, y, X1 - X0 - 60, "SELLER", ["Sure, sending IMG_8821.HEIC now."], True, t, 4.3, under=BG)
        kv_inspector(fr, X0, y + 20, X1 - X0, "IMG_8821.HEIC · EXIF", [
            ("GPS Pin", "Suburban Garage · [BLURRED]"),
            ("Taken", "Tue 10:18 AM"),
            ("Device", "iPhone 14"),
        ], t, 5.4, clean=False)
        return fr.im

    if 8.5 <= t < 13.0:
        caption(fr, "2 / BUYER'S NOTES APP", TOP, t, 8.5, size=34, color=HIGH)
        window_card(fr, X0, TOP + 80, X1 - X0, 420, "Notes · Target", t, 8.6, accent=CRIT)
        notes = [
            "• Detached garage, alley access",
            "• Photo taken Tue 10:18 AM",
            "• Empty weekdays 9am - 5pm",
        ]
        for i, n in enumerate(notes):
            na = out_cubic(p(t, 9.1 + i * 0.65, 0.35))
            fr.text((X0 + 36, TOP + 185 + i * 80), n, font("Bold", 34), HIGH if i == 2 else TEXT, na, PANEL)
        return fr.im

    if rewind_cut(fr, t, 13.0, 1.2):
        return fr.im

    if 14.2 <= t < 20.5:
        caption(fr, "3 / SCRUBBED IN 2 SECONDS", TOP, t, 14.2, size=34, color=OK)
        sanitize_button(fr, TOP + 170, t, 14.4, label="sanitize IMG_8821.HEIC")
        big_before_after(fr, TOP + 340, t, 15.7, 3, label="EXIF leaks")
        return fr.im

    end_card(fr, t, 20.5, ["Strip the EXIF", "before you sell."])
    return fr.im


# ==============================================================================
# REEL 04: THE SICK DAY
# ==============================================================================
def reel_sick_day(t):
    fr = Frame()
    brand_header(fr)

    if t < 3.0:
        headline(fr, ["He called", "in sick.", "His photo", "snitched."], TOP + 80, t, 0.15, size=94, marks={3})
        return fr.im

    if 3.0 <= t < 8.5:
        caption(fr, "1 / WORKCHAT", TOP, t, 3.0, size=34, color=ACCENT)
        y = TOP + 70
        y += chat_bubble(fr, X0 + 60, y, X1 - X0 - 60, "YOU", ["Flat tire on I-95, won't make it in today. [flat_tire.jpg]"], True, t, 3.1, under=BG)
        kv_inspector(fr, X0, y + 30, X1 - X0, "Boss: Right-Click > Get Info", [
            ("Date Taken", "2024-07-14 16:22"),
            ("Location", "Myrtle Beach, SC"),
            ("Camera", "iPhone 13 Pro"),
        ], t, 4.8, clean=False)
        if t >= 7.0:
            fr.rrect((X0, TOP + 680, X1, TOP + 790), 18, CRIT, out_back(p(t, 7.0, 0.3)), BG)
            fr.text((W // 2, TOP + 735), "BUZZER · BUSTED", font("ExtraBold", 48), TEXT, 1.0, CRIT, anchor="mm")
        return fr.im

    if rewind_cut(fr, t, 8.5, 1.2):
        return fr.im

    if 9.7 <= t < 17.0:
        caption(fr, "2 / SCRUBBED FIRST", TOP, t, 9.7, size=34, color=OK)
        sanitize_button(fr, TOP + 160, t, 9.9, label="sanitize flat_tire.jpg")
        kv_inspector(fr, X0, TOP + 300, X1 - X0, "Boss: Right-Click > Get Info", [
            ("Date Taken", "—"),
            ("Location", "—"),
            ("Camera", "—"),
        ], t, 11.4, clean=True)
        chat_bubble(fr, X0, TOP + 740, X1 - X0 - 120, "BOSS", ["Rough morning. Feel better."], False, t, 13.8, accent=OK, under=BG)
        return fr.im

    end_card(fr, t, 17.0, ["Check what your", "photo says."])
    return fr.im


# ==============================================================================
# REEL 05: THE "ANONYMOUS" COMPLAINT
# ==============================================================================
def reel_anonymous_complaint(t):
    fr = Frame()
    brand_header(fr)

    if t < 3.0:
        headline(fr, ["She filed an", "\"anonymous\"", "HR report.", "HR called in 10m."], TOP + 60, t, 0.15, size=86, marks={1, 3})
        return fr.im

    if 3.0 <= t < 9.5:
        caption(fr, "1 / \"100% ANONYMOUS\" PORTAL", TOP, t, 3.0, size=34, color=ACCENT)
        window_card(fr, X0, TOP + 70, X1 - X0, 210, "HR Ethics Drop", t, 3.1, accent=OK)
        fr.text((X0 + 36, TOP + 170), "✓ Uploaded: anonymous_feedback.pdf", font("Bold", 30), OK, out_cubic(p(t, 3.4, 0.4)), PANEL)
        kv_inspector(fr, X0, TOP + 320, X1 - X0, "HR: File > Properties", [
            ("Author", "sarah.chen"),
            ("Company", "Northstar Health"),
            ("Last Modified", "sarah.chen · 10:04 AM"),
        ], t, 4.6, clean=False)
        if t >= 7.2:
            a = out_back(p(t, 7.2, 0.35))
            fr.rrect((X0, TOP + 730, X1, TOP + 890), 22, PANEL2, a, BG, outline=CRIT, width=3)
            fr.text((X0 + 36, TOP + 775), "INCOMING CALL", font("Bold", 26), CRIT, a, PANEL2)
            fr.text((X0 + 36, TOP + 820), "HR — Karen", font("ExtraBold", 48), TEXT, a, PANEL2)
        return fr.im

    if rewind_cut(fr, t, 9.5, 1.2):
        return fr.im

    if 10.7 <= t < 17.5:
        caption(fr, "2 / SCRUBBED PDF PROPERTIES", TOP, t, 10.7, size=34, color=OK)
        sanitize_button(fr, TOP + 160, t, 10.9, label="sanitize anonymous_feedback.pdf")
        big_before_after(fr, TOP + 330, t, 12.2, 3, label="PDF leaks")
        if t >= 14.8:
            fr.rrect((X0, TOP + 830, X1, TOP + 940), 18, PANEL, out_cubic(p(t, 14.8, 0.3)), BG, outline=OK, width=2)
            fr.text((W // 2, TOP + 885), "✓  ACTUALLY ANONYMOUS", font("Bold", 38), OK, 1.0, PANEL, anchor="mm")
        return fr.im

    end_card(fr, t, 17.5, ["Renaming a PDF", "isn't scrubbing it."])
    return fr.im


CAMPAIGN_REELS = {
    "campaign-01-the-source": (reel_the_source, 26.0),
    "campaign-02-toe-much-information": (reel_toe_much, 28.0),
    "campaign-03-the-40-couch": (reel_forty_couch, 25.0),
    "campaign-04-the-sick-day": (reel_sick_day, 21.5),
    "campaign-05-anonymous-complaint": (reel_anonymous_complaint, 22.0),
}


def stills(outdir, times=(1.2, 4.5, 9.5, 13.8, 18.0, 22.0)):
    os.makedirs(outdir, exist_ok=True)
    for name, (fn, dur) in CAMPAIGN_REELS.items():
        frames = [fn(min(tt, dur - 0.05)).resize((270, 480)) for tt in times]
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
    pick = args[1:] or list(CAMPAIGN_REELS)
    os.makedirs(outdir, exist_ok=True)
    for name in pick:
        fn, dur = CAMPAIGN_REELS[name]
        render(name, fn, dur, outdir)
