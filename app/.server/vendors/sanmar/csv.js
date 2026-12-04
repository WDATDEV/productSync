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

/**
 * Same quoting rules as the original character loop (a " toggles quoted mode,
 * "" inside quotes is a literal quote), but cells are built from slices
 * instead of per-character concatenation — that loop created a string node per
 * character and was why a full EPDD load needed an 8 GB heap.
 */
export function parseCsvLine(line, delimiter = ",") {
  if (delimiter !== ",") {
    return line.split(delimiter).map((c) => c.trim());
  }
  const cells = [];
  let parts = [];
  let start = 0;
  let quoted = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line.charCodeAt(i);
    if (ch === 34) {
      parts.push(line.slice(start, i));
      if (quoted && line.charCodeAt(i + 1) === 34) {
        parts.push('"');
        i += 1;
      } else {
        quoted = !quoted;
      }
      start = i + 1;
    } else if (ch === 44 && !quoted) {
      parts.push(line.slice(start, i));
      cells.push(parts.length === 1 ? parts[0] : parts.join(""));
      parts = [];
      start = i + 1;
    }
  }
  parts.push(line.slice(start));
  cells.push(parts.length === 1 ? parts[0] : parts.join(""));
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
