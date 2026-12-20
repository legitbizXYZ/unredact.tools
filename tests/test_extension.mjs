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

test("extension settings resolve per-site modes", async () => {
  const { modeFor, activeMatches } = await import(path.join(root, "extension/shared/settings.js"));
  const s = { sites: { gmail: true, slack: true, discord: false }, custom: ["https://example.com/*"], siteModes: {}, autoClean: false };
  assert.equal(modeFor(s, "https://mail.google.com/u/0/"), "warn");
  assert.equal(modeFor({ ...s, siteModes: { gmail: "auto" } }, "https://mail.google.com/"), "auto");
  assert.equal(modeFor({ ...s, siteModes: { gmail: "off" } }, "https://mail.google.com/"), "off");
  assert.equal(modeFor(s, "https://discord.com/channels/1"), "off"); // switched off
  assert.equal(modeFor(s, "https://example.com/a"), "warn"); // custom site
  assert.equal(modeFor(s, "https://other.example.net/"), "off"); // not configured
  assert.equal(modeFor({ ...s, autoClean: true }, "https://app.slack.com/"), "auto"); // default
  assert.equal(modeFor({ ...s, autoClean: true, siteModes: { slack: "warn" } }, "https://app.slack.com/"), "warn"); // override
  assert.ok(!activeMatches({ ...s, siteModes: { gmail: "off" } }).includes("https://mail.google.com/*"));
  assert.ok(activeMatches({ ...s, siteModes: { gmail: "off" } }).includes("https://app.slack.com/*"));
});

// ------------------------------------------------------------------ audio / font fixtures
const le32 = (n) => Buffer.from([n & 255, (n >> 8) & 255, (n >> 16) & 255, (n >>> 24) & 255]);
const be32 = (n) => Buffer.from([(n >>> 24) & 255, (n >> 16) & 255, (n >> 8) & 255, n & 255]);
const be16 = (n) => Buffer.from([(n >> 8) & 255, n & 255]);
const syncsafe = (n) => Buffer.from([(n >> 21) & 0x7f, (n >> 14) & 0x7f, (n >> 7) & 0x7f, n & 0x7f]);
const id3frame = (id, text) => {
  const data = Buffer.concat([Buffer.from([0]), Buffer.from(text, "latin1")]);
  return Buffer.concat([Buffer.from(id, "latin1"), be32(data.length), Buffer.from([0, 0]), data]);
};
const riffChunk = (id, data) => Buffer.concat([Buffer.from(id, "latin1"), le32(data.length), data, data.length & 1 ? Buffer.from([0]) : Buffer.alloc(0)]);

test("extension audio scan and clean strips MP3 ID3v2 + ID3v1", async () => {
  const { scanAudio, cleanAudio } = await import(path.join(root, "extension/engine/audio.js"));
  const { Report } = await import(path.join(root, "extension/engine/report.js"));
  const frames = Buffer.concat([id3frame("TPE1", "Alice"), id3frame("TIT2", "Secret take")]);
  const tag = Buffer.concat([Buffer.from("ID3"), Buffer.from([3, 0, 0]), syncsafe(frames.length), frames]);
  const audio = Buffer.from([0xff, 0xfb, 0x90, 0x00, 1, 2, 3, 4]);
  const v1 = Buffer.alloc(128);
  v1.write("TAG", 0);
  v1.write("Bob", 33);
  const file = new Uint8Array(Buffer.concat([tag, audio, v1]));

  const rep = new Report("x.mp3", "audio/mpeg", file.length);
  scanAudio(rep, file);
  const titles = rep.findings.map((f) => f.title).join(" | ");
  assert.match(titles, /Artist/);
  assert.match(titles, /ID3v1 artist/);
  assert.equal(rep.cleanable, true);

  const out = cleanAudio(file);
  assert.deepEqual([...out.bytes], [...audio]); // both tags gone, frames untouched
});

test("extension audio scan and clean strips FLAC comments", async () => {
  const { scanAudio, cleanAudio } = await import(path.join(root, "extension/engine/audio.js"));
  const { Report } = await import(path.join(root, "extension/engine/report.js"));
  const block = (type, last, data) => Buffer.concat([Buffer.from([(last ? 0x80 : 0) | type, (data.length >> 16) & 255, (data.length >> 8) & 255, data.length & 255]), data]);
  const vc = Buffer.concat([le32(4), Buffer.from("test"), le32(1), le32(11), Buffer.from("ARTIST=Alice")]);
  const tail = Buffer.from([0xff, 0xf8, 9, 9, 9]);
  const file = new Uint8Array(Buffer.concat([Buffer.from("fLaC"), block(0, false, Buffer.alloc(34)), block(4, false, vc), block(1, true, Buffer.alloc(8)), tail]));

  const rep = new Report("x.flac", "audio/flac", file.length);
  scanAudio(rep, file);
  assert.match(rep.findings.map((f) => f.title).join(" | "), /FLAC tag: ARTIST/);

  const out = cleanAudio(file);
  assert.equal(Buffer.from(out.bytes).indexOf("ARTIST=Alice"), -1);
  assert.deepEqual([...out.bytes.subarray(out.bytes.length - tail.length)], [...tail]);
});

test("extension audio scan and clean strips WAV INFO tags", async () => {
  const { scanAudio, cleanAudio } = await import(path.join(root, "extension/engine/audio.js"));
  const { Report } = await import(path.join(root, "extension/engine/report.js"));
  const fmt = riffChunk("fmt ", Buffer.from([1, 0, 1, 0, 0x44, 0xac, 0, 0, 0x88, 0x58, 1, 0, 2, 0, 16, 0]));
  const info = riffChunk("LIST", Buffer.concat([Buffer.from("INFO"), riffChunk("IART", Buffer.from("Alice"))]));
  const data = riffChunk("data", Buffer.from([1, 2, 3, 4]));
  const body = Buffer.concat([Buffer.from("WAVE"), fmt, info, data]);
  const file = new Uint8Array(Buffer.concat([Buffer.from("RIFF"), le32(body.length), body]));

  const rep = new Report("x.wav", "audio/wav", file.length);
  scanAudio(rep, file);
  assert.match(rep.findings.map((f) => f.title).join(" | "), /WAV Artist/);

  const out = cleanAudio(file);
  const b = Buffer.from(out.bytes);
  assert.equal(b.indexOf("Alice"), -1);
  assert.ok(b.indexOf("fmt ") > 0 && b.indexOf("data") > 0);
});

test("extension font scan and clean keeps essentials, drops personal name records", async () => {
  const { scanFont, cleanFont } = await import(path.join(root, "extension/engine/font.js"));
  const { Report } = await import(path.join(root, "extension/engine/report.js"));
  const u16b = (n) => Buffer.from([(n >> 8) & 255, n & 255]);
  const nameTable = (recs) => {
    const strings = recs.map(([, t]) => Buffer.from(t, "utf16le").swap16());
    const strOff = 6 + recs.length * 12;
    let off = 0;
    const entries = recs.map(([id], i) => {
      const e = Buffer.alloc(12);
      e.writeUInt16BE(3, 0); e.writeUInt16BE(1, 2); e.writeUInt16BE(0x409, 4);
      e.writeUInt16BE(id, 6); e.writeUInt16BE(strings[i].length, 8); e.writeUInt16BE(off, 10);
      off += strings[i].length;
      return e;
    });
    return Buffer.concat([Buffer.from([0, 0]), u16b(recs.length), u16b(strOff), ...entries, ...strings]);
  };
  const sfnt = (tables) => {
    const tags = Object.keys(tables).sort();
    const headerLen = 12 + tags.length * 16;
    let off = headerLen;
    const recs = [];
    const parts = [];
    for (const tag of tags) {
      const d = tables[tag];
      const pad = (4 - (d.length % 4)) % 4;
      recs.push({ tag, off, len: d.length });
      parts.push(d, Buffer.alloc(pad));
      off += d.length + pad;
    }
    const out = Buffer.alloc(off);
    out.writeUInt32BE(0x00010000, 0);
    out.writeUInt16BE(tags.length, 4);
    recs.forEach((r, i) => { const p = 12 + i * 16; out.write(r.tag, p, "latin1"); out.writeUInt32BE(r.off, p + 8); out.writeUInt32BE(r.len, p + 12); });
    let o = headerLen;
    for (const p of parts) { p.copy(out, o); o += p.length; }
    return out;
  };
  const head = Buffer.alloc(54);
  head.writeUInt32BE(0x5f0f3cf5, 12);
  const font = new Uint8Array(sfnt({ head, name: nameTable([[1, "Test Sans"], [3, "UNIQUE-123"], [9, "Alice Doe"]]) }));

  const rep = new Report("x.ttf", "font", font.length);
  await scanFont(rep, font);
  const titles = rep.findings.map((f) => f.title).join(" | ");
  assert.match(titles, /Designer/);
  assert.match(titles, /Unique ID/);
  assert.equal(rep.cleanable, true);

  const out = cleanFont(font);
  assert.ok(out);
  const b = Buffer.from(out.bytes);
  assert.equal(b.indexOf(Buffer.from("Alice Doe", "utf16le").swap16()), -1);
  assert.ok(b.indexOf(Buffer.from("Test Sans", "utf16le").swap16()) > 0);
  const rep2 = new Report("x.ttf", "font", out.bytes.length);
  await scanFont(rep2, out.bytes);
  assert.equal(rep2.findings.filter((f) => /Designer|Unique ID/.test(f.title)).length, 0);
});

test("extension TIFF cleaner removes metadata and keeps pixel strips", async () => {
  const { cleanTiff } = await import(path.join(root, "extension/engine/tiff.js"));
  const b = Buffer.alloc(74);
  b.write("II", 0, "latin1"); b.writeUInt16LE(42, 2); b.writeUInt32LE(8, 4);
  b.writeUInt16LE(4, 8);
  const entry = (i, tag, type, count, v) => {
    const p = 10 + i * 12;
    b.writeUInt16LE(tag, p); b.writeUInt16LE(type, p + 2); b.writeUInt32LE(count, p + 4);
    if (type === 3 && count === 1) b.writeUInt16LE(v, p + 8); else b.writeUInt32LE(v, p + 8);
  };
  entry(0, 0x0100, 3, 1, 8);   // ImageWidth
  entry(1, 0x013b, 2, 8, 62);  // Artist -> "Alice"
  entry(2, 0x0111, 4, 1, 70);  // StripOffsets
  entry(3, 0x0117, 4, 1, 4);   // StripByteCounts
  b.writeUInt32LE(0, 10 + 4 * 12);
  b.write("Alice\0\0\0", 62, "latin1");
  b.set([9, 8, 7, 6], 70);

  const out = cleanTiff(new Uint8Array(b));
  const c = Buffer.from(out.bytes);
  assert.equal(c.indexOf("Alice"), -1);
  assert.deepEqual([...c.subarray(70, 74)], [9, 8, 7, 6]); // pixels untouched
  assert.equal(c.readUInt16LE(8), 3); // Artist entry compacted out
});

test("extension HEIC cleaner drops the Exif item and repairs item offsets", async () => {
  const { cleanHeic } = await import(path.join(root, "extension/engine/heic.js"));
  const bx = (type, payload) => {
    const h = Buffer.alloc(8);
    h.writeUInt32BE(payload.length + 8); h.write(type, 4, "latin1");
    return Buffer.concat([h, payload]);
  };
  const infe = (id, type) => bx("infe", Buffer.concat([Buffer.from([2, 0, 0, 0]), Buffer.from([id >> 8, id & 255]), Buffer.from([0, 0]), Buffer.from(type, "latin1"), Buffer.from([0])]));
  const ftyp = bx("ftyp", Buffer.concat([Buffer.from("heic"), Buffer.from([0, 0, 0, 0]), Buffer.from("mif1")]));
  const iinf = bx("iinf", Buffer.concat([Buffer.from([0, 0, 0, 0]), Buffer.from([0, 2]), infe(1, "hvc1"), infe(2, "Exif")]));
  const ilocFor = (off1) => bx("iloc", Buffer.concat([
    Buffer.from([0, 0, 0, 0, 0x44, 0x00, 0, 2]),
    Buffer.from([0, 1, 0, 0, 0, 1]), be32(off1), be32(4),
    Buffer.from([0, 2, 0, 0, 0, 1]), be32(off1 + 4), be32(6),
  ]));
  const meta = (off1) => bx("meta", Buffer.concat([Buffer.from([0, 0, 0, 0]), iinf, ilocFor(off1)]));
  const mdatBody = Buffer.from([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  const mdat = bx("mdat", mdatBody);
  const off1 = ftyp.length + meta(0).length + 8; // mdat body start
  const file = Buffer.concat([ftyp, meta(off1), mdat]);

  const out = cleanHeic(new Uint8Array(file));
  assert.ok(out);
  const c = Buffer.from(out.bytes);
  assert.equal(c.indexOf(Buffer.from([5, 6, 7, 8, 9, 10])), -1); // Exif payload gone
  const pos = c.indexOf(Buffer.from([1, 2, 3, 4]));
  assert.ok(pos > 0);
  const il = c.indexOf(Buffer.from("iloc"));
  assert.equal(c.readUInt32BE(il + 18), pos); // repaired extent offset points at the primary item
});
