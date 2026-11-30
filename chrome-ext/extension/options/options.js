import { DEFAULT_SITES, getSettings, setSettings, granted, requestHosts, allSiteMatches } from "../shared/settings.js";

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

async function paintSites() {
  const on = await Promise.all(DEFAULT_SITES.map(async (x) => s.sites[x.id] && (await granted(x.matches))));
  $("sites").innerHTML = DEFAULT_SITES.map((x, i) => `<div class="item"><div class="lbl">${esc(x.label)}<div class="sub">${esc(x.matches[0].replace(/^https:\/\/|\/\*$/g, ""))}</div></div>
  <label class="switch"><input type="checkbox" data-site="${x.id}" aria-label="${esc(x.label)}" ${on[i] ? "checked" : ""}><span></span></label></div>`).join("");
  paintCount();
}
function paintCount() {
  const n = $("sites").querySelectorAll("input:checked").length;
  $("oncount").textContent = `${n} of ${DEFAULT_SITES.length} on`;
}
await paintSites();
$("sites").addEventListener("change", async (e) => {
  const id = e.target.dataset.site;
  if (!id) return;
  const want = e.target.checked;
  if (want && !(await requestHosts(DEFAULT_SITES.find((x) => x.id === id).matches))) { e.target.checked = false; return; }
  paintCount();
  save({ sites: { ...s.sites, [id]: want } });
});
$("grantall").onclick = async () => {
  if (!(await requestHosts(allSiteMatches()))) return;
  await save({ sites: Object.fromEntries(DEFAULT_SITES.map((x) => [x.id, true])) });
  await paintSites();
  $("grantall").textContent = "All set";
  $("grantall").disabled = true;
};

function paintCustom() {
  $("custom").innerHTML = s.custom.length
    ? s.custom.map((p, i) => `<div class="item"><div class="lbl">${esc(p)}</div><button class="rm" data-i="${i}" aria-label="Remove ${esc(p)}">×</button></div>`).join("")
    : `<div class="item"><div class="lbl muted">None yet. Add a site here or use the toolbar popup on any page.</div></div>`;
}
paintCustom();
$("custom").addEventListener("click", async (e) => {
  const i = e.target.dataset.i;
  if (i == null) return;
  await save({ custom: s.custom.filter((_, k) => k !== Number(i)) });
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
$("deepScanUrl").addEventListener("change", () => setTimeout(paintDeep));
paintDeep();

for (const k of ["minSeverity", "deepScanUrl", "maxMB"]) {
  $(k).value = s[k];
  $(k).addEventListener("change", (e) => save({ [k]: k === "maxMB" ? Math.max(1, Math.min(45, Number(e.target.value) || 25)) : e.target.value.trim() }));
}
for (const k of ["autoClean", "quietWhenClean"]) {
  $(k).checked = !!s[k];
  $(k).addEventListener("change", (e) => save({ [k]: e.target.checked }));
}
