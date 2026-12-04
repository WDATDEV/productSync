import { fetchAllCategories } from "../clients/sanmarClient.js";
import { createCollection, updateCollection } from "../clients/shopifyCollections.js";
import { getMapping, setCategoryMapping } from "../store/mappingStore.js";

export async function syncCategories() {
  console.log("Fetching categories from SanMar EPDD...");
  const categories = await fetchAllCategories();
  console.log(`Found ${categories.length} categories.`);

  const mapping = getMapping();

  for (const category of categories) {
    const categoryKey = category.category_uuid;
    const categoryName = category.category_name;
    if (!categoryKey || !categoryName) continue;

    const existingCollectionId = mapping.categories[categoryKey];
    if (existingCollectionId) {
      console.log(`Updating collection for category "${categoryName}"...`);
      await updateCollection(existingCollectionId, categoryName);
    } else {
      console.log(`Creating collection for category "${categoryName}"...`);
      const collection = await createCollection(categoryName);
      setCategoryMapping(categoryKey, collection.id);
    }
  }

  console.log("Category sync complete.\n");
}
