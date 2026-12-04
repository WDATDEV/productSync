import { syncCategories } from "./syncCategories.js";
import { syncProducts } from "./syncProducts.js";

const args = process.argv.slice(2);
const productsOnly = args.includes("--products-only");
const categoriesOnly = args.includes("--categories-only");

async function main() {
  if (!productsOnly) {
    await syncCategories();
  }
  if (!categoriesOnly) {
    await syncProducts();
  }
  console.log("Sync finished.");
}

main().catch((error) => {
  console.error("Sync failed:", error.message);
  process.exit(1);
});
