/**
 * Vendor key -> Shopify GID mappings (collections, products, variants,
 * metaobjects, files). This is what keeps re-syncs idempotent.
 *
 * Every mapping belongs to ONE shop: a Shopify product id only means something
 * in the store it came from. Testing against a dev store therefore can never
 * touch (or "repair" away) the links for the production store.
 */
import prisma from "../../db.server";
import type { VendorId } from "../../shared/vendors";

export type MappingKind = "collection" | "product" | "variant" | "metaobject" | "file";

/** Metaobjects/files are shared across vendors (same handles), so they use this vendor slot. */
export const SHARED_VENDOR = "shared" as const;
export type MappingVendor = VendorId | typeof SHARED_VENDOR;

export interface MappingRow {
  shop: string;
  vendor: MappingVendor;
  kind: MappingKind;
  externalKey: string;
  shopifyId: string;
  parentKey?: string | null;
  syncedHash?: string | null;
}

const CHUNK = 400;

function chunks<T>(items: T[], size = CHUNK): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

function upsertArgs(row: MappingRow) {
  const { shop, vendor, kind, externalKey } = row;
  return {
    where: { shop_vendor_kind_externalKey: { shop, vendor, kind, externalKey } },
    create: { ...row, parentKey: row.parentKey ?? null, syncedHash: row.syncedHash ?? null },
    update: {
      shopifyId: row.shopifyId,
      ...(row.parentKey !== undefined ? { parentKey: row.parentKey } : {}),
      ...(row.syncedHash !== undefined ? { syncedHash: row.syncedHash } : {}),
    },
  };
}

export const mappingRepository = {
  get(shop: string, vendor: MappingVendor, kind: MappingKind, externalKey: string) {
    return prisma.vendorMapping.findUnique({
      where: { shop_vendor_kind_externalKey: { shop, vendor, kind, externalKey } },
    });
  },

  async getMany(shop: string, vendor: MappingVendor, kind: MappingKind, externalKeys: string[]) {
    const rows = [];
    for (const keys of chunks(externalKeys)) {
      rows.push(...(await prisma.vendorMapping.findMany({ where: { shop, vendor, kind, externalKey: { in: keys } } })));
    }
    return new Map(rows.map((r) => [r.externalKey, r]));
  },

  listVariants(shop: string, vendor: MappingVendor, familyKey: string) {
    return prisma.vendorMapping.findMany({ where: { shop, vendor, kind: "variant", parentKey: familyKey } });
  },

  /** familyKey -> { shopifyId, syncedHash } for every mapped product of a vendor in this shop. */
  async productIndex(shop: string, vendor: MappingVendor) {
    const rows = await prisma.vendorMapping.findMany({
      where: { shop, vendor, kind: "product" },
      select: { externalKey: true, shopifyId: true, syncedHash: true },
    });
    return new Map(rows.map((r) => [r.externalKey, r]));
  },

  /** Which familyKey (if any) is already linked to this Shopify product GID. */
  async findFamilyByProduct(shop: string, vendor: MappingVendor, shopifyId: string): Promise<string | null> {
    const row = await prisma.vendorMapping.findFirst({
      where: { shop, vendor, kind: "product", shopifyId },
      select: { externalKey: true },
    });
    return row?.externalKey ?? null;
  },

  countProducts(shop: string, vendor: MappingVendor) {
    return prisma.vendorMapping.count({ where: { shop, vendor, kind: "product" } });
  },

  /** Product-link counts for this vendor in every OTHER shop (shown as context in the dashboard). */
  async countProductsInOtherShops(shop: string, vendor: MappingVendor) {
    const rows = await prisma.vendorMapping.groupBy({
      by: ["shop"],
      where: { vendor, kind: "product", shop: { not: shop } },
      _count: true,
    });
    return rows.map((r) => ({ shop: r.shop, count: r._count }));
  },

  async upsert(row: MappingRow) {
    await prisma.vendorMapping.upsert(upsertArgs(row));
  },

  async upsertMany(rows: MappingRow[]) {
    for (const batch of chunks(rows, 200)) {
      await prisma.$transaction(batch.map((row) => prisma.vendorMapping.upsert(upsertArgs(row))));
    }
  },

  async setSyncedHash(shop: string, vendor: MappingVendor, familyKey: string, syncedHash: string) {
    await prisma.vendorMapping.updateMany({
      where: { shop, vendor, kind: "product", externalKey: familyKey },
      data: { syncedHash },
    });
  },

  /** Forget a product (e.g. it was deleted in Shopify) and all of its variants — in this shop only. */
  async deleteProduct(shop: string, vendor: MappingVendor, familyKey: string) {
    await prisma.$transaction([
      prisma.vendorMapping.deleteMany({ where: { shop, vendor, kind: "variant", parentKey: familyKey } }),
      prisma.vendorMapping.deleteMany({ where: { shop, vendor, kind: "product", externalKey: familyKey } }),
    ]);
  },

  listShared(shop: string) {
    return prisma.vendorMapping.findMany({
      where: { shop, vendor: SHARED_VENDOR, kind: { in: ["metaobject", "file"] } },
      select: { kind: true, externalKey: true, shopifyId: true },
    });
  },

  async deleteShared(shop: string, rows: { kind: string; externalKey: string }[]) {
    let count = 0;
    for (const row of rows) {
      const result = await prisma.vendorMapping.deleteMany({
        where: { shop, vendor: SHARED_VENDOR, kind: row.kind, externalKey: row.externalKey },
      });
      count += result.count;
    }
    return count;
  },

  async deleteVariants(shop: string, vendor: MappingVendor, keys: string[]) {
    for (const batch of chunks(keys)) {
      await prisma.vendorMapping.deleteMany({ where: { shop, vendor, kind: "variant", externalKey: { in: batch } } });
    }
  },
};
