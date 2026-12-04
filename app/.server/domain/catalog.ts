/**
 * The normalized product model. Every vendor adapter produces CatalogFamily
 * objects; the shared Shopify writer consumes them. Vendor differences live in
 * the data (options, inventory policy, metafields), not in separate code paths.
 */
import crypto from "node:crypto";
import type { VendorId } from "../../shared/vendors";

export interface CatalogVariant {
  /** Stable vendor key, e.g. `productUuid::colorspec` (4over) or UNIQUE_KEY (SanMar). */
  key: string;
  sku: string;
  price: string;
  /** Aligned with CatalogFamily.options. */
  optionValues: string[];
  /** Units on hand when the vendor tracks stock; null for made-to-order. */
  quantity: number | null;
  barcode?: string;
  weightLb?: number;
  /** Candidate featured-image URLs for this variant, best first (SanMar: per color). */
  imageUrls?: string[];
  /** Alt text of the gallery image for this variant's color — used to re-link existing products. */
  imageAlt?: string;
}

export interface CatalogMetafield {
  key: string; // namespace is always "custom"
  type: "single_line_text_field";
  value: string;
}

export interface CatalogFile {
  label: string;
  filename: string;
  url: string;
}

export interface CatalogFamily {
  vendor: VendorId;
  familyKey: string;
  title: string;
  descriptionHtml: string;
  /** Shopify `vendor` field (brand / mill). */
  vendorName: string;
  productType: string;
  tags: string[];
  category: { key: string; name: string } | null;
  options: string[];
  variants: CatalogVariant[];
  images: { url: string; alt: string }[];
  /** Single-line metafields under the `custom` namespace. */
  metafields: CatalogMetafield[];
  /** `product_detail` metaobject pills + `custom.item_details` bullets. */
  details: { label: string; value: string }[];
  /** `option_group` metaobjects referenced by `custom.product_option_groups` (4over). */
  optionGroups: { name: string; values: string[] }[];
  /** PDFs uploaded to Shopify Files and referenced by `custom.spec_sheet` (SanMar). */
  files: CatalogFile[];
  inventoryTracked: boolean;
  /** Searchable vendor identifiers (style numbers, product codes) for the dashboard. */
  codes: string[];
}

function stableStringify(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(",")}]`;
  if (value && typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${stableStringify(v)}`).join(",")}}`;
  }
  return JSON.stringify(value);
}

/** Content hash used to skip families that haven't changed since the last push. */
export function hashFamily(family: CatalogFamily): string {
  return crypto.createHash("sha1").update(stableStringify(family)).digest("hex");
}

export function priceRange(family: CatalogFamily): { min: number | null; max: number | null } {
  const prices = family.variants.map((v) => Number(v.price)).filter((n) => Number.isFinite(n));
  if (prices.length === 0) return { min: null, max: null };
  return { min: Math.min(...prices), max: Math.max(...prices) };
}

export function isMeaningfulValue(value: unknown): boolean {
  if (value == null) return false;
  const trimmed = String(value).trim();
  if (!trimmed) return false;
  return !/^(n\/?a|n\.a\.|ns|none|null|undefined|-|—|–)$/i.test(trimmed);
}
