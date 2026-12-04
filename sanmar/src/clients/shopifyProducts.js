import crypto from "node:crypto";
import { request } from "./shopifyTransport.js";

/** SanMar CDN returns this identical JPEG for missing color assets. */
const SANMAR_PLACEHOLDER_SHA256 =
  "a20b3135d0fed80e2e670d16aebdc916bd5110197b9d63062622107c36ed9846";
/** Native SanMar "IMAGE NOT YET AVAILABLE" graphic is always this size. */
const SANMAR_PLACEHOLDER_BYTES = 12287;
const SANMAR_PLACEHOLDER_WIDTH = 300;
const SANMAR_PLACEHOLDER_HEIGHT = 343;

/**
 * Read JPEG/PNG pixel dimensions from a buffer (no external deps).
 * @param {Buffer} buf
 * @returns {{ w: number, h: number, type: string }|null}
 */
export function readImageDimensions(buf) {
  if (!buf || buf.length < 24) return null;
  if (buf[0] === 0xff && buf[1] === 0xd8) {
    let i = 2;
    while (i < buf.length - 8) {
      if (buf[i] !== 0xff) {
        i += 1;
        continue;
      }
      const marker = buf[i + 1];
      if (marker === 0xc0 || marker === 0xc1 || marker === 0xc2) {
        return { w: buf.readUInt16BE(i + 7), h: buf.readUInt16BE(i + 5), type: "jpeg" };
      }
      if (marker === 0xd9 || marker === 0xda) break;
      const len = buf.readUInt16BE(i + 2);
      if (len < 2) break;
      i += 2 + len;
    }
    return null;
  }
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) {
    return { w: buf.readUInt32BE(16), h: buf.readUInt32BE(20), type: "png" };
  }
  return null;
}

/**
 * True for SanMar's shared "IMAGE NOT YET AVAILABLE FOR SELECTED COLOR" asset
 * (CDN original or Shopify re-encoded copy that still keeps 300×343).
 */
export function isSanmarPlaceholderImage(buf) {
  if (!buf || buf.length < 32) return true;
  if (buf.length === SANMAR_PLACEHOLDER_BYTES) {
    const sha = crypto.createHash("sha256").update(buf).digest("hex");
    if (sha === SANMAR_PLACEHOLDER_SHA256) return true;
  }
  const dims = readImageDimensions(buf);
  if (dims?.w === SANMAR_PLACEHOLDER_WIDTH && dims?.h === SANMAR_PLACEHOLDER_HEIGHT) {
    return true;
  }
  return false;
}

async function downloadImageBuffer(src) {
  const res = await fetch(src, { redirect: "follow" });
  if (res.status === 404) throw new Error("HTTP 404");
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.length < 32) throw new Error("empty image body");
  if (isSanmarPlaceholderImage(buf)) {
    throw new Error("SanMar placeholder image (not yet available)");
  }
  return { buf, contentType: res.headers.get("content-type") || "" };
}

/** @param {string} src */
export async function isPlaceholderOrMissingImageUrl(src) {
  if (!src) return true;
  try {
    await downloadImageBuffer(src);
    return false;
  } catch {
    return true;
  }
}

/**
 * Drop remote gallery URLs that 404 or are SanMar placeholders before create.
 * @param {Array<{ src: string, alt?: string }>} images
 */
export async function filterUsableRemoteImages(images) {
  const out = [];
  for (const img of images || []) {
    if (!img?.src) continue;
    if (await isPlaceholderOrMissingImageUrl(img.src)) continue;
    out.push(img);
  }
  return out;
}

export async function createProduct({ title, bodyHtml, tags, productType, vendor, options, variants, images, status = "active" }) {
  const json = await request("POST", "/products.json", {
    product: {
      title,
      body_html: bodyHtml || "",
      vendor: vendor || "SanMar",
      product_type: productType || "",
      tags: tags || "",
      status,
      options,
      ...((images || []).length
        ? {
            images: images.slice(0, 25).map((img) => ({
              src: img.src,
              alt: img.alt || "",
            })),
          }
        : {}),
      variants: variants.map((v) => ({
        option1: v.option1,
        ...(v.option2 !== undefined ? { option2: v.option2 } : {}),
        price: v.price ?? "0.00",
        sku: v.sku || "",
        barcode: v.gtin || "",
        ...(v.weight ? { weight: Number(v.weight) || undefined, weight_unit: "lb" } : {}),
        inventory_management: "shopify",
        inventory_policy: "deny",
        inventory_quantity: v.qty ?? 0,
      })),
    },
  });
  return json.product;
}

function filenameFromUrl(src, fallback = "swatch.jpg") {
  try {
    const name = decodeURIComponent(new URL(src).pathname.split("/").pop() || "");
    if (/\.(jpe?g|png|gif|webp)$/i.test(name)) return name;
  } catch {
    /* ignore */
  }
  return fallback;
}

/**
 * SanMar CDN often fails Shopify's remote fetch (HEAD → 404 handler).
 * Download locally and upload as base64 attachment instead.
 * Rejects SanMar's shared "IMAGE NOT YET AVAILABLE" placeholder.
 */
export async function addProductImage(productId, { src, alt }) {
  if (!src) throw new Error("addProductImage requires src");

  const { buf, contentType: ct } = await downloadImageBuffer(src);
  let filename = filenameFromUrl(src);
  if (/png/i.test(ct) && !/\.png$/i.test(filename)) filename = filename.replace(/\.[^.]+$/, "") + ".png";
  else if (/gif/i.test(ct) && !/\.gif$/i.test(filename)) filename = filename.replace(/\.[^.]+$/, "") + ".gif";
  else if (/webp/i.test(ct) && !/\.webp$/i.test(filename)) filename = filename.replace(/\.[^.]+$/, "") + ".webp";
  else if (/jpe?g/i.test(ct) && !/\.jpe?g$/i.test(filename)) filename = filename.replace(/\.[^.]+$/, "") + ".jpg";

  const json = await request("POST", `/products/${productId}/images.json`, {
    image: {
      attachment: buf.toString("base64"),
      filename,
      alt: alt || "",
    },
  });
  return json.image;
}

export async function assignImageToVariants(productId, imageId, variantIds) {
  const ids = [...new Set((variantIds || []).filter(Boolean))];
  if (!productId || !imageId || ids.length === 0) return null;
  const json = await request("PUT", `/products/${productId}/images/${imageId}.json`, {
    image: {
      id: imageId,
      variant_ids: ids,
    },
  });
  return json.image;
}

export async function deleteProductImage(productId, imageId) {
  if (!productId || !imageId) return;
  try {
    await request("DELETE", `/products/${productId}/images/${imageId}.json`);
  } catch (error) {
    if (/\(404\)/.test(error.message)) return;
    throw error;
  }
}

/**
 * Unset featured image on variants (Shopify accepts null image_id).
 * @param {number|string} productId
 * @param {Array<number|string>} variantIds
 */
export async function clearVariantFeaturedImages(productId, variantIds) {
  const ids = [...new Set((variantIds || []).filter(Boolean))];
  if (!productId || ids.length === 0) return 0;
  const product = await getProduct(productId);
  const wanted = new Set(ids.map(String));
  const variants = (product.variants || [])
    .filter((v) => wanted.has(String(v.id)) && v.image_id)
    .map((v) => ({ id: v.id, image_id: null }));
  if (variants.length === 0) return 0;
  await request("PUT", `/products/${productId}.json`, {
    product: { id: productId, variants },
  });
  return variants.length;
}

/**
 * Delete product images that are SanMar placeholders (or empty), and unlink them.
 * Detects CDN originals by hash/size and Shopify copies that still keep 300×343.
 */
export async function purgePlaceholderProductImages(productId) {
  if (!productId) return { removed: 0, clearedVariants: 0 };
  const product = await getProduct(productId);
  const images = product.images || [];
  const badImageIds = new Set();

  for (const image of images) {
    if (!image?.id || !image?.src) continue;
    try {
      const res = await fetch(image.src, { redirect: "follow" });
      if (!res.ok) {
        badImageIds.add(image.id);
        continue;
      }
      const buf = Buffer.from(await res.arrayBuffer());
      if (isSanmarPlaceholderImage(buf)) badImageIds.add(image.id);
    } catch {
      /* leave image alone on network errors */
    }
  }

  if (badImageIds.size === 0) return { removed: 0, clearedVariants: 0 };

  const variantIds = (product.variants || [])
    .filter((v) => v.image_id && badImageIds.has(v.image_id))
    .map((v) => v.id);
  const clearedVariants = await clearVariantFeaturedImages(productId, variantIds);

  let removed = 0;
  for (const imageId of badImageIds) {
    await deleteProductImage(productId, imageId);
    removed += 1;
  }

  return { removed, clearedVariants };
}

/**
 * Strip per-color swatch images from a product and clear variant featured links.
 * Does not upload new swatches. Keeps normal gallery images (no "swatch" alt).
 *
 * @param {number|string} productId
 * @param {{ cachedImageIds?: Array<number|string> }} [opts]
 */
export async function removeColorSwatchImages(productId, { cachedImageIds = [] } = {}) {
  if (!productId) return { removed: 0, clearedVariants: 0 };

  const product = await getProduct(productId);
  const toDelete = new Set();

  for (const id of cachedImageIds || []) {
    if (id != null && id !== "") toDelete.add(id);
  }

  for (const image of product.images || []) {
    if (!image?.id) continue;
    if (/\bswatch\b/i.test(String(image.alt || ""))) {
      toDelete.add(image.id);
      continue;
    }
    // Images we assigned to Color variants as swatches.
    if (Array.isArray(image.variant_ids) && image.variant_ids.length > 0) {
      toDelete.add(image.id);
      continue;
    }
    if (!image.src) continue;
    try {
      const res = await fetch(image.src, { redirect: "follow" });
      if (!res.ok) {
        toDelete.add(image.id);
        continue;
      }
      const buf = Buffer.from(await res.arrayBuffer());
      if (isSanmarPlaceholderImage(buf)) toDelete.add(image.id);
    } catch {
      /* ignore network errors for gallery keepers */
    }
  }

  const variantIds = (product.variants || []).filter((v) => v.image_id).map((v) => v.id);
  const clearedVariants = await clearVariantFeaturedImages(productId, variantIds);

  let removed = 0;
  for (const imageId of toDelete) {
    await deleteProductImage(productId, imageId);
    removed += 1;
  }

  return { removed, clearedVariants };
}

/**
 * @deprecated Swatch upload disabled. No-op — does not attach or remove variant images.
 * Existing variant featured images are preserved by the product update path.
 */
export async function attachColorSwatches(_productId, _members, colorSwatches = []) {
  return { attached: 0, skipped: colorSwatches?.length || 0, removed: 0, clearedVariants: 0 };
}

export async function getProduct(productId) {
  const json = await request("GET", `/products/${productId}.json`);
  return json.product;
}

export async function deleteProduct(productId) {
  try {
    await request("DELETE", `/products/${productId}.json`);
  } catch (error) {
    if (error.message.includes("(404)")) return;
    throw error;
  }
}

let cachedLocationId;
let locationLookupFailed = null;

export async function getPrimaryLocationId() {
  if (cachedLocationId) return cachedLocationId;
  if (locationLookupFailed) throw new Error(locationLookupFailed);
  try {
    const json = await request("GET", "/locations.json");
    const location = (json.locations || []).find((l) => l.active !== false) || json.locations?.[0];
    if (!location?.id) throw new Error("No Shopify location found — cannot set SanMar inventory.");
    cachedLocationId = location.id;
    return cachedLocationId;
  } catch (error) {
    locationLookupFailed = error.message;
    throw error;
  }
}

// REST product update ignores inventory_quantity on existing variants.
// Inventory Levels API is the path that actually overwrites on-hand qty.
export async function setVariantInventory(inventoryItemId, available) {
  const locationId = await getPrimaryLocationId();
  await request("POST", "/inventory_levels/set.json", {
    location_id: locationId,
    inventory_item_id: inventoryItemId,
    available: Number(available) || 0,
  });
}

export async function applyInventoryFromMembers(shopifyProduct, members) {
  const byOptions = new Map();
  for (const v of shopifyProduct.variants || []) {
    byOptions.set(`${v.option1}::${v.option2 ?? ""}`, v);
  }

  let updated = 0;
  for (const member of members) {
    const variant = byOptions.get(`${member.colorValue}::${member.sizeValue}`);
    if (!variant?.inventory_item_id) continue;
    await setVariantInventory(variant.inventory_item_id, member.qty ?? 0);
    updated += 1;
  }
  return updated;
}

/**
 * Snapshot variant featured images by SKU so Color option renames (name→hex)
 * can restore image_id if Shopify drops the association.
 */
export function mapVariantImageIdsBySku(shopifyProduct) {
  const map = new Map();
  for (const v of shopifyProduct?.variants || []) {
    const sku = String(v.sku || "").trim();
    if (!sku || !v.image_id) continue;
    map.set(sku, v.image_id);
  }
  return map;
}

/**
 * Re-attach featured images after an option-value update.
 * Skips images that are SanMar placeholders / missing so we don't re-link 404 art.
 */
export async function restoreVariantImagesBySku(productId, shopifyProduct, imageIdBySku) {
  if (!productId || !imageIdBySku?.size) return 0;
  const product = shopifyProduct?.images ? shopifyProduct : await getProduct(productId);
  const badImageIds = new Set();
  for (const image of product.images || []) {
    if (!image?.id || !image?.src) continue;
    if (await isPlaceholderOrMissingImageUrl(image.src)) badImageIds.add(image.id);
  }

  const byImage = new Map();
  for (const v of product?.variants || shopifyProduct?.variants || []) {
    const sku = String(v.sku || "").trim();
    const imageId = imageIdBySku.get(sku);
    if (!sku || !imageId || !v.id) continue;
    if (badImageIds.has(imageId)) continue;
    if (v.image_id === imageId) continue;
    if (!byImage.has(imageId)) byImage.set(imageId, []);
    byImage.get(imageId).push(v.id);
  }
  let restored = 0;
  for (const [imageId, variantIds] of byImage) {
    await assignImageToVariants(productId, imageId, variantIds);
    restored += variantIds.length;
  }
  return restored;
}

export async function updateProduct(productId, { title, bodyHtml, productType, options, variants, status }) {
  const json = await request("PUT", `/products/${productId}.json`, {
    product: {
      id: productId,
      title,
      body_html: bodyHtml || "",
      product_type: productType || "",
      ...(status ? { status } : {}),
      options,
      variants: variants.map((v) => ({
        ...(v.id ? { id: v.id } : {}),
        option1: v.option1,
        ...(v.option2 !== undefined ? { option2: v.option2 } : {}),
        price: v.price ?? "0.00",
        sku: v.sku || "",
        barcode: v.gtin || "",
        ...(v.weight ? { weight: Number(v.weight) || undefined, weight_unit: "lb" } : {}),
        // Optional: caller may still pass image_id (swatch attach is disabled in sync).
        ...(v.id && v.image_id ? { image_id: v.image_id } : {}),
        ...(!v.id
          ? {
              inventory_management: "shopify",
              inventory_policy: "deny",
              inventory_quantity: v.qty ?? 0,
            }
          : {}),
      })),
    },
  });
  return json.product;
}
