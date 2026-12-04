import { extractPiecePrice, extractQty } from "./pricing.js";
import { imagesFromRow, collectFamilyImages, collectColorSwatches } from "./images.js";
import { applyHexColorOptionValues } from "./colors.js";
import { decodeSanmarText } from "./text.js";

export function isMeaningfulOptionValue(value) {
  if (value == null) return false;
  const trimmed = String(value).trim();
  if (!trimmed) return false;
  return !/^(n\/?a|n\.a\.|ns|none|null|undefined|-|—|–)$/i.test(trimmed);
}

export function extractIdentityAttributes(row) {
  return {
    mill: row.MILL || undefined,
    categoryName: String(row.CATEGORY_NAME || "").trim() || undefined,
    subcategoryName: String(row.SUBCATEGORY_NAME || "").trim() || undefined,
    styleNumber: row["STYLE#"] || undefined,
    productStatus: row.PRODUCT_STATUS || undefined,
    pieceWeight: row.PIECE_WEIGHT || undefined,
    msrp: row.MSRP || undefined,
    companionStyles: row.COMPANION_STYLES || row.COMPANION_STYLE || undefined,
    availableSizes: row.AVAILABLE_SIZES || undefined,
    inventoryKey: row.INVENTORY_KEY || undefined,
    specSheet: row.SPEC_SHEET || undefined,
    productMeasurements: row.PRODUCT_MEASUREMENTS || undefined,
    decorationSpecSheet: row.DECORATION_SPEC_SHEET || undefined,
    caseSize: row.CASE_SIZE || undefined,
  };
}

export function computeFamilyKey(styleNumber) {
  return `style_${String(styleNumber || "").trim()}`;
}

/**
 * One STYLE# = one Shopify product. Each CSV row = Color × Size variant.
 * @param {Array<object>} rows - EPDD rows (optionally merged with SDL image URLs)
 */
export function groupProductsIntoFamilies(rows) {
  const families = new Map();
  const warnings = [];

  for (const row of rows) {
    const styleNumber = String(row["STYLE#"] || "").trim();
    if (!styleNumber) {
      warnings.push({ type: "missing-style", message: "row had no STYLE#" });
      continue;
    }

    const colorName = String(row.COLOR_NAME || "").trim() || "Default";
    const pmsColor = String(row.PMS_COLOR || "").trim();
    const mainframeColor = String(row.SANMAR_MAINFRAME_COLOR || "").trim();
    // colorValue is finalized per-family from PMS→hex after all members are collected.
    const colorValue = colorName;
    const sizeValue = String(row.SIZE || "").trim() || "OSFA";
    const sku = String(row.UNIQUE_KEY || "").trim() || `${styleNumber}-${colorName}-${sizeValue}`;
    const familyKey = computeFamilyKey(styleNumber);
    const identity = extractIdentityAttributes(row);
    // Title is the raw PRODUCT_TITLE from the SanMar feed (EPDD/SDL). Do not
    // strip size, append coating, or otherwise rewrite — unlike 4over clean titles.
    const sourceTitle = decodeSanmarText(row.PRODUCT_TITLE);
    const sourceBody = decodeSanmarText(row.PRODUCT_DESCRIPTION);

    if (!families.has(familyKey)) {
      families.set(familyKey, {
        familyKey,
        styleNumber,
        categoryKey: identity.categoryName || "uncategorized",
        categoryName: identity.categoryName || "",
        identity,
        title: sourceTitle,
        bodyHtml: sourceBody,
        vendor: identity.mill || "SanMar",
        members: [],
        combosSeen: new Set(),
      });
    } else if (!families.get(familyKey).title && sourceTitle) {
      families.get(familyKey).title = sourceTitle;
    }

    const family = families.get(familyKey);
    const comboKey = `${colorValue}::${sizeValue}`;
    if (family.combosSeen.has(comboKey)) {
      warnings.push({
        type: "duplicate-color-size",
        familyKey,
        sku,
        message: `Duplicate Color×Size ${comboKey} for style ${styleNumber} — skipped ${sku}`,
      });
      continue;
    }
    family.combosSeen.add(comboKey);

    family.members.push({
      sku,
      colorName,
      colorValue,
      sizeValue,
      price: extractPiecePrice(row),
      qty: extractQty(row),
      gtin: row.GTIN || "",
      weight: row.PIECE_WEIGHT || "",
      pmsColor,
      mainframeColor,
      images: imagesFromRow(row),
    });
  }

  for (const family of families.values()) {
    delete family.combosSeen;
    applyHexColorOptionValues(family.members);
    family.images = collectFamilyImages(family.members);
    family.colorSwatches = collectColorSwatches(family.members);
  }

  return { families: [...families.values()], warnings };
}
