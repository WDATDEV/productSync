/**
 * Report SanMar color→hex coverage gaps and write JSON/CSV under data/reports/.
 * Usage: node src/tools/reportColorHexGaps.js
 */
import fs from "node:fs";
import path from "node:path";
import readline from "node:readline";
import { fileURLToPath } from "node:url";
import { dataFile } from "./paths.js";
import {
  pmsToHex,
  colorNameToHex,
  resolveColorHex,
  resetColorIndexCache,
} from "../domain/colors.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPORTS_DIR = path.join(__dirname, "..", "..", "data", "reports");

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

resetColorIndexCache();

const rl = readline.createInterface({
  input: fs.createReadStream(dataFile("SanMar_EPDD.csv")),
  crlfDelay: Infinity,
});

let header = null;
const pmsCounts = new Map();
const colorNoPms = new Map();
const colorPairs = new Map(); // color|pms → count
let rows = 0;
let withPms = 0;
let pmsResolved = 0;
let noPms = 0;
let noPmsResolvedByName = 0;
let optionWouldHaveHex = 0;

for await (const raw of rl) {
  const line = raw.replace(/^\uFEFF/, "");
  if (!header) {
    header = parseCsvLine(line);
    continue;
  }
  const values = parseCsvLine(line);
  const row = Object.fromEntries(header.map((c, i) => [c, values[i] ?? ""]));
  rows += 1;
  const color = String(row.COLOR_NAME || "").trim();
  const pms = String(row.PMS_COLOR || "").trim();
  const hex = resolveColorHex({ colorName: color, pmsColor: pms });
  if (hex) optionWouldHaveHex += 1;

  const pairKey = `${color}||${pms}`;
  colorPairs.set(pairKey, (colorPairs.get(pairKey) || 0) + 1);

  if (!pms) {
    noPms += 1;
    if (color) colorNoPms.set(color, (colorNoPms.get(color) || 0) + 1);
    if (colorNameToHex(color)) noPmsResolvedByName += 1;
    continue;
  }
  withPms += 1;
  pmsCounts.set(pms, (pmsCounts.get(pms) || 0) + 1);
  if (pmsToHex(pms)) pmsResolved += 1;
}
rl.close();

const uniquePms = [...pmsCounts.entries()].sort((a, b) => b[1] - a[1]);
const pmsMisses = uniquePms.filter(([p]) => !pmsToHex(p));
const pmsHits = uniquePms.length - pmsMisses.length;

const uniqueColorsNoPms = [...colorNoPms.entries()].sort((a, b) => b[1] - a[1]);
const noPmsStillMissing = uniqueColorsNoPms.filter(([c]) => !colorNameToHex(c));

const report = {
  generatedAt: new Date().toISOString(),
  rows,
  optionWouldHaveHex,
  optionHexRate: `${((optionWouldHaveHex / (rows || 1)) * 100).toFixed(1)}%`,
  withPms,
  pmsResolved,
  pmsRowResolveRate: `${((pmsResolved / (withPms || 1)) * 100).toFixed(1)}%`,
  uniquePms: uniquePms.length,
  uniquePmsResolved: pmsHits,
  uniquePmsMiss: pmsMisses.length,
  uniquePmsCoverage: `${((pmsHits / (uniquePms.length || 1)) * 100).toFixed(1)}%`,
  noPms,
  noPmsResolvedByName,
  uniqueColorsWithNoPms: uniqueColorsNoPms.length,
  uniqueColorsNoPmsStillMissing: noPmsStillMissing.length,
  topPmsMisses: pmsMisses.slice(0, 80).map(([pms, count]) => ({ pms, count })),
  topColorsNoPmsStillMissing: noPmsStillMissing.slice(0, 50).map(([color, count]) => ({
    color,
    count,
  })),
};

fs.mkdirSync(REPORTS_DIR, { recursive: true });
const jsonPath = path.join(REPORTS_DIR, "color-hex-gaps.json");
fs.writeFileSync(jsonPath, JSON.stringify(report, null, 2));

const csvPath = path.join(REPORTS_DIR, "color-hex-pms-misses.csv");
fs.writeFileSync(
  csvPath,
  ["pms,count", ...pmsMisses.map(([p, n]) => `"${p.replace(/"/g, '""')}",${n}`)].join("\n"),
);

console.log(JSON.stringify({
  ...report,
  topPmsMisses: report.topPmsMisses.slice(0, 20),
  topColorsNoPmsStillMissing: report.topColorsNoPmsStillMissing.slice(0, 15),
  wrote: { jsonPath, csvPath },
}, null, 2));
