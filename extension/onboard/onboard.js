// First-run onboarding: welcome → sites → live demo with vacation.jpg → done.
import { scan, clean, FACT_LABELS } from "../engine/index.js";
import { DEFAULT_SITES, setSettings, requestHosts, allSiteMatches } from "../shared/settings.js";

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const show = (id, on = true) => { $(id).hidden = !on; };

const PIN_SVG = `<svg class="pin" viewBox="0 0 16 16" width="13" height="13" aria-hidden="true"><path d="M8 1.5a4.5 4.5 0 0 0-4.5 4.5c0 3.2 4.5 8.5 4.5 8.5s4.5-5.3 4.5-8.5A4.5 4.5 0 0 0 8 1.5Zm0 6a1.5 1.5 0 1 1 0-3 1.5 1.5 0 0 1 0 3Z" fill="currentColor"/></svg>`;

let step = 1;
let demoLoaded = false;

function paintStepper() {
  for (const el of document.querySelectorAll("#stepper .dot")) {
    const n = Number(el.dataset.step);
    el.classList.toggle("active", n === step);
    el.classList.toggle("done", n < step);
  }
}

function goto(n) {
  show(`step${step}`, false);
  step = n;
  show(`step${step}`, true);
  paintStepper();
  if (n === 3 && !demoLoaded) runDemo();
}

function download(bytes, name, type) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([bytes], { type: type || "application/octet-stream" }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 30000);
}

async function runDemo() {
  const verdict = $("demo-verdict");
  const findings = $("demo-findings");
  const cleanBtn = $("demo-clean");
  const skipBtn = $("demo-skip");
  const removed = $("demo-removed");

  show("demo-result", false);
  show("demo-after", false);
  show("demo-nextrow", false);
  show("demo-scan", true);
  cleanBtn.hidden = false;
  skipBtn.hidden = false;
  cleanBtn.disabled = false;
  cleanBtn.textContent = "Download clean copy";

  try {
    const res = await fetch("vacation.jpg");
    const bytes = new Uint8Array(await res.arrayBuffer());
    const report = await scan({ name: "vacation.jpg", type: "image/jpeg", bytes });
    demoLoaded = true;
    show("demo-scan", false);

    const n = report.leaks().length;
    verdict.className = `verdict ${n ? "bad" : "ok"}`;
    verdict.innerHTML = n
      ? `<span class="n">${n}</span>leak${n > 1 ? "s" : ""} found in this photo`
      : `<span class="n">0</span>leaks found — this one's clean`;
    verdict.insertAdjacentHTML("beforeend", `<small>GPS coordinates, camera model, software and the owner name travel invisibly inside the JPEG.</small>`);

    findings.innerHTML = report.sorted().slice(0, 6).map((f) => {
      const d = esc((f.detail || "").replace(/ → https?:\S+/, "").slice(0, 120));
      return `<div class="finding"><span class="sev ${f.severity}">${f.severity}</span><div class="t">${esc(f.title)}</div>${d ? `<div class="d">${d}</div>` : ""}</div>`;
    }).join("") || `<p class="muted">Nothing found.</p>`;

    show("demo-result", true);

    cleanBtn.onclick = async () => {
      cleanBtn.disabled = true;
      cleanBtn.textContent = "Cleaning…";
      try {
        const cleaned = await clean({ name: "vacation.jpg", bytes, type: "image/jpeg" }, report);
        download(cleaned.bytes, "vacation.clean.jpg", cleaned.mime);
        const pairs = [];
        for (const [bucket, vals] of Object.entries(report.facts)) {
          const kept = cleaned.after.facts[bucket] || [];
          for (const v of vals) if (!kept.includes(v)) pairs.push([bucket, v]);
        }
        removed.innerHTML = pairs.map(([bucket, v]) => {
          const ch = Math.max(4, Math.min(20, Math.round(v.length * 0.6)));
          const icon = bucket === "location" ? PIN_SVG : "";
          return `<div class="removed-pair"><div class="lbl">${icon}${esc(FACT_LABELS[bucket] || bucket)}</div><div class="diff"><span class="old">${esc(v)}</span><span class="bar" style="width:${ch}ch" role="img" aria-label="removed"></span></div></div>`;
        }).join("") || `<p class="muted">Nothing identifying was found to remove.</p>`;
        show("demo-after", true);
        cleanBtn.hidden = true;
        skipBtn.hidden = true;
        $("back3").hidden = true;
        show("demo-nextrow", true);
      } catch (e) {
        cleanBtn.disabled = false;
        cleanBtn.textContent = "Download clean copy";
        verdict.insertAdjacentHTML("beforeend", `<small style="color:var(--high)">Cleaning failed: ${esc(e.message || e)}</small>`);
      }
    };
  } catch (e) {
    show("demo-scan", false);
    verdict.className = "verdict";
    verdict.textContent = `Couldn't load the sample photo: ${e.message || e}`;
    $("demo-clean").hidden = true;
    show("demo-result", true);
  }
}

$("next1").onclick = () => goto(2);
$("grantall2").onclick = async () => {
  const ok = await requestHosts(allSiteMatches());
  if (!ok) return;
  await setSettings({ sites: Object.fromEntries(DEFAULT_SITES.map((x) => [x.id, true])) });
  $("grantall2").textContent = "Sites allowed";
  $("grantall2").disabled = true;
  // granted: the next step becomes the obvious action
  $("next2").classList.remove("ghost");
};
$("settings2").onclick = () => { chrome.runtime.openOptionsPage(); };
$("next2").onclick = () => goto(3);
$("back2").onclick = () => goto(1);
$("demo-skip").onclick = () => goto(4);
$("back3").onclick = () => goto(2);
$("next3").onclick = () => goto(4);
$("back4").onclick = () => goto(3);
$("inspect4").onclick = () => { location.href = "../report/report.html"; };
// window.close() is ignored for tabs the service worker opened, so swap this tab to Settings instead
$("finish").onclick = () => { location.href = "../options/options.html"; };

paintStepper();
show(`step${step}`, true);
