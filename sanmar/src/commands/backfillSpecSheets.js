import { pathToFileURL } from "node:url";
import { buildProductCatalog } from "./buildProductCatalog.js";
import { clearCatalogCache } from "../clients/sanmarClient.js";
import { getMapping } from "../store/mappingStore.js";
import { assertFilesAccess, uploadProductPdfs } from "../clients/shopifyFiles.js";
import { setProductIdentityMetafields, setProductSpecSheetFiles } from "../clients/shopifyMetaobjects.js";
import { ensureProductMetafieldSchema } from "../clients/shopifyMetafieldDefinitions.js";

export async function backfillSpecSheets() {
  await assertFilesAccess();

  try {
    console.log("Ensuring Shopify product metafield definitions...");
    await ensureProductMetafieldSchema();
  } catch (error) {
    console.warn(`Could not ensure metafield schema (continuing): ${error.message}`);
  }

  const { families } = await buildProductCatalog();
  clearCatalogCache();
  const mapped = getMapping().families || {};
  const targets = families.filter((family) => mapped[family.familyKey]?.shopifyProductId);
  console.log(`Backfilling spec sheet files on ${targets.length} mapped style(s).`);

  let written = 0;
  let skipped = 0;
  for (const family of targets) {
    const productId = mapped[family.familyKey].shopifyProductId;
    try {
      await setProductIdentityMetafields(productId, { identity: family.identity });
      const fileGids = await uploadProductPdfs(family.identity);
      await setProductSpecSheetFiles(productId, fileGids);
      written += 1;
      console.log(`  ${family.familyKey}: ${fileGids.length} PDF(s) on product ${productId}`);
    } catch (error) {
      skipped += 1;
      console.warn(`  ${family.familyKey}: ${error.message}`);
    }
  }

  console.log(`Spec sheet backfill complete. ${written} updated, ${skipped} skipped.`);
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  backfillSpecSheets().catch((error) => {
    console.error(error.message);
    process.exit(1);
  });
}
