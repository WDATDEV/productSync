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

const IMAGE_COLS_EPDD = [
  "BRAND_LOGO_IMAGE",
  "THUMBNAIL_IMAGE",
  "COLOR_SWATCH_IMAGE",
  "PRODUCT_IMAGE",
  "COLOR_SQUARE_IMAGE",
  "COLOR_PRODUCT_IMAGE",
  "COLOR_PRODUCT_IMAGE_THUMBNAIL",
  "FRONT_MODEL_IMAGE_URL",
  "BACK_MODEL_IMAGE",
  "FRONT_FLAT_IMAGE",
  "BACK_FLAT_IMAGE",
];

const IMAGE_COLS_SDL = [
  "BRAND_LOGO_IMAGE",
  "THUMBNAIL_IMAGE",
  "COLOR_SWATCH_IMAGE",
  "PRODUCT_IMAGE",
  "COLOR_SQUARE_IMAGE",
  "COLOR_PRODUCT_IMAGE",
  "COLOR_PRODUCT_IMAGE_THUMBNAIL",
  "FRONT_MODEL_IMAGE_URL",
  "BACK_MODEL_IMAGE_URL",
  "FRONT_FLAT_IMAGE_URL",
  "BACK_FLAT_IMAGE_URL",
];

function classify(value) {
  const v = String(value || "").trim();
  if (!v) return "empty";
  if (/^https?:\/\//i.test(v)) return "full_url";
  if (/\.(jpg|jpeg|png|gif|webp)$/i.test(v)) return "filename_only";
  return "other";
}

async function analyze(file, imageCols, maxRows = 5000) {
  const rl = readline.createInterface({ input: fs.createReadStream(file), crlfDelay: Infinity });
  let cols = null;
  const stats = Object.fromEntries(imageCols.map((c) => [c, { empty: 0, full_url: 0, filename_only: 0, other: 0, samples: { full_url: [], filename_only: [] } }]));
  let rows = 0;
  const urlSamples = [];

  for await (const raw of rl) {
    const line = raw.replace(/^\uFEFF/, "");
    if (!cols) {
      cols = parseCsvLine(line);
      continue;
    }
    const values = parseCsvLine(line);
    const obj = Object.fromEntries(cols.map((c, i) => [c, values[i] ?? ""]));
    rows += 1;

    for (const c of imageCols) {
      if (!(c in obj) && !cols.includes(c)) continue;
      const kind = classify(obj[c]);
      if (!stats[c]) continue;
      stats[c][kind] += 1;
      const v = String(obj[c] || "").trim();
      if (kind === "full_url" && stats[c].samples.full_url.length < 2) stats[c].samples.full_url.push(v);
      if (kind === "filename_only" && stats[c].samples.filename_only.length < 2) stats[c].samples.filename_only.push(v);
      if (kind === "full_url" && urlSamples.length < 12 && !urlSamples.includes(v)) urlSamples.push(v);
    }
    if (rows >= maxRows) break;
  }
  rl.close();
  return { file, rows, stats, urlSamples };
}

async function checkUrls(urls) {
  const results = [];
  for (const url of urls) {
    const clean = url.trim();
    try {
      const res = await fetch(clean, { method: "HEAD", redirect: "follow" });
      results.push({ url: clean, status: res.status, ok: res.ok, contentType: res.headers.get("content-type") });
    } catch (e) {
      // some CDNs reject HEAD — try GET range
      try {
        const res = await fetch(clean, { method: "GET", headers: { Range: "bytes=0-0" }, redirect: "follow" });
        results.push({ url: clean, status: res.status, ok: res.ok || res.status === 206, contentType: res.headers.get("content-type"), note: "GET fallback" });
      } catch (e2) {
        results.push({ url: clean, ok: false, error: e2.message });
      }
    }
  }
  return results;
}

const epdd = await analyze(dataFile("SanMar_EPDD.csv"), IMAGE_COLS_EPDD);
const sdl = await analyze(dataFile("SanMar_SDL_N.csv"), IMAGE_COLS_SDL);

function summarize(stats) {
  const out = {};
  for (const [col, s] of Object.entries(stats)) {
    const total = s.empty + s.full_url + s.filename_only + s.other;
    if (!total) continue;
    out[col] = {
      pctFullUrl: Number(((100 * s.full_url) / total).toFixed(1)),
      pctFilename: Number(((100 * s.filename_only) / total).toFixed(1)),
      pctEmpty: Number(((100 * s.empty) / total).toFixed(1)),
      sampleUrl: s.samples.full_url[0] || null,
      sampleFilename: s.samples.filename_only[0] || null,
    };
  }
  return out;
}

console.log("Checking live image URLs...");
const checks = await checkUrls([...epdd.urlSamples.slice(0, 6), ...sdl.urlSamples.slice(0, 6)]);

const report = {
  epdd: { rowsScanned: epdd.rows, columns: summarize(epdd.stats) },
  sdl: { rowsScanned: sdl.rows, columns: summarize(sdl.stats) },
  urlLiveChecks: checks,
  verdict: {
    everyProductHasFullUrlInEveryImageColumn: false,
    notes: [
      "FRONT_MODEL_IMAGE_URL (and SDL back/flat URL columns) usually have full https://cdnm.sanmar.com/... links",
      "Many other columns are filename-only (e.g. 1717TN.jpg) — not broken, but need a CDN base/path to become full URLs",
      "Some image fields can be empty on a row",
    ],
  },
};

fs.mkdirSync(REPORTS_DIR, { recursive: true });
fs.writeFileSync(reportFile("sanmar-image-url-audit.json"), JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 2));
