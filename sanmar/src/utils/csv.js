import fs from "node:fs";
import readline from "node:readline";

export function detectDelimiter(headerLine) {
  const counts = {
    ",": (headerLine.match(/,/g) || []).length,
    "|": (headerLine.match(/\|/g) || []).length,
    "\t": (headerLine.match(/\t/g) || []).length,
    ";": (headerLine.match(/;/g) || []).length,
  };
  return Object.entries(counts).sort((a, b) => b[1] - a[1])[0][0] || ",";
}

export function parseCsvLine(line, delimiter = ",") {
  if (delimiter !== ",") {
    return line.split(delimiter).map((c) => c.trim());
  }
  const cells = [];
  let cur = "";
  let q = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === '"') {
      if (q && line[i + 1] === '"') {
        cur += '"';
        i += 1;
      } else {
        q = !q;
      }
    } else if (ch === "," && !q) {
      cells.push(cur);
      cur = "";
    } else {
      cur += ch;
    }
  }
  cells.push(cur);
  return cells;
}

export async function readCsvHeaders(filePath) {
  if (!fs.existsSync(filePath)) {
    throw new Error(`CSV not found: ${filePath}`);
  }
  const rl = readline.createInterface({
    input: fs.createReadStream(filePath),
    crlfDelay: Infinity,
  });
  for await (const raw of rl) {
    const line = raw.replace(/^\uFEFF/, "");
    if (!line.trim()) continue;
    rl.close();
    const delimiter = detectDelimiter(line);
    return parseCsvLine(line, delimiter).map((c) => c.replace(/^\uFEFF/, "").trim());
  }
  rl.close();
  throw new Error(`CSV has no header row: ${filePath}`);
}

export async function readCsvRows(filePath, { maxRows = Infinity, keepRow, onRow, stopWhen } = {}) {
  if (!fs.existsSync(filePath)) {
    throw new Error(`CSV not found: ${filePath}`);
  }

  const rl = readline.createInterface({
    input: fs.createReadStream(filePath),
    crlfDelay: Infinity,
  });

  let cols = null;
  let delimiter = ",";
  const rows = [];
  let scanned = 0;
  for await (const raw of rl) {
    const line = raw.replace(/^\uFEFF/, "");
    if (!line.trim()) continue;
    if (!cols) {
      delimiter = detectDelimiter(line);
      cols = parseCsvLine(line, delimiter).map((c) => c.replace(/^\uFEFF/, "").trim());
      continue;
    }
    const values = parseCsvLine(line, delimiter);
    const row = Object.fromEntries(cols.map((c, i) => [c, values[i] ?? ""]));
    scanned += 1;
    if (keepRow && !keepRow(row)) {
      if (stopWhen && stopWhen({ row, scanned, cols })) break;
      continue;
    }
    if (onRow) onRow(row);
    else rows.push(row);
    if (stopWhen && stopWhen({ row, rows, scanned, cols })) break;
    if (!onRow && rows.length >= maxRows) break;
  }
  rl.close();
  return { cols, rows, scanned };
}
