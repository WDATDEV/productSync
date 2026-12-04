import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { buildProductCatalog } from "./buildProductCatalog.js";
import {
  createProduct,
  updateProduct,
  getProduct,
  applyInventoryFromMembers,
  filterUsableRemoteImages,
  mapVariantImageIdsBySku,
  restoreVariantImagesBySku,
} from "../clients/shopifyProducts.js";
import { addProductsToCollection, createCollection } from "../clients/shopifyCollections.js";
import {
  getMapping,
  setFamilyProduct,
  setFamilyMember,
  deleteFamily,
  setCategoryMapping,
  persistMapping,
} from "../store/mappingStore.js";
import { clearCatalogCache } from "../clients/sanmarClient.js";
import {
  setProductIdentityMetafields,
  setProductDetailsAndItemDetails,
  setProductSpecSheetFiles,
} from "../clients/shopifyMetaobjects.js";
import { assertFilesAccess, uploadProductPdfs } from "../clients/shopifyFiles.js";
import { ensureProductMetafieldSchema } from "../clients/shopifyMetafieldDefinitions.js";
import { rateLimitConfig } from "../config/rateLimitConfig.js";
import { isMeaningfulOptionValue } from "../domain/familyGrouping.js";
import { exportSyncedProductsCsv } from "./exportSyncedProductsCsv.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const LAST_SYNCED_PATH = path.join(__dirname, "..", "..", "data", "lastSyncedFamilies.json");

const {
  maxFamiliesPerRun: MAX_FAMILIES_PER_RUN,
  randomSampleSize: RANDOM_SAMPLE_SIZE,
  requireIdentityMetafields: REQUIRE_IDENTITY_METAFIELDS,
  skipFamiliesPerRun: SKIP_FAMILIES_PER_RUN,
} = rateLimitConfig.productSync;

const MAX_VARIANTS_PER_PRODUCT = 100;

let pdfUploadEnabled = true;

function variantOptionKey(member) {
  return `${member.colorValue}::${member.sizeValue}`;
}

function mapVariantIdsByOptions(shopifyProduct) {
  const map = new Map();
  for (const v of shopifyProduct.variants || []) {
    map.set(`${v.option1}::${v.option2 ?? ""}`, v.id);
  }
  return map;
}

function familyHasIdentityMetafields(family) {
  const identity = family.identity || {};
  return [identity.mill, identity.categoryName, identity.styleNumber, identity.subcategoryName].some(
    (value) => isMeaningfulOptionValue(value),
  );
}

function selectRandomFamilies(families, count) {
  const pool = families.slice();
  for (let i = pool.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  return pool.slice(0, count);
}

function capMembers(members, max = MAX_VARIANTS_PER_PRODUCT) {
  if (members.length <= max) return members;
  const byColor = new Map();
  for (const member of members) {
    if (!byColor.has(member.colorValue)) byColor.set(member.colorValue, []);
    byColor.get(member.colorValue).push(member);
  }
  const colors = [...byColor.entries()].sort((a, b) => {
    const qtyA = a[1].reduce((n, m) => n + (Number(m.qty) || 0), 0);
    const qtyB = b[1].reduce((n, m) => n + (Number(m.qty) || 0), 0);
    return qtyB - qtyA;
  });
  const picked = [];
  for (const [, items] of colors) {
    if (picked.length >= max) break;
    picked.push(...items.slice(0, max - picked.length));
  }
  return picked;
}

async function ensureCategoryCollection(family) {
  const categoryKey = family.categoryKey;
  if (!categoryKey) return null;
  const mapping = getMapping();
  if (mapping.categories[categoryKey]) return mapping.categories[categoryKey];
  const collection = await createCollection(family.categoryName || categoryKey);
  setCategoryMapping(categoryKey, collection.id);
  return collection.id;
}

async function writeFamily(family) {
  let members = capMembers(family.members || []);
  if (members.length < (family.members || []).length) {
    console.warn(
      `Family ${family.familyKey} truncated to ${members.length} of ${family.members.length} Color×Size variants (Shopify REST cap).`,
    );
  }

  const mapping = getMapping();
  const existingFamily = mapping.families[family.familyKey];
  const colors = [...new Set(members.map((m) => m.colorValue))];
  const sizes = [...new Set(members.map((m) => m.sizeValue))];
  const optionsPayload = [
    { name: "Color", values: colors },
    { name: "Size", values: sizes },
  ];

  const createPayload = () =>
    members.map((m) => ({
      option1: m.colorValue,
      option2: m.sizeValue,
      price: m.price,
      sku: m.sku,
      qty: m.qty,
      gtin: m.gtin,
      weight: m.weight,
    }));

  let shopifyProduct;
  try {
    if (existingFamily) {
      const existingMembers = existingFamily.members || {};
      let liveProduct = null;
      let imageIdBySku = new Map();
      try {
        liveProduct = await getProduct(existingFamily.shopifyProductId);
        imageIdBySku = mapVariantImageIdsBySku(liveProduct);
      } catch (error) {
        if (!/\(404\)/.test(error.message)) {
          console.warn(`Could not load live product ${existingFamily.shopifyProductId}: ${error.message}`);
        }
      }
      const liveImageBySku = new Map();
      for (const v of liveProduct?.variants || []) {
        const sku = String(v.sku || "").trim();
        if (sku && v.image_id) liveImageBySku.set(sku, v.image_id);
      }
      const variantsPayload = members.map((m) => {
        const existing = existingMembers[m.sku];
        const imageId = liveImageBySku.get(String(m.sku || "").trim());
        return {
          ...(existing?.variantId ? { id: existing.variantId } : {}),
          option1: m.colorValue,
          option2: m.sizeValue,
          price: m.price,
          sku: m.sku,
          qty: m.qty,
          gtin: m.gtin,
          weight: m.weight,
          // Keep existing variant featured images (do not strip on sync).
          ...(imageId ? { image_id: imageId } : {}),
        };
      });
      console.log(`Updating style "${family.title}" (${members.length} variant(s))...`);
      try {
        shopifyProduct = await updateProduct(existingFamily.shopifyProductId, {
          title: family.title, // raw PRODUCT_TITLE from SanMar feed
          bodyHtml: family.bodyHtml,
          productType: family.categoryName,
          status: "active",
          options: optionsPayload,
          variants: variantsPayload,
        });
        const restored = await restoreVariantImagesBySku(
          existingFamily.shopifyProductId,
          shopifyProduct,
          imageIdBySku,
        );
        if (restored > 0) {
          console.log(`  restored ${restored} variant image link(s) after Color option rename`);
        }
      } catch (updateError) {
        if (!/\(404\)/.test(updateError.message)) throw updateError;
        console.warn(`Mapped product ${existingFamily.shopifyProductId} is gone (404) - recreating.`);
        deleteFamily(family.familyKey);
        shopifyProduct = await createProduct({
          title: family.title,
          bodyHtml: family.bodyHtml,
          tags: family.styleNumber,
          vendor: family.vendor,
          productType: family.categoryName,
          options: optionsPayload,
          variants: createPayload(),
          images: await filterUsableRemoteImages(family.images),
        });
        setFamilyProduct(family.familyKey, shopifyProduct.id);
      }
    } else {
      console.log(
        `Creating style "${family.title}" (${members.length} variant(s), ${(family.images || []).length} image(s))...`,
      );
      shopifyProduct = await createProduct({
        title: family.title,
        bodyHtml: family.bodyHtml,
        tags: family.styleNumber,
        vendor: family.vendor,
        productType: family.categoryName,
        options: optionsPayload,
        variants: createPayload(),
        images: await filterUsableRemoteImages(family.images),
      });
      setFamilyProduct(family.familyKey, shopifyProduct.id);
    }
  } catch (error) {
    console.warn(`Skipping Shopify write for family ${family.familyKey}: ${error.message}`);
    return { shopifyProductId: undefined, categoryKey: family.categoryKey };
  }

  const variantIdsByOptions = mapVariantIdsByOptions(shopifyProduct);
  for (const member of members) {
    const variantId = variantIdsByOptions.get(variantOptionKey(member));
    if (variantId == null) continue;
    member.variantId = variantId;
    setFamilyMember(family.familyKey, member.sku, {
      variantId,
      sizeValue: member.sizeValue,
      colorValue: member.colorValue,
      sku: member.sku,
    });
  }
  persistMapping();

  // Per-color swatch upload is disabled. Existing variant featured images are left alone
  // (and preserved above when Color option values are renamed to Name - #HEX).

  try {
    const qtyUpdated = await applyInventoryFromMembers(shopifyProduct, members);
    const totalQty = members.reduce((n, m) => n + (Number(m.qty) || 0), 0);
    console.log(`  inventory: ${qtyUpdated} variant(s), ${totalQty} units from SanMar`);
  } catch (error) {
    console.warn(`Skipping inventory update for family ${family.familyKey}: ${error.message}`);
  }

  try {
    const keysSet = await setProductIdentityMetafields(shopifyProduct.id, { identity: family.identity });
    if (keysSet.length > 0) {
      console.log(`  identity metafields: ${keysSet.map((k) => `custom.${k}`).join(", ")}`);
    }
  } catch (error) {
    console.warn(`Skipping identity metafields for family ${family.familyKey}: ${error.message}`);
  }

  if (pdfUploadEnabled) {
    try {
      const fileGids = await uploadProductPdfs(family.identity);
      await setProductSpecSheetFiles(shopifyProduct.id, fileGids);
      if (fileGids.length > 0) {
        console.log(`  spec_sheet files: ${fileGids.length} PDF(s)`);
      }
    } catch (error) {
      if (/write_files/i.test(error.message)) pdfUploadEnabled = false;
      console.warn(`Skipping spec sheet files for family ${family.familyKey}: ${error.message}`);
    }
  }

  try {
    const { productDetails } = await setProductDetailsAndItemDetails(shopifyProduct.id, {
      identity: family.identity,
    });
    if (productDetails.length > 0) {
      console.log(`  product_details pills: ${productDetails.join(", ")}`);
    }
  } catch (error) {
    console.warn(`Skipping product_details for family ${family.familyKey}: ${error.message}`);
  }

  return { shopifyProductId: shopifyProduct.id, categoryKey: family.categoryKey };
}

export async function syncProducts() {
  try {
    console.log("Ensuring Shopify product metafield definitions...");
    await ensureProductMetafieldSchema();
  } catch (error) {
    console.warn(`Could not ensure metafield schema (continuing): ${error.message}`);
  }

  try {
    await assertFilesAccess();
  } catch (error) {
    pdfUploadEnabled = false;
    console.warn(error.message);
  }

  const { families, warnings } = await buildProductCatalog();
  clearCatalogCache();
  if (warnings.length > 0) {
    console.warn(`${warnings.length} grouping warning(s) — see data/familyGroupingWarnings.json.`);
  }

  let candidates = families;
  const alreadyMapped = getMapping().families || {};
  const pending = candidates.filter((f) => !alreadyMapped[f.familyKey]?.shopifyProductId);
  const mapped = candidates.filter((f) => alreadyMapped[f.familyKey]?.shopifyProductId);
  // Prefer pending creates first, then refresh already-mapped styles (swatches / inventory).
  candidates = [...pending, ...mapped];
  console.log(
    `Queue: ${pending.length} new style(s), ${mapped.length} existing style(s) to refresh.`,
  );
  if (REQUIRE_IDENTITY_METAFIELDS) {
    candidates = candidates.filter(familyHasIdentityMetafields);
    console.log(`SANMAR_REQUIRE_IDENTITY_METAFIELDS: ${candidates.length} families after filter.`);
  }

  const writeLimit = MAX_FAMILIES_PER_RUN;
  const skipCount = SKIP_FAMILIES_PER_RUN || 0;
  const familiesToProcess =
    RANDOM_SAMPLE_SIZE != null
      ? selectRandomFamilies(candidates, writeLimit ?? RANDOM_SAMPLE_SIZE)
      : candidates.slice(skipCount, writeLimit == null ? undefined : skipCount + writeLimit);

  if (skipCount > 0) {
    console.log(`Resuming after ${skipCount} already-written family(ies).`);
  }
  console.log(`Writing ${familiesToProcess.length} of ${candidates.length} families.`);

  const pendingByCollection = new Map();
  const syncedManifest = [];
  let totalFamilies = 0;

  for (const family of familiesToProcess) {
    try {
      await ensureCategoryCollection(family);
    } catch (error) {
      console.warn(`Skipping collection for "${family.categoryName}": ${error.message}`);
    }

    const { shopifyProductId, categoryKey } = await writeFamily(family);
    if (!shopifyProductId) continue;

    const member = family.members?.[0] || {};
    syncedManifest.push({
      familyKey: family.familyKey,
      shopifyProductId,
      title: family.title,
      productType: family.categoryName || "",
      sku: member.sku || "",
      size: member.sizeValue || "",
      color: member.colorValue || "",
      price: member.price ?? "",
      qty: member.qty ?? 0,
      styleNumber: family.styleNumber,
      mill: family.identity?.mill || "",
      categoryName: family.identity?.categoryName || "",
    });

    const mapping = getMapping();
    const collectionId = mapping.categories[categoryKey];
    if (collectionId) {
      if (!pendingByCollection.has(collectionId)) pendingByCollection.set(collectionId, []);
      pendingByCollection.get(collectionId).push(shopifyProductId);
    }

    totalFamilies += 1;
    if (totalFamilies % 25 === 0 || totalFamilies === familiesToProcess.length) {
      console.log(`Progress: ${totalFamilies}/${familiesToProcess.length} families written to Shopify.`);
    }
  }

  for (const [collectionId, productIds] of pendingByCollection) {
    try {
      await addProductsToCollection(collectionId, productIds);
    } catch (error) {
      console.warn(`Failed to assign products to collection ${collectionId}: ${error.message}`);
    }
  }

  fs.mkdirSync(path.dirname(LAST_SYNCED_PATH), { recursive: true });
  fs.writeFileSync(
    LAST_SYNCED_PATH,
    JSON.stringify({ syncedAt: new Date().toISOString(), count: syncedManifest.length, products: syncedManifest }, null, 2),
  );

  if (syncedManifest.length > 0) {
    try {
      const csvPath = exportSyncedProductsCsv(syncedManifest);
      console.log(`Exported synced products CSV to ${csvPath}`);
    } catch (error) {
      console.warn(`CSV export failed: ${error.message}`);
    }
  }

  console.log(`Product sync complete. ${totalFamilies} families processed.\n`);
}
