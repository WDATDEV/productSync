import fs from "node:fs";
import readline from "node:readline";
import { fetchProductsPage, fetchAllCategories } from "../../../4over-sync/src/clients/fourOverClient.js";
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

function normalizeTitle(s) {
  return String(s || "")
    .toLowerCase()
    .replace(/&#\d+;/g, " ")
    .replace(/&[a-z]+;/gi, " ")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function tokens(s) {
  const stop = new Set(["the", "a", "an", "and", "or", "of", "with", "for", "on", "in", "to", "by"]);
  return normalizeTitle(s)
    .split(" ")
    .filter((t) => t.length > 2 && !stop.has(t));
}

function jaccard(a, b) {
  const A = new Set(a);
  const B = new Set(b);
  let inter = 0;
  for (const t of A) if (B.has(t)) inter += 1;
  const union = A.size + B.size - inter;
  return union === 0 ? 0 : inter / union;
}

async function loadSanmarTitles(file, maxRows = 20000) {
  const rl = readline.createInterface({ input: fs.createReadStream(file), crlfDelay: Infinity });
  let cols = null;
  const byStyle = new Map();
  for await (const raw of rl) {
    const line = raw.replace(/^\uFEFF/, "");
    if (!cols) {
      cols = parseCsvLine(line);
      continue;
    }
    const values = parseCsvLine(line);
    const obj = Object.fromEntries(cols.map((c, i) => [c, values[i] ?? ""]));
    const style = obj["STYLE#"];
    if (!style || byStyle.has(style)) continue;
    byStyle.set(style, {
      style,
      title: obj.PRODUCT_TITLE,
      mill: obj.MILL,
      category: obj.CATEGORY_NAME?.trim(),
      norm: normalizeTitle(obj.PRODUCT_TITLE),
      tokens: tokens(obj.PRODUCT_TITLE),
    });
    if (byStyle.size >= maxRows) break;
  }
  rl.close();
  return [...byStyle.values()];
}

async function loadFourOverTitles(maxListings = 200) {
  const page = await fetchProductsPage(0);
  const entities = [];
  let offset = 0;
  while (entities.length < maxListings) {
    const p = await fetchProductsPage(offset);
    if (!p.entities.length) break;
    entities.push(...p.entities);
    offset += p.entities.length;
    if (entities.length >= p.totalResults) break;
  }
  const sliced = entities.slice(0, maxListings);
  return sliced.map((e) => ({
    code: e.product_code,
    title: e.product_description,
    norm: normalizeTitle(e.product_description),
    tokens: tokens(e.product_description),
  }));
}

console.log("Loading SanMar unique styles from EPDD...");
const sanmar = await loadSanmarTitles(dataFile("SanMar_EPDD.csv"), 8000);
console.log(`SanMar styles: ${sanmar.length}`);

console.log("Loading 4over product listings...");
const fourOver = await loadFourOverTitles(300);
console.log(`4over products sampled: ${fourOver.length}`);

const cats = await fetchAllCategories();
console.log(`4over categories (sample): ${cats.slice(0, 12).map((c) => c.category_name).join(", ")}`);
console.log(`SanMar categories (sample): ${[...new Set(sanmar.map((s) => s.category))].slice(0, 15).join(", ")}`);

// Exact normalized title matches
const sanmarByNorm = new Map(sanmar.map((s) => [s.norm, s]));
const exact = [];
for (const f of fourOver) {
  const hit = sanmarByNorm.get(f.norm);
  if (hit) exact.push({ fourOver: f, sanmar: hit });
}

// Fuzzy: best Jaccard token overlap per 4over title
const fuzzy = [];
for (const f of fourOver) {
  let best = null;
  for (const s of sanmar) {
    const score = jaccard(f.tokens, s.tokens);
    if (!best || score > best.score) best = { score, sanmar: s };
  }
  if (best && best.score >= 0.35) {
    fuzzy.push({
      score: Number(best.score.toFixed(3)),
      fourOverTitle: f.title,
      fourOverCode: f.code,
      sanmarTitle: best.sanmar.title,
      sanmarStyle: best.sanmar.style,
      sanmarMill: best.sanmar.mill,
      sanmarCategory: best.sanmar.category,
    });
  }
}
fuzzy.sort((a, b) => b.score - a.score);

// Keyword overlap check: apparel vs print terms
const apparelWords = /\b(tee|t-shirt|shirt|hoodie|polo|jacket|pant|short|sock|hat|cap|apparel|cotton|poly)\b/i;
const printWords = /\b(banner|poster|card|flyer|magnet|acrylic|vinyl|brochure|postcard|sign|decal|sticker)\b/i;
const fourOverApparelLike = fourOver.filter((f) => apparelWords.test(f.title)).length;
const sanmarPrintLike = sanmar.filter((s) => printWords.test(s.title)).length;

const report = {
  sampled: { fourOver: fourOver.length, sanmarStyles: sanmar.length },
  exactNormalizedTitleMatches: exact.length,
  fuzzyMatchesScoreAtLeast0_35: fuzzy.length,
  topFuzzy: fuzzy.slice(0, 15),
  categoryWorlds: {
    fourOverSampleTitles: fourOver.slice(0, 8).map((f) => f.title),
    sanmarSampleTitles: sanmar.slice(0, 8).map((s) => s.title),
    fourOverTitlesLookingLikeApparel: fourOverApparelLike,
    sanmarTitlesLookingLikePrint: sanmarPrintLike,
  },
  conclusion:
    exact.length === 0 && fuzzy.length < 5
      ? "No meaningful catalog overlap — 4over is print products; SanMar is blank apparel. Titles cannot be matched 1:1."
      : "Some weak fuzzy overlaps may exist; review topFuzzy manually.",
};

fs.mkdirSync(REPORTS_DIR, { recursive: true });
fs.writeFileSync(reportFile("fourOver-sanmar-title-match.json"), JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 2));
