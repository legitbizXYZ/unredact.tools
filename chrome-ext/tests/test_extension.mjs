import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

test("manifest CSP disallows object-src", () => {
  const manifest = JSON.parse(
    fs.readFileSync(path.join(root, "extension/manifest.json"), "utf8"),
  );
  const csp = manifest.content_security_policy?.extension_pages || "";
  assert.match(csp, /object-src 'none'/);
});

test("background onMessage enforces extension-page sender for privileged ops", async () => {
  let listener = null;
  let offscreenCreated = 0;
  let optionsOpened = 0;
  const localStore = {};
  const badge = { text: "", bg: null, fg: null };

  globalThis.chrome = {
    action: {
      setBadgeText({ text }) { badge.text = text; },
      setBadgeBackgroundColor({ color }) { badge.bg = color; },
      setBadgeTextColor({ color }) { badge.fg = color; },
    },
    runtime: {
      getURL: (p = "") => `chrome-extension://test-ext-id/${p}`,
      getContexts: async () => [],
      onInstalled: { addListener() {} },
      onStartup: { addListener() {} },
      onMessage: {
        addListener(fn) {
          listener = fn;
        },
      },
      openOptionsPage() {
        optionsOpened += 1;
      },
    },
    contextMenus: {
      removeAll(cb) { cb?.(); },
      create() {},
      onClicked: { addListener() {} },
    },
    storage: {
      local: {
        get: async (defaults) => {
          const out = {};
          for (const [k, v] of Object.entries(defaults)) out[k] = k in localStore ? localStore[k] : v;
          return out;
        },
        set: async (patch) => { Object.assign(localStore, patch); },
      },
      sync: { get: async () => ({}) },
      onChanged: { addListener() {} },
    },
    permissions: {
      contains: async () => false,
      onAdded: { addListener() {} },
      onRemoved: { addListener() {} },
    },
    scripting: {
      getRegisteredContentScripts: async () => [],
      unregisterContentScripts: async () => {},
      registerContentScripts: async () => {},
      executeScript: async () => [{ result: { b64: "", type: "" } }],
    },
    offscreen: {
      createDocument: async () => {
        offscreenCreated += 1;
      },
    },
    tabs: { create() {} },
  };

  await import(path.join(root, "extension/background.js"));
  assert.equal(typeof listener, "function");

  const send = (msg, sender) =>
    new Promise((resolve) => {
      const keepOpen = listener(msg, sender, resolve);
      assert.equal(keepOpen, true);
    });

  const webSender = { tab: { id: 1 }, url: "https://evil.example/page" };
  const extSender = { url: "chrome-extension://test-ext-id/report/report.html" };

  // Privileged ops blocked from web tabs
  for (const op of ["fetchInTab", "takeBlob", "openReport", "openOptions", "resetStats"]) {
    const res = await send({ op, tabId: 2, frameId: 0, url: "https://bank.example", token: "abc" }, webSender);
    assert.deepEqual(res, { error: "forbidden" }, `${op} must be forbidden from web tabs`);
  }

  // Content scripts may still wake the offscreen engine and record stopped leaks
  const eng = await send({ op: "ensureEngine" }, webSender);
  assert.deepEqual(eng, { ok: true });
  assert.equal(offscreenCreated, 1);

  const st1 = await send({ op: "stats", removed: 3, uploads: 1 }, webSender);
  assert.deepEqual(st1, { ok: true });
  assert.equal(badge.text, "3");
  assert.equal(badge.bg, "#10b981");
  assert.equal(localStore.urStats.removed, 3);
  assert.equal(localStore.urStats.uploads, 1);

  await send({ op: "stats", removed: 4, uploads: 1 }, webSender);
  assert.equal(badge.text, "7");
  assert.equal(localStore.urStats.removed, 7);
  assert.equal(localStore.urStats.uploads, 2);

  // Extension pages may reset stats and invoke privileged ops
  const reset = await send({ op: "resetStats" }, extSender);
  assert.deepEqual(reset, { ok: true });
  assert.equal(badge.text, "");
  assert.equal(localStore.urStats.removed, 0);
  assert.equal(localStore.urStats.uploads, 0);

  const opt = await send({ op: "openOptions" }, extSender);
  assert.deepEqual(opt, { ok: true });
  assert.equal(optionsOpened, 1);

  const blobRes = await send({ op: "takeBlob", token: "missing" }, extSender);
  assert.deepEqual(blobRes, { error: "expired" });

  // The report page is a normal tab, so Chrome includes sender.tab for it as well
  const tabbedExt = { tab: { id: 5 }, url: "chrome-extension://test-ext-id/report/report.html" };
  assert.deepEqual(await send({ op: "takeBlob", token: "missing" }, tabbedExt), { error: "expired" });
});

test("extension engine scanStrings detects sensitive strings", async () => {
  const { scanStrings } = await import(path.join(root, "extension/engine/common.js"));
  const { Report } = await import(path.join(root, "extension/engine/report.js"));
  const rep = new Report("sample.txt", "text/plain");
  scanStrings(rep, "Contact alice@example.com at /Users/alice/secret.docx", "body");
  const titles = rep.findings.map((f) => f.title).join(" | ");
  assert.match(titles, /Email/i);
  assert.match(titles, /path|username/i);
});
