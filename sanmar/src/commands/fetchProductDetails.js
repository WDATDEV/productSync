import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { fetchProductsPage } from "../clients/sanmarClient.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const OUTPUT_PATH = path.join(__dirname, "..", "..", "data", "productDetails.json");
const MAX_STYLES = 10;

export async function fetchProductDetailsOnly() {
  const page = await fetchProductsPage(0, MAX_STYLES);
  const details = page.entities.map((e) => ({
    style_number: e.style_number,
    rowCount: e.rows.length,
    title: e.rows[0]?.PRODUCT_TITLE,
    mill: e.rows[0]?.MILL,
    category: e.rows[0]?.CATEGORY_NAME,
    sample: e.rows[0],
  }));

  fs.mkdirSync(path.dirname(OUTPUT_PATH), { recursive: true });
  fs.writeFileSync(OUTPUT_PATH, JSON.stringify(details, null, 2));
  console.log(`Wrote detail for ${details.length} style(s) to ${OUTPUT_PATH}.`);
  return details;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  fetchProductDetailsOnly().catch((error) => {
    console.error("Fetching product details failed:", error.message);
    process.exit(1);
  });
}
