import { resolveSanmarConfig } from "../../services/settingsService";
import { isMeaningfulValue, type CatalogFamily } from "../../domain/catalog";
import type { VendorAdapter } from "../types";
import { groupProductsIntoFamilies } from "./domain/familyGrouping.js";
import { collectProductPdfs } from "./domain/pdfs.js";
import { downloadSanmarFiles } from "./sftp";
import { loadSanmarRows } from "./source";

interface SanmarIdentity {
  mill?: string;
  styleNumber?: string;
  categoryName?: string;
  subcategoryName?: string;
  productStatus?: string;
  pieceWeight?: string;
  msrp?: string;
  companionStyles?: string;
  availableSizes?: string;
  inventoryKey?: string;
  caseSize?: string;
}

interface SanmarMember {
  sku: string;
  colorName: string;
  colorValue: string;
  sizeValue: string;
  price?: string;
  qty?: number;
  gtin?: string;
  weight?: string;
}

interface SanmarFamily {
  familyKey: string;
  styleNumber: string;
  categoryKey: string;
  categoryName: string;
  identity: SanmarIdentity;
  title: string;
  bodyHtml: string;
  vendor: string;
  members: SanmarMember[];
  images: { src: string; alt: string }[];
  /** One entry per Color option value; candidates are best-first (model → flat → color product …). */
  colorSwatches?: { colorValue: string; colorName: string; candidates: string[] }[];
}

/** Same keys and labels the original sync wrote (sanmar/src/clients/shopifyMetaobjects.js). */
const METAFIELD_KEYS: [keyof SanmarIdentity, string][] = [
  ["mill", "mill"], ["styleNumber", "style_number"], ["categoryName", "category_name"], ["subcategoryName", "subcategory_name"],
  ["productStatus", "product_status"], ["pieceWeight", "piece_weight"], ["msrp", "msrp"], ["companionStyles", "companion_styles"],
  ["availableSizes", "available_sizes"], ["inventoryKey", "inventory_key"], ["caseSize", "case_size"],
];
const DETAIL_LABELS: [keyof SanmarIdentity, string][] = [
  ["mill", "Mill"], ["styleNumber", "Style"], ["categoryName", "Category"], ["subcategoryName", "Subcategory"],
  ["productStatus", "Status"], ["pieceWeight", "Weight"], ["msrp", "MSRP"], ["companionStyles", "Companion styles"],
  ["availableSizes", "Available sizes"], ["caseSize", "Case size"],
];

export function toCatalogFamily(f: SanmarFamily): CatalogFamily {
  const identity = f.identity ?? {};
  const value = (k: keyof SanmarIdentity) => String(identity[k] ?? "").trim();
  // Per-color variant images, as the old syncVariantImages command attached them.
  const swatchByColor = new Map((f.colorSwatches ?? []).map((s) => [s.colorValue, s]));
  return {
    vendor: "sanmar",
    familyKey: f.familyKey,
    title: f.title || f.styleNumber,
    descriptionHtml: f.bodyHtml ?? "",
    vendorName: f.vendor || "SanMar",
    productType: f.categoryName ?? "",
    tags: [f.styleNumber],
    category: f.categoryName ? { key: f.categoryKey, name: f.categoryName } : null,
    options: ["Color", "Size"],
    variants: f.members.map((m) => ({
      key: m.sku,
      sku: m.sku,
      price: m.price ?? "0.00",
      optionValues: [m.colorValue, m.sizeValue],
      quantity: Number(m.qty) || 0,
      ...(m.gtin ? { barcode: String(m.gtin) } : {}),
      ...(Number(m.weight) > 0 ? { weightLb: Number(m.weight) } : {}),
      ...(swatchByColor.get(m.colorValue)?.candidates.length
        ? { imageUrls: swatchByColor.get(m.colorValue)!.candidates, imageAlt: m.colorName || m.colorValue }
        : {}),
    })),
    images: (f.images ?? []).map((img) => ({ url: img.src, alt: img.alt ?? "" })),
    metafields: METAFIELD_KEYS.filter(([k]) => isMeaningfulValue(identity[k])).map(([k, key]) => ({
      key,
      type: "single_line_text_field" as const,
      value: value(k),
    })),
    details: DETAIL_LABELS.filter(([k]) => isMeaningfulValue(identity[k])).map(([k, label]) => ({ label, value: value(k) })),
    optionGroups: [],
    files: (collectProductPdfs(identity) as { label: string; filename: string; url: string }[]).filter((d) => d.url),
    inventoryTracked: true,
    codes: [f.styleNumber, f.vendor].filter(Boolean),
  };
}

export const sanmarAdapter: VendorAdapter = {
  id: "sanmar",

  async fetchCatalog(ctx) {
    const { config, issues } = await resolveSanmarConfig();
    if (!config) throw new Error(`SanMar is not configured: ${issues.join("; ")}`);

    if (ctx.useLocalFiles) {
      ctx.log("info", "Using the catalog files uploaded in the dashboard (SFTP download skipped).");
    } else if (config.sftpEnabled) {
      ctx.log("info", "Checking SanMar SFTP for new catalog files…");
      await downloadSanmarFiles(config, (m) => ctx.log("info", m));
    } else {
      ctx.log("warn", "SFTP not configured — using the CSV files already in SANMAR_DATA_DIR.");
    }

    const rows = await loadSanmarRows(config, (m) => ctx.log("info", m));
    const { families, warnings } = groupProductsIntoFamilies(rows) as { families: SanmarFamily[]; warnings: { type: string }[] };
    if (warnings.length) ctx.log("warn", `${warnings.length} grouping warning(s) (duplicate Color×Size rows skipped).`);
    ctx.log("info", `Grouped ${rows.length} rows into ${families.length} styles.`);
    ctx.progress(families.length, families.length);
    return families.map(toCatalogFamily);
  },
};
