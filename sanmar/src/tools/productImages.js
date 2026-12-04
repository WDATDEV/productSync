import fs from "node:fs";
import readline from "node:readline";
import { dataFile, REPORTS_DIR, reportFile } from "./paths.js";

function parseCsvLine(line) {
  const cells = [];
  let cur = "";
  let q = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (q && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else q = !q;
    } else if (ch === "," && !q) {
      cells.push(cur);
      cur = "";
    } else cur += ch;
  }
  cells.push(cur);
  return cells;
}

const PREFIX = "https://cdnm.sanmar.com/imglib/mresjpg/";
const STYLE = process.argv[2] || "1717";
const PLACEHOLDER_MAX_BYTES = 20000;

function toUrl(value) {
  const v = String(value || "").trim();
  if (!v) return null;
  if (/^https?:\/\//i.test(v)) return v;
  return PREFIX + v;
}

async function classifyUrl(url) {
  try {
    const res = await fetch(url, { redirect: "follow" });
    const buf = Buffer.from(await res.arrayBuffer());
    const ok = res.ok;
    const placeholder = ok && buf.length > 0 && buf.length <= PLACEHOLDER_MAX_BYTES;
    return { url, status: res.status, bytes: buf.length, ok, placeholder, usable: ok && !placeholder };
  } catch (e) {
    return { url, ok: false, usable: false, error: e.message };
  }
}

async function loadStyle(file) {
  const rl = readline.createInterface({ input: fs.createReadStream(file), crlfDelay: Infinity });
  let cols = null;
  const rows = [];
  for await (const raw of rl) {
    const line = raw.replace(/^\uFEFF/, "");
    if (!cols) {
      cols = parseCsvLine(line);
      continue;
    }
    const values = parseCsvLine(line);
    const obj = Object.fromEntries(cols.map((c, i) => [c, values[i] ?? ""]));
    if (obj["STYLE#"] === STYLE) rows.push(obj);
  }
  rl.close();
  return rows;
}

const epddRows = await loadStyle(dataFile("SanMar_EPDD.csv"));
const sdlRows = await loadStyle(dataFile("SanMar_SDL_N.csv"));
if (!epddRows.length) {
  console.error(`Style ${STYLE} not found`);
  process.exit(1);
}

const sdlByKey = new Map(sdlRows.map((r) => [r.UNIQUE_KEY, r]));
const first = epddRows[0];
const colors = [...new Set(epddRows.map((r) => r.COLOR_NAME))];

// Collect unique image URLs for the whole style + per first few colors
const urlSet = new Map(); // url -> {sources:[]}
function add(label, raw, meta = {}) {
  const url = toUrl(raw);
  if (!url) return;
  if (!urlSet.has(url)) urlSet.set(url, { url, sources: [], ...meta });
  urlSet.get(url).sources.push(label);
}

// Style-level images from first row
add("BRAND_LOGO_IMAGE", first.BRAND_LOGO_IMAGE);
add("THUMBNAIL_IMAGE", first.THUMBNAIL_IMAGE);
add("PRODUCT_IMAGE", first.PRODUCT_IMAGE);
add("COLOR_SWATCH_IMAGE", first.COLOR_SWATCH_IMAGE);

// Per-color images (one row per color)
const seenColors = new Set();
for (const r of epddRows) {
  if (seenColors.has(r.COLOR_NAME)) continue;
  seenColors.add(r.COLOR_NAME);
  const s = sdlByKey.get(r.UNIQUE_KEY) || {};
  add(`COLOR_SQUARE_IMAGE:${r.COLOR_NAME}`, r.COLOR_SQUARE_IMAGE || s.COLOR_SQUARE_IMAGE, { color: r.COLOR_NAME });
  add(`COLOR_PRODUCT_IMAGE:${r.COLOR_NAME}`, r.COLOR_PRODUCT_IMAGE || s.COLOR_PRODUCT_IMAGE, { color: r.COLOR_NAME });
  add(`COLOR_PRODUCT_IMAGE_THUMBNAIL:${r.COLOR_NAME}`, r.COLOR_PRODUCT_IMAGE_THUMBNAIL || s.COLOR_PRODUCT_IMAGE_THUMBNAIL, { color: r.COLOR_NAME });
  add(`FRONT_MODEL_IMAGE_URL:${r.COLOR_NAME}`, s.FRONT_MODEL_IMAGE_URL || r.FRONT_MODEL_IMAGE_URL, { color: r.COLOR_NAME });
  add(`BACK_MODEL_IMAGE_URL:${r.COLOR_NAME}`, s.BACK_MODEL_IMAGE_URL || r.BACK_MODEL_IMAGE, { color: r.COLOR_NAME });
  add(`FRONT_FLAT_IMAGE_URL:${r.COLOR_NAME}`, s.FRONT_FLAT_IMAGE_URL || r.FRONT_FLAT_IMAGE, { color: r.COLOR_NAME });
  add(`BACK_FLAT_IMAGE_URL:${r.COLOR_NAME}`, s.BACK_FLAT_IMAGE_URL || r.BACK_FLAT_IMAGE, { color: r.COLOR_NAME });
}

const allUrls = [...urlSet.values()];
console.log(`Style ${STYLE}: ${epddRows.length} variants, ${colors.length} colors, ${allUrls.length} unique image URLs`);
console.log("Checking which URLs are real vs placeholder...\n");

// Check style-level + first 2 colors fully to keep runtime reasonable
const priority = allUrls.filter((u) => !u.color || u.color === colors[0] || u.color === colors[1]);
const checked = [];
for (const item of priority) {
  const result = await classifyUrl(item.url);
  checked.push({ ...item, ...result, sources: item.sources });
}

const usable = checked.filter((c) => c.usable);
const placeholders = checked.filter((c) => c.placeholder);
const failed = checked.filter((c) => !c.ok);

const out = {
  style: STYLE,
  title: first.PRODUCT_TITLE,
  brand: first.MILL,
  colors: colors.length,
  variants: epddRows.length,
  checkedCount: checked.length,
  usableImages: usable.map((u) => ({ url: u.url, bytes: u.bytes, color: u.color || null, from: u.sources[0] })),
  placeholderImages: placeholders.map((u) => ({ url: u.url, bytes: u.bytes, from: u.sources[0] })),
  failedImages: failed.map((u) => ({ url: u.url, error: u.error || u.status })),
  allUniqueUrlsForStyle: allUrls.map((u) => u.url),
};

fs.mkdirSync(REPORTS_DIR, { recursive: true });
const outPath = reportFile(`product-${STYLE}-images.json`);
fs.writeFileSync(outPath, JSON.stringify(out, null, 2));
console.log(JSON.stringify(out, null, 2));
console.log(`\nWrote ${outPath}`);
