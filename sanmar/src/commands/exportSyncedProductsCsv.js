import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, "..", "..");
const EXPORTS_DIR = path.join(ROOT, "exports");
const LAST_SYNCED_PATH = path.join(ROOT, "data", "lastSyncedFamilies.json");

const CSV_COLUMNS = [
  "shopify_product_id",
  "title",
  "product_type",
  "sku",
  "color",
  "size",
  "price",
  "qty",
  "style_number",
  "mill",
  "category_name",
  "family_key",
];

function escapeCsvCell(value) {
  const text = value == null ? "" : String(value);
  if (/[",\r\n]/.test(text)) return `"${text.replace(/"/g, '""')}"`;
  return text;
}

function timestampForFilename(date = new Date()) {
  const pad = (n) => String(n).padStart(2, "0");
  return (
    `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}` +
    `-${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`
  );
}

export function exportSyncedProductsCsv(products) {
  let rows = products;
  if (!rows) {
    if (!fs.existsSync(LAST_SYNCED_PATH)) {
      throw new Error(`No sync manifest at ${LAST_SYNCED_PATH}. Run a product sync first.`);
    }
    rows = JSON.parse(fs.readFileSync(LAST_SYNCED_PATH, "utf8")).products || [];
  }
  if (!rows.length) throw new Error("No synced products to export.");

  const lines = [CSV_COLUMNS.join(",")];
  for (const p of rows) {
    lines.push(
      [
        p.shopifyProductId,
        p.title,
        p.productType,
        p.sku,
        p.color,
        p.size,
        p.price,
        p.qty,
        p.styleNumber,
        p.mill,
        p.categoryName,
        p.familyKey,
      ]
        .map(escapeCsvCell)
        .join(","),
    );
  }

  fs.mkdirSync(EXPORTS_DIR, { recursive: true });
  const outPath = path.join(EXPORTS_DIR, `synced-products-${timestampForFilename()}.csv`);
  fs.writeFileSync(outPath, `\uFEFF${lines.join("\r\n")}\r\n`, "utf8");
  return outPath;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    console.log(`Wrote ${exportSyncedProductsCsv()}`);
  } catch (error) {
    console.error(`CSV export failed: ${error.message}`);
    process.exit(1);
  }
}
