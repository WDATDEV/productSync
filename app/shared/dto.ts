/**
 * Shapes that loaders/actions send to the browser. These are deliberately
 * narrower than the server models: no raw vendor payloads, no tokens, no config.
 */
import type { JobStatus, JobType, VendorId } from "./vendors";

export interface JobLogLine {
  at: string;
  level: "info" | "warn" | "error";
  message: string;
}

export interface JobOptionsDTO {
  dryRun: boolean;
  force: boolean;
  overwriteContent: boolean;
  limit: number | null;
  familyKeys: string[];
  useLocalFiles: boolean;
}

export interface JobDTO {
  id: string;
  vendor: VendorId;
  type: JobType;
  status: JobStatus;
  options: JobOptionsDTO;
  total: number;
  processed: number;
  created: number;
  updated: number;
  unchanged: number;
  skipped: number;
  failed: number;
  error: string | null;
  triggeredBy: string | null;
  createdAt: string;
  startedAt: string | null;
  finishedAt: string | null;
}

export interface JobDetailDTO extends JobDTO {
  log: JobLogLine[];
}

export interface VendorSummaryDTO {
  vendor: VendorId;
  label: string;
  description: string;
  configured: boolean;
  /** Human-readable reasons the vendor can't run yet (missing env names, never secret values). */
  configIssues: string[];
  catalogCount: number;
  catalogFetchedAt: string | null;
  /** The store this dashboard is open in — every sync status refers to it. */
  shop: string;
  syncedCount: number;
  /** Products of this vendor linked in other stores (not this one). */
  linkedElsewhere: { shop: string; count: number }[];
  activeJob: JobDTO | null;
  lastJob: JobDTO | null;
}

export type SyncState = "new" | "synced" | "changed";

export interface ProductListItemDTO {
  familyKey: string;
  title: string;
  category: string | null;
  codes: string;
  variantCount: number;
  minPrice: number | null;
  maxPrice: number | null;
  imageUrl: string | null;
  syncState: SyncState;
  shopifyProductId: string | null;
}

export interface ProductListDTO {
  items: ProductListItemDTO[];
  page: number;
  pageSize: number;
  total: number;
  categories: string[];
}

export interface ProductVariantDTO {
  key: string;
  sku: string;
  price: string;
  optionValues: string[];
  inventory: number | null;
  synced: boolean;
  imageUrl: string | null;
  barcode: string | null;
  weightLb: number | null;
}

/** One `custom.*` product metafield: what the sync writes vs what Shopify holds now. */
export interface MetafieldRowDTO {
  key: string;
  name: string;
  type: string;
  /** Display lines for the value the next push writes (empty = not written). */
  syncValue: string[];
  /** Links for file metafields (spec sheets), aligned with syncValue. */
  syncLinks: (string | null)[];
  /** Display lines for the value in Shopify; null when the product isn't linked or Shopify couldn't be read. */
  shopifyValue: string[] | null;
  status: "match" | "differs" | "not-in-shopify" | "empty" | "unknown";
}

export interface ProductDetailDTO extends ProductListItemDTO {
  vendorName: string;
  productType: string | null;
  descriptionHtml: string;
  options: string[];
  variants: ProductVariantDTO[];
  images: { url: string; alt: string }[];
  details: { label: string; value: string }[];
  optionGroups: { name: string; values: string[] }[];
  fetchedAt: string;
  shopifyAdminUrl: string | null;
  tags: string[];
  collection: string | null;
  inventoryTracked: boolean;
  metafields: MetafieldRowDTO[];
  /** Why the "In Shopify" column is empty, if it is. */
  shopifyNote: string | null;
}
