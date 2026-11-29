// First-run onboarding: welcome → sites → live demo with vacation.jpg → done.
import { scan, clean } from "../engine/index.js";

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const show = (id, on = true) => { $(id).hidden = !on; };
const sevShort = (s) => ({ critical: "crit", medium: "med" }[s] || s);

let step = 1;
function goto(n) {
  show(`step${step}`, false);
  step = n;
  show(`step${step}`, true);
  if (n === 3) runDemo();
}
function chip(sev) { return `<span class="sev ${sev}">${sevShort(sev)}</span>`; }

function download(bytes, name, type) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([bytes], { type: type || "application/octet-stream" }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 30000);
}

function leakCount(r) { return r.leaks().length; }

async function runDemo() {
  const verdict = $("demo-verdict");
  const findings = $("demo-findings");
  const result = $("demo-result");
  const scanBox = $("demo-scan");
  const cleanBtn = $("demo-clean");
  const skipBtn = $("demo-skip");
  const afterBox = $("demo-after");
  const removed = $("demo-removed");
  const nextRow = $("demo-nextrow");

  show("demo-result", false); show("demo-after", false); show("demo-nextrow", false);
  $("demo-scan").style.display = "flex";
  cleanBtn.disabled = false; cleanBtn.textContent = "Download clean copy";

  try {
    const res = await fetch("vacation.jpg");
    const bytes = new Uint8Array(await res.arrayBuffer());
    const report = await scan({ name: "vacation.jpg", type: "image/jpeg", bytes });
    show("demo-scan", false);

    $("demo-scan").style.display = "none";
    const n = leakCount(report);
    verdict.className = `verdict ${n ? "bad" : "ok"}`;
    verdict.innerHTML = n
      ? `<span class="n">${n}</span> leak${n > 1 ? "s" : ""} found in this photo`
      : `<span class="n">0</span> leaks found — this one's clean`;
    verdict.insertAdjacentHTML("beforeend", `<small style="margin-top:6px">GPS coordinates, device make/model, software and the artist name travel with the photo.</small>`);

    findings.innerHTML = report.sorted().slice(0, 6).map((f) => {
      const d = esc(f.detail).slice(0, 90);
      return `<div class="finding" style="padding:6px 0;border-top:1px solid var(--line-subtle);font-size:12.5px">${chip(f.severity)} <div style="display:flex;gap:8px"><div class="t" style="font-size:12.5px">${esc(f.title)}</div><div class="d" style="color:var(--muted)">${d}</div></div></div>`;
    }).join("") || `<p class="muted">Nothing found.</p>`;

    show("demo-result", true);

    cleanBtn.onclick = async () => {
      cleanBtn.disabled = true; cleanBtn.textContent = "Cleaning…";
      try {
        const cleaned = await clean({ name: "vacation.jpg", bytes, type: "image/jpeg" }, report);
        download(cleaned.bytes, "vacation.clean.jpg", cleaned.mime);
        // before/after: facts removed by cleaning
        const pairs = [];
        for (const [bucket, vals] of Object.entries(report.facts)) {
          const kept = cleaned.after.facts[bucket] || [];
          for (const v of vals) if (!kept.includes(v)) pairs.push([bucket, v]);
        }
        removed.innerHTML = pairs.map(([bucket, v]) => {
          const len = Math.max(2, v.length);
          return `<div class="removed-pair"><div class="lbl">${esc(bucket)}</div><span class="old">${esc(v)}</span><span class="bar" style="width:${len * 0.62}ch"></span><span class="new">removed</span></div>`;
        }).join("") || `<p class="muted">Nothing identifying was found to remove.</p>`;
        show("demo-after", true);
        cleanBtn.hidden = true; skipBtn.hidden = true;
        show("demo-nextrow", true);
      } catch (e) {
        cleanBtn.disabled = false; cleanBtn.textContent = "Download clean copy";
        verdict.insertAdjacentHTML("beforeend", `<br><small style="color:var(--high)">Cleaning failed: ${esc(e.message || e)}</small>`);
      }
    };
  } catch (e) {
    $("demo-scan").style.display = "none";
    verdict.textContent = `Demo couldn't load the sample photo: ${esc(e.message || e)}`;
    show("demo-result", true);
  }
}

$("next1").onclick = () => goto(2);
$("settings2").onclick = () => { chrome.runtime.openOptionsPage(); };
$("next2").onclick = () => goto(3);
$("demo-skip").onclick = () => goto(4);
$("next3").onclick = () => goto(4);
$("finish").onclick = () => {
  chrome.runtime.openOptionsPage();
  try { window.close(); } catch { /* the tab may close itself only when it was script-opened */ }
};

show(`step${step}`, true);
