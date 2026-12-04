import { fetchAllCategories } from "./fourOverClient.js";
import { createCollection, updateCollection } from "./shopifyClient.js";
import { getMapping, setCategoryMapping } from "./mappingStore.js";

export async function syncCategories() {
  console.log("Fetching categories from 4over...");
  const categories = await fetchAllCategories();
  console.log(`Found ${categories.length} categories.`);

  if (categories.length > 0) {
    console.log("Sample category record (verify field names match):", categories[0]);
  }

  const mapping = getMapping();

  for (const category of categories) {
    const categoryUuid = category.category_uuid || category.uuid;
    const categoryName = category.category_name || category.name;

    if (!categoryUuid || !categoryName) {
      console.warn("Skipping category with unrecognized shape:", category);
      continue;
    }

    const existingCollectionId = mapping.categories[categoryUuid];

    if (existingCollectionId) {
      console.log(`Updating collection for category "${categoryName}"...`);
      await updateCollection(existingCollectionId, categoryName);
    } else {
      console.log(`Creating collection for category "${categoryName}"...`);
      const collection = await createCollection(categoryName);
      setCategoryMapping(categoryUuid, collection.id);
    }
  }

  console.log("Category sync complete.\n");
}
