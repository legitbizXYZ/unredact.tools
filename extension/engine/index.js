// Engine entry point: scan(file) -> Report, clean(file, report) -> {bytes, mime, after}.
// Runs entirely in the browser (extension pages / offscreen document). Nothing leaves the machine.
import { Report } from "./report.js";
import { scanImage, cleanImage, imageKind } from "./image.js";
import { scanPdf, cleanPdf } from "./pdf.js";
import { scanOffice, cleanOffice, isOoxml } from "./office.js";
import { scanTextCanaries, cleanText, latin1, utf8 } from "./common.js";
import { audioKind, scanAudio, cleanAudio } from "./audio.js";
import { fontKind, scanFont, cleanFont } from "./font.js";
import { scanMedia, cleanMedia } from "./media.js";

export { Report };
export { summarize, RANK, SEVERITIES, FACT_LABELS } from "./report.js";

const TEXT_EXT = /\.(txt|md|csv|tsv|json|html?|xml|log|rtf)$/i;
const MEDIA_EXT = /\.(mp4|m4v|mov|3gp|m4a)$/i;
const OFFICE_EXT = /\.(docx|docm|xlsx|xlsm|pptx|pptm)$/i;

export function detect(name = "", u8) {
  if (latin1(u8, 0, 5) === "%PDF-" || latin1(u8, 0, 1024).includes("%PDF-")) return "pdf";
  const img = imageKind(u8);
  if (img && img !== "heic") return "image";
  if (img === "heic") return "image";
  if (isOoxml(u8) && OFFICE_EXT.test(name)) return "office";
  if (audioKind(u8)) return "audio";
  if (fontKind(u8)) return "font";
  if (latin1(u8, 4, 8) === "ftyp" || MEDIA_EXT.test(name)) return "media";
  if (TEXT_EXT.test(name)) return "text";
  return null;
}

// What the upload interceptor should bother holding back.
export const SUPPORTED = /\.(jpe?g|png|webp|gif|tiff?|heic|heif|pdf|docx|docm|xlsx|xlsm|pptx|pptm|txt|md|csv|tsv|json|mp4|m4v|mov|3gp|m4a|mp3|flac|wav|ogg|oga|opus|ttf|otf|woff2?|ttc)$/i;

export async function scan({ name, bytes, type = "" }) {
  const r = new Report(name, "", bytes.length);
  const kind = detect(name, bytes);
  r.kind = kind;
  try {
    if (kind === "pdf") await scanPdf(r, bytes);
    else if (kind === "image") await scanImage(r, bytes);
    else if (kind === "office") await scanOffice(r, bytes);
    else if (kind === "audio") scanAudio(r, bytes);
    else if (kind === "font") await scanFont(r, bytes);
    else if (kind === "media") scanMedia(r, bytes);
    else if (kind === "text") {
      r.filetype = "text";
      const t = utf8(bytes);
      scanTextCanaries(r, t, "text");
      r.cleanable = true;
      r.cleanNote = "Invisible characters and look-alike letters removed.";
    } else {
      r.filetype = type || "unknown";
    }
  } catch (e) {
    r.errors.push(`scan failed: ${e?.message || e}`);
  }
  return r;
}

export async function clean({ name, bytes, type = "" }, report) {
  const kind = report?.kind ?? detect(name, bytes);
  let res = null;
  if (kind === "pdf") res = await cleanPdf(bytes, report);
  else if (kind === "image") res = await cleanImage(bytes);
  else if (kind === "office") res = await cleanOffice(bytes);
  else if (kind === "audio") res = cleanAudio(bytes);
  else if (kind === "font") res = cleanFont(bytes);
  else if (kind === "media") res = cleanMedia(bytes);
  else if (kind === "text") res = { bytes: new TextEncoder().encode(cleanText(utf8(bytes))), mime: type || "text/plain" };
  if (!res) return null;
  const after = await scan({ name, bytes: res.bytes, type: res.mime });
  return { ...res, after };
}
