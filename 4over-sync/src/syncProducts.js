import { fetchProductsPage, fetchProductDetail, fetchProductBasePrices } from "./fourOverClient.js";
import { createProduct, updateProduct, addProductToCollection } from "./shopifyClient.js";
import { getMapping, setProductMapping } from "./mappingStore.js";

async function tryExtractPrice(basePricesUrl) {
  if (!basePricesUrl) return undefined;
  try {
    const body = await fetchProductBasePrices(basePricesUrl);
    const first = (body.entities || body.product_base_prices || [])[0];
    if (!first) return undefined;
    // Field name for the actual price wasn't confirmed against the docs -
    // trying the common candidates and falling back to "unpriced" (0.00) otherwise.
    return first.price ?? first.product_baseprice ?? first.base_price ?? undefined;
  } catch (error) {
    console.warn(`Could not fetch base price from ${basePricesUrl}: ${error.message}`);
    return undefined;
  }
}

export async function syncProducts() {
  let page = 0;
  let maximumPages = 1;
  let totalSynced = 0;

  do {
    console.log(`Fetching products page ${page} from 4over...`);
    const result = await fetchProductsPage(page);
    maximumPages = result.maximumPages;

    if (page === 0 && result.entities.length > 0) {
      console.log("Sample product record (verify field names match):", result.entities[0]);
    }

    for (const product of result.entities) {
      const productUuid = product.product_uuid;
      const productCode = product.product_code;
      const productDescription = product.product_description;

      if (!productUuid || !productDescription) {
        console.warn("Skipping product with unrecognized shape:", product);
        continue;
      }

      const mapping = getMapping();
      const existingProductId = mapping.products[productUuid];
      const price = await tryExtractPrice(product.product_base_prices);

      let shopifyProduct;
      if (existingProductId) {
        console.log(`Updating product "${productDescription}"...`);
        shopifyProduct = await updateProduct(existingProductId, {
          title: productDescription,
          tags: productCode,
        });
      } else {
        console.log(`Creating product "${productDescription}"...`);
        shopifyProduct = await createProduct({
          title: productDescription,
          tags: productCode,
          price,
        });
        setProductMapping(productUuid, shopifyProduct.id);
      }

      await assignProductToItsCategories(productUuid, shopifyProduct.id);
      totalSynced += 1;
    }

    page += 1;
  } while (page < maximumPages);

  console.log(`Product sync complete. ${totalSynced} products processed.\n`);
}

async function assignProductToItsCategories(productUuid, shopifyProductId) {
  const detail = await fetchProductDetail(productUuid);
  const categories = detail.categories || [];
  const mapping = getMapping();

  for (const category of categories) {
    const categoryUuid = category.category_uuid;
    const collectionId = mapping.categories[categoryUuid];
    if (!collectionId) {
      console.warn(`No Shopify collection mapped for 4over category ${categoryUuid} - run category sync first.`);
      continue;
    }
    await addProductToCollection(shopifyProductId, collectionId);
  }
}
