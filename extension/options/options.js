import { DEFAULT_SITES, getSettings, setSettings, granted, requestHosts, allSiteMatches, MODES, MODE_LABELS, siteMode } from "../shared/settings.js";

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
let s = await getSettings();
if (new URLSearchParams(location.search).get("welcome")) $("welcome").hidden = false;

let t;
const save = async (patch) => {
  Object.assign(s, patch);
  await setSettings(patch);
  $("saved").classList.add("on");
  clearTimeout(t);
  t = setTimeout(() => $("saved").classList.remove("on"), 1200);
};

const modeOptions = (cur) => MODES.map((m) => `<option value="${m}"${m === cur ? " selected" : ""}>${MODE_LABELS[m]}</option>`).join("");

async function paintSites() {
  const allowed = await Promise.all(DEFAULT_SITES.map((x) => granted(x.matches)));
  $("sites").innerHTML = DEFAULT_SITES.map((x, i) => {
    const cur = s.sites[x.id] ? siteMode(s, x.id) : "off";
    return `<div class="item"><div class="lbl">${esc(x.label)}<div class="sub">${esc(x.matches[0].replace(/^https:\/\/|\/\*$/g, ""))}${allowed[i] ? "" : " · not allowed yet"}</div></div>
    <select data-site="${x.id}" aria-label="${esc(x.label)}">${modeOptions(cur)}</select></div>`;
  }).join("");
  paintCount();
}
function paintCount() {
  const n = DEFAULT_SITES.filter((x) => s.sites[x.id] && siteMode(s, x.id) !== "off").length;
  $("oncount").textContent = `${n} of ${DEFAULT_SITES.length} on`;
}
await paintSites();
$("sites").addEventListener("change", async (e) => {
  const id = e.target.dataset.site;
  if (!id) return;
  const m = e.target.value;
  const site = DEFAULT_SITES.find((x) => x.id === id);
  if (m !== "off" && !(await requestHosts(site.matches))) { await paintSites(); return; }
  await save({ sites: { ...s.sites, [id]: m !== "off" }, siteModes: { ...s.siteModes, [id]: m } });
  paintCount();
});
$("grantall").onclick = async () => {
  if (!(await requestHosts(allSiteMatches()))) return;
  const modes = { ...s.siteModes };
  DEFAULT_SITES.forEach((x) => { if (modes[x.id] === "off") delete modes[x.id]; });
  await save({ sites: Object.fromEntries(DEFAULT_SITES.map((x) => [x.id, true])), siteModes: modes });
  await paintSites();
  $("grantall").textContent = "All set";
  $("grantall").disabled = true;
};

function paintCustom() {
  $("custom").innerHTML = s.custom.length
    ? s.custom.map((p, i) => `<div class="item"><div class="lbl">${esc(p)}</div><select data-custom="${esc(p)}" aria-label="${esc(p)}">${modeOptions(siteMode(s, p))}</select><button class="rm" data-i="${i}" aria-label="Remove ${esc(p)}">×</button></div>`).join("")
    : `<div class="item"><div class="lbl muted">None yet. Add a site here or use the toolbar popup on any page.</div></div>`;
}
paintCustom();
$("custom").addEventListener("change", async (e) => {
  const p = e.target.dataset.custom;
  if (p == null) return;
  await save({ siteModes: { ...s.siteModes, [p]: e.target.value } });
});
$("custom").addEventListener("click", async (e) => {
  const i = e.target.dataset.i;
  if (i == null) return;
  const modes = { ...s.siteModes };
  delete modes[s.custom[Number(i)]];
  await save({ custom: s.custom.filter((_, k) => k !== Number(i)), siteModes: modes });
  paintCustom();
});
$("addform").addEventListener("submit", async (e) => {
  e.preventDefault();
  let v = $("newsite").value.trim();
  if (!/^https?:\/\//.test(v)) v = "https://" + v;
  try {
    const u = new URL(v.replace("*.", "wildcard."));
    v = `${u.protocol}//${u.hostname.replace(/^wildcard\./, "*.")}/*`;
  } catch { $("newsite").setCustomValidity("Not a valid site"); $("newsite").reportValidity(); return; }
  // other sites are optional host permissions, granted per site
  if (!(await requestHosts([v]))) {
    $("newsite").setCustomValidity("Chrome didn't grant access to that site"); $("newsite").reportValidity(); return;
  }
  if (!s.custom.includes(v)) await save({ custom: [...s.custom, v] });
  $("newsite").value = "";
  paintCustom();
});
$("newsite").addEventListener("input", (e) => e.target.setCustomValidity(""));

// the local deep scanner is another origin (127.0.0.1 by default) and needs its own grant
const deepOrigin = (v) => { try { const u = new URL(v); return `${u.protocol}//${u.hostname}/*`; } catch { return null; } };
async function paintDeep() {
  const o = deepOrigin(s.deepScanUrl);
  $("deepallow").hidden = !o || (await granted([o]));
}
$("deepallow").onclick = async () => { const o = deepOrigin(s.deepScanUrl); if (o) await requestHosts([o]); paintDeep(); };
// The extension's CSP only lets it reach the local scanner, so reject anything else here
// instead of letting the Deep scan button fail silently.
const loopback = (v) => /^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?\/?$/.test(v);
$("deepScanUrl").addEventListener("input", (e) => e.target.setCustomValidity(""));
$("deepScanUrl").addEventListener("change", (e) => {
  const v = e.target.value.trim();
  if (v && !loopback(v)) {
    e.target.setCustomValidity("Use localhost or 127.0.0.1: the extension isn't allowed to reach other hosts.");
    e.target.reportValidity();
    return;
  }
  e.target.setCustomValidity("");
  save({ deepScanUrl: v });
  setTimeout(paintDeep);
});
paintDeep();

for (const k of ["minSeverity", "maxMB"]) {
  $(k).value = s[k];
  $(k).addEventListener("change", (e) => save({ [k]: k === "maxMB" ? Math.max(1, Math.min(45, Number(e.target.value) || 25)) : e.target.value.trim() }));
}
for (const k of ["autoClean", "quietWhenClean"]) {
  $(k).checked = !!s[k];
  $(k).addEventListener("change", async (e) => {
    await save({ [k]: e.target.checked });
    if (k === "autoClean") await paintSites(); // the per-site selects fall back to this default
  });
}
