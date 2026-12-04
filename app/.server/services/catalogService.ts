/**
 * Read models for the dashboard: vendor summaries, product lists, product detail.
 * Joins the catalog snapshot with VendorMapping to show each product's sync state.
 */
import type {
  ProductDetailDTO,
  ProductListDTO,
  ProductListItemDTO,
  SyncState,
  VendorSummaryDTO,
} from "../../shared/dto";
import { VENDOR_DESCRIPTIONS, VENDOR_LABELS, VENDORS, type VendorId } from "../../shared/vendors";
import type { AdminContext } from "../auth/guard";
import { notFound } from "../http/errors";
import { catalogRepository, type CatalogSummaryRow } from "../repositories/catalogRepository";
import { jobRepository } from "../repositories/jobRepository";
import { mappingRepository } from "../repositories/mappingRepository";
import { createShopifyClient, toGid } from "../shopify/transport";
import type { ProductListQuery } from "../validation/schemas";
import { buildMetafieldRows, readLiveMetafields } from "./productMetafields";
import { toJobDTO } from "./jobService";
import { vendorConfigStatus } from "./vendorStatus";

export const PAGE_SIZE = 25;

const numericId = (gid: string) => gid.split("/").pop() ?? gid;

function syncStateOf(row: { hash: string }, mapped: { syncedHash: string | null } | undefined): SyncState {
  if (!mapped) return "new";
  return mapped.syncedHash === row.hash ? "synced" : "changed";
}

function toListItem(row: CatalogSummaryRow, mapped?: { shopifyId: string; syncedHash: string | null }): ProductListItemDTO {
  return {
    familyKey: row.familyKey,
    title: row.title,
    category: row.category,
    codes: row.codes,
    variantCount: row.variantCount,
    minPrice: row.minPrice,
    maxPrice: row.maxPrice,
    imageUrl: row.imageUrl,
    syncState: syncStateOf(row, mapped),
    shopifyProductId: mapped ? numericId(mapped.shopifyId) : null,
  };
}

export const catalogService = {
  async vendorSummaries(admin: AdminContext): Promise<VendorSummaryDTO[]> {
    return Promise.all(VENDORS.map((vendor) => this.vendorSummary(admin, vendor)));
  },

  async vendorSummary(admin: AdminContext, vendor: VendorId): Promise<VendorSummaryDTO> {
    const [catalogCount, fetchedAt, syncedCount, linkedElsewhere, active, latest] = await Promise.all([
      catalogRepository.count(vendor),
      catalogRepository.lastFetchedAt(vendor),
      mappingRepository.countProducts(admin.shop, vendor),
      mappingRepository.countProductsInOtherShops(admin.shop, vendor),
      jobRepository.findActive(vendor),
      jobRepository.findLatest(vendor),
    ]);
    const { configured, issues } = await vendorConfigStatus(vendor);
    const own = <T extends { shop: string }>(job: T | null) => (job && job.shop === admin.shop ? job : null);
    return {
      vendor,
      label: VENDOR_LABELS[vendor],
      description: VENDOR_DESCRIPTIONS[vendor],
      configured,
      configIssues: issues,
      catalogCount,
      catalogFetchedAt: fetchedAt?.toISOString() ?? null,
      shop: admin.shop,
      syncedCount,
      linkedElsewhere,
      activeJob: own(active) ? toJobDTO(active!) : null,
      lastJob: own(latest) ? toJobDTO(latest!) : null,
    };
  },

  async listProducts(admin: AdminContext, vendor: VendorId, query: ProductListQuery): Promise<ProductListDTO> {
    const [rows, index, categories] = await Promise.all([
      catalogRepository.listSummaries(vendor, query),
      mappingRepository.productIndex(admin.shop, vendor),
      catalogRepository.categories(vendor),
    ]);
    let items = rows.map((row) => toListItem(row, index.get(row.familyKey)));
    if (query.state === "linked") items = items.filter((i) => i.syncState !== "new");
    else if (query.state !== "all") items = items.filter((i) => i.syncState === query.state);
    const start = (query.page - 1) * PAGE_SIZE;
    return {
      items: items.slice(start, start + PAGE_SIZE),
      page: query.page,
      pageSize: PAGE_SIZE,
      total: items.length,
      categories,
    };
  },

  async productDetail(admin: AdminContext, vendor: VendorId, familyKey: string): Promise<ProductDetailDTO> {
    const row = await catalogRepository.get(vendor, familyKey);
    if (!row) throw notFound("Product not found in the dashboard catalog");
    const [mapped, variantMaps] = await Promise.all([
      mappingRepository.get(admin.shop, vendor, "product", familyKey),
      mappingRepository.listVariants(admin.shop, vendor, familyKey),
    ]);
    const syncedVariants = new Set(variantMaps.map((v) => v.externalKey));
    const { family } = row;
    const storeHandle = admin.shop.replace(/\.myshopify\.com$/, "");

    // Live metafields are a best-effort read: the page still renders from the snapshot if Shopify can't be reached.
    let live: Map<string, string[]> | null = null;
    let shopifyNote: string | null = null;
    if (!mapped) shopifyNote = "Not in Shopify yet — the values below are what the first push will write.";
    else {
      try {
        live = await readLiveMetafields(await createShopifyClient(admin.shop), toGid("Product", mapped.shopifyId));
        if (!live) shopifyNote = "The linked Shopify product no longer exists; the next push will recreate it.";
      } catch (error) {
        shopifyNote = `Couldn't read the current values from Shopify (${(error as Error).message}).`;
      }
    }
    const galleryUrls = new Set(family.images.map((img) => img.url));

    return {
      ...toListItem(row, mapped ?? undefined),
      vendorName: family.vendorName,
      productType: family.productType || null,
      descriptionHtml: family.descriptionHtml,
      options: family.options,
      variants: family.variants.slice(0, 500).map((v) => ({
        key: v.key,
        sku: v.sku,
        price: v.price,
        optionValues: v.optionValues,
        inventory: v.quantity,
        synced: syncedVariants.has(v.key),
        // Same pick as the writer: first candidate that is in the gallery.
        imageUrl: v.imageUrls?.find((u) => galleryUrls.has(u)) ?? v.imageUrls?.[0] ?? null,
        barcode: v.barcode ?? null,
        weightLb: v.weightLb ?? null,
      })),
      images: family.images.slice(0, 25).map((img) => ({ url: img.url, alt: img.alt })),
      details: family.details,
      optionGroups: family.optionGroups,
      fetchedAt: row.fetchedAt.toISOString(),
      shopifyAdminUrl: mapped
        ? `https://admin.shopify.com/store/${encodeURIComponent(storeHandle)}/products/${numericId(mapped.shopifyId)}`
        : null,
      tags: family.tags,
      collection: family.category?.name ?? null,
      inventoryTracked: family.inventoryTracked,
      metafields: buildMetafieldRows(vendor, family, live),
      shopifyNote,
    };
  },
};
