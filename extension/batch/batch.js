// Batch dropzone: scan several files, clean the ones that can be cleaned, and save one .zip
// with a receipt. Runs entirely in this extension page.
import { scan, clean } from "../engine/index.js";
import "../vendor/jszip.min.js"; // UMD: sets globalThis.JSZip

const $ = (id) => document.getElementById(id);
const JSZip = globalThis.JSZip;
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const fmt = (n) => (n < 1024 ? `${n} B` : n < 1048576 ? `${(n / 1024).toFixed(1)} KB` : `${(n / 1048576).toFixed(1)} MB`);
const SEV = ["info", "low", "medium", "high", "critical"];

const items = []; // {file, name, bytes, report, status, error}
let busy = false;

async function sha256(bytes) {
  const d = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

// Keep both the base name and the extension intact when a name is already taken.
function uniqueName(used, n) {
  const i = n.lastIndexOf(".");
  const base = i > 0 ? n.slice(0, i) : n;
  const ext = i > 0 ? n.slice(i) : "";
  let c = n, k = 1;
  while (used.has(c)) c = `${base}-${k++}${ext}`;
  used.add(c);
  return c;
}

const cleanName = (n) => {
  const i = n.lastIndexOf(".");
  return i > 0 ? `${n.slice(0, i)}.clean${n.slice(i)}` : `${n}.clean`;
};

function paint() {
  $("list").innerHTML = items.map((it) => {
    let right = `<span class="spin"></span>`;
    let sub = "Checking…";
    if (it.status === "error") {
      right = `<span class="sev high">error</span>`;
      sub = esc(it.error);
    } else if (it.report) {
      const leaks = it.report.leaks("low");
      const tags = [...new Set(leaks.map((f) => f.tag))].slice(0, 4).join(", ");
      sub = `${fmt(it.bytes.length)} · ${leaks.length ? `${leaks.length} leak${leaks.length > 1 ? "s" : ""}${tags ? ` · ${esc(tags)}` : ""}` : "no leaks"}${it.report.cleanable ? "" : " · can't clean here"}`;
      const worst = it.report.findings.reduce((a, f) => Math.max(a, SEV.indexOf(f.severity)), 0);
      right = leaks.length ? `<span class="sev ${SEV[worst]}">${leaks.length}</span>` : `<span class="sev info">clean</span>`;
    }
    return `<li class="item"><div class="lbl"><div class="fn">${esc(it.name)}</div><div class="sub">${sub}</div></div>${right}</li>`;
  }).join("");
  paintControls();
}

function paintControls() {
  const ready = items.filter((i) => i.report);
  const scanning = items.some((i) => !i.report && i.status !== "error");
  $("go").disabled = busy || !ready.length || scanning;
  $("clear").disabled = busy || !items.length;
  const leaks = ready.reduce((a, i) => a + i.report.leaks("low").length, 0);
  if (busy) return;
  $("summary").textContent = !items.length ? "No files yet."
    : scanning ? `Checking ${items.length} file${items.length > 1 ? "s" : ""}…`
    : `${items.length} file${items.length > 1 ? "s" : ""} · ${leaks} leak${leaks === 1 ? "" : "s"} total`;
}

async function addFiles(list) {
  for (const f of [...list]) {
    // same file dropped twice: skip
    if (items.some((i) => i.name === f.name && i.file.size === f.size && i.file.lastModified === f.lastModified)) continue;
    const it = { file: f, name: f.name, status: "scanning" };
    items.push(it);
    paint();
    try {
      it.bytes = new Uint8Array(await f.arrayBuffer());
      it.report = await scan({ name: f.name, type: f.type, bytes: it.bytes });
      it.status = "done";
    } catch (e) {
      it.status = "error";
      it.error = String(e?.message || e);
    }
    paint();
  }
}

const zone = $("zone");
$("pick").onclick = () => $("file").click();
$("file").onchange = (e) => { addFiles(e.target.files); e.target.value = ""; };
zone.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); $("file").click(); } });
for (const t of ["dragenter", "dragover"]) document.addEventListener(t, (e) => { e.preventDefault(); zone.classList.add("over"); });
document.addEventListener("dragleave", () => zone.classList.remove("over"));
document.addEventListener("drop", (e) => { e.preventDefault(); zone.classList.remove("over"); addFiles(e.dataTransfer.files); });

$("clear").onclick = () => { if (busy) return; items.length = 0; paint(); };

$("go").onclick = async () => {
  if (busy) return;
  busy = true;
  $("go").textContent = "Working…";
  paintControls();
  try {
    const zip = new JSZip();
    const receipt = ["unredact.tools batch receipt", `made ${new Date().toISOString()} on this device`, ""];
    const used = new Set();
    let cleaned = 0, kept = 0;
    for (const it of items.filter((i) => i.report)) {
      let data = it.bytes;
      let name = it.name;
      let note = "not cleaned";
      if (it.report.cleanable) {
        const res = await clean({ name: it.name, type: it.file.type, bytes: it.bytes }, it.report);
        if (res) {
          data = res.bytes;
          name = cleanName(name);
          note = `cleaned (${res.after.leaks("low").length} leaks left)`;
          cleaned++;
        }
      }
      if (data === it.bytes) kept++;
      const path = uniqueName(used, name);
      zip.file(path, data);
      receipt.push(`${it.name} -> ${path}`, `  ${note}`, `  sha256 ${await sha256(it.bytes)}`);
      if (data !== it.bytes) receipt.push(`  sha256 ${await sha256(data)}`);
      receipt.push("");
    }
    zip.file("RECEIPT.txt", receipt.join("\n"));
    const blob = await zip.generateAsync({ type: "blob" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "unredact-batch.zip";
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 30000);
    $("summary").textContent = `Saved unredact-batch.zip · ${cleaned} cleaned, ${kept} kept as-is`;
  } catch (e) {
    $("summary").textContent = `Couldn't build the zip: ${e?.message || e}`;
  } finally {
    busy = false;
    $("go").textContent = "Clean & download .zip";
    paintControls();
  }
};
