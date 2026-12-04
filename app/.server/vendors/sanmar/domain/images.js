// Ported from sanmar/src/domain/images.js — CDN base now comes from SANMAR_IMAGE_CDN_BASE.
const DEFAULT_CDN = "https://cdnm.sanmar.com/imglib/mresjpg/";

const IMAGE_EXTENSION = /\.(jpe?g|png|gif|webp)$/i;

const URL_FIELDS = [
  "FRONT_MODEL_IMAGE_URL",
  "BACK_MODEL_IMAGE_URL",
  "SIDE_MODEL_IMAGE_URL",
  "FRONT_FLAT_IMAGE_URL",
  "BACK_FLAT_IMAGE_URL",
];

const FILENAME_FIELDS = [
  "COLOR_PRODUCT_IMAGE",
  "COLOR_SQUARE_IMAGE",
  "THUMBNAIL_IMAGE",
  "PRODUCT_IMAGE",
  "COLOR_SWATCH_IMAGE",
  "COLOR_PRODUCT_IMAGE_THUMBNAIL",
  "BRAND_LOGO_IMAGE",
  "BACK_MODEL_IMAGE",
  "FRONT_FLAT_IMAGE",
  "BACK_FLAT_IMAGE",
];

function cdnBase() {
  const base = process.env.SANMAR_IMAGE_CDN_BASE || DEFAULT_CDN;
  return base.endsWith("/") ? base : `${base}/`;
}

export function toPublicImageUrl(value) {
  const v = String(value || "").trim();
  if (!v) return "";
  if (/^https?:\/\//i.test(v)) return v;
  const file = v.replace(/^\/+/, "");
  if (!IMAGE_EXTENSION.test(file)) return "";
  return `${cdnBase()}${file}`;
}

export function resolveRowImageUrls(row) {
  const resolved = { ...row };
  for (const key of [...URL_FIELDS, ...FILENAME_FIELDS]) {
    if (row[key] == null) continue;
    const url = toPublicImageUrl(row[key]);
    if (url) resolved[key] = url;
  }

  if (!resolved.BACK_MODEL_IMAGE_URL && resolved.BACK_MODEL_IMAGE) {
    resolved.BACK_MODEL_IMAGE_URL = toPublicImageUrl(resolved.BACK_MODEL_IMAGE);
  }
  if (!resolved.FRONT_FLAT_IMAGE_URL && resolved.FRONT_FLAT_IMAGE) {
    resolved.FRONT_FLAT_IMAGE_URL = toPublicImageUrl(resolved.FRONT_FLAT_IMAGE);
  }
  if (!resolved.BACK_FLAT_IMAGE_URL && resolved.BACK_FLAT_IMAGE) {
    resolved.BACK_FLAT_IMAGE_URL = toPublicImageUrl(resolved.BACK_FLAT_IMAGE);
  }

  return resolved;
}

export function imagesFromRow(row) {
  return {
    frontModelUrl: toPublicImageUrl(row.FRONT_MODEL_IMAGE_URL),
    backModelUrl: toPublicImageUrl(row.BACK_MODEL_IMAGE_URL || row.BACK_MODEL_IMAGE),
    frontFlatUrl: toPublicImageUrl(row.FRONT_FLAT_IMAGE_URL || row.FRONT_FLAT_IMAGE),
    backFlatUrl: toPublicImageUrl(row.BACK_FLAT_IMAGE_URL || row.BACK_FLAT_IMAGE),
    colorProduct: toPublicImageUrl(row.COLOR_PRODUCT_IMAGE),
    colorSquare: toPublicImageUrl(row.COLOR_SQUARE_IMAGE),
    thumbnail: toPublicImageUrl(row.THUMBNAIL_IMAGE),
    colorSwatch: toPublicImageUrl(row.COLOR_SWATCH_IMAGE),
  };
}

const MAX_PRODUCT_IMAGES = 25;

export function collectFamilyImages(members) {
  const seen = new Set();
  const images = [];

  function add(src, alt) {
    if (!src || seen.has(src) || images.length >= MAX_PRODUCT_IMAGES) return;
    seen.add(src);
    images.push({ src, alt: alt || "" });
  }

  const seenColors = new Set();
  for (const member of members) {
    const color = member.colorName || member.colorValue || "";
    if (seenColors.has(color)) continue;
    seenColors.add(color);
    const img = member.images || {};
    add(img.frontModelUrl, color);
    add(img.colorProduct, color);
    add(img.frontFlatUrl, color);
    add(img.backModelUrl, `${color} back`);
  }

  const first = members[0]?.images || {};
  add(first.thumbnail, members[0]?.colorName || members[0]?.colorValue || "");

  return images;
}

/**
 * Candidate URLs for a color’s PDP swatch, best-first.
 * Prefer SDL dated model/flat URLs — EPDD filename+CDN-root often returns
 * SanMar’s shared “IMAGE NOT YET AVAILABLE” placeholder.
 * @param {object} img
 * @returns {string[]}
 */
export function colorSwatchCandidates(img = {}) {
  const ordered = [
    img.frontModelUrl,
    img.frontFlatUrl,
    img.colorProduct,
    img.colorSquare,
    img.colorSwatch,
  ];
  const seen = new Set();
  const out = [];
  for (const raw of ordered) {
    const src = String(raw || "").trim();
    if (!src || seen.has(src)) continue;
    seen.add(src);
    out.push(src);
  }
  return out;
}

/**
 * One swatch image URL per Color option value (for PDP color circles).
 * @param {Array<object>} members
 * @returns {Array<{ colorValue: string, colorName: string, src: string, candidates: string[] }>}
 */
export function collectColorSwatches(members) {
  const byColor = new Map();
  for (const member of members || []) {
    const colorValue = String(member.colorValue || "").trim();
    if (!colorValue || byColor.has(colorValue)) continue;
    const candidates = colorSwatchCandidates(member.images || {});
    if (candidates.length === 0) continue;
    byColor.set(colorValue, {
      colorValue,
      colorName: String(member.colorName || colorValue).trim(),
      src: candidates[0],
      candidates,
    });
  }
  return [...byColor.values()];
}
