// HEIC/HEIF: remove the Exif and XMP items from the meta box and their payloads from mdat, then
// repair every iloc offset. The primary image item is untouched. Only mdat-backed items are handled.
import { latin1, concat } from "./common.js";

const u16 = (u8, i) => (u8[i] << 8) | u8[i + 1];
const u32 = (u8, i) => ((u8[i] << 24) | (u8[i + 1] << 16) | (u8[i + 2] << 8) | u8[i + 3]) >>> 0;
const be16 = (n) => Uint8Array.of((n >> 8) & 255, n & 255);
const be32 = (n) => Uint8Array.of((n >>> 24) & 255, (n >> 16) & 255, (n >> 8) & 255, n & 255);

function boxes(u8, start, end) {
  const out = [];
  for (let i = start; i + 8 <= end;) {
    let size = u32(u8, i);
    const type = latin1(u8, i + 4, i + 8);
    let hdr = 8;
    if (size === 1) { size = u32(u8, i + 8) * 0x100000000 + u32(u8, i + 12); hdr = 16; }
    else if (size === 0) size = end - i;
    if (size < hdr || i + size > end) break;
    out.push({ type, start: i, end: i + size, body: i + hdr, hdr, size });
    i += size;
  }
  return out;
}

const box = (type, payload) => {
  if (payload.length + 8 > 0xffffffff) {
    const h = new Uint8Array(16);
    h.set(be32(1), 0);
    h.set(Uint8Array.from(type, (c) => c.charCodeAt(0)), 4);
    h.set(be32(Math.floor((payload.length + 16) / 0x100000000)), 8);
    h.set(be32((payload.length + 16) >>> 0), 12);
    return concat([h, payload]);
  }
  const h = new Uint8Array(8);
  h.set(be32(payload.length + 8), 0);
  h.set(Uint8Array.from(type, (c) => c.charCodeAt(0)), 4);
  return concat([h, payload]);
};

const readN = (u8, p, n) => (n === 0 ? 0 : n === 4 ? u32(u8, p) : n === 8 ? u32(u8, p) * 0x100000000 + u32(u8, p + 4) : 0);
function writeN(out, p, n, v) {
  if (n === 4) out.set(be32(v >>> 0), p);
  else if (n === 8) { out.set(be32(Math.floor(v / 0x100000000)), p); out.set(be32(v >>> 0), p + 4); }
}

// ------------------------------------------------------------------ iloc
function parseIloc(data) {
  const version = data[0];
  let p = 4;
  const offSize = data[p] >> 4, lenSize = data[p] & 15, baseSize = data[p + 1] >> 4;
  p += 2;
  const count = version < 2 ? u16(data, p) : u32(data, p);
  p += version < 2 ? 2 : 4;
  const items = [];
  for (let i = 0; i < count; i++) {
    const id = version < 2 ? u16(data, p) : u32(data, p);
    p += version < 2 ? 2 : 4;
    let construction = 0;
    if (version === 1 || version === 2) { construction = u16(data, p) & 15; p += 2; }
    const dataRef = u16(data, p); p += 2;
    const base = readN(data, p, baseSize); p += baseSize;
    const extentCount = u16(data, p); p += 2;
    const extents = [];
    for (let k = 0; k < extentCount; k++) {
      const off = readN(data, p, offSize); p += offSize;
      const len = readN(data, p, lenSize); p += lenSize;
      extents.push({ off, len });
    }
    items.push({ id, construction, dataRef, base, extents });
  }
  return { version, offSize, lenSize, baseSize, items };
}

function buildIloc(version, offSize, lenSize, baseSize, items) {
  const idSize = version < 2 ? 2 : 4;
  const hasMethod = version === 1 || version === 2;
  let size = 4 + 2 + (version < 2 ? 2 : 4);
  for (const it of items) size += idSize + (hasMethod ? 2 : 0) + 2 + baseSize + 2 + it.extents.length * (offSize + lenSize);
  let p = 0;
  const payload = new Uint8Array(size);
  payload[0] = version;
  payload[4] = (offSize << 4) | lenSize;
  payload[5] = baseSize << 4;
  p = 6;
  if (version < 2) { payload.set(be16(items.length), p); p += 2; } else { payload.set(be32(items.length), p); p += 4; }
  for (const it of items) {
    if (version < 2) { payload.set(be16(it.id), p); p += 2; } else { payload.set(be32(it.id), p); p += 4; }
    if (hasMethod) { payload.set(be16(it.construction), p); p += 2; }
    payload.set(be16(it.dataRef), p); p += 2;
    p += baseSize; // base offset is folded into each extent
    payload.set(be16(it.extents.length), p); p += 2;
    for (const e of it.extents) {
      writeN(payload, p, offSize, e.off); p += offSize;
      writeN(payload, p, lenSize, e.len); p += lenSize;
    }
  }
  return box("iloc", payload);
}

// ------------------------------------------------------------------ iinf / iref / ipma
function parseIinf(data) {
  const version = data[0];
  let p = 4;
  const count = version === 0 ? u16(data, p) : u32(data, p);
  p += version === 0 ? 2 : 4;
  const entries = [];
  for (let i = 0; i < count && p + 8 <= data.length; i++) {
    const size = u32(data, p);
    if (size < 8) break;
    const type = latin1(data, p + 4, p + 8);
    const v = data[p + 8];
    let id = 0, itemType = "";
    if (v >= 2) {
      id = v === 2 ? u16(data, p + 12) : u32(data, p + 12);
      const tp = v === 2 ? p + 16 : p + 18;
      itemType = latin1(data, tp, tp + 4);
    }
    entries.push({ id, itemType, type, raw: data.slice(p, p + size) });
    p += size;
  }
  return { version, entries };
}
function buildIinf(version, entries) {
  const head = new Uint8Array(4 + (version === 0 ? 2 : 4));
  head[0] = version;
  if (version === 0) head.set(be16(entries.length), 4); else head.set(be32(entries.length), 4);
  return box("iinf", concat([head, ...entries]));
}

function parseIref(data) {
  const version = data[0];
  const idSize = version === 0 ? 2 : 4;
  const refs = [];
  for (const b of boxes(data, 4, data.length)) {
    const from = idSize === 2 ? u16(data, b.body) : u32(data, b.body);
    const count = u16(data, b.body + idSize);
    const to = [];
    for (let i = 0; i < count; i++) to.push(idSize === 2 ? u16(data, b.body + idSize + 2 + i * 2) : u32(data, b.body + idSize + 2 + i * 4));
    refs.push({ type: b.type, from, to });
  }
  return { version, refs };
}
function buildIref(version, refs) {
  const idSize = version === 0 ? 2 : 4;
  const kids = refs.filter((r) => r.to.length).map((r) => {
    const payload = new Uint8Array(idSize + 2 + r.to.length * idSize);
    if (idSize === 2) payload.set(be16(r.from), 0); else payload.set(be32(r.from), 0);
    payload.set(be16(r.to.length), idSize);
    r.to.forEach((id, i) => { if (idSize === 2) payload.set(be16(id), idSize + 2 + i * 2); else payload.set(be32(id), idSize + 2 + i * 4); });
    return box(r.type, payload);
  });
  return box("iref", concat([Uint8Array.of(version, 0, 0, 0), ...kids]));
}

function parseIpma(data) {
  const version = data[0];
  const flags = u32(data, 0) & 0xffffff;
  const idSize = version < 1 ? 2 : 4;
  const aSize = flags & 1 ? 2 : 1;
  let p = 4;
  const count = u32(data, p); p += 4;
  const entries = [];
  for (let i = 0; i < count; i++) {
    const id = idSize === 2 ? u16(data, p) : u32(data, p); p += idSize;
    const n = data[p++];
    const assoc = data.slice(p, p + n * aSize); p += n * aSize;
    entries.push({ id, assoc });
  }
  return { version, flags, aSize, entries };
}
function buildIpma(version, flags, aSize, entries) {
  const idSize = version < 1 ? 2 : 4;
  let size = 8;
  for (const e of entries) size += idSize + 1 + e.assoc.length;
  const payload = new Uint8Array(size);
  payload[0] = version;
  payload[1] = (flags >> 16) & 255; payload[2] = (flags >> 8) & 255; payload[3] = flags & 255;
  payload.set(be32(entries.length), 4);
  let p = 8;
  for (const e of entries) {
    if (idSize === 2) payload.set(be16(e.id), p); else payload.set(be32(e.id), p);
    p += idSize;
    payload[p++] = e.assoc.length / aSize;
    payload.set(e.assoc, p); p += e.assoc.length;
  }
  return box("ipma", payload);
}

// ------------------------------------------------------------------ plan
const META_TYPES = new Set(["Exif", "mime", "xml ", "XMP "]);

function plan(u8) {
  const tops = boxes(u8, 0, u8.length);
  const meta = tops.find((b) => b.type === "meta");
  if (!meta) return null;
  const kids = boxes(u8, meta.body + 4, meta.end); // meta is a FullBox
  const byType = (t) => kids.find((k) => k.type === t);
  const ilocBox = byType("iloc"), iinfBox = byType("iinf"), irefBox = byType("iref"), ipmaBox = kids.find((k) => k.type === "iprp") && boxes(u8, byType("iprp").body, byType("iprp").end).find((k) => k.type === "ipma");
  if (!ilocBox || !iinfBox) return null;
  const iloc = parseIloc(u8.subarray(ilocBox.body, ilocBox.end));
  const iinf = parseIinf(u8.subarray(iinfBox.body, iinfBox.end));
  const removedIds = new Set(iinf.entries.filter((e) => META_TYPES.has(e.itemType)).map((e) => e.id));
  if (!removedIds.size) return null;
  if (iloc.items.some((it) => removedIds.has(it.id) && (it.construction !== 0 || it.dataRef !== 0))) return null;
  if (iloc.items.some((it) => it.construction !== 0)) return null; // idat-backed items: leave alone
  const kept = iloc.items.filter((it) => !removedIds.has(it.id));
  if (iloc.offSize === 0 && iloc.items.some((it) => it.extents.length)) return null;
  // every removed item must have real extents in the file
  const ranges = [];
  for (const it of iloc.items) if (removedIds.has(it.id)) for (const e of it.extents) if (e.len) ranges.push([it.base + e.off, it.base + e.off + e.len]);
  if (!ranges.length) return null;
  ranges.sort((a, b) => a[0] - b[0]);
  const merged = [];
  for (const r of ranges) {
    const last = merged[merged.length - 1];
    if (last && r[0] <= last[1]) last[1] = Math.max(last[1], r[1]);
    else merged.push([...r]);
  }
  // We can only repair offsets if every removed range sits inside one mdat and no kept
  // extent overlaps it.
  for (const [a, b] of merged) {
    if (!tops.some((t) => t.type === "mdat" && a >= t.body && b <= t.end)) return null;
    for (const it of kept) for (const e of it.extents) {
      const s = it.base + e.off, en = s + e.len;
      if (s < b && en > a) return null;
    }
  }
  return { tops, meta, kids, iloc, ilocBox, iinf, iinfBox, irefBox, ipmaBox, removedIds, kept, ranges: merged };
}

export function heicCleanable(u8) {
  try { return !!plan(u8); } catch { return false; }
}

export function cleanHeic(input) {
  const u8 = input.slice();
  const p = plan(u8);
  if (!p) return null;

  const before = (o) => p.ranges.reduce((a, [x, y]) => a + (y <= o ? y - x : 0), 0);
  // First pass with placeholder offsets to learn how much smaller meta gets.
  const kept0 = p.kept.map((it) => ({ ...it, extents: it.extents.map((e) => ({ ...e, off: 0 })) }));
  const newIloc0 = buildIloc(p.iloc.version, p.iloc.offSize, p.iloc.lenSize, p.iloc.baseSize, kept0);
  const newIinf = buildIinf(p.iinf.version, p.iinf.entries.filter((e) => !p.removedIds.has(e.id)).map((e) => e.raw));
  const iref = p.irefBox ? parseIref(u8.subarray(p.irefBox.body, p.irefBox.end)) : null;
  const newIref = iref ? buildIref(iref.version, iref.refs.map((r) => ({ ...r, to: r.to.filter((id) => !p.removedIds.has(id)) })).filter((r) => !p.removedIds.has(r.from))) : null;
  const ipma = p.ipmaBox ? parseIpma(u8.subarray(p.ipmaBox.body, p.ipmaBox.end)) : null;
  const newIpma = ipma ? buildIpma(ipma.version, ipma.flags, ipma.aSize, ipma.entries.filter((e) => !p.removedIds.has(e.id))) : null;

  const rebuildMeta = (ilocBytes) => {
    const parts = [u8.subarray(p.meta.body, p.meta.body + 4)];
    for (const k of p.kids) {
      let b = u8.subarray(k.start, k.end);
      if (k.type === "iloc") b = ilocBytes;
      else if (k.type === "iinf") b = newIinf;
      else if (k.type === "iref" && newIref) b = newIref;
      else if (k.type === "iprp" && newIpma) {
        const inner = boxes(u8, k.body, k.end).map((x) => (x.type === "ipma" ? newIpma : u8.subarray(x.start, x.end)));
        b = box("iprp", concat(inner));
      }
      parts.push(b);
    }
    return box("meta", concat(parts));
  };

  const meta0 = rebuildMeta(newIloc0);
  const delta = p.meta.size - meta0.length;

  // Final offsets: drop removed payload bytes and shift by the meta shrink.
  const shift = (o) => Math.max(0, o - before(o) - (o >= p.meta.end ? delta : 0));
  const kept1 = p.kept.map((it) => ({ ...it, extents: it.extents.map((e) => ({ ...e, off: shift(it.base + e.off) })) }));
  const newIloc = buildIloc(p.iloc.version, p.iloc.offSize, p.iloc.lenSize, p.iloc.baseSize, kept1);
  const newMeta = rebuildMeta(newIloc);

  // Rebuild every mdat without the removed ranges.
  const parts = [];
  let lastEnd = 0;
  for (const t of p.tops) {
    if (t.type === "meta") { parts.push(newMeta); lastEnd = t.end; continue; }
    if (t.type !== "mdat") { parts.push(u8.subarray(t.start, t.end)); lastEnd = t.end; continue; }
    const segs = [];
    let cur = t.body;
    for (const [a, b] of p.ranges.filter(([a, b]) => a >= t.body && b <= t.end).sort((x, y) => x[0] - y[0])) {
      if (a > cur) segs.push(u8.subarray(cur, a));
      cur = Math.max(cur, b);
    }
    if (cur < t.end) segs.push(u8.subarray(cur, t.end));
    const body = segs.length ? segs.reduce((x, y) => concat([x, y])) : new Uint8Array();
    parts.push(box("mdat", body));
    lastEnd = t.end;
  }
  if (lastEnd < u8.length) parts.push(u8.subarray(lastEnd));
  return { bytes: concat(parts), mime: "image/heic" };
}
