import { pathToFileURL } from "node:url";
import { deleteProduct } from "../clients/shopifyProducts.js";
import { getMapping, deleteFamily } from "../store/mappingStore.js";
import { rateLimitConfig } from "../config/rateLimitConfig.js";

const CONFIRM = process.argv.includes("--confirm");

export async function deleteSyncedProducts() {
  const mapping = getMapping();
  const entries = Object.entries(mapping.families || {});

  if (entries.length === 0) {
    console.log("No family mappings in data/mapping.json - nothing to delete.");
    return;
  }

  if (!CONFIRM) {
    const estimatedMinutes = Math.ceil((entries.length * rateLimitConfig.shopify.restThrottleMs) / 60000);
    console.log(`DRY RUN: would delete ${entries.length} Shopify product(s).`);
    console.log(`Estimated time: ~${estimatedMinutes} minute(s).`);
    for (const [familyKey, family] of entries.slice(0, 10)) {
      console.log(`  ${familyKey} -> ${family.shopifyProductId}`);
    }
    console.log("\nNo changes made. Re-run with --confirm to delete.");
    return;
  }

  let deleted = 0;
  let failed = 0;
  for (const [familyKey, family] of entries) {
    try {
      await deleteProduct(family.shopifyProductId);
      deleteFamily(familyKey);
      deleted += 1;
    } catch (error) {
      failed += 1;
      console.warn(`Failed to delete ${family.shopifyProductId} (${familyKey}): ${error.message}`);
    }
  }
  console.log(`Done. Deleted ${deleted}, failed ${failed}.`);
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  deleteSyncedProducts().catch((error) => {
    console.error("Deleting synced products failed:", error.message);
    process.exit(1);
  });
}
