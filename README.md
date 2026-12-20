<div align="center">

# 🕵️ unredact.tools

### See what your files give away before someone else does. Then scrub it.

[![tests](https://github.com/legitbizXYZ/unredact.tools/actions/workflows/tests.yml/badge.svg)](https://github.com/legitbizXYZ/unredact.tools/actions/workflows/tests.yml)
[![PyPI](https://img.shields.io/pypi/v/unredact-tools?color=10b981&labelColor=050505&logo=pypi&logoColor=10b981)](https://pypi.org/project/unredact-tools/)
[![AUR](https://img.shields.io/aur/version/unredact-tools?color=10b981&labelColor=050505)](https://aur.archlinux.org/packages/unredact-tools)
![python](https://img.shields.io/badge/python-3.10%2B-3776AB?logo=python&logoColor=white)
![local-first](https://img.shields.io/badge/runs-100%25%20local-2ea44f)
![formats](https://img.shields.io/badge/formats-images%20%20PDF%20%20office%20%20media%20%20text-6f42c1)
![version](https://img.shields.io/badge/version-0.2.0-555)

[**Install**](#-install) · [**Usage**](#-usage) · [**Tor**](#-tor-onion-service) · [**What it detects**](#-what-it-detects) · [**How sanitizing works**](#-how-sanitizing-works) · [**Roadmap**](#-roadmap)

<sub>Local-first OPSEC for files: metadata, hidden content, redactions, pixels, prints and shadows.</sub>

<br>

<img width="820" alt="unredact.tools demo: scanning a photo and a court filing, catching a failed redaction, sanitizing, and re-scanning clean" src="docs/demo.gif" />

</div>

---

## Why

People publish sensitive files thinking they are safe. They aren't.

| Scenario | What goes wrong |
| :--- | :--- |
| **2019** | EU Police land-use PDF | **Black boxes** placed over text without deleting the text beneath; journalists copy-pasted it right out |
| **2021** | DOJ filing in high-profile court case | PDF **bookmarks and outline hidden text** retained classified witness names |
| **2023** | Leaked military slides | **EXIF metadata** embedded exact GPS coordinates, camera serial number, and timestamp |
| **2024** | Corporate earnings report | **Cropped image** in a slide still contained the full uncropped original inside the file structure |
| **2024** | Whistleblower photo | **AI vision check** extracted room reflection, weather, and camera angle to pinpoint location |
| **2019** | Paul Manafort's lawyers file a redacted PDF | Black boxes drawn **over** text that was still there; reporters copied it out within minutes |
| **Always** | Everyday Office and PDF files | Tracked changes, comments, author usernames, and every incrementally saved earlier version |

Good tools exist (ExifTool, mat2, Dangerzone), but each one does a single job, and none of them **explains the risk**.
`unredact.tools` combines detection, explanation, and sanitizing in one command.

---

## 📦 Install

**Package managers (Homebrew, PyPI, Arch Linux AUR):**

```bash
# Homebrew (macOS / Linux — auto-installs tesseract & ffmpeg)
brew install legitbizXYZ/tap/unredact-tools

# PyPI (pip / uv)
pip install unredact-tools            # CLI (metadata, PDFs, Office, text)
pip install "unredact-tools[all]"     # + HEIC, OCR/vision, web UI, geo
uv tool install unredact-tools

# Arch Linux (AUR)
yay -S unredact-tools
```

**One line** (macOS and Linux: Homebrew, apt, dnf, pacman, zypper, apk):

```bash
curl -fsSL https://raw.githubusercontent.com/legitbizXYZ/unredact.tools/main/install.sh | bash
```

The installer finds Python 3.10+, installs `tesseract` and `ffmpeg` (it asks first), and puts everything in its own virtualenv under `~/.local/share/unredact.tools`. Nothing touches your system Python. It links `unredact.tools`, `unredact` and `unredact-file` into `~/.local/bin`, then checks which features are working.

```bash
curl -fsSL .../install.sh | bash -s -- --with-ai      # + Ollama and the vision model for --scene / sun --auto
curl -fsSL .../install.sh | bash -s -- --minimal      # metadata only, no OCR/vision
curl -fsSL .../install.sh | bash -s -- --uninstall
```

Re-running it updates to the latest version. The installer is tested on clean Ubuntu and macOS machines in CI on every push.

**From source:**

```bash
git clone https://github.com/legitbizXYZ/unredact.tools
cd unredact.tools
pip install -e ".[all]"         # or just `pip install -e .` for metadata-only
brew install tesseract ffmpeg   # apt install tesseract-ocr ffmpeg on Linux
```

This installs three equivalent commands: **`unredact.tools`**, the short **`unredact`**, and the legacy `unredact-file`.

## 🌐 Chrome Extension
[](https://github.com/legitbizXYZ/unredact.tools#%EF%B8%8F-supported-formats)

Run local-first OPSEC checks directly inside your browser. The companion extension brings `unredact.tools` to your web workflow—inspecting downloads, shared attachments, and web uploads before they leave your device.

* **Instant File Scanning:** Drag-and-drop or right-click any file in your browser to scan for GPS coordinates, hidden metadata, and failed redactions.
* **One-Click Sanitization:** Automatically clean images, PDFs, and Office documents before submitting forms or uploading to cloud storage.
* **100% Local Processing:** Powered by WebAssembly (WASM), your files never touch an external server—everything executes locally within your browser tab.

### Installation & Usage
Install the extension directly from the [Chrome Web Store](https://chromewebstore.google.com/detail/ipjgdfniodlnhmnbbgcepnkckhddengj?utm_source=item-share-cb).

<details>
<summary><b>Optional extras</b></summary>

| Extra | Command | Adds |
|---|---|---|
| HEIC / HEIF | `pip install "unredact-tools[heic]"` | iPhone photos |
| Audio / video | `brew install ffmpeg` · `apt install ffmpeg` | MP4, MOV, MKV, MP3, FLAC… |
| **Visual checks** | `pip install "unredact-tools[vision]"` + `brew install tesseract` · `apt install tesseract-ocr` | OCR, QR/barcodes, plates, faces, pixelation, printer dots, camera ID |
| AI scene review *(optional)* | [Ollama](https://ollama.com) + `ollama pull qwen3-vl:8b` | `scan --scene`: reflections, landmarks, regional clues |
| Web app | `pip install "unredact-tools[web]"` | `unredact.tools web`: drag-and-drop UI in the browser |
| City odds | `pip install "unredact-tools[geo]"` | offline city list for `sun`'s where-people-live breakdown |
| Everything | `pip install "unredact-tools[all]"` | all of the above |
| Dev / tests | `pip install -e ".[dev]"` | pytest + leaky-fixture generators |

</details>

---

## 🚀 Usage

### Scan

```bash
unredact.tools scan photo.jpg                 # human-readable report
unredact.tools scan *.pdf *.docx               # many files at once
unredact.tools scan memo.docx --extract ./loot # save recovered artifacts
unredact.tools scan filing.pdf --json          # machine-readable
unredact.tools scan photo.jpg --all            # include info-level findings
```

See what `unredact.tools` catches:

* **Hidden text & failed redactions:** Black boxes drawn *over* text without deleting the text layer beneath, text hidden off-canvas or outside print boundaries, font subsetting leaks.
* **EXIF & structural metadata:** GPS coordinates, camera serials, author usernames, edit history, software versions, creation/modification timestamps.
* **Embedded & cropped content:** Original high-res images inside low-res thumbnails, cropped regions stored full-size inside the container, embedded original attachments.
* **Incremental saves & revisions:** Past versions stored inside PDFs and Office docs (`.docx`, `.xlsx`, `.pptx`), tracked changes, deleted comments, author notes.
* **Visual & pixel-level artifacts:** Font anomalies, color-matched redacted text, blurred/pixelated sensitive regions, hidden layers, printer tracking dots (MIC), watermarks.

---

## 🔮 Sanitizing

```bash
unredact.tools clean photo.jpg                # strips EXIF, scrubs hidden layers
unredact.tools clean memo.pdf --output safe.pdf # writes cleaned copy
unredact.tools clean filing.pdf --rasterize   # flattens PDF to pure images (lossy, max safety)
```

Printer tracking dots are removed automatically. When a leak survives, `sanitize` tells you which flag fixes it:

```console
$ unredact.tools sanitize screenshot.png
  leaks: 9 before -> 9 after
  remaining [CRITICAL] Boarding pass barcode (Aztec): DOE, JANE - booking ABC123 ...
  hint: re-run with --redact-codes --redact-text
```

### Camera ID (sensor fingerprint)

Every camera sensor leaves a unique, fixed noise pattern (PRNU) in its photos. It survives metadata stripping and JPEG compression, and it can link an "anonymous" photo back to your phone. Check whether yours can be linked, then break the link:

```bash
unredact.tools camera-id build my_phone/*.jpg -o myphone.npz     # fingerprint from 10-30 photos
unredact.tools camera-id match myphone.npz anonymous_post.jpg     # z-score vs. chance
unredact.tools camera-id compare known.jpg suspect1.jpg           # quick 1-to-1 check
unredact.tools sanitize anonymous_post.jpg --desync               # imperceptible resample + crop
```

```console
  camA_test.jpg: same camera (strong match)  (z=129.3, corr=0.134)
  camB_test.jpg: no match  (z=-0.6)
  camA_test.clean.jpg (--desync): no match  (z=-1.1)
```

> [!NOTE]
> The original file is **never modified**. Every output is re-scanned automatically, and anything that survived is listed.

### Sun & shadow geolocation

The sun's height and direction at a given moment depend only on where you are. A photo's timestamp plus one measurable shadow narrows down where it was taken, with no GPS required. This is the technique Bellingcat and other OSINT investigators use by hand.

```bash
unredact.tools sun --photo beach.jpg --shadow-ratio 1:1.8                 # time from EXIF
unredact.tools sun --time 2026-11-10T14:30-05:00 --shadow-ratio 1:2.38 --shadow-bearing 37
unredact.tools sun --time 2026-11-10T14:30-05:00 --where 41.10,-80.65     # what shadows should look like there
```

```console
  sun elevation from the shadow: 22.8°
  best match: 41.25, -80.75  (candidate area ~666 x 876 km)
```

**Measure the shadow in the photo, with odds.** You don't have to measure anything by hand. Mark an object's base, its top and its shadow's tip, and the tool corrects for perspective and reports how likely each place is:

```bash
unredact.tools sun --picker street.jpg     # writes a click-to-mark page, gives you the command
unredact.tools sun --photo street.jpg --object 1267,1693,1221,944,1666,1465 --horizon 1051,1102,2927,1053
unredact.tools sun --photo street.jpg --auto          # a vision model marks the points (local Ollama)
```

```console
  sun elevation: 22.8° ± 1.7°  (3 object(s): 22.8°, 22.8°, 22.8°; camera tilt from horizon you marked)
  95% of the probability: a band ~735 km wide, 8.9 million km² in total

  WHERE (weighted by where people live)
      77% ███████████████░░░░░ United States
      11% ██░░░░░░░░░░░░░░░░░░ Canada
  most likely areas (city + 150 km)
      18% ████░░░░░░░░░░░░░░░░ New York City, NY
      14% ███░░░░░░░░░░░░░░░░░ Washington, DC

  77% chance this photo was taken in United States; 18% near New York City
```

How the odds are made:

- **Camera tilt** comes from a horizon you mark, from straight vertical edges in the photo (vanishing-point RANSAC), or from the objects themselves. Focal length comes from EXIF.
- **Error bars** come from 3,000 simulated re-measurements with realistic noise: point placement, focal length, camera tilt, objects that lean, ground that slopes.
- **Places** are scored by how well the sun there matches the measurement, then weighted by the photo's time-zone band and by population (an offline list of ~34,000 cities), on the assumption that photos are taken where people live.
- **A compass heading** (EXIF `GPSImgDirection` or `--heading`) narrows the ring toward one area. Without it, a single shadow can't give a point, and the output says so.
- **Two photos beat one.** Measure two photos of the same place taken hours apart, `--save` each, then `sun --combine a.json b.json`. Each shadow gives its own ring and the place must lie where they cross. In a simulated test this cut the 95% region from 8.9 to 1.1 million km² and centred it on the true city.
- **Checking the meter:** on photos that still have GPS, the tool prints how far off it was. `--log results.jsonl` records each result, and `sun --report results.jsonl` tells you whether the 95% ranges really contain the truth 95% of the time.

The older manual inputs still work. Without a shadow bearing you get a circle of possible places, narrowed to the photo's time zone. Adding the bearing narrows it to one area. `--geojson` writes every candidate point for a map. `scan` flags photos whose EXIF time includes a time zone, since that's what makes this attack possible.

### Printer tracking dots, decoded

Color laser printers hide a faint yellow dot grid on every page. When a scan carries the **Xerox DocuColor** pattern (the one the EFF reverse-engineered in 2005), `scan` decodes it: **printer serial number and the date and time it was printed**. Parity correction fixes single misread dots, and every copy of the grid on the page votes on the result. Other brands' patterns are still detected, extracted and removed, but they haven't been publicly decoded.

```console
  [CRITICAL] Printer tracking dots DECODED (Xerox DocuColor)
             Printer serial number 21052857, printed 2026-11-12 13:45 (printer clock, often UTC).
             70/70 copies of the pattern agree; parity OK.
```

### Help & OPSEC tips

```bash
unredact.tools --help        # banner, commands, examples, plus a rotating OPSEC tip
unredact.tools tip           # one random tip
unredact.tools tip --all     # all 40
```

Colors follow your terminal: they're off automatically when piped, and `NO_COLOR` / `--no-color` are respected.

### Use it as a CI gate

The exit code is `0` when nothing high or critical is found and `2` when something is, so you can block a release that would publish leaky files:

```yaml
- run: pip install unredact-tools
- run: unredact.tools scan public/**/*.{pdf,jpg,png,docx} --no-color
```

---

## 🌐 Web app

The same scan and sanitize, in a browser: drop files, read the **"what this file gives away"** report, download recovered artifacts, pick visual-redaction options, and download the clean copy.

```bash
pip install "unredact-tools[web,vision]"
unredact.tools web                 # http://127.0.0.1:8000
```

Or with Docker (ffmpeg, tesseract and every extra included):

```bash
docker build -t unredact .
docker run --rm -p 127.0.0.1:8000:8000 unredact
```

- Each upload goes to a private temp folder that is **deleted before the response is sent**. Nothing is stored, filenames are never logged, and access logging is off.
- Strict CSP (no third-party scripts, fonts or trackers), `no-store` caching, `no-referrer`.
- Options it suggests come from the scan: a photo with a readable plate gets "Black out license plates" pre-ticked. If something survives sanitizing, the fix is turned on for the next run.
- Env: `UNREDACT_MAX_MB` (upload limit, default 50) and `UNREDACT_WORKERS` (concurrent jobs, default 2).

> [!IMPORTANT]
> Run it on your own machine for sensitive files. A hosted instance means uploading the file to someone else's server, which is exactly what this tool warns you about. If you do host it, put it behind HTTPS.

---

## 🧅 Tor onion service

The scanner is also served as a Tor hidden service, behind a front end built for exactly this threat model: **no JavaScript, no cookies, no external assets** — one self-contained HTML page per request, sized for slow circuits, readable in `w3m` and `lynx`.

* <http://unred42id7l3elhrlj2oveau3vg2osq2w3qzguj4ajxrg3vycohoueyd.onion/> — primary
* <http://6ct7gmlmwzrih3yhn2fqhtj4lbhfllkhssk3p6z6dt2cax3ppv4wclid.onion/> — legacy mirror

The clearnet site sends an `Onion-Location` header, so Tor Browser offers the onion automatically. Front-end source: [unredact-onion](https://github.com/NPCmillionaire/unredact-onion); spare vanity keys for future mirrors are documented there.

---

## 🧠 What it detects

- [x] CLI core, EXIF scrubbing, basic PDF/Office inspection
- [x] Chrome companion extension (WASM)
- [ ] Automated CI/CD action for repository file security checks
- [ ] Desktop GUI wrapper (Electron / Tauri)
- [ ] Expanded AI vision heuristics for ambient location leaks

---

## 📜 License

MIT License. See [LICENSE](LICENSE) for details.

---

## More from [`legit{biz} —research`](https://research.legitbiz.xyz)

| Type | Scan | Sanitize | Needs |
|---|:-:|:-:|---|
| JPEG · PNG · WebP · TIFF · GIF · BMP | ✅ | ✅ | |
| HEIC · HEIF · AVIF | ✅ | ✅ → JPEG | `pillow-heif` |
| PDF | ✅ | ✅ | |
| DOCX · XLSX · PPTX (+ macro variants) | ✅ | ✅ | |
| MP4 · MOV · M4A · MKV · WebM · MP3 · FLAC · WAV | ✅ | ✅ | `ffmpeg` |
| Plain text (txt · md · csv · json…) | ✅ | ✅ | |
| ZIP | ✅ names + comment | ❌ | |
| ODT · ODS · camera RAW | 🗺️ | 🗺️ | |

---

## 🏗️ Architecture

<details>
<summary><b>Module layout</b></summary>

```
unredact_tools/
├── cli.py        scan / sanitize commands, report rendering, exit codes
├── scanner.py    magic-byte type detection → dispatch
├── model.py      Report · Finding · Artifact · "facts" for the summary
├── common.py     username/host/email/IP detectors · canary-trap text analysis
├── xmp.py        generic XMP packet walker
├── image.py      EXIF/GPS/IPTC/XMP/thumbnail/trailer analysis + pixel-rebuild sanitizer
├── pdf.py        redaction checks, revisions, hidden text, JS · raster/text sanitize
├── office.py     OOXML part-level analysis + package rewriter
├── media.py      ffprobe / ffmpeg wrapper
├── vision.py     OCR · QR/barcodes · plates · faces · pixelation · printer dots · PRNU
├── printerdots.py  DocuColor tracking-dot extraction + decoding
├── sun.py        NOAA solar position · shadow geolocation
├── shadow.py     perspective-corrected shadow measurement · Monte Carlo odds · picker
├── scene.py      opt-in AI scene review (Ollama / Anthropic)
├── web/          FastAPI app + static UI (`unredact.tools web`)
├── banner.py     help banner + OPSEC tip box
└── tips.py       rotating OPSEC advice
```

</details>

**Design principles**

- 🔒 **Local-first.** Nothing leaves your machine. A privacy tool that makes you upload the file defeats its own purpose.
- 💬 **Explain, don't just list.** Every finding is translated into what an adversary learns from it.
- 🧱 **Rebuild, don't patch.** Sanitizers build new files from visible content.
- ✅ **Prove it.** Every sanitize re-runs the scanner on its own output.
- 🪆 **Recursive.** An image inside a Word document inside a PDF attachment gets the same scrutiny as a standalone file.

---

## ⚠️ Limitations

> [!WARNING]
> **AI scene review is a second opinion, not ground truth.** Vision models miss things and occasionally invent them. Treat `--scene` findings as leads to check, and keep the deterministic detectors as the baseline.

- **PRNU survives a normal `sanitize`.** Only `--desync` breaks it. `camera-id` needs full-resolution, uncropped originals to match.
- **OCR is English-first and tuned for screenshots and documents.** Handwriting, stylized fonts and text in natural scenes are often missed.
- **Printer-dot decoding covers Xerox DocuColor only.** Other brands' grids are detected and removed but not interpreted. Invisible (non-yellow) schemes aren't detected.
- **License-plate detection is classical computer vision + OCR.** It works on clear, roughly frontal plates; small, angled or dirty plates in busy street scenes can be missed.
- **Sun geolocation is only as good as the shadow measurement.** About 1° of error moves the answer by roughly 100 km.
- **Raster PDF mode loses text selection and accessibility.** Use `--pdf-mode text` if you need them.
- **Excel sanitize removes comment VML**, which also removes legacy form controls.
- **Encrypted PDFs** are reported but not analyzed.
- **Detection is heuristic.** An unusual redaction (a dark pattern fill, a clipping-path trick) could be missed.

---

## 🗺️ Roadmap

- [x] Layer 1: hard metadata across images, PDF, Office, and media
- [x] Layer 2: failed redactions, revisions, tracked changes, hidden content
- [x] Layer 4: text canaries, rsids, phone-home objects
- [x] Self-verifying `sanitize`
- [x] Layer 2: reversible-pixelation detection · OCR of sensitive text in images
- [x] Layer 3: QR / barcode decoding + boarding-pass parsing · face detection
- [x] Layer 4: printer tracking dots (detect + remove) · PRNU camera ID + `--desync`
- [x] Visual sanitizing: `--blur-faces`, `--redact-codes`, `--redact-text`, `--redact-region`
- [x] Layer 3: AI scene review (`--scene`) · sun-angle geolocation (`sun`) · license plates
- [x] Printer-dot decoding (Xerox DocuColor: serial number + print time)
- [x] Shadow measurement from marked or model-found points, with Monte Carlo odds and a calibration report
- [ ] Dedicated object-shadow pairing model for `--auto` (instance shadow detection) and a neural horizon estimator
- [ ] Decoders for other printer dot layouts (Canon, HP, Epson; see DEDA's research)
- [ ] ODF and camera RAW support
- [x] Web app (`unredact.tools web`, Docker image)
- [ ] Browser/WASM version on unredact.tools (files never leave the device)
- [ ] unredact.me integration to cross-reference serials, usernames, and document IDs
- [ ] Batch API for newsrooms and law firms

---

## 🧪 Development

```bash
pip install -e ".[dev]"
pytest -q
```

`tests/make_fixtures.py` generates **deliberately leaky** files: a GPS-tagged photo with an uncropped thumbnail and appended video, a court-style PDF with a failed redaction and an earlier revision, a Word memo with deleted tracked changes and canary characters, a spreadsheet with a hidden sheet, a deck with speaker notes, a watermarked text file, and a GPS-tagged MP4. The tests assert that **every fixture leaks before sanitizing and leaks nothing after.**

To see it in action:

```bash
python tests/make_fixtures.py ./demo
unredact.tools scan ./demo/* --extract ./demo/loot
```

---

## 📚 Prior art

| Tool | Focus |
|---|---|
| [ExifTool](https://exiftool.org) | The reference metadata reader/writer |
| [mat2](https://0xacab.org/jvoisin/mat2) | Metadata removal, Tails/Tor ecosystem |
| [Dangerzone](https://dangerzone.rocks) | Untrusted documents → safe pixel-only PDFs |
| [Depix](https://github.com/spipm/Depix) | Recovers text from pixelated screenshots (the attack Layer 2 will warn about) |
| [x-ray](https://github.com/freelawproject/x-ray) | Free Law Project's bad-redaction finder for court PDFs |
| [DEDA](https://github.com/dfd-tud/deda) | TU Dresden's printer-tracking-dot extraction and anonymisation |
| [YuNet](https://github.com/opencv/opencv_zoo/tree/main/models/face_detection_yunet) | Face detector bundled for `--blur-faces` (MIT) |
| [EFF DocuColor guide](https://w2.eff.org/Privacy/printers/docucolor/) | The 2005 decoding of Xerox tracking dots that `printerdots.py` implements |
| [SunCalc](https://www.suncalc.org) | The manual tool investigators use for shadow geolocation |

---

## More from [`legit{biz} —research`](https://research.legitbiz.xyz)

| Tool | What it does | Install |
|---|---|---|
| **[doxxx](https://github.com/legitbizXYZ/doxxx)** | Local-first username, email & phone OSINT CLI + MCP server (3,158 modules, 5-hop pivots) | `uv tool install doxxx` · `brew install legitbizXYZ/tap/doxxx` · `yay -S doxxx` |
| **[govint](https://github.com/legitbizXYZ/govint)** | Public-records OSINT across 20 US databases into one entity graph & sourced dossier | `uv tool install govint` · `brew install legitbizXYZ/tap/govint` · `yay -S govint` |
| **[keyhound](https://github.com/legitbizXYZ/keyhound)** | Parallel Rust TUI & scanner for secrets, PII & cards across trees, git, archives & mail | `cargo install --git https://github.com/legitbizXYZ/keyhound` · `yay -S keyhound` · `pacman -S keyhound` |
| **[bettertui](https://github.com/legitbizXYZ/bettertui)** | Textual TUI & local web dashboard driving `bettercap` over its REST/WebSocket API | `uv tool install bettercaptui` · `brew install legitbizXYZ/tap/bettertui` · `yay -S bettertui` |
| **[amass-wizard](https://github.com/legitbizXYZ/amass-wizard)** | Interactive OWASP Amass v5 configurator with key import & parallel 22-API validation | `brew install legitbizXYZ/tap/amass-wizard` · `yay -S amass-wizard` |
| **[hydra-onion](https://github.com/legitbizXYZ/hydra-onion)** | Hardened loopback-only Tor v3 onion service wrapper with x25519 client auth | `git clone https://github.com/legitbizXYZ/hydra-onion` |

---

<div align="center">

**[unredact.tools](https://unredact.tools)** · [PyPI](https://pypi.org/project/unredact-tools/) · [AUR](https://aur.archlinux.org/packages/unredact-tools) · built by [legit{biz} —research](https://github.com/legitbizXYZ) · [research.legitbiz.xyz](https://research.legitbiz.xyz)

<sub>Know what you're sharing.</sub>

</div>
