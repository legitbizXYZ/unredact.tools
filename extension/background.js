// Service worker: context menu, content-script registration, offscreen engine lifecycle.
import { getSettings, activeMatches, modeFor } from "./shared/settings.js";

const MENU = "unredact-inspect";
const SCRIPT_IDS = ["ur-shim", "ur-intercept"];
const BLOB_TTL_MS = 5 * 60_000;
const BLOB_MAX = 32;
const blobs = new Map(); // token -> {b64, name, type, url, expires}
const STATS_KEY = "urStats"; // {removed, uploads, updatedAt} in local storage
const BADGE_BG = "#10b981";
const BADGE_FG = "#050505";

async function getStats() {
  const s = await chrome.storage.local.get({ [STATS_KEY]: { removed: 0, uploads: 0 } });
  return s[STATS_KEY];
}
function setBadge(n) {
  if (n && n > 0) {
    chrome.action.setBadgeText({ text: n > 999 ? "999+" : String(n) });
    chrome.action.setBadgeBackgroundColor({ color: BADGE_BG });
    chrome.action.setBadgeTextColor?.({ color: BADGE_FG });
  } else {
    chrome.action.setBadgeText({ text: "" });
  }
}
async function setStats(patch) {
  const addRemoved = Math.max(0, Math.floor(Number(patch.removed) || 0));
  const addUploads = Math.max(0, Math.floor(Number(patch.uploads) || 0));
  if (!addRemoved && !addUploads) return;
  const cur = await getStats();
  const next = {
    removed: cur.removed + addRemoved,
    uploads: cur.uploads + addUploads,
    updatedAt: Date.now(),
  };
  await chrome.storage.local.set({ [STATS_KEY]: next });
  setBadge(next.removed);
}
async function restoreBadge() { setBadge((await getStats()).removed); }

function pruneBlobs(now = Date.now()) {
  for (const [k, v] of blobs) {
    if (v.expires <= now) blobs.delete(k);
  }
  while (blobs.size > BLOB_MAX) {
    const oldest = blobs.keys().next().value;
    blobs.delete(oldest);
  }
}

// Our own pages (popup, report, options, onboarding), whether or not they're open in a tab.
// Content scripts report the host page's URL, so they never match this origin.
function isExtensionPage(sender) {
  return (!sender?.id || sender.id === chrome.runtime.id) && typeof sender?.url === "string" && sender.url.startsWith(chrome.runtime.getURL(""));
}

// ------------------------------------------------------------------ setup
chrome.runtime.onInstalled.addListener(async ({ reason }) => {
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({
      id: MENU,
      title: "Inspect with unredact.tools",
      contexts: ["image", "link", "video", "audio", "page", "frame"],
    });
  });
  await syncScripts();
  await restoreBadge();
  if (reason === "install") chrome.tabs.create({ url: chrome.runtime.getURL("onboard/onboard.html") });
});
chrome.runtime.onStartup.addListener(syncScripts);
chrome.runtime.onStartup.addListener(restoreBadge);

// Alt+Shift+U (or whatever the user rebinds) opens the batch dropzone in a small window.
function openBatch() {
  chrome.windows.create({ url: chrome.runtime.getURL("batch/batch.html"), type: "popup", width: 560, height: 680 });
}
chrome.commands?.onCommand?.addListener((cmd) => { if (cmd === "open-batch") openBatch(); });
chrome.storage.onChanged.addListener((c, area) => {
  if (area === "sync" && (c.sites || c.custom || c.siteModes)) syncScripts();
});
// custom sites are optional host permissions: re-register when the user grants or revokes one
chrome.permissions.onAdded.addListener(syncScripts);
chrome.permissions.onRemoved.addListener(syncScripts);

// serialize: install, startup, storage and permission events can fire together, and overlapping
// unregister/register calls fail with duplicate script IDs
let syncing = Promise.resolve();
function syncScripts() {
  syncing = syncing.then(doSyncScripts, doSyncScripts);
  return syncing;
}

async function doSyncScripts() {
  const matches = [];
  for (const m of activeMatches(await getSettings())) {
    if (await chrome.permissions.contains({ origins: [m] }).catch(() => false)) matches.push(m);
  }
  const existing = (await chrome.scripting.getRegisteredContentScripts({ ids: SCRIPT_IDS })).map((s) => s.id);
  if (existing.length) await chrome.scripting.unregisterContentScripts({ ids: existing });
  if (!matches.length) return;
  await chrome.scripting.registerContentScripts([
    { id: "ur-shim", js: ["content/shim.js"], matches, runAt: "document_start", allFrames: true, world: "MAIN" },
    { id: "ur-intercept", js: ["content/intercept.js"], matches, runAt: "document_start", allFrames: true },
  ]);
}

// ------------------------------------------------------------------ context menu
const FILEISH = /\.(pdf|jpe?g|png|webp|gif|tiff?|heic|heif|docx?|xlsx?|pptx?|txt|csv|md|mp4|mov|m4v)(?:$|[?#])/i;

chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  if (info.menuItemId !== MENU) return;
  const url = info.srcUrl || info.linkUrl || info.frameUrl || info.pageUrl;
  if (!url) return;
  const q = new URLSearchParams({ tab: String(tab?.id ?? ""), frame: String(info.frameId ?? 0) });
  if (/^(blob|data):/.test(url)) {
    // page-scoped URLs: only the page itself can read them
    try {
      const got = await fetchInTab(tab.id, info.frameId ?? 0, url);
      const token = crypto.randomUUID();
      pruneBlobs();
      blobs.set(token, { ...got, expires: Date.now() + BLOB_TTL_MS });
      q.set("token", token);
    } catch (e) {
      q.set("error", `Couldn't read that ${url.slice(0, 4)}: URL from the page (${e.message || e}).`);
    }
  } else {
    q.set("url", url);
    if (!info.srcUrl && !info.linkUrl && !FILEISH.test(url)) q.set("page", "1");
  }
  chrome.tabs.create({ url: chrome.runtime.getURL(`report/report.html?${q}`), index: (tab?.index ?? 0) + 1, openerTabId: tab?.id });
});

async function fetchInTab(tabId, frameId, url) {
  const [res] = await chrome.scripting.executeScript({
    target: { tabId, frameIds: [frameId] },
    args: [url],
    func: async (u) => {
      const r = await fetch(u, { credentials: "include" });
      if (!r.ok) return { error: `HTTP ${r.status}` };
      const b = new Uint8Array(await r.arrayBuffer());
      let s = "";
      for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000));
      const cd = r.headers.get("content-disposition") || "";
      return { b64: btoa(s), type: r.headers.get("content-type") || "", disposition: cd };
    },
  });
  if (!res?.result || res.result.error) throw new Error(res?.result?.error || "no result");
  return { ...res.result, url };
}

// ------------------------------------------------------------------ offscreen engine
let creating = null;
async function ensureEngine() {
  const ctx = await chrome.runtime.getContexts({ contextTypes: ["OFFSCREEN_DOCUMENT"] });
  if (ctx.length) return;
  creating ||= chrome.offscreen.createDocument({
    url: "offscreen/offscreen.html",
    reasons: ["DOM_PARSER", "BLOBS", "WORKERS"],
    justification: "Scan and clean files locally (PDF rendering, XML parsing) before they are uploaded.",
  }).finally(() => (creating = null));
  await creating;
}

// ------------------------------------------------------------------ messages
chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  if (msg?.target === "engine") return false; // handled by the offscreen document
  (async () => {
    const priv = isExtensionPage(sender);
    switch (msg?.op) {
      case "ensureEngine": await ensureEngine(); return { ok: true };
      case "siteMode": {
        // content scripts can't import the settings module; they ask for their page's mode
        const url = sender?.url || msg?.url || "";
        return { mode: modeFor(await getSettings(), url) };
      }
      case "stats": {
        await setStats({ removed: Number(msg?.removed || 0), uploads: Number(msg?.uploads || 0) });
        return { ok: true };
      }
      case "resetStats": {
        if (!priv) return { error: "forbidden" };
        await chrome.storage.local.set({ [STATS_KEY]: { removed: 0, uploads: 0, updatedAt: Date.now() } });
        setBadge(0);
        return { ok: true };
      }
      case "takeBlob": {
        if (!priv) return { error: "forbidden" };
        pruneBlobs();
        const b = blobs.get(msg.token);
        blobs.delete(msg.token);
        if (!b) return { error: "expired" };
        const { expires: _expires, ...rest } = b;
        return rest;
      }
      case "fetchInTab":
        if (!priv) return { error: "forbidden" };
        return fetchInTab(msg.tabId, msg.frameId, msg.url);
      case "openReport":
        if (!priv) return { error: "forbidden" };
        chrome.tabs.create({ url: chrome.runtime.getURL(`report/report.html${msg.query || ""}`) });
        return { ok: true };
      case "openOptions":
        if (!priv) return { error: "forbidden" };
        chrome.runtime.openOptionsPage();
        return { ok: true };
      case "openBatch":
        if (!priv) return { error: "forbidden" };
        openBatch();
        return { ok: true };
      default: return { error: "unknown op" };
    }
  })().then(reply, (e) => reply({ error: String(e?.message || e) }));
  return true;
});
