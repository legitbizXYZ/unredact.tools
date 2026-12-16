# unredact.tools

**Share files without fear: find hidden GPS, names and failed redactions in 5 file types.**

That photo has the GPS coordinates of your front door. That PDF still holds the text under its black boxes, and every version saved before the final one. `unredact.tools` shows you exactly what a file gives away, explains why it matters, then writes a scrubbed copy and re-scans it to prove the leak is gone. Everything runs on your machine.

```bash
pip install unredact-tools
unredact scan photo.jpg filing.pdf
```

<img width="820" alt="unredact.tools scanning a photo and a court filing, catching a failed redaction, sanitizing, and re-scanning clean" src="https://raw.githubusercontent.com/legitbizXYZ/unredact.tools/main/docs/demo.gif" />

## What it finds

| File | What leaks |
| --- | --- |
| **Photos** (JPEG, PNG, WebP, TIFF, HEIC) | GPS coordinates, device serial numbers, capture times, embedded thumbnails of the uncropped original, motion-photo video |
| **PDFs** | Failed redactions (black boxes over text that is still there), every earlier saved version, hidden text, comments, attachments, author names |
| **Word, Excel, PowerPoint** | Deleted tracked changes, comments, author and editor usernames, embedded files |
| **Audio and video** | Recording location, device and software tags (with ffmpeg installed) |
| **Text** | Zero-width characters and other invisible marks used to trace who leaked a copy |

Images are also checked pixel by pixel: readable sensitive text (OCR), QR codes and boarding passes, license plates, faces, pixelation that can be reversed, and printer tracking dots, decoded when possible.

## Scrub it, then prove it

```bash
unredact sanitize filing.pdf               # writes filing.clean.pdf, then re-scans it
unredact sanitize photo.jpg --visual       # also blurs faces, blacks out codes, text and plates
unredact sanitize photo.jpg --desync       # also breaks the camera sensor fingerprint
```

`sanitize` rebuilds each file from its visible content only and writes `<name>.clean.<ext>` next to the original. It then scans the copy and reports anything that survived. The original is never modified. PDFs are rebuilt as images by default, so nothing hidden under the page can come along (`--pdf-mode text` keeps text selectable).

## Beyond metadata

- **Camera fingerprinting.** Every camera sensor leaves a fixed noise pattern that survives metadata stripping and JPEG compression, and it can link an "anonymous" photo to your other photos. `unredact camera-id compare known.jpg anonymous.jpg` checks whether yours can be linked; `sanitize --desync` breaks the link.
- **Shadow geolocation.** A capture time plus the angle of one shadow narrows down where on Earth a photo was taken, no GPS needed. `unredact sun --photo photo.jpg --picker marks.html` writes a page where you click an object and its shadow to measure it.
- **AI scene review (optional).** `scan --scene` asks a local Ollama vision model about reflections, landmarks and regional clues. Nothing leaves your machine unless you choose `--scene anthropic`.

## Useful flags

```bash
unredact scan *.pdf *.docx                 # many files at once
unredact scan filing.pdf --json            # machine-readable output
unredact scan memo.docx --extract ./loot   # save recovered thumbnails, old revisions, attachments
unredact scan photo.jpg --fast             # metadata only, skip the visual checks
unredact tip                               # a random OPSEC tip
```

The same tool installs as `unredact.tools`, `unredact` and the legacy `unredact-file`.

## Install options

Python 3.10 or newer, on macOS or Linux.

| Install | Adds |
| --- | --- |
| `pip install unredact-tools` | Metadata, redaction and hidden-content checks for every file type |
| `pip install "unredact-tools[vision]"` | OCR, QR codes, plates, faces, pixelation, printer dots, camera fingerprinting (also install `tesseract`) |
| `pip install "unredact-tools[heic]"` | iPhone HEIC/HEIF photos |
| `pip install "unredact-tools[geo]"` | Offline city list for `sun`'s where-people-live odds |
| `pip install "unredact-tools[all]"` | All of the above |

Audio and video checks need `ffmpeg` on your `PATH`. `pipx install unredact-tools` and `uv tool install unredact-tools` work too.

One-line installer that also sets up `tesseract` and `ffmpeg` (it asks first):

```bash
curl -fsSL https://raw.githubusercontent.com/legitbizXYZ/unredact.tools/main/install.sh | bash
```

## Also in your browser

The [unredact.tools Chrome extension](https://chromewebstore.google.com/detail/ipjgdfniodlnhmnbbgcepnkckhddengj) runs the same local-first checks on files before you upload or send them.

## Links

- Guides: <https://unredact.tools/guides>
- Source and issues: <https://github.com/legitbizXYZ/unredact.tools>
- Release notes: <https://github.com/legitbizXYZ/unredact.tools/releases>

MIT licensed. Built by [legit{biz} —research](https://research.legitbiz.xyz). The bundled YuNet face-detection model is MIT licensed by Shiqi Yu.
