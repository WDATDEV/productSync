import { pathToFileURL } from "node:url";
import { ensureProductMetafieldSchema } from "../clients/shopifyMetafieldDefinitions.js";

export async function ensureMetafieldSchemaCommand() {
  const result = await ensureProductMetafieldSchema();
  console.log("Schema ready.");
  console.log(`  product_detail: ${result.productDetailDefinitionId}`);
  console.log(`  spec_sheet: ${result.specSheets?.type?.name || result.specSheets?.key || "list.file_reference"}`);
  console.log(`  identity fields: ${result.singles.map((s) => s.key).join(", ")}`);
  return result;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  ensureMetafieldSchemaCommand().catch((error) => {
    console.error(error.message);
    process.exit(1);
  });
}
