// TIFF: metadata removal that keeps the image data. Entries are compacted out of each IFD, their
// values (and Exif/GPS sub-IFDs, thumbnails) are zeroed, and strip/tile data is protected.

const TYPE_SIZE = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 6: 1, 7: 1, 8: 2, 9: 4, 10: 8, 11: 4, 12: 8, 13: 4, 16: 8, 17: 8, 18: 8 };

// Tags that carry identity, location, software, timestamps or free text.
const REMOVE = new Set([
  0x010d, 0x010e, 0x010f, 0x0110, 0x0131, 0x0132, 0x013b, 0x013c, 0x013d, 0x8298,
  0x8769, 0x8825, 0x83bb, 0x8649, 0x02bc, 0x927c, 0xc4a5,
  0x9c9b, 0x9c9c, 0x9c9d, 0x9c9e, 0x9c9f,
]);
const SUB_IFD = new Set([0x8769, 0x8825, 0xa005]);

export function tiffInfo(u8) {
  const le = u8[0] === 0x49;
  const u16 = (i) => (le ? u8[i] | (u8[i + 1] << 8) : (u8[i] << 8) | u8[i + 1]);
  const u32 = (i) => (le ? (u8[i] | (u8[i + 1] << 8) | (u8[i + 2] << 16) | (u8[i + 3] << 24)) >>> 0 : ((u8[i] << 24) | (u8[i + 1] << 16) | (u8[i + 2] << 8) | u8[i + 3]) >>> 0);
  const w16 = (i, v) => { if (le) { u8[i] = v & 255; u8[i + 1] = (v >> 8) & 255; } else { u8[i] = (v >> 8) & 255; u8[i + 1] = v & 255; } };
  const w32 = (i, v) => {
    if (le) { u8[i] = v & 255; u8[i + 1] = (v >> 8) & 255; u8[i + 2] = (v >> 16) & 255; u8[i + 3] = (v >>> 24) & 255; }
    else { u8[i] = (v >>> 24) & 255; u8[i + 1] = (v >> 16) & 255; u8[i + 2] = (v >> 8) & 255; u8[i + 3] = v & 255; }
  };
  return { le, u16, u32, w16, w32 };
}

export function cleanTiff(input) {
  const u8 = input.slice();
  if (u8.length < 8 || (u8[0] !== 0x49 && u8[0] !== 0x4d)) return null;
  const t = tiffInfo(u8);
  if (t.u16(2) !== 42) return null; // classic TIFF only (not BigTIFF)
  const protectedRanges = [];
  const zeroRanges = [];

  const zeroRange = (a, b) => { a = Math.max(8, a); b = Math.min(u8.length, b); if (b > a) zeroRanges.push([a, b]); };

  // Walk a kept IFD to record strip/tile/thumbnail payloads we must never overwrite.
  const payloads = (off) => {
    const n = t.u16(off);
    const vals = {};
    for (let i = 0; i < n; i++) {
      const p = off + 2 + i * 12;
      const tag = t.u16(p), type = t.u16(p + 2), count = t.u32(p + 4);
      const size = (TYPE_SIZE[type] || 1) * count;
      const vo = size <= 4 ? p + 8 : t.u32(p + 8);
      if ([0x0111, 0x0117, 0x0144, 0x0145, 0x0201, 0x0202].includes(tag)) vals[tag] = { vo, type, count, size };
    }
    const ranges = [];
    const pair = (offs, lens) => {
      if (!offs || !lens) return;
      for (let k = 0; k < offs.count; k++) {
        const o = offs.type === 3 ? t.u16(offs.vo + 2 * k) : t.u32(offs.vo + 4 * k);
        const l = lens.type === 3 ? t.u16(lens.vo + 2 * k) : t.u32(lens.vo + 4 * k);
        ranges.push([o, o + l]);
      }
    };
    pair(vals[0x0111], vals[0x0117]);
    pair(vals[0x0144], vals[0x0145]);
    if (vals[0x0201] && vals[0x0202]) {
      const o = vals[0x0201].count === 1 ? t.u32(vals[0x0201].vo) : t.u16(vals[0x0201].vo);
      const l = vals[0x0202].count === 1 ? t.u32(vals[0x0202].vo) : t.u16(vals[0x0202].vo);
      ranges.push([o, o + l]);
    }
    return ranges;
  };

  // Zero an IFD and every value it points at (Exif/GPS sub-IFDs, maker notes).
  const zeroIfd = (off, depth = 0) => {
    if (!off || depth > 4 || off + 2 > u8.length) return;
    const n = t.u16(off);
    if (off + 2 + n * 12 + 4 > u8.length) return;
    for (let i = 0; i < n; i++) {
      const p = off + 2 + i * 12;
      const type = t.u16(p + 2), count = t.u32(p + 4);
      const size = (TYPE_SIZE[type] || 1) * count;
      if (size > 4) {
        const vo = t.u32(p + 8);
        zeroRange(vo, vo + size);
        if (SUB_IFD.has(t.u16(p))) zeroIfd(vo, depth + 1);
      }
    }
    zeroRange(off, off + 2 + n * 12 + 4);
  };

  let off = t.u32(4);
  let prevNextPos = 4;
  const seen = new Set();
  while (off && !seen.has(off) && off + 2 <= u8.length) {
    seen.add(off);
    const n = t.u16(off);
    if (off + 2 + n * 12 + 4 > u8.length) break;
    const nextOff = t.u32(off + 2 + n * 12);
    let thumb = false;
    const kept = [];
    for (let i = 0; i < n; i++) {
      const p = off + 2 + i * 12;
      const tag = t.u16(p), type = t.u16(p + 2), count = t.u32(p + 4);
      const size = (TYPE_SIZE[type] || 1) * count;
      const vo = size <= 4 ? p + 8 : t.u32(p + 8);
      if (tag === 0x00fe && t.u32(p + 8) & 1) thumb = true; // reduced-resolution image
      if (tag === 0x0201) thumb = true; // JPEG thumbnail
      if (REMOVE.has(tag)) {
        zeroRange(vo, vo + size);
        if (SUB_IFD.has(tag)) zeroIfd(vo);
        continue;
      }
      kept.push(p);
    }
    if (thumb) {
      // destroy the preview (it can show what was cropped) and unlink this IFD
      for (const [a, b] of payloads(off)) zeroRange(a, b);
      zeroIfd(off);
      t.w32(prevNextPos, nextOff);
      off = nextOff;
      continue;
    }
    for (const [a, b] of payloads(off)) protectedRanges.push([a, b]);
    kept.forEach((p, k) => u8.copyWithin(off + 2 + k * 12, p, p + 12));
    t.w16(off, kept.length);
    t.w32(off + 2 + kept.length * 12, nextOff);
    u8.fill(0, off + 2 + kept.length * 12 + 4, off + 2 + n * 12 + 4);
    prevNextPos = off + 2 + kept.length * 12;
    off = nextOff;
  }

  // Never clobber image payloads, even if a malformed tag points into them.
  for (const [a, b] of zeroRanges) {
    let segs = [[a, b]];
    for (const [pa, pb] of protectedRanges) {
      segs = segs.flatMap(([x, y]) => {
        if (y <= pa || x >= pb) return [[x, y]];
        const out = [];
        if (x < pa) out.push([x, pa]);
        if (y > pb) out.push([pb, y]);
        return out;
      });
    }
    for (const [x, y] of segs) if (y > x) u8.fill(0, Math.max(8, x), Math.min(u8.length, y));
  }
  return { bytes: u8, mime: "image/tiff" };
}
