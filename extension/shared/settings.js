// Settings shared by the service worker, popup, options and report pages.
export const DEFAULT_SITES = [
  { id: "gmail", label: "Gmail", matches: ["https://mail.google.com/*"] },
  { id: "outlook", label: "Outlook", matches: ["https://outlook.live.com/*", "https://outlook.office.com/*", "https://outlook.office365.com/*"] },
  { id: "proton", label: "Proton Mail & Drive", matches: ["https://mail.proton.me/*", "https://drive.proton.me/*"] },
  { id: "slack", label: "Slack", matches: ["https://app.slack.com/*"] },
  { id: "discord", label: "Discord", matches: ["https://discord.com/*"] },
  { id: "x", label: "X / Twitter", matches: ["https://x.com/*", "https://twitter.com/*"] },
  { id: "reddit", label: "Reddit", matches: ["https://www.reddit.com/*", "https://old.reddit.com/*", "https://new.reddit.com/*"] },
  { id: "telegram", label: "Telegram Web", matches: ["https://web.telegram.org/*"] },
  { id: "whatsapp", label: "WhatsApp Web", matches: ["https://web.whatsapp.com/*"] },
  { id: "meta", label: "Facebook & Messenger", matches: ["https://www.facebook.com/*", "https://www.messenger.com/*"] },
  { id: "linkedin", label: "LinkedIn", matches: ["https://www.linkedin.com/*"] },
  { id: "github", label: "GitHub", matches: ["https://github.com/*"] },
  { id: "gdrive", label: "Google Drive & Docs", matches: ["https://drive.google.com/*", "https://docs.google.com/*"] },
  { id: "dropbox", label: "Dropbox", matches: ["https://www.dropbox.com/*"] },
  { id: "onedrive", label: "OneDrive & SharePoint", matches: ["https://onedrive.live.com/*", "https://*.sharepoint.com/*"] },
  { id: "box", label: "Box", matches: ["https://app.box.com/*"] },
];

// Per-site behavior: ask first, clean without asking, or leave uploads alone.
export const MODES = ["warn", "auto", "off"];
export const MODE_LABELS = { warn: "Ask first", auto: "Clean automatically", off: "Off" };

export const DEFAULTS = {
  sites: Object.fromEntries(DEFAULT_SITES.map((s) => [s.id, true])),
  custom: [], // ["https://example.com/*"]
  siteModes: {}, // per-site override by site id or custom pattern: "warn" | "auto" | "off"
  minSeverity: "medium", // what counts as a "leak" in the upload toast
  autoClean: false, // default for sites without their own override
  maxMB: 25, // larger files upload untouched
  quietWhenClean: false, // hide the "no leaks" confirmation
  deepScanUrl: "http://127.0.0.1:8000",
};

export async function getSettings() {
  const s = await chrome.storage.sync.get(DEFAULTS);
  s.sites = { ...DEFAULTS.sites, ...s.sites };
  s.custom = Array.isArray(s.custom) ? s.custom : [];
  s.siteModes = { ...(s.siteModes || {}) };
  return s;
}

export const setSettings = (patch) => chrome.storage.sync.set(patch);

export const defaultMode = (s) => (s.autoClean ? "auto" : "warn");
export const siteMode = (s, key) => s.siteModes?.[key] || defaultMode(s);

// What should happen to uploads on this URL: "warn", "auto" or "off".
export function modeFor(s, url) {
  const site = siteFor(url);
  if (site) return s.sites[site.id] ? siteMode(s, site.id) : "off";
  const pat = (s.custom || []).find((p) => matchesUrl([p], url));
  return pat ? siteMode(s, pat) : "off";
}

export function activeMatches(s) {
  const m = DEFAULT_SITES.filter((x) => s.sites[x.id] && siteMode(s, x.id) !== "off").flatMap((x) => x.matches);
  const custom = s.custom.filter((p) => siteMode(s, p) !== "off");
  return [...new Set([...m, ...custom])];
}

// Does this URL fall under one of the given match patterns? (scheme://host/path with * wildcards)
export function matchesUrl(patterns, url) {
  let u;
  try { u = new URL(url); } catch { return false; }
  return patterns.some((p) => {
    const m = /^(\*|https?):\/\/([^/]+)(\/.*)$/.exec(p);
    if (!m) return false;
    const [, scheme, host, path] = m;
    if (scheme !== "*" && scheme + ":" !== u.protocol) return false;
    const hostRx = new RegExp("^" + host.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/^\*\\\./, "(?:[^.]+\\.)*").replace(/\*/g, "[^.]*") + "$");
    const pathRx = new RegExp("^" + path.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*") + "$");
    return hostRx.test(u.hostname) && pathRx.test(u.pathname + u.search);
  });
}

export const siteFor = (url) => DEFAULT_SITES.find((s) => matchesUrl(s.matches, url));

// Host access is optional: Chrome grants it per site, on a click. A site is live only when it is
// switched on in settings *and* granted.
export const granted = (origins) => chrome.permissions.contains({ origins }).catch(() => false);
export const requestHosts = (origins) => chrome.permissions.request({ origins }).catch(() => false);
export const allSiteMatches = () => DEFAULT_SITES.flatMap((x) => x.matches);
