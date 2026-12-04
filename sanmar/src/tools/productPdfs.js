import fs from "node:fs";
import readline from "node:readline";
import { dataFile } from "./paths.js";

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

const STYLE = process.argv[2] || "1717";

async function loadFirst(file) {
  const rl = readline.createInterface({ input: fs.createReadStream(file), crlfDelay: Infinity });
  let cols = null;
  for await (const raw of rl) {
    const line = raw.replace(/^\uFEFF/, "");
    if (!cols) {
      cols = parseCsvLine(line);
      continue;
    }
    const values = parseCsvLine(line);
    const obj = Object.fromEntries(cols.map((c, i) => [c, values[i] ?? ""]));
    if (obj["STYLE#"] === STYLE) {
      rl.close();
      return obj;
    }
  }
  rl.close();
  return null;
}

const row = await loadFirst(dataFile("SanMar_EPDD.csv"));
if (!row) {
  console.error("Style not found");
  process.exit(1);
}

const pdfFields = {
  SPEC_SHEET: row.SPEC_SHEET,
  PRODUCT_MEASUREMENTS: row.PRODUCT_MEASUREMENTS,
  DECORATION_SPEC_SHEET: row.DECORATION_SPEC_SHEET,
};

const candidates = [];
for (const [field, raw] of Object.entries(pdfFields)) {
  const v = String(raw || "").trim();
  if (!v) continue;
  if (/^https?:\/\//i.test(v)) {
    candidates.push({ field, url: v });
  } else if (/\.pdf$/i.test(v)) {
    candidates.push(
      { field, url: `https://cdnm.sanmar.com/specsheets/${v}` },
      { field, url: `https://cdnm.sanmar.com/imglib/specsheets/${v}` },
      { field, url: `https://cdnm.sanmar.com/${v}` },
      { field, url: `https://www.sanmar.com/on/demandware.static/-/Sites-sanmar-Library/default/dw/${v}` },
    );
  }
}

console.log(
  JSON.stringify(
    {
      style: STYLE,
      title: row.PRODUCT_TITLE,
      pdfFields,
      probes: [],
    },
    null,
    2,
  ),
);

for (const c of candidates) {
  try {
    const res = await fetch(c.url, { method: "HEAD", redirect: "follow" });
    console.log(JSON.stringify({ field: c.field, status: res.status, ok: res.ok, type: res.headers.get("content-type"), url: c.url }));
  } catch (e) {
    console.log(JSON.stringify({ field: c.field, ok: false, error: e.message, url: c.url }));
  }
}
