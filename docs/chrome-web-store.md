# Chrome Web Store listing

Copy these into the Developer Dashboard. Images are generated into `dist/chrome-store/` (not committed).

## Store listing

**Name** (from manifest): unredact.tools

**Summary** (132 chars max, from manifest):
> See what a file gives away before you upload it. Catches GPS, authors, fake redactions and hidden text, then cleans it. 100% local.

**Category:** Privacy & Security (Tools if that isn't offered)

**Language:** English

**Description:**

```
every file you send is a snitch. this makes it keep its mouth shut.

a phone photo carries the exact coordinates where you stood and the serial number of the camera that shot it. a "redacted" PDF still holds the text right under the black box. a word doc remembers every author, every comment, and every line you thought you deleted. none of it shows on screen. all of it goes out the door when you hit send.

unredact.tools intercepts it before it leaves your browser. shows you what it's giving away. strips it clean.

no uploads. no account. no tracking. everything runs locally on your machine.


//CLEAN BEFORE SEND

drop or attach a file in your webmail, chat or cloud drive. the upload pauses for a second and scans on your device.

if anything leaks, a warning pops up — matched to the page's light or dark theme so it never looks out of place:
    "4 leaks found before upload"
then you call the shot: Clean and upload. Upload original. Cancel.

works with file pickers, drag-and-drop and pasted screenshots. nothing runs on a site until you allow it. a list of popular mail, chat and storage sites is built in; each one can ask first, clean automatically, or stay off, and you can add your own.

in a hurry? Alt+Shift+U (or Batch in the popup) opens a dropzone for several files at once. the cleaned copies come back as one .zip with a receipt listing the SHA-256 before and after for each file.


//SEE EVERY LEAK STOPPED

>>> green toolbar badge counts every leak blocked or scrubbed across your uploads
>>> open the popup for your running total ("47 leaks stopped across 12 uploads") — kept locally, resettable anytime
>>> new here? first-run walkthrough drops a sample phone photo straight into the scanner so you can watch it catch GPS and wipe it clean in ten seconds


//INSPECT ANYTHING YOU FIND ONLINE

right-click any image, PDF, video or download link → "Inspect with unredact.tools".

the report translates raw metadata into what someone actually learns from the file:
>>> where: GPS coordinates, map links, place names
>>> who: authors, usernames, camera owners
>>> device: phone or camera make, model, body and lens serials
>>> when: capture, edit and timezone stamps
>>> hidden: text under black boxes, earlier PDF versions, deleted tracked changes, comments, attachments, uncropped thumbnails

hit "Download clean copy" and watch the before/after view cross out the GPS pin, author name and serials with redaction bars as they disappear from the file.


//WHAT IT CATCHES

>>> photos (JPEG, PNG, WebP, HEIC, TIFF): GPS, camera & lens serials, owner/artist names, place names, uncropped thumbnails, motion-photo video, AI generation prompts
>>> PDFs: fake redactions, invisible text, unapplied redaction annotations, deleted text in earlier revisions, attachments, comments, scripts, form data, author & software, GPS inside embedded photos
>>> word, excel, powerpoint: authors & company, comments, tracked changes, hidden text, hidden sheets/rows, speaker notes, file paths with usernames
>>> video (MP4, MOV): GPS coordinates and device tags
>>> audio (MP3, FLAC, WAV, OGG): artists, titles, comments, cover art, encoder and broadcast tags
>>> fonts (TTF, OTF, WOFF): designer, foundry, unique ID, vendor URLs
>>> text: invisible zero-width and homoglyph watermarks


//WHAT IT CLEANS

>>> JPEG, PNG, WebP: metadata stripped losslessly. orientation and color profile preserved.
>>> PDF: rebuilt from visible content only. when hidden text or fake redactions are found, pages are flattened so nothing underneath survives.
>>> word, excel, powerpoint: properties, revisions, comments, notes and hidden text stripped (hidden sheets and rows are flagged so you don't miss them).
>>> TIFF, HEIC, MP4/MOV: metadata IFDs, Exif items and device boxes removed, with image and video data left intact.
>>> MP3, FLAC, WAV: ID3, APE, Vorbis and RIFF tags removed; the audio frames are untouched.
>>> TTF/OTF: rebuilt with only the name records needed to render and identify the font.
>>> text: invisible watermark characters removed.

OGG comments and WOFF/WOFF2 fonts are scanned, not cleaned in the browser. use the free desktop tool for those. we'd rather tell you straight than pretend.


//PRIVATE BY DESIGN

>>> zero files leave your device. not to us. not to anyone.
>>> all site access is optional and granted per site. we never read or transmit page content.
>>> no account. no telemetry. no ads.
>>> open source: github.com/legitbizXYZ/unredact.tools
>>> free. forever.


//GO DEEPER

need OCR on screenshots, face blurring, license plate redaction, camera sensor fingerprints or printer tracking-dot decoding? run the free unredact.tools desktop app locally and click "Deep scan" on any report.

built by legit{biz} --research. we publish the code. we publish the receipts.
```

**Homepage URL:** https://unredact.tools

**Support URL:** https://unredact.tools/contact

**Privacy policy URL:** https://unredact.tools/privacy

## What's new in 0.2.0

- Pasted screenshots and files are checked too, not just file-picker and drag-and-drop uploads.
- Each site can **ask first**, **clean automatically**, or be **off** (Settings).
- **Batch mode**: `Alt+Shift+U` (or Batch in the popup) cleans several files into one `.zip` with a receipt.
- Clean copies show the **SHA-256 before and after**, and the report shows **0 network requests during processing**.
- More formats: TIFF and HEIC cleaned, MP4/MOV metadata removed, MP3/FLAC/WAV tags, font metadata.

## Images

| Slot | File |
|---|---|
| Store icon (128×128) | `dist/chrome-store/icon-128.png` |
| Screenshot 1 (1280×800) | `dist/chrome-store/screenshot-1-toast-photo.jpg` (light-mode upload toast on webmail) |
| Screenshot 2 (1280×800) | `dist/chrome-store/screenshot-2-report-before-after.jpg` (report + before/after redaction bars) |
| Screenshot 3 (1280×800) | `dist/chrome-store/screenshot-3-popup-stats.jpg` (toolbar badge + popup running total) |
| Screenshot 4 (1280×800) | `dist/chrome-store/screenshot-4-onboard-demo.jpg` (first-run live demo with vacation.jpg) |
| Screenshot 5 (1280×800) | `dist/chrome-store/screenshot-5-options.jpg` (per-site settings) |
| Small promo tile (440×280) | `dist/chrome-store/promo-small-440x280.jpg` |
| Marquee promo tile (1400×560, optional) | `dist/chrome-store/promo-marquee-1400x560.jpg` |

## Privacy practices tab

**Single purpose:**
> Detects and removes hidden metadata and recoverable redactions in files: before you upload them on sites you choose, and in files you find online.

**Permission justifications:**

- **contextMenus:** Adds "Inspect with unredact.tools" to the right-click menu on images, links, video, audio and PDF pages.
- **storage:** Saves the user's settings (protected sites, severity, size limit) and local leaks-stopped counter on the device.
- **scripting:** Registers the upload checker only on sites the user explicitly enables, and reads `blob:` files the user right-clicks, which only exist inside that page.
- **offscreen:** Runs the file scanner (PDF rendering, image and Office parsing) in an offscreen document so pages and the background worker stay responsive.
- **activeTab:** Lets the toolbar popup show and toggle protection for the current site and inspect the file open in the current tab.
- **Optional host permissions:** All host permissions are optional and requested only when the user clicks to enable upload protection on a site, clicks to right-click inspect a file on a new origin, or enables the optional local Deep scan (`127.0.0.1` / `localhost`). The extension never reads or sends page content.

**Remote code:** No. All code is packaged in the extension, and the pdf.js, pdf-lib, JSZip and exifr libraries are vendored.

**Data usage:** Check none of the data types. Files are processed locally and never transmitted. Settings and leak counts stay in `chrome.storage` on the device.

Certify all three:
- Not sold to third parties
- Not used or transferred for purposes unrelated to the item's single purpose
- Not used or transferred to determine creditworthiness or for lending purposes

## Distribution

Public, all regions. Free.
