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

const PREFIXES = [
  "https://cdnm.sanmar.com/imglib/mresjpg/",
  "https://cdnm.sanmar.com/imglib/catl/",
  "https://cdnm.sanmar.com/imglib/",
  "https://cdnp.sanmar.com/imglib/mresjpg/",
  "https://cdns.sanmar.com/imglib/mresjpg/",
];

async function probe(url) {
  try {
    const res = await fetch(url.trim(), { method: "HEAD", redirect: "follow" });
    if (res.ok) return { url, status: res.status, ok: true, type: res.headers.get("content-type") };
    const res2 = await fetch(url.trim(), { method: "GET", headers: { Range: "bytes=0-0" }, redirect: "follow" });
    return { url, status: res2.status, ok: res2.ok || res2.status === 206, type: res2.headers.get("content-type") };
  } catch (e) {
    return { url, ok: false, error: e.message };
  }
}

async function collectFilenames(file, cols, max = 30) {
  const rl = readline.createInterface({ input: fs.createReadStream(file), crlfDelay: Infinity });
  let header = null;
  const out = {};
  for (const c of cols) out[c] = [];
  let n = 0;
  for await (const raw of rl) {
    const line = raw.replace(/^\uFEFF/, "");
    if (!header) {
      header = parseCsvLine(line);
      continue;
    }
    const values = parseCsvLine(line);
    const obj = Object.fromEntries(header.map((c, i) => [c, values[i] ?? ""]));
    n++;
    for (const c of cols) {
      const v = String(obj[c] || "").trim();
      if (v && !/^https?:/i.test(v) && out[c].length < 8 && !out[c].includes(v)) out[c].push(v);
    }
    if (n > 2000 && Object.values(out).every((a) => a.length >= 5)) break;
  }
  rl.close();
  return out;
}

const files = await collectFilenames(dataFile("SanMar_EPDD.csv"), [
  "THUMBNAIL_IMAGE",
  "PRODUCT_IMAGE",
  "COLOR_PRODUCT_IMAGE",
  "COLOR_SWATCH_IMAGE",
  "COLOR_SQUARE_IMAGE",
  "BACK_MODEL_IMAGE",
  "FRONT_FLAT_IMAGE",
]);

// Also extract path patterns from known full URLs in SDL
const rl = readline.createInterface({ input: fs.createReadStream(dataFile("SanMar_SDL_N.csv")), crlfDelay: Infinity });
let header = null;
const pathPatterns = new Map();
let i = 0;
for await (const raw of rl) {
  const line = raw.replace(/^\uFEFF/, "");
  if (!header) {
    header = parseCsvLine(line);
    continue;
  }
  const values = parseCsvLine(line);
  const obj = Object.fromEntries(header.map((c, i) => [c, values[i] ?? ""]));
  for (const c of ["FRONT_MODEL_IMAGE_URL", "BACK_MODEL_IMAGE_URL", "FRONT_FLAT_IMAGE_URL"]) {
    const u = String(obj[c] || "").trim();
    const m = u.match(/^https?:\/\/[^/]+(\/imglib\/[^/]+\/)(?:\d{4}\/[^/]+\/)?(.+)$/i);
    if (m) {
      const key = m[1];
      pathPatterns.set(key, (pathPatterns.get(key) || 0) + 1);
    }
  }
  if (++i > 3000) break;
}
rl.close();

const tests = [];
// test a few representative filenames against each prefix
const samples = [
  files.THUMBNAIL_IMAGE[0],
  files.PRODUCT_IMAGE[0],
  files.COLOR_PRODUCT_IMAGE[0],
  files.COLOR_SWATCH_IMAGE[0],
  files.BACK_MODEL_IMAGE[0],
  files.FRONT_FLAT_IMAGE[0],
].filter(Boolean);

for (const file of samples) {
  for (const prefix of PREFIXES) {
    tests.push(await probe(prefix + file));
  }
}

// Also: if FRONT_MODEL_IMAGE_URL exists, can we derive siblings by replacing filename?
const deriveTests = [];
const exampleFull = "https://cdnm.sanmar.com/imglib/mresjpg/2024/f7/1717_white_model_front.jpg";
const siblings = [
  exampleFull.replace("front", "back"),
  "https://cdnm.sanmar.com/imglib/mresjpg/1717TN.jpg",
  "https://cdnm.sanmar.com/imglib/mresjpg/1717.jpg",
  "https://cdnm.sanmar.com/imglib/mresjpg/1717_white_model_front.jpg",
  "https://cdnm.sanmar.com/imglib/mresjpg/2024/f7/1717TN.jpg",
];
for (const u of siblings) deriveTests.push(await probe(u));

const report = {
  filenameSamples: files,
  urlPathPrefixesSeenInSDL: [...pathPatterns.entries()].sort((a, b) => b[1] - a[1]).slice(0, 10),
  prefixProbeResults: tests.filter((t) => t.ok),
  prefixProbeFailuresSample: tests.filter((t) => !t.ok).slice(0, 10),
  deriveFromKnownUrl: deriveTests,
  recommendation: null,
};

const workingPrefixes = [...new Set(tests.filter((t) => t.ok).map((t) => t.url.replace(/[^/]+$/, "")))];
report.recommendation = {
  reliableFullUrlColumns: ["FRONT_MODEL_IMAGE_URL", "BACK_MODEL_IMAGE_URL", "FRONT_FLAT_IMAGE_URL", "BACK_FLAT_IMAGE_URL"],
  commonPrefixThatSometimesWorks: "https://cdnm.sanmar.com/imglib/mresjpg/",
  caveat: "Many assets live under dated subfolders (e.g. /2024/f7/), so prefix+filename is NOT reliable for every file. Prefer *_URL columns; use prefix only as fallback and verify.",
  workingPrefixExamples: workingPrefixes,
};

fs.mkdirSync(REPORTS_DIR, { recursive: true });
fs.writeFileSync(reportFile("sanmar-image-prefix-probe.json"), JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 2));
