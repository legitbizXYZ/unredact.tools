# unredact.tools for Chrome

Checks files before they leave your browser. Everything runs on your device; no file is sent anywhere.

- **Chrome Web Store**: [Install from the Chrome Web Store](https://chromewebstore.google.com/detail/ipjgdfniodlnhmnbbgcepnkckhddengj?utm_source=item-share-cb)
- **Right-click → "Inspect with unredact.tools"** on any image, PDF, video or download link. A report opens with what the file gives away (GPS, authors, text under black boxes, deleted text in earlier revisions, attachments, comments, thumbnails, motion-photo video). From there you can download a clean copy or the recovered artifacts.
- **Clean before send.** On Gmail, Outlook, Proton, Slack, Discord, X, Reddit, Telegram, WhatsApp, Facebook, LinkedIn, GitHub, Google Drive, Dropbox, OneDrive and Box (each can be turned off, and you can add other sites), uploads through the file picker, drag-and-drop or a pasted file/screenshot are held for a moment and scanned. Each site can **ask first**, **clean automatically**, or be **off**. If anything leaks, a toast offers **Clean & Upload**, **Upload Original** or **Cancel**.
- **Batch.** Press <kbd>Alt</kbd>+<kbd>Shift</kbd>+<kbd>U</kbd> (or the Batch button in the popup) to drop several files at once. The cleaned copies come back as one `.zip` with a `RECEIPT.txt` listing, per file, the SHA-256 before and after and what was cleaned.

## Install

- **From Chrome Web Store (recommended)**: [unredact.tools on Chrome Web Store](https://chromewebstore.google.com/detail/ipjgdfniodlnhmnbbgcepnkckhddengj?utm_source=item-share-cb)
- **Development / unpacked**:
  1. `chrome://extensions` → turn on Developer mode → **Load unpacked** → choose this `extension/` folder.
  2. Reload any tabs that were already open on protected sites.

## Badge and running total

The toolbar badge shows a green count of leaks stopped (uploads blocked or cleaned) and keeps counting across restarts. The popup shows the running total — e.g. "47 leaks stopped across 12 uploads" — stored locally on your device. Reset it from the popup.

## Proof it stays local

- The report shows a **local only · 0 network requests** badge while it scans and cleans. It counts any real network call made during processing (extension URLs and the optional localhost deep scan don't count).
- Every clean copy comes with the **SHA-256** of the file before and after, so you can verify what changed.
- Extension pages are locked by `connect-src` to the local deep scanner only; files are downloaded inside the tab you came from.
- Each site can **ask first**, **clean automatically**, or be **off**, and pasted screenshots/files are checked like picker and drag-and-drop uploads.

## What it covers

| Type | Detects | Cleans |
|---|---|---|
| JPEG / PNG / WebP | EXIF GPS, device, serials, owner, XMP/IPTC places & IDs, thumbnails (and uncropped ones), PNG text / AI prompts, appended data | lossless metadata strip (keeps orientation and ICC) |
| TIFF | same metadata, Exif/GPS sub-IFDs, thumbnails | scrubs IFD entries and zeroes their values, sub-IFDs and thumbnails; pixel data untouched |
| HEIC | the same EXIF/XMP items | removes the Exif and XMP items and their payloads, repairs item offsets |
| PDF | fake redactions (text under boxes), invisible text, unapplied redaction annots, earlier revisions + deleted text, metadata/XMP, attachments, comments, JS, form data, EXIF in embedded photos | rebuilds from visible pages, or flattens pages to images when hidden text is found |
| DOCX / XLSX / PPTX | properties, company/manager, comments, tracked changes, hidden text, hidden sheets/rows, speaker notes, rsids, canaries, EXIF in embedded photos | everything except hidden sheets/rows |
| MP4 / MOV | GPS, device make/model, artist | removes udta/meta/uuid boxes and repairs chunk offsets; the video stream is untouched |
| MP3 / FLAC / WAV | ID3v1/v2, APEv2, Vorbis comments, cover art, RIFF INFO, broadcast metadata | tags removed (MP3/FLAC/WAV); OGG is scanned only |
| TTF / OTF / WOFF | designer, manufacturer, unique ID, URLs, DSIG | sfnt rebuilt with essential name records only; WOFF/WOFF2 scanned |
| Text | zero-width / tag-character / homoglyph watermarks | yes |

Visual checks (faces, plates, OCR of screenshots, printer dots, camera fingerprint) need the Python tool. Run `unredact.tools web` locally and use **Deep scan** on a report.

## Layout

- `engine/`: scanners and cleaners (pdf.js, pdf-lib, JSZip, exifr in `vendor/`)
- `background.js`: context menu, registers content scripts for enabled sites, starts the offscreen engine
- `offscreen/`: hosts the engine for content scripts
- `content/shim.js` (page world): makes detached `<input type=file>` visible to the interceptor
- `content/intercept.js`: holds back picker/drop/paste uploads and shows the toast
- `report/`, `popup/`, `options/`: UI
- `batch/`: multi-file dropzone that scans, cleans and packs everything into one `.zip` with a receipt
