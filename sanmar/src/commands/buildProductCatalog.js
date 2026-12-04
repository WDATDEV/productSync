import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { loadCatalogRows } from "../clients/sanmarClient.js";
import { rateLimitConfig } from "../config/rateLimitConfig.js";
import { groupProductsIntoFamilies } from "../domain/familyGrouping.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const FAMILIES_OUTPUT_PATH = path.join(__dirname, "..", "..", "data", "productFamilies.json");
const WARNINGS_OUTPUT_PATH = path.join(__dirname, "..", "..", "data", "familyGroupingWarnings.json");

const {
  listingFetchLimit: LISTING_FETCH_LIMIT,
  randomSampleSize: RANDOM_SAMPLE_SIZE,
  pilotStyleNumbers: PILOT_STYLES,
} = rateLimitConfig.productSync;

export async function buildProductCatalog() {
  console.log("Loading SanMar catalog rows (EPDD ± SDL)...");
  const rows = await loadCatalogRows({
    styleLimit: LISTING_FETCH_LIMIT,
    randomSampleSize: RANDOM_SAMPLE_SIZE,
    pilotStyles: PILOT_STYLES,
  });
  console.log(`Found ${rows.length} variant row(s).`);

  const { families, warnings } = groupProductsIntoFamilies(rows);
  console.log(`Grouped ${rows.length} row(s) into ${families.length} style famil${families.length === 1 ? "y" : "ies"}.`);

  fs.mkdirSync(path.dirname(FAMILIES_OUTPUT_PATH), { recursive: true });
  const forDisk =
    families.length > 50
      ? families.map((f) => ({
          familyKey: f.familyKey,
          styleNumber: f.styleNumber,
          title: f.title,
          categoryName: f.categoryName,
          vendor: f.vendor,
          variantCount: f.members?.length || 0,
          imageCount: f.images?.length || 0,
          identity: f.identity,
        }))
      : families;
  fs.writeFileSync(FAMILIES_OUTPUT_PATH, JSON.stringify(forDisk, null, 2));
  fs.writeFileSync(WARNINGS_OUTPUT_PATH, JSON.stringify(warnings.slice(0, 200), null, 2));
  console.log(`Wrote ${families.length} families to ${FAMILIES_OUTPUT_PATH}`);
  console.log("This is READ-ONLY - no Shopify data was created.");

  return { families, warnings };
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  buildProductCatalog().catch((error) => {
    console.error("Building product catalog failed:", error.message);
    process.exit(1);
  });
}
