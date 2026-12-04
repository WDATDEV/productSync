// Re-reads last-synced styles from local EPDD (SanMar source) into a raw CSV.

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { fetchProductDetail } from "../clients/sanmarClient.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, "..", "..");
const EXPORTS_DIR = path.join(ROOT, "exports");
const LAST_SYNCED_PATH = path.join(ROOT, "data", "lastSyncedFamilies.json");

const CSV_COLUMNS = [
  "style_number",
  "product_title",
  "mill",
  "category_name",
  "subcategory_name",
  "unique_key",
  "color_name",
  "size",
  "qty",
  "piece_price",
  "gtin",
  "front_model_image_url",
  "shopify_product_id",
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

export async function exportSanmarCsv() {
  if (!fs.existsSync(LAST_SYNCED_PATH)) {
    throw new Error("Need data/lastSyncedFamilies.json from a product sync.");
  }
  const manifest = JSON.parse(fs.readFileSync(LAST_SYNCED_PATH, "utf8"));
  const lines = [CSV_COLUMNS.join(",")];

  for (const p of manifest.products || []) {
    const detail = await fetchProductDetail(p.styleNumber);
    for (const row of detail.rows) {
      lines.push(
        [
          row["STYLE#"],
          row.PRODUCT_TITLE,
          row.MILL,
          row.CATEGORY_NAME,
          row.SUBCATEGORY_NAME,
          row.UNIQUE_KEY,
          row.COLOR_NAME,
          row.SIZE,
          row.QTY,
          row.PIECE_PRICE,
          row.GTIN,
          row.FRONT_MODEL_IMAGE_URL,
          p.shopifyProductId,
          p.familyKey,
        ]
          .map(escapeCsvCell)
          .join(","),
      );
    }
  }

  fs.mkdirSync(EXPORTS_DIR, { recursive: true });
  const outPath = path.join(EXPORTS_DIR, `sanmar-source-raw-${timestampForFilename()}.csv`);
  fs.writeFileSync(outPath, `\uFEFF${lines.join("\r\n")}\r\n`, "utf8");
  return outPath;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  exportSanmarCsv()
    .then((csvPath) => console.log(`Wrote ${csvPath}`))
    .catch((error) => {
      console.error(`SanMar CSV export failed: ${error.message}`);
      process.exit(1);
    });
}
