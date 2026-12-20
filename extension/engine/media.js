// MP4 / MOV: QuickTime + ISO metadata (GPS, device, author) and lossless metadata removal.
// Cleaning drops udta/meta/uuid boxes and repairs the stco/co64 chunk offsets that move with them.
import { latin1, utf8, concat, scanStrings, mapsLink } from "./common.js";

const u32 = (u8, i) => ((u8[i] << 24) | (u8[i + 1] << 16) | (u8[i + 2] << 8) | u8[i + 3]) >>> 0;
const u64 = (u8, i) => u32(u8, i) * 0x100000000 + u32(u8, i + 4);
const be32 = (n) => Uint8Array.of((n >>> 24) & 255, (n >> 16) & 255, (n >> 8) & 255, n & 255);

function boxes(u8, start, end) {
  const out = [];
  for (let i = start; i + 8 <= end;) {
    let size = u32(u8, i);
    const type = latin1(u8, i + 4, i + 8);
    let hdr = 8;
    if (size === 1) { size = u64(u8, i + 8); hdr = 16; }
    else if (size === 0) size = end - i;
    if (size < hdr || i + size > end) break;
    out.push({ type, start: i, end: i + size, hdr, body: i + hdr, size });
    i += size;
  }
  return out;
}

// QuickTime "mdta" metadata: moov/meta/keys lists names, moov/meta/ilst holds values by 1-based index.
function mdtaTags(u8) {
  const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  const out = {};
  const walk = (start, end, depth) => {
    let keys = null;
    for (let i = start; i + 8 <= end;) {
      let size = dv.getUint32(i);
      const type = latin1(u8, i + 4, i + 8);
      let hdr = 8;
      if (size === 1 && i + 16 <= end) { size = Number(dv.getBigUint64(i + 8)); hdr = 16; }
      if (size === 0) size = end - i;
      if (size < 8 || i + size > end) break;
      const body = i + hdr;
      if (["moov", "udta", "trak"].includes(type) && depth < 4) walk(body, i + size, depth + 1);
      if (type === "meta") {
        // QuickTime meta has no version/flags; ISO meta does
        const isoMeta = latin1(u8, body + 4, body + 8) !== "hdlr";
        walk(body + (isoMeta ? 4 : 0), i + size, depth + 1);
      }
      if (type === "keys") {
        keys = [];
        const n = dv.getUint32(body + 4);
        let p = body + 8;
        for (let k = 0; k < n && p + 8 <= i + size; k++) {
          const ks = dv.getUint32(p);
          keys.push(latin1(u8, p + 8, p + ks));
          p += ks;
        }
        out.__keys = keys;
      }
      if (type === "ilst") {
        for (let p = body; p + 8 <= i + size;) {
          const is = dv.getUint32(p);
          if (is < 8) break;
          const idx = dv.getUint32(p + 4);
          const d = p + 8;
          if (latin1(u8, d + 4, d + 8) === "data") {
            const ds = dv.getUint32(d);
            const v = utf8(u8.subarray(d + 16, d + ds)).replace(/\0+$/, "");
            const name = out.__keys?.[idx - 1] ?? latin1(u8, p + 4, p + 8).replace("\xa9", "©");
            out[name] = v;
          }
          p += is;
        }
      }
      i += size;
    }
  };
  try { walk(0, u8.length, 0); } catch { /* malformed */ }
  delete out.__keys;
  return out;
}

const mimeFor = (u8) => {
  const brand = latin1(u8, 8, 12);
  if (brand.startsWith("qt")) return "video/quicktime";
  if (/^M4[ABP]/.test(brand)) return "audio/mp4";
  return "video/mp4";
};

// ------------------------------------------------------------------ scan
export function scanMedia(r, u8) {
  r.filetype = "video";
  const head = latin1(u8, 0, Math.min(u8.length, 4 << 20));
  const tail = u8.length > 4 << 20 ? latin1(u8, u8.length - (4 << 20)) : "";
  const s = head + tail;
  const loc = /([+-]\d{1,2}\.\d{3,})([+-]\d{1,3}\.\d{3,})([+-]\d+(?:\.\d+)?)?\/?/.exec(s);
  if (loc) {
    const lat = parseFloat(loc[1]), lon = parseFloat(loc[2]);
    if (Math.abs(lat) <= 90 && Math.abs(lon) <= 180) {
      r.add("critical", "location", "GPS coordinates", `${lat}, ${lon} → ${mapsLink(lat, lon)}`, "video metadata", "GPS");
      r.fact("location", `GPS ${lat}, ${lon}`);
    }
  }
  const tags = mdtaTags(u8);
  const MAP = {
    "com.apple.quicktime.make": ["Device make", "medium", "device", "Device"],
    "com.apple.quicktime.model": ["Device model", "medium", "device", "Device"],
    "com.apple.quicktime.software": ["Software", "low", "software", "Software"],
    "com.android.manufacturer": ["Device make", "medium", "device", "Device"],
    "com.android.model": ["Device model", "medium", "device", "Device"],
    "com.apple.quicktime.author": ["Author", "high", "identity", "Author"],
    "artist": ["Artist", "high", "identity", "Author"],
  };
  for (const [k, v] of Object.entries(tags)) {
    const m = MAP[k];
    if (m && v) { r.add(m[1], m[2], m[0], v, "video metadata", m[3]); r.fact(m[2] === "identity" ? "identity" : m[2], v); }
  }
  const art = /©ART.{12}([\x20-\x7e]{2,60})/.exec(s);
  if (art) { r.add("high", "identity", "Artist", art[1], "video metadata", "Author"); r.fact("identity", art[1]); }
  scanStrings(r, s.slice(0, 200000).match(/[\x20-\x7e]{12,}/g)?.join("\n") || "", "video metadata", "medium");

  const tops = boxes(u8, 0, u8.length);
  const canClean = tops.some((b) => b.type === "moov") && !tops.some((b) => b.type === "moof");
  r.cleanable = canClean;
  r.cleanNote = canClean ? "Removes GPS, device and author boxes; the video itself is untouched." : "This video can't be cleaned in the browser yet; run `unredact.tools sanitize` locally.";
}

// ------------------------------------------------------------------ clean
const CONTAINER = new Set(["moov", "trak", "mdia", "minf", "stbl", "edts", "dinf"]);

function boxHeader(type, size) {
  const h = new Uint8Array(8);
  h.set(be32(size), 0);
  h.set(Uint8Array.from(type, (c) => c.charCodeAt(0)), 4);
  return h;
}

// Rebuild a container box without udta/meta/uuid, collecting the removed byte ranges.
function rebuild(u8, box, removed) {
  const parts = [];
  for (const k of boxes(u8, box.body, box.end)) {
    if (k.type === "udta" || k.type === "meta" || k.type === "uuid") { removed.push([k.start, k.end]); continue; }
    parts.push(CONTAINER.has(k.type) ? rebuild(u8, k, removed) : u8.subarray(k.start, k.end));
  }
  const body = concat(parts);
  return concat([boxHeader(box.type, body.length + 8), body]);
}

// Chunk offsets are absolute file positions: subtract every removed range that sits before one.
function patchOffsets(u8, start, end, removed) {
  const shift = (o) => {
    let d = 0;
    for (const [a, b] of removed) if (b <= o) d += b - a;
    return Math.max(0, o - d);
  };
  for (const b of boxes(u8, start, end)) {
    if (b.type === "stco") {
      const n = u32(u8, b.body + 4);
      for (let i = 0; i < n; i++) { const p = b.body + 8 + i * 4; u8.set(be32(shift(u32(u8, p))), p); }
    } else if (b.type === "co64") {
      const n = u32(u8, b.body + 4);
      for (let i = 0; i < n; i++) {
        const p = b.body + 8 + i * 8;
        const v = shift(u64(u8, p));
        u8.set(be32(Math.floor(v / 0x100000000)), p);
        u8.set(be32(v >>> 0), p + 4);
      }
    } else if (CONTAINER.has(b.type)) {
      patchOffsets(u8, b.body, b.end, removed);
    }
  }
}

export function cleanMedia(u8) {
  const tops = boxes(u8, 0, u8.length);
  if (!tops.length || tops.some((b) => b.type === "moof")) return null; // fragmented: leave it
  const moov = tops.find((b) => b.type === "moov");
  if (!moov) return null;
  const removed = [];
  const parts = [];
  let lastEnd = 0;
  for (const b of tops) {
    if (b.type === "moov") parts.push(rebuild(u8, b, removed));
    else if (b.type === "uuid" || b.type === "meta") removed.push([b.start, b.end]);
    else parts.push(u8.subarray(b.start, b.end));
    lastEnd = b.end;
  }
  if (lastEnd < u8.length) parts.push(u8.subarray(lastEnd));
  if (!removed.length) return null;
  const out = concat(parts);
  const newMoov = boxes(out, 0, out.length).find((b) => b.type === "moov");
  if (newMoov) patchOffsets(out, newMoov.body, newMoov.end, removed);
  return { bytes: out, mime: mimeFor(u8) };
}
