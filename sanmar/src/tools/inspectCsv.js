// Read-only inspector for SanMar product/inventory flat files downloaded via SFTP.
// Usage:
//   node src/tools/inspectCsv.js path/to/file.csv
//   npm run inspect -- --dir data
//
// Writes a JSON report under data/reports/ and prints a short human summary.

import fs from "node:fs";
import path from "node:path";
import readline from "node:readline";
import { pathToFileURL } from "node:url";
import { DATA_DIR as DEFAULT_DATA_DIR, REPORTS_DIR } from "./paths.js";

const SAMPLE_ROWS = 5;
const MAX_ROWS_TO_SCAN = Number(process.env.SANMAR_MAX_ROWS || 50000);

const INTERESTING = [
  { key: "sku", re: /sku|unique_?key|style|item.?number|part.?number|gtin|upc/i },
  { key: "title", re: /title|name|description|product.?name|style.?name/i },
  { key: "color", re: /color|colour/i },
  { key: "size", re: /^(size|size_?name|sizedesc)/i },
  { key: "price", re: /price|cost|msrp|piece/i },
  { key: "inventory", re: /qty|quantity|inventory|available|stock|on.?hand|dip/i },
  { key: "image", re: /image|img|photo|swatch|thumbnail|media|picture/i },
  { key: "weight", re: /weight|lbs|oz/i },
  { key: "category", re: /category|cat.?page|department|class/i },
  { key: "brand", re: /brand|mill|vendor/i },
];

function parseArgs(argv) {
  const args = { dir: null, files: [], sampleRows: SAMPLE_ROWS };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === "--dir" || a === "-d") {
      args.dir = argv[++i];
    } else if (a === "--sample" || a === "-n") {
      args.sampleRows = Number(argv[++i]) || SAMPLE_ROWS;
    } else if (a === "--help" || a === "-h") {
      args.help = true;
    } else if (!a.startsWith("-")) {
      args.files.push(a);
    }
  }
  return args;
}

function printHelp() {
  console.log(`SanMar CSV/TXT inspector

Usage:
  node src/tools/inspectCsv.js <file> [more files...]
  npm run inspect -- --dir data

Put SFTP downloads in scripts/sanmar/data/ then run --dir data.

Options:
  --dir, -d <path>     Inspect every .csv/.txt under a folder
  --sample, -n <num>   Sample row count in the report (default ${SAMPLE_ROWS})
  SANMAR_MAX_ROWS      Cap rows scanned for counts (default ${MAX_ROWS_TO_SCAN})
`);
}

function listDataFiles(dir) {
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir, { withFileTypes: true })
    .filter((d) => d.isFile() && /\.(csv|txt)$/i.test(d.name))
    .map((d) => path.join(dir, d.name))
    .sort();
}

function detectDelimiter(headerLine) {
  const counts = {
    ",": (headerLine.match(/,/g) || []).length,
    "|": (headerLine.match(/\|/g) || []).length,
    "\t": (headerLine.match(/\t/g) || []).length,
    ";": (headerLine.match(/;/g) || []).length,
  };
  return Object.entries(counts).sort((a, b) => b[1] - a[1])[0][0];
}

function parseLine(line, delimiter) {
  // Minimal CSV parser: handles quotes for comma-delimited SanMar exports.
  if (delimiter !== ",") {
    return line.split(delimiter).map((c) => c.trim());
  }
  const cells = [];
  let cur = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === "," && !inQuotes) {
      cells.push(cur.trim());
      cur = "";
    } else {
      cur += ch;
    }
  }
  cells.push(cur.trim());
  return cells;
}

function classifyColumns(columns) {
  const classified = {};
  for (const { key, re } of INTERESTING) {
    classified[key] = columns.filter((c) => re.test(c));
  }
  return classified;
}

async function inspectFile(filePath, sampleRows) {
  const abs = path.resolve(filePath);
  if (!fs.existsSync(abs)) {
    throw new Error(`File not found: ${abs}`);
  }

  const stat = fs.statSync(abs);
  const stream = fs.createReadStream(abs, { encoding: "utf8" });
  const rl = readline.createInterface({ input: stream, crlfDelay: Infinity });

  let headerLine = null;
  let delimiter = ",";
  let columns = [];
  const samples = [];
  let rowCount = 0;
  let scanned = 0;
  let truncated = false;

  for await (const rawLine of rl) {
    const line = rawLine.replace(/^\uFEFF/, "");
    if (!line.trim()) continue;

    if (!headerLine) {
      headerLine = line;
      delimiter = detectDelimiter(line);
      columns = parseLine(line, delimiter);
      continue;
    }

    scanned += 1;
    if (scanned > MAX_ROWS_TO_SCAN) {
      truncated = true;
      break;
    }

    rowCount += 1;
    if (samples.length < sampleRows) {
      const values = parseLine(line, delimiter);
      const row = {};
      for (let i = 0; i < columns.length; i += 1) {
        row[columns[i] || `col_${i}`] = values[i] ?? "";
      }
      samples.push(row);
    }
  }

  rl.close();
  stream.destroy();

  return {
    file: abs,
    fileName: path.basename(abs),
    sizeBytes: stat.size,
    sizeMB: Number((stat.size / (1024 * 1024)).toFixed(2)),
    delimiter: delimiter === "\t" ? "TAB" : delimiter,
    columnCount: columns.length,
    columns,
    classifiedColumns: classifyColumns(columns),
    dataRowCountScanned: rowCount,
    scanTruncatedAt: truncated ? MAX_ROWS_TO_SCAN : null,
    sampleRows: samples,
  };
}

function printSummary(report) {
  console.log(`\n=== ${report.fileName} ===`);
  console.log(`Size: ${report.sizeMB} MB | Delimiter: ${JSON.stringify(report.delimiter)} | Columns: ${report.columnCount}`);
  console.log(`Data rows scanned: ${report.dataRowCountScanned}${report.scanTruncatedAt ? ` (capped at ${report.scanTruncatedAt})` : ""}`);
  console.log("Columns:");
  console.log(`  ${report.columns.join(" | ")}`);
  console.log("Likely field matches:");
  for (const [key, cols] of Object.entries(report.classifiedColumns)) {
    if (cols.length) console.log(`  ${key}: ${cols.join(", ")}`);
  }
  if (!Object.values(report.classifiedColumns).some((c) => c.length)) {
    console.log("  (none matched common SanMar patterns — check columns list above)");
  }
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    printHelp();
    return;
  }

  let files = args.files.map((f) => path.resolve(f));
  if (args.dir) {
    const dir = path.resolve(args.dir);
    files = files.concat(listDataFiles(dir));
  }
  if (files.length === 0) {
    files = listDataFiles(DEFAULT_DATA_DIR);
  }
  if (files.length === 0) {
    printHelp();
    console.error(
      `\nNo CSV/TXT files found.\n1) Download samples from SanMar SFTP into:\n   ${DEFAULT_DATA_DIR}\n2) Re-run: npm run inspect -- --dir data\n`,
    );
    process.exit(1);
  }

  fs.mkdirSync(REPORTS_DIR, { recursive: true });
  const reports = [];

  for (const file of files) {
    console.log(`Inspecting ${file}...`);
    const report = await inspectFile(file, args.sampleRows);
    reports.push(report);
    printSummary(report);

    const outName = `${path.basename(file).replace(/\.[^.]+$/, "")}.report.json`;
    const outPath = path.join(REPORTS_DIR, outName);
    fs.writeFileSync(outPath, JSON.stringify(report, null, 2));
    console.log(`Wrote ${outPath}`);
  }

  const indexPath = path.join(REPORTS_DIR, `inspect-summary-${Date.now()}.json`);
  fs.writeFileSync(
    indexPath,
    JSON.stringify(
      {
        inspectedAt: new Date().toISOString(),
        files: reports.map((r) => ({
          fileName: r.fileName,
          sizeMB: r.sizeMB,
          columnCount: r.columnCount,
          columns: r.columns,
          classifiedColumns: r.classifiedColumns,
          dataRowCountScanned: r.dataRowCountScanned,
        })),
      },
      null,
      2,
    ),
  );
  console.log(`\nSummary index: ${indexPath}`);
  console.log(`Done. Inspected ${reports.length} file(s).`);
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error("Inspect failed:", error.message);
    process.exit(1);
  });
}
