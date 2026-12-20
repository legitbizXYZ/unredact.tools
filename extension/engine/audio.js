// Audio: MP3 (ID3v2/v1, APEv2, Lyrics3), FLAC (Vorbis comments, pictures), WAV (INFO, bext),
// OGG (Vorbis/Opus comments). Scanning is pure JS; MP3/FLAC/WAV can be cleaned losslessly.
import { latin1, utf8, ascii, concat, scanStrings } from "./common.js";

const u16be = (u8, i) => (u8[i] << 8) | u8[i + 1];
const u32be = (u8, i) => ((u8[i] << 24) | (u8[i + 1] << 16) | (u8[i + 2] << 8) | u8[i + 3]) >>> 0;
const u32le = (u8, i) => (u8[i] | (u8[i + 1] << 8) | (u8[i + 2] << 16) | (u8[i + 3] << 24)) >>> 0;
export const le32 = (n) => Uint8Array.of(n & 255, (n >> 8) & 255, (n >> 16) & 255, (n >>> 24) & 255);
const be32 = (n) => Uint8Array.of((n >>> 24) & 255, (n >> 16) & 255, (n >> 8) & 255, n & 255);
const be24 = (n) => Uint8Array.of((n >> 16) & 255, (n >> 8) & 255, n & 255);
const syncsafe = (u8, i) => ((u8[i] & 0x7f) << 21) | ((u8[i + 1] & 0x7f) << 14) | ((u8[i + 2] & 0x7f) << 7) | (u8[i + 3] & 0x7f);

export function audioKind(u8) {
  if (latin1(u8, 0, 4) === "fLaC") return "flac";
  if (latin1(u8, 0, 4) === "RIFF" && latin1(u8, 8, 12) === "WAVE") return "wav";
  if (latin1(u8, 0, 4) === "OggS") return "ogg";
  if (latin1(u8, 0, 3) === "ID3") return "mp3";
  if (u8[0] === 0xff && (u8[1] & 0xe0) === 0xe0) return "mp3"; // bare MPEG frame sync
  return null;
}

// ------------------------------------------------------------------ ID3v2
function id3v2At(u8, off) {
  if (latin1(u8, off, off + 3) !== "ID3") return null;
  const flags = u8[off + 5];
  const size = syncsafe(u8, off + 6);
  return { ver: u8[off + 3], rev: u8[off + 4], flags, size, total: 10 + size + (flags & 0x10 ? 10 : 0), body: u8.subarray(off + 10, off + 10 + size) };
}
export const id3v2 = (u8) => id3v2At(u8, 0);

function deunsync(d) {
  const out = new Uint8Array(d.length);
  let o = 0;
  for (let i = 0; i < d.length; i++) {
    out[o++] = d[i];
    if (d[i] === 0xff && d[i + 1] === 0x00) i++;
  }
  return out.subarray(0, o);
}
function utf16be(b) {
  let s = "";
  for (let i = 0; i + 1 < b.length; i += 2) s += String.fromCharCode((b[i] << 8) | b[i + 1]);
  return s;
}
function utf16le(b) {
  let s = "";
  for (let i = 0; i + 1 < b.length; i += 2) s += String.fromCharCode(b[i] | (b[i + 1] << 8));
  return s;
}
function decodeWithEnc(enc, body) {
  switch (enc) {
    case 0: return latin1(body).replace(/\0+$/, "").trim();
    case 3: return utf8(body).replace(/\0+$/, "").trim();
    case 1:
      if (body[0] === 0xff && body[1] === 0xfe) return utf16le(body.subarray(2)).replace(/\0+$/, "").trim();
      if (body[0] === 0xfe && body[1] === 0xff) return utf16be(body.subarray(2)).replace(/\0+$/, "").trim();
      return utf16be(body).replace(/\0+$/, "").trim();
    case 2: return utf16be(body).replace(/\0+$/, "").trim();
    default: return "";
  }
}
function decodeText(b) {
  return b.length ? decodeWithEnc(b[0], b.subarray(1)) : "";
}
// Encoding-aware NUL terminator scan (1 byte for latin1/utf8, 2 for UTF-16).
function textEnd(d, p, enc) {
  if (enc === 1 || enc === 2) { while (p + 1 < d.length && !(d[p] === 0 && d[p + 1] === 0)) p += 2; return p + 2; }
  const z = d.indexOf(0, p);
  return z < 0 ? d.length : z + 1;
}

function id3Frames(tag) {
  const ver = tag.ver;
  const body = tag.flags & 0x80 ? deunsync(tag.body) : tag.body;
  const frames = [];
  if (ver === 2) {
    for (let i = 0; i + 6 <= body.length;) {
      const id = latin1(body, i, i + 3);
      if (!/^[A-Z0-9]{3}$/.test(id)) break;
      const size = (body[i + 3] << 16) | (body[i + 4] << 8) | body[i + 5];
      frames.push({ id, data: body.subarray(i + 6, i + 6 + size) });
      i += 6 + size;
    }
    return frames;
  }
  for (let i = 0; i + 10 <= body.length;) {
    const id = latin1(body, i, i + 4);
    if (!/^[A-Z0-9]{4}$/.test(id)) break;
    const size = ver >= 4 ? syncsafe(body, i + 4) : u32be(body, i + 4);
    const flags = body[i + 9];
    let data = body.subarray(i + 10, i + 10 + size);
    if (ver === 4 && (flags & 0x02)) data = deunsync(data);
    if (ver === 4 && (flags & 0x01)) data = data.subarray(4); // data length indicator
    frames.push({ id, data });
    i += 10 + size;
  }
  return frames;
}

const TEXT_LABELS = {
  TIT2: ["Title", "low", "identity"], TT2: ["Title", "low", "identity"],
  TPE1: ["Artist", "high", "identity"], TP1: ["Artist", "high", "identity"],
  TPE2: ["Album artist", "high", "identity"], TP2: ["Album artist", "high", "identity"],
  TCOM: ["Composer", "high", "identity"], TCM: ["Composer", "high", "identity"],
  TOWN: ["Licensed to", "high", "identity"],
  TALB: ["Album", "low", "identity"], TAL: ["Album", "low", "identity"],
  TDRC: ["Date", "low", "time"], TYER: ["Year", "low", "time"], TYE: ["Year", "low", "time"],
  TDOR: ["Original date", "low", "time"], TORY: ["Original year", "low", "time"],
  TENC: ["Encoded by", "medium", "software"], TSS: ["Encoder", "medium", "software"], TSSE: ["Encoder settings", "low", "software"],
  TCOP: ["Copyright", "low", "identity"], TCR: ["Copyright", "low", "identity"],
  TPUB: ["Publisher", "low", "identity"],
  TCON: ["Genre", "low", "identity"], TCO: ["Genre", "low", "identity"],
  TRCK: ["Track", "low", "identity"], TRK: ["Track", "low", "identity"],
  TPOS: ["Disc", "low", "identity"],
  TKEY: ["Key", "low", "identity"], TBPM: ["Tempo", "low", "identity"],
  TSRC: ["ISRC", "medium", "tracking"], TSOP: ["Sort artist", "medium", "identity"],
};

function apic(data) {
  if (!data.length) return null;
  const enc = data[0];
  const mimeEnd = data.indexOf(0, 1);
  const mime = latin1(data, 1, mimeEnd) || "image/jpeg";
  let p = mimeEnd + 1;
  const type = data[p++] ?? 0;
  p = textEnd(data, p, enc);
  return { mime, type, data: data.subarray(p) };
}

// ------------------------------------------------------------------ ID3v1 / APE / Lyrics3
function id3v1(u8, end = u8.length) {
  if (end < 128 || latin1(u8, end - 128, end - 125) !== "TAG") return null;
  const t = u8.subarray(end - 128, end);
  const f = (a, b) => latin1(t, a, b).replace(/\0.*$/s, "").trim();
  return { start: end - 128, title: f(3, 33), artist: f(33, 63), album: f(63, 93), year: f(93, 97), comment: f(97, 127), genre: t[127] };
}

function apeTag(u8, end = u8.length) {
  if (end < 32) return null;
  const foot = end - 32;
  if (latin1(u8, foot, foot + 8) !== "APETAGEX") return null;
  const version = u32le(u8, foot + 8);
  const size = u32le(u8, foot + 12); // items + footer, header excluded
  const count = u32le(u8, foot + 16);
  const flags = u32le(u8, foot + 20);
  const hasHeader = !!(flags & 0x80000000);
  const itemsStart = Math.max(0, end - size);
  const start = hasHeader ? Math.max(0, itemsStart - 32) : itemsStart;
  const items = [];
  let p = itemsStart;
  for (let k = 0; k < count && p + 8 <= foot; k++) {
    const vlen = u32le(u8, p);
    const iflags = u32le(u8, p + 4);
    let q = p + 8;
    while (q < foot && u8[q] !== 0) q++;
    const key = latin1(u8, p + 8, q);
    items.push({ key, val: u8.subarray(q + 1, q + 1 + vlen), binary: !!(iflags & 2) });
    p = q + 1 + vlen;
  }
  return { start, end, version, items, hasHeader };
}

function lyrics3Start(u8, end) {
  if (end < 15 || latin1(u8, end - 9, end) !== "LYRICS200") return null;
  const size = Number(latin1(u8, end - 15, end - 9));
  if (!Number.isFinite(size) || size <= 0) return null;
  const start = end - 15 - size;
  return latin1(u8, start, start + 11) === "LYRICSBEGIN" ? start : null;
}

// ------------------------------------------------------------------ FLAC / OGG comments
function flacBlocks(u8) {
  const blocks = [];
  let i = 4, last = false;
  while (i + 4 <= u8.length && !last) {
    const h = u8[i];
    last = !!(h & 0x80);
    const type = h & 0x7f;
    const len = (u8[i + 1] << 16) | (u8[i + 2] << 8) | u8[i + 3];
    if (i + 4 + len > u8.length) break;
    blocks.push({ type, start: i, end: i + 4 + len, data: u8.subarray(i + 4, i + 4 + len), last });
    i += 4 + len;
  }
  return { blocks, audioStart: i };
}

function vorbisComments(d) {
  if (d.length < 8) return null;
  let p = 0;
  const vlen = u32le(d, p); p += 4;
  if (p + vlen > d.length) return null;
  const vendor = utf8(d.subarray(p, p + vlen)); p += vlen;
  if (p + 4 > d.length) return { vendor, list: [] };
  const n = u32le(d, p); p += 4;
  const list = [];
  for (let i = 0; i < n && p + 4 <= d.length; i++) {
    const len = u32le(d, p); p += 4;
    if (p + len > d.length) break;
    list.push(utf8(d.subarray(p, p + len))); p += len;
  }
  return { vendor, list };
}

function pictureBlock(d) {
  if (d.length < 8) return null;
  let p = 0;
  const type = u32be(d, p); p += 4;
  const mlen = u32be(d, p); p += 4;
  const mime = latin1(d, p, p + mlen); p += mlen;
  const dlen = u32be(d, p); p += 4;
  const desc = utf8(d.subarray(p, p + dlen)); p += dlen;
  p += 16; // width, height, depth, colors
  const plen = u32be(d, p); p += 4;
  return { type, mime, desc, data: d.subarray(p, p + plen) };
}

// ------------------------------------------------------------------ WAV
function wavChunks(u8) {
  const out = [];
  let i = 12;
  while (i + 8 <= u8.length) {
    const id = latin1(u8, i, i + 4);
    const len = u32le(u8, i + 4);
    if (i + 8 + len > u8.length) { out.push({ id, start: i, end: u8.length, data: u8.subarray(i + 8) }); break; }
    out.push({ id, start: i, end: i + 8 + len + (len & 1), data: u8.subarray(i + 8, i + 8 + len) });
    i += 8 + len + (len & 1);
  }
  return out;
}
function infoTags(d) {
  const out = [];
  for (let i = 4; i + 8 <= d.length;) {
    const id = latin1(d, i, i + 4);
    const len = u32le(d, i + 4);
    out.push([id, latin1(d, i + 8, i + 8 + len).replace(/\0+$/, "").trim()]);
    i += 8 + len + (len & 1);
  }
  return out.filter(([, v]) => v);
}
const INFO_LABELS = { INAM: "Title", IART: "Artist", IPRD: "Album", ICRD: "Date", ISFT: "Software", ICMT: "Comment", IENG: "Engineer", ITCH: "Technician", ISBJ: "Subject", IKEY: "Keywords", IMED: "Medium", ISRC: "Source", ICOP: "Copyright" };

// ------------------------------------------------------------------ scan
const AUDIO_FACT = { identity: "identity", software: "software", time: "time", tracking: "tracking", network: "network" };

export function scanAudio(report, u8) {
  const kind = audioKind(u8);
  report.filetype ||= kind === "mp3" ? "audio/mpeg" : kind;
  let cleanable = true;

  if (kind === "mp3") {
    const tag = id3v2(u8);
    if (tag) {
      report.add("low", "software", `ID3v2.${tag.ver} tag`, `${tag.total} bytes at the start of the file`, "ID3v2", "Tag");
      for (const fr of id3Frames(tag)) {
        const id = fr.id;
        if (/^T/.test(id) && id !== "TXXX") {
          const v = decodeText(fr.data);
          const [label, sev, bucket] = TEXT_LABELS[id] || [id, "low", "identity"];
          if (v) {
            report.add(sev, bucket, label, v, `ID3 ${id}`, label);
            report.fact(AUDIO_FACT[bucket] || "identity", v);
            scanStrings(report, v, `ID3 ${id}`);
          }
        } else if (id === "TXXX") {
          const enc = fr.data[0];
          const q = textEnd(fr.data, 1, enc);
          const desc = decodeText(fr.data.subarray(0, q));
          const val = decodeWithEnc(fr.data[0], fr.data.subarray(q));
          if (val) {
            report.add("medium", "hidden-content", `ID3 custom tag (${desc || "TXXX"})`, val.slice(0, 200), "ID3 TXXX", "Custom tag");
            scanStrings(report, val, `ID3 TXXX ${desc}`);
          }
        } else if (id === "COMM" || id === "USLT" || id === "COM" || id === "ULT") {
          const enc = fr.data[0];
          const p = textEnd(fr.data, 4, enc);
          const val = decodeWithEnc(enc, fr.data.subarray(p));
          if (val) {
            report.add("medium", "hidden-content", id === "COMM" || id === "COM" ? "Comment" : "Lyrics", val.slice(0, 300), `ID3 ${id}`, id.startsWith("C") ? "Comment" : "Lyrics");
            scanStrings(report, val, `ID3 ${id}`);
          }
        } else if (id === "APIC" || id === "PIC") {
          const pic = apic(fr.data);
          if (pic?.data?.length) {
            report.add("medium", "hidden-content", "Embedded cover art", `${pic.data.length} byte ${pic.mime} image`, `ID3 ${id}`, "Cover art");
            report.artifact("cover" + (pic.mime.includes("png") ? ".png" : ".jpg"), pic.data, pic.mime, "ID3 cover art");
          }
        } else if (id === "PRIV") {
          const z = fr.data.indexOf(0);
          const owner = latin1(fr.data, 0, z);
          report.add("medium", "tracking", "App-private tag", `${owner}${fr.data.length - z - 1 ? ` · ${fr.data.length - z - 1} bytes` : ""}`, "ID3 PRIV", "App data");
        } else if (id === "UFID" || id === "GRID") {
          const z = fr.data.indexOf(0);
          report.add("medium", "tracking", "Unique file ID", latin1(fr.data, 0, z), `ID3 ${id}`, "File ID");
        } else if (id === "WXXX" || id === "WXX") {
          const url = latin1(fr.data).replace(/[^\x20-\x7e]+/g, " ").trim();
          if (url) { report.add("low", "network", "Linked URL", url.slice(-160), `ID3 ${id}`, "URL"); scanStrings(report, url, `ID3 ${id}`); }
        } else if (id === "POPM" || id === "PCNT") {
          report.add("low", "tracking", "Play count / rating", "", `ID3 ${id}`, "Listening history");
        } else if (id === "GEOB") {
          report.add("medium", "hidden-content", "Embedded object", `${fr.data.length} bytes`, "ID3 GEOB", "Object");
        }
      }
    }
    const v1 = id3v1(u8);
    if (v1) {
      for (const k of ["title", "artist", "album", "comment"]) {
        if (!v1[k]) continue;
        report.add(k === "artist" ? "high" : "low", "identity", `ID3v1 ${k}`, v1[k], "ID3v1", k === "artist" ? "Artist" : "Tag");
        report.fact("identity", v1[k]);
      }
    }
    const ape = apeTag(u8);
    if (ape) {
      report.add("low", "software", `APEv2 tag`, `${ape.items.length} item${ape.items.length === 1 ? "" : "s"}`, "APE", "Tag");
      for (const it of ape.items) {
        if (!it.binary) {
          const v = utf8(it.val).replace(/\0+$/, "").trim();
          if (!v) continue;
          const identity = /^(artist|album ?artist|author|composer|performer|title)/i.test(it.key);
          report.add(identity ? "high" : "low", "identity", `APE ${it.key}`, v.slice(0, 200), "APEv2", identity ? "Artist" : "Tag");
          scanStrings(report, v, `APE ${it.key}`);
        } else if (/cover|image|art/i.test(it.key)) {
          report.add("medium", "hidden-content", "Embedded cover art", `${it.val.length} bytes`, "APE", "Cover art");
          report.artifact(it.key.toLowerCase() + ".bin", it.val, "application/octet-stream", `APE ${it.key}`);
        } else {
          report.add("medium", "tracking", `APE binary item (${it.key})`, `${it.val.length} bytes`, "APE", "App data");
        }
      }
    }
  } else if (kind === "flac") {
    const { blocks } = flacBlocks(u8);
    for (const b of blocks) {
      if (b.type === 4) {
        const vc = vorbisComments(b.data);
        if (vc?.vendor) report.add("low", "software", "FLAC encoder vendor", vc.vendor, "Vorbis comment", "Software");
        for (const c of vc?.list || []) {
          const eq = c.indexOf("=");
          const key = (eq < 0 ? c : c.slice(0, eq)).toUpperCase();
          const val = eq < 0 ? "" : c.slice(eq + 1);
          if (!val) continue;
          const identity = /^(ARTIST|ALBUMARTIST|AUTHOR|COMPOSER|PERFORMER|TITLE|COPYRIGHT|CONTACT)/.test(key);
          const soft = /^(ENCODER|ENCODED_BY|ENCODING|TOOL)/.test(key);
          report.add(identity ? "high" : soft ? "low" : "low", identity ? "identity" : soft ? "software" : "identity",
            `FLAC tag: ${key}`, val.slice(0, 200), "Vorbis comment", identity ? "Artist" : key === "TITLE" ? "Title" : "Tag");
          scanStrings(report, val, `FLAC ${key}`);
        }
      } else if (b.type === 6) {
        const pic = pictureBlock(b.data);
        if (pic?.data?.length) {
          report.add("medium", "hidden-content", "Embedded cover art", `${pic.data.length} byte ${pic.mime}`, "FLAC picture", "Cover art");
          report.artifact("cover" + (pic.mime.includes("png") ? ".png" : ".jpg"), pic.data, pic.mime, "FLAC picture");
        }
      } else if (b.type === 2) {
        report.add("low", "software", "FLAC application block", latin1(b.data, 0, 4), "FLAC", "App data");
      }
    }
  } else if (kind === "wav") {
    for (const c of wavChunks(u8)) {
      if (c.id === "LIST" && latin1(c.data, 0, 4) === "INFO") {
        for (const [id, v] of infoTags(c.data)) {
          const label = INFO_LABELS[id] || id;
          const identity = /^(IART|ICMT)$/.test(id);
          report.add(identity ? "high" : id === "ISFT" ? "low" : "low", identity ? "identity" : id === "ISFT" ? "software" : "identity",
            `WAV ${label}`, v.slice(0, 200), "RIFF INFO", identity ? "Author" : "Tag");
          scanStrings(report, v, `WAV ${id}`);
        }
      } else if (c.id === "bext") {
        const d = latin1(c.data, 0, Math.min(c.data.length, 602));
        const fields = [[0, 256, "Description"], [256, 288, "Originator"], [288, 320, "Originator ref"], [320, 330, "Origination date"], [330, 338, "Origination time"]];
        for (const [a, b, label] of fields) {
          const v = d.slice(a, b).replace(/\0+$/, "").trim();
          if (v) {
            report.add(label === "Originator" ? "high" : "low", label === "Originator" ? "identity" : "time", `WAV broadcast ${label}`, v, "BWF bext", label === "Originator" ? "Author" : "Timestamp");
            scanStrings(report, v, `bext ${label}`);
          }
        }
        if (d.slice(338, 602).replace(/\0+/g, "")) report.add("low", "tracking", "Broadcast UMID", "SMPTE unique material ID", "BWF bext", "UMID");
      } else if (c.id === "id3 " || c.id === "ID3 ") {
        report.add("low", "software", "ID3 tag inside WAV", `${c.data.length} bytes`, "WAV id3", "Tag");
      } else if (c.id === "iXML" || c.id === "XMP ") {
        const t = latin1(c.data, 0, 400).replace(/\0+/g, "");
        report.add("medium", "hidden-content", `WAV ${c.id.trim()} metadata`, t.slice(0, 200), "WAV", "XML metadata");
        scanStrings(report, t, `WAV ${c.id}`);
      }
    }
  } else if (kind === "ogg") {
    const s = latin1(u8, 0, Math.min(u8.length, 65536));
    let p = s.indexOf("OpusTags");
    if (p >= 0) p += 8;
    else { p = s.indexOf("\x03vorbis"); if (p >= 0) p += 7; }
    if (p >= 0) {
      const vc = vorbisComments(u8.subarray(p));
      if (vc?.vendor) report.add("low", "software", "OGG encoder vendor", vc.vendor, "Vorbis comment", "Software");
      for (const c of vc?.list || []) {
        const eq = c.indexOf("=");
        const key = (eq < 0 ? c : c.slice(0, eq)).toUpperCase();
        const val = eq < 0 ? "" : c.slice(eq + 1);
        if (!val) continue;
        const identity = /^(ARTIST|ALBUMARTIST|AUTHOR|COMPOSER|PERFORMER|TITLE|COPYRIGHT)/.test(key);
        report.add(identity ? "high" : "low", identity ? "identity" : "software", `OGG tag: ${key}`, val.slice(0, 200), "Vorbis comment", identity ? "Artist" : "Tag");
        scanStrings(report, val, `OGG ${key}`);
      }
    }
    cleanable = false;
  }

  report.cleanable = cleanable && report.findings.length > 0;
  if (!cleanable) report.cleanNote = "OGG comments can't be rewritten in the browser yet; use the CLI.";
  return report;
}

// ------------------------------------------------------------------ clean
export function cleanAudio(u8) {
  const kind = audioKind(u8);
  if (kind === "mp3") {
    let start = 0;
    for (let t = id3v2At(u8, start); t; t = id3v2At(u8, start)) start += t.total;
    let end = u8.length;
    for (;;) {
      const v1 = id3v1(u8, end);
      if (v1) { end = v1.start; continue; }
      const ape = apeTag(u8, end);
      if (ape) { end = ape.start; continue; }
      const lyr = lyrics3Start(u8, end);
      if (lyr != null) { end = lyr; continue; }
      break;
    }
    return { bytes: u8.slice(start, end), mime: "audio/mpeg" };
  }
  if (kind === "flac") {
    const { blocks, audioStart } = flacBlocks(u8);
    const keep = blocks.filter((b) => [0, 1, 3, 5].includes(b.type)); // streaminfo, padding, seektable, cuesheet
    const parts = [u8.subarray(0, 4)];
    keep.forEach((b, i) => {
      const len = b.end - b.start - 4;
      parts.push(Uint8Array.of((i === keep.length - 1 ? 0x80 : 0) | b.type), be24(len), b.data);
    });
    parts.push(u8.subarray(audioStart));
    return { bytes: concat(parts), mime: "audio/flac" };
  }
  if (kind === "wav") {
    const KEEP = new Set(["fmt ", "data", "fact", "cue ", "smpl", "inst"]);
    const chunks = wavChunks(u8).filter((c) => KEEP.has(c.id));
    const body = chunks.map((c) => u8.subarray(c.start, c.end));
    const size = 4 + body.reduce((a, b) => a + b.length, 0);
    return { bytes: concat([ascii("RIFF"), le32(size), ascii("WAVE"), ...body]), mime: "audio/wav" };
  }
  return null;
}
