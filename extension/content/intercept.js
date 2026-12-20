// "Clean before send": holds back file uploads (picker, drag-and-drop, pasted files) on protected
// sites, scans them locally, and lets the person choose to upload a cleaned copy or the original.
(() => {
  if (window.__unredactIntercept) return;
  window.__unredactIntercept = true;

  const SUPPORTED = /\.(jpe?g|png|webp|gif|tiff?|heic|heif|pdf|docx|docm|xlsx|xlsm|pptx|pptm|txt|md|csv|tsv|json|mp4|m4v|mov|3gp|m4a|mp3|flac|wav|ogg|oga|opus|ttf|otf|woff2?|ttc)$/i;
  // Pasted images often have no filename, only a MIME type, so trust either one.
  const MIME_OK = /^(image\/(jpeg|png|webp|gif|tiff|heic|heif)|application\/pdf|application\/(vnd\.openxmlformats-officedocument|vnd\.ms-|msword|rtf)|text\/|video\/|audio\/|font\/|application\/(x-)?font)/i;
  const released = new WeakSet(); // events we re-dispatched ourselves
  const pending = new WeakSet(); // inputs currently being checked
  let cfg = { minSeverity: "medium", autoClean: false, maxMB: 25, quietWhenClean: false };
  const loadCfg = () => chrome.storage.sync.get(cfg).then((s) => (cfg = { ...cfg, ...s })).catch(() => {});
  loadCfg();
  // Per-site behavior ("warn" | "auto" | "off") is resolved by the service worker, which owns the
  // settings module; content scripts can't import it directly.
  let mode = "warn";
  const loadMode = () => chrome.runtime.sendMessage({ op: "siteMode" }).then((r) => { mode = r?.mode || "warn"; }).catch(() => {});
  loadMode();
  chrome.storage.onChanged.addListener((_c, area) => { if (area !== "sync") return; loadCfg(); loadMode(); });

  // Tell the service worker that leaks were stopped (upload blocked or cleaned) so it can
  // update the running total and the toolbar badge.
  const reportStats = (removed, uploads) => {
    if (!(removed > 0)) return;
    chrome.runtime.sendMessage({ op: "stats", removed, uploads }).catch(() => {});
  };

  const checkable = (f) => f.size <= cfg.maxMB * 1048576 && (SUPPORTED.test(f.name) || MIME_OK.test(f.type));
  const relevant = (files) => files.some(checkable);

  // ---------------------------------------------------------------- file picker
  // composedPath() hides nodes inside *closed* shadow roots, so the event looks like it came from
  // the host element. Look inside the host for the file input whose selection just changed.
  const lastFiles = new WeakMap();
  const isFileInput = (n) => n instanceof HTMLInputElement && n.type === "file";
  function findInShadow(host, depth = 0) {
    const sr = chrome.dom?.openOrClosedShadowRoot?.(host) || host.shadowRoot;
    if (!sr || depth > 6) return null;
    for (const n of sr.querySelectorAll("*")) {
      if (isFileInput(n) && n.files?.length && lastFiles.get(n) !== n.files) return n;
      const inner = findInShadow(n, depth + 1);
      if (inner) return inner;
    }
    return null;
  }
  function onInput(e) {
    if (released.has(e)) return;
    let el = e.composedPath()[0];
    if (!isFileInput(el) && el instanceof Element) el = findInShadow(el) || el;
    if (!isFileInput(el)) return;
    lastFiles.set(el, el.files);
    if (pending.has(el)) { e.stopImmediatePropagation(); return; }
    const files = [...(el.files || [])];
    if (!files.length || !relevant(files)) return;
    e.stopImmediatePropagation();
    pending.add(el);
    // "change" isn't composed: inside a shadow root it never reaches window, so stop it at the root
    const root = el.getRootNode();
    const stopper = (ev) => { if (!released.has(ev) && ev.composedPath()[0] === el && pending.has(el)) ev.stopImmediatePropagation(); };
    if (root !== document) root.addEventListener("change", stopper, true);
    check(files, (out) => {
      pending.delete(el);
      if (root !== document) root.removeEventListener("change", stopper, true);
      if (!out) { try { el.value = ""; } catch {} return; }
      if (out !== files) {
        const dt = new DataTransfer();
        out.forEach((f) => dt.items.add(f));
        el.files = dt.files;
      }
      for (const [type, composed] of [["input", true], ["change", false]]) {
        const ev = new Event(type, { bubbles: true, composed });
        released.add(ev);
        el.dispatchEvent(ev);
      }
    });
  }
  window.addEventListener("input", onInput, true);
  window.addEventListener("change", onInput, true);

  // ---------------------------------------------------------------- drag and drop
  window.addEventListener("drop", (e) => {
    if (released.has(e)) return;
    const dt = e.dataTransfer;
    if (!dt || !dt.types.includes("Files")) return;
    if ([...dt.items].some((i) => i.webkitGetAsEntry?.()?.isDirectory)) return; // folders: leave alone
    const files = [...dt.files];
    if (!files.length || !relevant(files)) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    const target = e.composedPath()[0];
    const init = { bubbles: true, cancelable: true, composed: true, clientX: e.clientX, clientY: e.clientY,
      screenX: e.screenX, screenY: e.screenY, shiftKey: e.shiftKey, ctrlKey: e.ctrlKey, altKey: e.altKey, metaKey: e.metaKey };
    const where = () => (target.isConnected ? target : document.elementFromPoint(e.clientX, e.clientY) || document.body);
    check(files, (out) => {
      const ndt = new DataTransfer();
      (out || []).forEach((f) => ndt.items.add(f));
      const seq = out ? ["dragenter", "dragover", "drop"] : ["dragleave"];
      for (const t of seq) {
        const ev = new DragEvent(t, { ...init, dataTransfer: ndt });
        released.add(ev);
        where().dispatchEvent(ev);
      }
    });
  }, true);

  // ---------------------------------------------------------------- clipboard paste
  // Screenshots and copied files arrive as a paste with file items, not through a picker.
  window.addEventListener("paste", (e) => {
    if (released.has(e)) return;
    const dt = e.clipboardData;
    if (!dt) return;
    const files = [...dt.files];
    if (!files.length || !relevant(files)) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    const target = e.composedPath()[0];
    const texts = [];
    for (const it of dt.items) if (it.kind === "string") texts.push([it.type, dt.getData(it.type)]);
    check(files, (out) => {
      if (!out) return; // cancelled: nothing is pasted
      const ndt = new DataTransfer();
      for (const [type, v] of texts) { try { ndt.setData(type, v); } catch { /* unsupported clipboard type */ } }
      out.forEach((f) => ndt.items.add(f));
      const ev = new ClipboardEvent("paste", { bubbles: true, cancelable: true, composed: true, clipboardData: ndt });
      released.add(ev);
      (target.isConnected ? target : document.activeElement || document.body).dispatchEvent(ev);
    });
  }, true);

  // ---------------------------------------------------------------- engine
  const send = (msg) => chrome.runtime.sendMessage(msg).then((r) => {
    if (r?.error) throw new Error(r.error);
    return r;
  });

  async function b64(file) {
    const u8 = new Uint8Array(await file.arrayBuffer());
    let s = "";
    for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000));
    return btoa(s);
  }
  function fromB64(s) {
    const bin = atob(s);
    const u8 = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
    return u8;
  }

  async function check(files, done) {
    if (mode === "off") return done(files); // site was switched off while this page stayed open
    let finished = false;
    const finish = (out) => { if (!finished) { finished = true; done(out); } };
    const t = toast();
    t.checking(files.length, () => { t.close(); finish(files); });

    try {
      const targets = files.map((f, i) => ({ f, i })).filter(({ f }) => checkable(f));
      await send({ op: "ensureEngine" });
      const payload = await Promise.all(targets.map(async ({ f }) => ({ name: f.name, type: f.type, b64: await b64(f) })));
      const { reports } = await send({ target: "engine", op: "scan", files: payload, min: cfg.minSeverity });
      if (finished) return;
      targets.forEach((tg, k) => (tg.report = reports[k]));
      const leaky = targets.filter((tg) => tg.report.leaks > 0);
      const ids = targets.map((tg) => tg.report.id);
      const release = () => send({ target: "engine", op: "release", ids }).catch(() => {});

      if (!leaky.length) {
        cfg.quietWhenClean ? t.close() : t.ok("No leaks found", `${targets.length} file${targets.length > 1 ? "s" : ""} checked locally.`);
        release();
        return finish(files);
      }

      const doClean = async () => {
        t.working("Cleaning…");
        const cleanable = leaky.filter((tg) => tg.report.cleanable);
        const { results } = await send({ target: "engine", op: "clean", ids: cleanable.map((tg) => tg.report.id), min: cfg.minSeverity });
        const out = [...files];
        let before = 0, after = 0;
        const failed = [];
        const MIME_EXT = { "image/jpeg": ".jpg", "image/png": ".png", "image/webp": ".webp", "application/pdf": ".pdf" };
        cleanable.forEach((tg, k) => {
          const r = results[k];
          before += tg.report.leaks;
          if (r.error) { failed.push(`${tg.f.name}: ${r.error}`); after += tg.report.leaks; return; }
          after += r.after.leaks;
          const mime = r.mime || tg.f.type;
          let name = tg.f.name;
          if (r.mime && r.mime !== tg.f.type && MIME_EXT[r.mime]) {
            name = name.replace(/\.[^.]+$/, "") + MIME_EXT[r.mime];
          }
          out[tg.i] = new File([fromB64(r.b64)], name, { type: mime, lastModified: Date.now() });
        });
        const skipped = leaky.filter((tg) => !tg.report.cleanable);
        skipped.forEach((tg) => { before += tg.report.leaks; after += tg.report.leaks; });
        release();
        finish(out);
        if (before > after) reportStats(before - after, 1);
        const extra = [...failed, ...skipped.map((tg) => `${tg.f.name}: ${tg.report.cleanNote || "can't be cleaned here"}`)];
        t.ok(after ? `Cleaned: ${before} → ${after} leaks` : `Cleaned: ${before} → 0 leaks`,
          after ? `Uploaded the cleaned copies. Still present: ${extra.join("; ") || "see report"}` : "Uploaded the cleaned copies.", !!after);
      };

      if (mode === "auto") return doClean().catch((e) => { t.error(e, () => finish(files), () => finish(null)); });

      const totalLeaks = leaky.reduce((a, tg) => a + tg.report.leaks, 0);
      t.leaks(leaky, {
        clean: () => doClean().catch((e) => t.error(e, () => finish(files), () => finish(null))),
        original: () => { t.close(); release(); finish(files); },
        cancel: () => { t.close(); release(); finish(null); reportStats(totalLeaks, 1); },
      });
    } catch (e) {
      if (!finished) t.error(e, () => { t.close(); finish(files); }, () => { t.close(); finish(null); });
    }
  }

  // ---------------------------------------------------------------- toast UI (closed shadow DOM)
  // Colors and type mirror extension/shared/ui.css; kept inline because the host page's styles can't reach in.
  const CSS = `
  :host { all: initial; }
  .box { position: fixed; right: 20px; bottom: 20px; z-index: 2147483647; width: min(400px, calc(100vw - 32px));
    background: #0c0c0e; color: #ededed; border: 1px solid #27272a; border-radius: 8px; overflow: hidden;
    box-shadow: 0 18px 50px rgba(0,0,0,.6), 0 0 0 1px rgba(0,0,0,.4);
    font: 13px/1.55 "JetBrains Mono", ui-monospace, "SF Mono", SFMono-Regular, Menlo, Consolas, monospace;
    -webkit-font-smoothing: antialiased; box-sizing: border-box; animation: in .18s ease-out; }
  .box *, .box *::before, .box *::after { box-sizing: border-box; }
  @keyframes in { from { transform: translateY(10px); opacity: 0; } }
  .bar { height: 2px; background: #27272a; position: relative; overflow: hidden; }
  .bar i { position: absolute; inset: 0; background: #34d399; transform-origin: left; }
  .scanning .bar i { width: 35%; box-shadow: 0 0 10px rgba(52,211,153,.8); animation: sweep 1.1s ease-in-out infinite alternate; }
  .warn .bar i { background: #f87171; box-shadow: 0 0 10px rgba(248,113,113,.7); }
  .good .bar i { box-shadow: 0 0 10px rgba(52,211,153,.7); }
  .timed .bar i { animation: drain var(--t) linear forwards; }
  @keyframes sweep { from { transform: translateX(-100%); } to { transform: translateX(285%); } }
  @keyframes drain { to { transform: scaleX(0); } }
  .in { padding: 12px 16px 14px; }
  .brand { font-size: 11.5px; color: #71717a; margin-bottom: 10px; display: flex; justify-content: space-between; align-items: center; gap: 8px; }
  .brand b { color: #f4f4f5; font-weight: 500; letter-spacing: -.02em; }
  .brand b i { color: #71717a; font-style: normal; font-weight: 400; } .brand b u { color: #34d399; text-decoration: none; }
  .brand .tag { flex: 1; }
  .x { all: unset; cursor: pointer; color: #71717a; font-size: 17px; line-height: 1; padding: 0 2px; }
  .x:hover { color: #f4f4f5; } .x:focus-visible { outline: 2px solid #34d399; outline-offset: 2px; }
  .title { font-weight: 600; font-size: 14px; color: #f4f4f5; margin: 0 0 3px; display: flex; align-items: center; gap: 8px; }
  .warn .title .n { color: #f87171; }
  .good .title { color: #34d399; }
  .ic { flex: none; width: 18px; height: 18px; border-radius: 4px; display: inline-grid; place-items: center; font-size: 12px; font-weight: 700; }
  .warn .ic { background: rgba(248,113,113,.14); color: #f87171; border: 1px solid rgba(248,113,113,.45); }
  .good .ic { background: rgba(16,185,129,.12); color: #34d399; border: 1px solid rgba(16,185,129,.45); }
  .muted { color: #a1a1aa; font-size: 12px; }
  .tags { color: #71717a; font-size: 11.5px; margin-bottom: 2px; }
  .files { margin: 10px 0 0; max-height: 220px; overflow: auto; border: 1px solid #18181b; border-radius: 6px; background: #050505; }
  .files::-webkit-scrollbar { width: 6px; } .files::-webkit-scrollbar-thumb { background: #27272a; border-radius: 3px; }
  details { padding: 8px 10px; } details + details { border-top: 1px solid #18181b; }
  summary { cursor: pointer; font-size: 12px; list-style: none; display: flex; gap: 8px; align-items: baseline; color: #f4f4f5; }
  summary::-webkit-details-marker { display: none; }
  summary::before { content: "▸"; color: #71717a; transition: transform .15s; display: inline-block; }
  details[open] > summary::before { transform: rotate(90deg); }
  summary .fn { flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  summary .c { color: #f87171; font-size: 11px; flex: none; }
  ul { margin: 8px 0 2px; padding: 0; list-style: none; }
  li { font-size: 12px; margin: 5px 0; display: grid; grid-template-columns: 54px 1fr; gap: 8px; align-items: start; }
  li b { color: #ededed; font-weight: 600; } li .d { color: #a1a1aa; overflow-wrap: anywhere; }
  .sev { font-weight: 600; font-size: 9.5px; line-height: 1; text-transform: uppercase; letter-spacing: .04em; padding: 3px 0; border-radius: 3px; border: 1px solid currentColor; text-align: center; margin-top: 1px; }
  .sev.critical { background: #dc2626; border-color: #dc2626; color: #fff; } .sev.high { color: #f87171; }
  .sev.medium { color: #fbbf24; } .sev.low { color: #38bdf8; }
  .note { font-size: 11.5px; color: #71717a; margin-top: 6px; } .note.bad { color: #fbbf24; }
  .row { display: flex; gap: 8px; margin-top: 12px; flex-wrap: wrap; align-items: center; }
  button.b { all: unset; box-sizing: border-box; cursor: pointer; border-radius: 6px; padding: 8px 12px; font-weight: 600; font-size: 12.5px; text-align: center; white-space: nowrap;
    transition: background-color .2s, border-color .2s, box-shadow .2s, color .2s; }
  button.b:focus-visible { outline: 2px solid #34d399; outline-offset: 2px; }
  .b.primary { background: #10b981; color: #050505; border: 1px solid #34d399; flex: 1; }
  .b.primary:hover { background: #34d399; border-color: #6ee7b7; box-shadow: 0 0 18px rgba(52,211,153,.45); }
  .b.ghost { background: #18181b; border: 1px solid #27272a; color: #ededed; }
  .b.ghost:hover { border-color: #34d399; color: #34d399; }
  .b.link { color: #71717a; font-size: 12px; padding: 8px 4px; } .b.link:hover { color: #ededed; }
  .spin { flex: none; width: 13px; height: 13px; border: 2px solid #27272a; border-top-color: #34d399; border-radius: 50%; animation: s .8s linear infinite; }
  @keyframes s { to { transform: rotate(360deg); } }
  .box.light { background: #ffffff; color: #18181b; border-color: #d4d4d8; box-shadow: 0 16px 40px rgba(0,0,0,.14), 0 0 0 1px rgba(0,0,0,.04); }
  .box.light .bar { background: #e4e4e7; }
  .box.light.scanning .bar i { background: #10b981; box-shadow: 0 0 8px rgba(16,185,129,.45); }
  .box.light.warn .bar i { background: #dc2626; box-shadow: 0 0 8px rgba(220,38,38,.45); }
  .box.light.good .bar i { background: #059669; box-shadow: 0 0 8px rgba(5,150,105,.4); }
  .box.light .brand { color: #71717a; }
  .box.light .brand b { color: #18181b; }
  .box.light .brand b i { color: #71717a; } .box.light .brand b u { color: #059669; }
  .box.light .x { color: #71717a; } .box.light .x:hover { color: #18181b; } .box.light .x:focus-visible { outline-color: #059669; }
  .box.light .title { color: #18181b; }
  .box.light.warn .title .n { color: #dc2626; }
  .box.light.good .title { color: #047857; }
  .box.light.warn .ic { background: rgba(220,38,38,.1); color: #dc2626; border-color: rgba(220,38,38,.35); }
  .box.light.good .ic { background: rgba(5,150,105,.1); color: #047857; border-color: rgba(5,150,105,.35); }
  .box.light .muted { color: #52525b; }
  .box.light .tags { color: #71717a; }
  .box.light .files { background: #f4f4f5; border-color: #e4e4e7; }
  .box.light .files::-webkit-scrollbar-thumb { background: #d4d4d8; }
  .box.light details + details { border-top-color: #e4e4e7; }
  .box.light summary { color: #18181b; } .box.light summary::before { color: #71717a; }
  .box.light summary .c { color: #dc2626; }
  .box.light li b { color: #18181b; } .box.light li .d { color: #52525b; }
  .box.light .sev.critical { background: #dc2626; border-color: #dc2626; color: #fff; }
  .box.light .sev.high { color: #dc2626; }
  .box.light .sev.medium { color: #b45309; }
  .box.light .sev.low { color: #0284c7; }
  .box.light .note { color: #52525b; } .box.light .note.bad { color: #b45309; }
  .box.light .b.primary { background: #059669; color: #fff; border-color: #047857; }
  .box.light .b.primary:hover { background: #10b981; border-color: #059669; box-shadow: 0 0 16px rgba(16,185,129,.3); }
  .box.light .b.ghost { background: #fff; border-color: #d4d4d8; color: #18181b; }
  .box.light .b.ghost:hover { border-color: #059669; color: #047857; }
  .box.light .b.link { color: #52525b; } .box.light .b.link:hover { color: #18181b; }
  .box.light .spin { border-color: #e4e4e7; border-top-color: #059669; }
  @media (prefers-reduced-motion: reduce) { .box, .spin, .bar i { animation: none !important; } .scanning .bar i { width: 100%; } }
  `;

  // Match the host page's surface (e.g. Gmail's white background) even if the OS is in dark mode;
  // fall back to prefers-color-scheme when the page has no explicit background color.
  function isLightPage(lightMedia) {
    for (const el of [document.body, document.documentElement]) {
      if (!el) continue;
      const bg = getComputedStyle(el).backgroundColor;
      const m = /^rgba?\(\s*(\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\s*\)$/.exec(bg);
      if (!m) continue;
      const a = m[4] === undefined ? 1 : parseFloat(m[4]);
      if (a <= 0.2) continue;
      const lum = (0.2126 * Number(m[1]) + 0.7152 * Number(m[2]) + 0.0722 * Number(m[3])) / 255;
      return lum > 0.55;
    }
    return lightMedia.matches;
  }

  let current = null;
  function toast() {
    current?.close();
    const host = document.createElement("unredact-toast");
    const root = host.attachShadow({ mode: "closed" });
    root.innerHTML = `<style>${CSS}</style><div class="box" role="alertdialog" aria-live="assertive" aria-label="unredact.tools upload check"></div>`;
    const box = root.querySelector(".box");
    (document.body || document.documentElement).appendChild(host);
    let timer = null;
    let onEsc = null;
    const lightMedia = window.matchMedia("(prefers-color-scheme: light)");
    const useLight = () => isLightPage(lightMedia);
    const applyScheme = () => box.classList.toggle("light", useLight());
    lightMedia.addEventListener("change", applyScheme);
    box.addEventListener("keydown", (e) => { if (e.key === "Escape" && onEsc) { e.stopPropagation(); onEsc(); } });
    const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
    const plural = (n, w) => `${n} ${w}${n === 1 ? "" : "s"}`;
    // Every state redraws the whole card: status bar, header, then the state's body.
    const frame = (state, onClose, body) => {
      clearTimeout(timer);
      const close = onClose || api.close;
      // Esc never uploads: during a check it would mean "skip", so it only dismisses finished/blocked states.
      onEsc = state === "scanning" ? null : close;
      box.className = "box " + state + (useLight() ? " light" : "");
      box.style.removeProperty("--t");
      box.innerHTML = `<div class="bar"><i></i></div><div class="in"><div class="brand"><b><i>[</i>unredact<u>.</u>tools<i>]</i></b><span class="tag">clean before send</span><button class="x" aria-label="Close">×</button></div>${body}</div>`;
      box.querySelector(".x").onclick = close;
    };
    const api = {
      close() { clearTimeout(timer); lightMedia.removeEventListener("change", applyScheme); host.remove(); if (current === api) current = null; },
      checking(n, skip) {
        frame("scanning", skip, `<div class="title"><span class="spin"></span><span class="msg">Checking ${plural(n, "file")} for leaks</span></div>
          <div class="muted">Read on this device. Nothing is uploaded until you choose.</div>
          <div class="row"><button class="b link" data-a="skip">Skip check and upload</button></div>`);
        box.querySelector('[data-a="skip"]').onclick = skip;
      },
      working(msg) {
        onEsc = null;
        box.className = "box scanning" + (useLight() ? " light" : "");
        box.querySelector(".row")?.remove();
        const t = box.querySelector(".title");
        if (t) t.innerHTML = `<span class="spin"></span><span class="msg">${esc(msg)}</span>`;
      },
      ok(title, note, warn = false) {
        const ms = warn ? 9000 : 3500;
        frame(`${warn ? "warn" : "good"} timed`, null, `<div class="title"><span class="ic">${warn ? "!" : "✓"}</span>${esc(title)}</div><div class="muted">${esc(note)}</div>`);
        box.style.setProperty("--t", ms + "ms");
        timer = setTimeout(api.close, ms);
      },
      error(e, original, cancel) {
        frame("warn", cancel, `<div class="title"><span class="ic">!</span>Couldn't check this upload</div><div class="muted">${esc(e?.message || e)}</div>
          <div class="row"><button class="b ghost" data-a="o">Upload original</button><button class="b link" data-a="c">Cancel upload</button></div>`);
        box.querySelector('[data-a="o"]').onclick = () => { api.close(); original(); };
        box.querySelector('[data-a="c"]').onclick = () => { api.close(); cancel(); };
      },
      leaks(leaky, act) {
        const order = ["critical", "high", "medium", "low"];
        const total = leaky.reduce((a, t) => a + t.report.leaks, 0);
        const tags = [...new Set(leaky.flatMap((t) => t.report.tags))];
        const shown = tags.slice(0, 4).join(", ") + (tags.length > 4 ? ` +${tags.length - 4} more` : "");
        const files = leaky.map((t) => {
          const items = t.report.findings.filter((f) => order.indexOf(f.severity) <= order.indexOf(cfg.minSeverity)).slice(0, 8);
          const note = t.report.cleanNote ? `<div class="note${t.report.cleanable ? "" : " bad"}">${t.report.cleanable ? "Clean: " : "Can't clean: "}${esc(t.report.cleanNote)}</div>` : "";
          return `<details${leaky.length === 1 ? " open" : ""}><summary><span class="fn">${esc(t.f.name)}</span><span class="c">${plural(t.report.leaks, "leak")}</span></summary>
            <ul>${items.map((f) => `<li><span class="sev ${f.severity}">${f.severity === "critical" ? "crit" : f.severity === "medium" ? "med" : f.severity}</span><span><b>${esc(f.title)}</b>${f.detail ? `<span class="d"> ${esc(f.detail.replace(/ → https?:\S+/, "").slice(0, 140))}</span>` : ""}</span></li>`).join("")}</ul>${note}</details>`;
        }).join("");
        const anyCleanable = leaky.some((t) => t.report.cleanable);
        frame("warn", act.cancel, `<div class="title"><span class="ic">!</span><span><span class="n">${plural(total, "leak")}</span> found before upload</span></div>
          <div class="tags">${esc(shown)}</div>
          <div class="files">${files}</div>
          <div class="row">${anyCleanable ? `<button class="b primary" data-a="clean">Clean and upload</button>` : ""}
          <button class="b ghost" data-a="orig">Upload original</button><button class="b link" data-a="cancel" title="Esc">Cancel</button></div>`);
        box.querySelector('[data-a="clean"]')?.addEventListener("click", act.clean);
        box.querySelector('[data-a="orig"]').onclick = act.original;
        box.querySelector('[data-a="cancel"]').onclick = act.cancel;
        (box.querySelector('[data-a="clean"]') || box.querySelector('[data-a="orig"]')).focus({ preventScroll: true });
      },
    };
    current = api;
    return api;
  }
})();
