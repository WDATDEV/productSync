import { syncCategories } from "./syncCategories.js";
import { syncProducts } from "./syncProducts.js";

async function main() {
  await syncCategories();
  await syncProducts();
  console.log("Sync finished.");
}

main().catch((error) => {
  console.error("Sync failed:", error.message);
  process.exit(1);
});
