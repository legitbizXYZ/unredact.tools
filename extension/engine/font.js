// Fonts: OpenType/TrueType name table (+ DSIG, meta), WOFF. WOFF2 is Brotli-compressed, so its
// name table can't be read here. sfnt fonts can be rewritten with only essential name records.
import { latin1, concat, scanStrings } from "./common.js";

const u16 = (u8, i) => (u8[i] << 8) | u8[i + 1];
const u32 = (u8, i) => ((u8[i] << 24) | (u8[i + 1] << 16) | (u8[i + 2] << 8) | u8[i + 3]) >>> 0;
const be16 = (n) => Uint8Array.of((n >> 8) & 255, n & 255);
const be32 = (n) => Uint8Array.of((n >>> 24) & 255, (n >> 16) & 255, (n >> 8) & 255, n & 255);

export function fontKind(u8) {
  const tag = latin1(u8, 0, 4);
  if (tag === "wOFF") return "woff";
  if (tag === "wOF2") return "woff2";
  if (tag === "ttcf") return "ttc";
  if (tag === "\x00\x01\x00\x00" || tag === "OTTO" || tag === "true" || tag === "typ1") return "sfnt";
  return null;
}

function sfntTables(u8, off = 0) {
  const num = u16(u8, off + 4);
  const map = {};
  for (let i = 0; i < num; i++) {
    const p = off + 12 + i * 16;
    const tag = latin1(u8, p, p + 4);
    map[tag] = { tag, checksum: u32(u8, p + 4), offset: u32(u8, p + 8), length: u32(u8, p + 12), p };
  }
  return map;
}

const NAME_IDS = {
  0: "Copyright", 1: "Family", 2: "Subfamily", 3: "Unique ID", 4: "Full name", 5: "Version",
  6: "PostScript name", 7: "Trademark", 8: "Manufacturer", 9: "Designer", 10: "Description",
  11: "Vendor URL", 12: "Designer URL", 13: "License", 14: "License URL", 16: "Typographic family", 17: "Typographic subfamily",
};

function utf16beText(b) {
  let s = "";
  for (let i = 0; i + 1 < b.length; i += 2) s += String.fromCharCode((b[i] << 8) | b[i + 1]);
  return s;
}

function nameRecords(data) {
  if (data.length < 6) return [];
  const count = u16(data, 2), strOff = u16(data, 4);
  const out = [];
  for (let i = 0; i < count; i++) {
    const p = 6 + i * 12;
    if (p + 12 > data.length) break;
    const platform = u16(data, p), enc = u16(data, p + 2), lang = u16(data, p + 4), id = u16(data, p + 6);
    const len = u16(data, p + 8), off = u16(data, p + 10);
    const raw = data.subarray(strOff + off, strOff + off + len);
    let text = "";
    if (platform === 0 || (platform === 3 && (enc === 1 || enc === 10))) text = utf16beText(raw);
    else if ((platform === 1 && enc === 0) || (platform === 3 && enc === 0)) text = latin1(raw);
    text = text.replace(/\0/g, "").trim();
    if (text) out.push({ platform, enc, lang, id, text });
  }
  return out;
}

// WOFF header is 44 bytes; table entries are 20 bytes each and tables are zlib-compressed when
// compLength < origLength.
function woffDir(u8) {
  const num = u16(u8, 12);
  const out = [];
  for (let i = 0; i < num; i++) {
    const p = 44 + i * 20;
    out.push({ tag: latin1(u8, p, p + 4), offset: u32(u8, p + 4), compLength: u32(u8, p + 8), origLength: u32(u8, p + 12), checksum: u32(u8, p + 16) });
  }
  return out;
}
async function inflate(d) {
  const s = new Blob([d]).stream().pipeThrough(new DecompressionStream("deflate"));
  return new Uint8Array(await new Response(s).arrayBuffer());
}
async function woffTable(u8, ent) {
  const raw = u8.subarray(ent.offset, ent.offset + ent.compLength);
  if (ent.compLength === ent.origLength) return raw;
  try { return await inflate(raw); } catch { return new Uint8Array(); }
}

// ------------------------------------------------------------------ scan
export async function scanFont(report, u8) {
  const kind = fontKind(u8);
  report.filetype ||= kind === "sfnt" ? "font" : kind;
  let records = [];
  if (kind === "sfnt") {
    const t = sfntTables(u8);
    if (t.name) records = nameRecords(u8.subarray(t.name.offset, t.name.offset + t.name.length));
    if (t.DSIG) report.add("low", "tracking", "Digital signature table (DSIG)", "An embedded signature identifies who distributed this font", "OpenType DSIG", "Signature");
    if (t.meta) report.add("low", "hidden-content", "Font meta table", "Extra producer/designer metadata", "OpenType meta", "Meta");
    if (t["GSUB"] || t["GPOS"]) { /* shaping tables: not metadata */ }
  } else if (kind === "woff") {
    for (const ent of woffDir(u8)) if (ent.tag === "name") records = nameRecords(await woffTable(u8, ent));
    report.add("low", "software", "WOFF wrapper", "Compressed OpenType font", "WOFF", "Font container");
  } else if (kind === "woff2") {
    report.add("low", "software", "WOFF2 font", "Brotli-compressed: the name table can't be read in the browser", "WOFF2", "Font container");
  } else if (kind === "ttc") {
    report.add("low", "software", "TrueType collection", "Several fonts packed in one file", "TTC", "Font collection");
  }
  const seen = new Set();
  for (const r of records) {
    const label = NAME_IDS[r.id] || `Name ${r.id}`;
    const personal = [3, 8, 9, 11, 12].includes(r.id);
    const copyright = r.id === 0;
    if (!personal && !copyright) continue;
    if (seen.has(r.id + "\0" + r.text)) continue;
    seen.add(r.id + "\0" + r.text);
    report.add(personal ? "medium" : "low", personal ? "identity" : "software", `Font ${label}`, r.text.slice(0, 200), "name table", personal ? "Font metadata" : "Copyright");
    report.fact(personal ? "identity" : "software", r.text);
    scanStrings(report, r.text, `font ${label}`);
  }
  report.cleanable = kind === "sfnt" && report.findings.length > 0;
  if (kind !== "sfnt") report.cleanNote = `${String(kind).toUpperCase()} can't be rewritten in the browser yet; use the CLI.`;
  return report;
}

// ------------------------------------------------------------------ clean
// Keep only what identifies or renders the font, plus the copyright/license notices.
const KEEP_NAME_IDS = new Set([0, 1, 2, 4, 5, 6, 13, 14, 16, 17]);

function filterName(data) {
  const recs = [];
  const count = u16(data, 2), strOff = u16(data, 4);
  for (let i = 0; i < count; i++) {
    const p = 6 + i * 12;
    if (p + 12 > data.length) break;
    const id = u16(data, p + 6);
    if (!KEEP_NAME_IDS.has(id)) continue;
    const len = u16(data, p + 8), off = u16(data, p + 10);
    recs.push({ platform: u16(data, p), enc: u16(data, p + 2), lang: u16(data, p + 4), id, raw: data.slice(strOff + off, strOff + off + len) });
  }
  recs.sort((a, b) => a.platform - b.platform || a.enc - b.enc || a.lang - b.lang || a.id - b.id);
  let off = 0;
  const recBytes = [];
  const strings = [];
  for (const r of recs) {
    recBytes.push(be16(r.platform), be16(r.enc), be16(r.lang), be16(r.id), be16(r.raw.length), be16(off));
    strings.push(r.raw);
    off += r.raw.length;
  }
  return concat([be16(0), be16(recs.length), be16(6 + recs.length * 12), ...recBytes, ...strings]);
}

function sum32(d) {
  let sum = 0;
  for (let i = 0; i < d.length; i += 4) {
    const v = (((d[i] || 0) << 24) | ((d[i + 1] || 0) << 16) | ((d[i + 2] || 0) << 8) | (d[i + 3] || 0)) >>> 0;
    sum = (sum + v) >>> 0;
  }
  return sum;
}

export function cleanFont(u8) {
  if (fontKind(u8) !== "sfnt") return null;
  const dir = sfntTables(u8);
  const tables = {};
  for (const [tag, t] of Object.entries(dir)) {
    if (tag === "DSIG") continue; // signature over the old bytes
    tables[tag] = tag === "name" ? filterName(u8.subarray(t.offset, t.offset + t.length)) : u8.slice(t.offset, t.offset + t.length);
  }
  const head = tables.head;
  if (head && head.length >= 12) head.set([0, 0, 0, 0], 8); // checkSumAdjustment, recomputed below
  const tags = Object.keys(tables).sort();
  const num = tags.length;
  const entrySelector = Math.floor(Math.log2(num));
  const searchRange = 2 ** entrySelector * 16;
  const headerLen = 12 + num * 16;
  let offset = headerLen;
  const records = [];
  const parts = [];
  for (const tag of tags) {
    const data = tables[tag];
    const pad = (4 - (data.length % 4)) % 4;
    records.push({ tag, checksum: sum32(data), offset, length: data.length });
    parts.push(data, new Uint8Array(pad));
    offset += data.length + pad;
  }
  const headRec = records.find((r) => r.tag === "head");
  const totalLen = offset;
  const out = new Uint8Array(totalLen);
  out.set(u8.subarray(0, 4), 0); // flavor
  out.set(be16(num), 4);
  out.set(be16(searchRange), 6);
  out.set(be16(entrySelector), 8);
  out.set(be16(num * 16 - searchRange), 10);
  records.forEach((r, i) => {
    const p = 12 + i * 16;
    out.set(Uint8Array.from(r.tag, (c) => c.charCodeAt(0)), p);
    out.set(be32(r.checksum), p + 4);
    out.set(be32(r.offset), p + 8);
    out.set(be32(r.length), p + 12);
  });
  let o = headerLen;
  for (const p of parts) { out.set(p, o); o += p.length; }
  if (headRec) {
    const adj = (0xb1b0afba - sum32(out)) >>> 0;
    out.set(be32(adj), headRec.offset + 8);
  }
  return { bytes: out, mime: "font/otf" };
}
