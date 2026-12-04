import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const FILE_PATH = path.join(__dirname, "..", "..", "data", "mapping.json");

let cache = null;

function load() {
  if (cache) return cache;
  if (!fs.existsSync(FILE_PATH)) {
    cache = { categories: {}, families: {}, metaobjects: {}, files: {} };
    return cache;
  }
  const mapping = JSON.parse(fs.readFileSync(FILE_PATH, "utf8"));
  if (!mapping.categories) mapping.categories = {};
  if (!mapping.families) mapping.families = {};
  if (!mapping.metaobjects) mapping.metaobjects = {};
  if (!mapping.files) mapping.files = {};
  cache = mapping;
  return cache;
}

function save(mapping) {
  cache = mapping;
  fs.mkdirSync(path.dirname(FILE_PATH), { recursive: true });
  fs.writeFileSync(FILE_PATH, JSON.stringify(mapping, null, 2));
}

export function persistMapping() {
  save(load());
}

export function getMapping() {
  return load();
}

export function setCategoryMapping(categoryKey, collectionId) {
  const mapping = load();
  mapping.categories[categoryKey] = collectionId;
  save(mapping);
}

export function setFamilyProduct(familyKey, shopifyProductId) {
  const mapping = load();
  if (!mapping.families[familyKey]) {
    mapping.families[familyKey] = { shopifyProductId, members: {} };
  } else {
    mapping.families[familyKey].shopifyProductId = shopifyProductId;
  }
  save(mapping);
}

export function setFamilyMember(familyKey, memberKey, { variantId, sizeValue, colorValue, sku }) {
  const mapping = load();
  if (!mapping.families[familyKey]) {
    throw new Error(`setFamilyMember: family ${familyKey} has no Shopify product yet - call setFamilyProduct first`);
  }
  mapping.families[familyKey].members[memberKey] = { variantId, sizeValue, colorValue, sku };
}

export function getColorSwatchImageId(familyKey, colorValue) {
  const family = load().families?.[familyKey];
  return family?.colorSwatches?.[colorValue]?.imageId;
}

export function getColorSwatchCache(familyKey, colorValue) {
  const family = load().families?.[familyKey];
  return family?.colorSwatches?.[colorValue] || null;
}

export function setColorSwatchImageId(familyKey, colorValue, imageId, src = "") {
  const mapping = load();
  if (!mapping.families[familyKey]) {
    throw new Error(`setColorSwatchImageId: family ${familyKey} has no Shopify product yet`);
  }
  if (!mapping.families[familyKey].colorSwatches) {
    mapping.families[familyKey].colorSwatches = {};
  }
  mapping.families[familyKey].colorSwatches[colorValue] = { imageId, src };
}

export function clearColorSwatchImageId(familyKey, colorValue) {
  const mapping = load();
  const family = mapping.families?.[familyKey];
  if (!family?.colorSwatches?.[colorValue]) return;
  delete family.colorSwatches[colorValue];
}

/** Drop all cached swatch image ids for a family (after stripping them from Shopify). */
export function clearAllColorSwatchCache(familyKey) {
  const mapping = load();
  const family = mapping.families?.[familyKey];
  if (!family?.colorSwatches) return;
  family.colorSwatches = {};
}

/** @returns {Array<number|string>} */
export function listColorSwatchImageIds(familyKey) {
  const family = load().families?.[familyKey];
  if (!family?.colorSwatches) return [];
  return Object.values(family.colorSwatches)
    .map((entry) => entry?.imageId)
    .filter(Boolean);
}

export function deleteFamilyMember(familyKey, memberKey) {
  const mapping = load();
  const family = mapping.families[familyKey];
  if (!family) return;
  delete family.members[memberKey];
  if (Object.keys(family.members).length === 0) {
    delete mapping.families[familyKey];
  }
  save(mapping);
}

export function deleteFamily(familyKey) {
  const mapping = load();
  delete mapping.families[familyKey];
  save(mapping);
}

export function getMetaobjectGid(handle) {
  return load().metaobjects[handle];
}

export function setMetaobjectGid(handle, gid) {
  const mapping = load();
  mapping.metaobjects[handle] = gid;
  save(mapping);
}

export function getFileGid(filename) {
  return load().files?.[filename];
}

export function setFileGid(filename, gid) {
  const mapping = load();
  if (!mapping.files) mapping.files = {};
  mapping.files[filename] = gid;
  save(mapping);
}
