import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { fetchProductDetail } from "../clients/sanmarClient.js";
import { groupProductsIntoFamilies, extractIdentityAttributes } from "../domain/familyGrouping.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const OUTPUT_PATH = path.join(__dirname, "..", "..", "data", "previewOneProduct.json");

export async function previewOneProduct(styleNumber) {
  const style = styleNumber || process.argv[2];
  if (!style) throw new Error("Pass a STYLE# (e.g. node src/commands/previewOneProduct.js 1717)");

  const detail = await fetchProductDetail(style);
  const { families, warnings } = groupProductsIntoFamilies(detail.rows);
  const family = families[0];
  const identity = extractIdentityAttributes(detail.listing);

  const preview = {
    style,
    title: family?.title,
    identity,
    variantCount: family?.members?.length,
    sampleMembers: family?.members?.slice(0, 8),
    groupingWarnings: warnings,
  };

  fs.mkdirSync(path.dirname(OUTPUT_PATH), { recursive: true });
  fs.writeFileSync(OUTPUT_PATH, JSON.stringify({ ...preview, rawFirstRow: detail.listing }, null, 2));

  console.log(`Style ${style}: ${family?.title}`);
  console.log(`Variants: ${family?.members?.length} (Color × Size)`);
  console.log("Identity:", identity);
  console.log(`Wrote ${OUTPUT_PATH}`);
  return preview;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  previewOneProduct(process.argv[2]).catch((error) => {
    console.error("Preview failed:", error.message);
    process.exit(1);
  });
}
