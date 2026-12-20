import { getSettings, setSettings, matchesUrl, siteFor, activeMatches, granted, requestHosts, modeFor } from "../shared/settings.js";

const $ = (id) => document.getElementById(id);
const FILEISH = /\.(pdf|jpe?g|png|webp|gif|tiff?|heic|heif|docx|xlsx|pptx|txt|csv|mp4|mov)(?:$|[?#])/i;

const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
const url = tab?.url || "";
let s = await getSettings();
let u = null;
try { u = new URL(url); } catch { /* chrome:// etc. */ }
const web = u && /^https?:$/.test(u.protocol);

async function paint() {
  const m = web ? activeMatches(s).filter((p) => matchesUrl([p], url)) : [];
  const mode = web ? modeFor(s, url) : "off";
  const on = mode !== "off" && m.length > 0 && (await granted(m));
  $("host").textContent = web ? u.hostname : "Not a web page";
  $("toggle").checked = !!on;
  $("toggle").disabled = !web;
  $("site").classList.toggle("on", !!on);
  $("status").textContent = !web ? "Uploads can only be checked on websites"
    : !on ? "Uploads here aren't checked"
    : mode === "auto" ? "Uploads here are cleaned automatically"
    : "Uploads checked before sending";
}
await paint();

// Running total of leaks stopped (kept locally by the service worker).
const statsEl = $("leakstats");
const st = await chrome.storage.local.get({ urStats: { removed: 0, uploads: 0 } }).catch(() => ({ urStats: { removed: 0, uploads: 0 } }));
const { removed = 0, uploads = 0 } = st.urStats || {};
if (removed > 0 || uploads > 0) {
  const leaksWord = removed === 1 ? "leak" : "leaks";
  const uploadsWord = uploads === 1 ? "upload" : "uploads";
  $("leakstats-text").innerHTML = `<span class="n">${removed.toLocaleString()}</span> ${leaksWord} stopped across <span class="u">${uploads.toLocaleString()}</span> ${uploadsWord}`;
  statsEl.hidden = false;
}
// Reset is permanent, so the first click arms it and a second click confirms.
let armed = null;
$("leakstats-reset").onclick = async (e) => {
  const b = e.currentTarget;
  if (!armed) {
    b.textContent = "Reset to 0?";
    b.classList.add("armed");
    armed = setTimeout(() => { armed = null; b.textContent = "Reset"; b.classList.remove("armed"); }, 3000);
    return;
  }
  clearTimeout(armed);
  await chrome.runtime.sendMessage({ op: "resetStats" }).catch(() => {});
  statsEl.hidden = true;
};

$("toggle").onchange = async (e) => {
  const want = e.target.checked;
  const known = siteFor(url);
  const pat = `${u.protocol}//${u.hostname}/*`;
  // Sites outside the built-in list need their own host permission, asked for on this click.
  // Save first: on some platforms the permission prompt closes the popup before the request resolves;
  // the service worker re-registers scripts when the grant lands (permissions.onAdded).
  if (want && !known) {
    if (!s.custom.includes(pat)) s.custom.push(pat);
    setSettings({ custom: s.custom });
    if (!(await requestHosts([pat]))) {
      s.custom = s.custom.filter((p) => p !== pat);
      await setSettings({ custom: s.custom });
      e.target.checked = false;
      return;
    }
  }
  if (want && known) {
    s.sites[known.id] = true;
    await setSettings({ sites: s.sites });
    if (!(await requestHosts(known.matches))) { e.target.checked = false; return; }
  }
  if (known) s.sites[known.id] = want;
  const modes = { ...s.siteModes };
  if (known) { if (want) delete modes[known.id]; else modes[known.id] = "off"; }
  s.custom = s.custom.filter((p) => p !== pat);
  if (want && !known) { s.custom.push(pat); delete modes[pat]; }
  // a toggle-off on a custom site that matched via a wildcard: drop any custom pattern matching it
  if (!want) {
    for (const p of s.custom) if (matchesUrl([p], url)) delete modes[p];
    s.custom = s.custom.filter((p) => !matchesUrl([p], url));
  }
  await setSettings({ sites: s.sites, custom: s.custom, siteModes: modes });
  await paint();
  $("reload").hidden = false;
};

if (web && (FILEISH.test(u.pathname) || /\/pdf|\.pdf/i.test(url))) {
  $("inspect-page").hidden = false;
  $("inspect-page").onclick = () => {
    chrome.tabs.create({ url: chrome.runtime.getURL(`report/report.html?${new URLSearchParams({ url, tab: String(tab.id), frame: "0" })}`) });
    window.close();
  };
}
$("reloadbtn").onclick = () => { chrome.tabs.reload(tab.id); window.close(); };
$("inspect-local").onclick = () => { chrome.tabs.create({ url: chrome.runtime.getURL("report/report.html") }); window.close(); };
$("batch").onclick = () => { chrome.runtime.sendMessage({ op: "openBatch" }); window.close(); };
$("opts").onclick = (e) => { e.preventDefault(); chrome.runtime.openOptionsPage(); window.close(); };
