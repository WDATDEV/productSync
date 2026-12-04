/**
 * Vendor catalog snapshots (what the dashboard shows). Written by fetch jobs,
 * read by the product views and by push jobs.
 */
import type { Prisma } from "@prisma/client";
import prisma from "../../db.server";
import type { VendorId } from "../../shared/vendors";
import { hashFamily, priceRange, type CatalogFamily } from "../domain/catalog";

const BATCH = 100;

export interface CatalogSummaryRow {
  familyKey: string;
  title: string;
  category: string | null;
  codes: string;
  variantCount: number;
  minPrice: number | null;
  maxPrice: number | null;
  imageUrl: string | null;
  hash: string;
}

const summarySelect = {
  familyKey: true,
  title: true,
  category: true,
  codes: true,
  variantCount: true,
  minPrice: true,
  maxPrice: true,
  imageUrl: true,
  hash: true,
} satisfies Prisma.VendorProductSelect;

export const catalogRepository = {
  /**
   * Replace a vendor's snapshot with `families`. Rows not present in the new
   * fetch are removed so the dashboard never shows products the vendor dropped.
   */
  async replaceSnapshot(vendor: VendorId, families: CatalogFamily[], onProgress?: (done: number) => void) {
    const fetchedAt = new Date();
    for (let i = 0; i < families.length; i += BATCH) {
      const batch = families.slice(i, i + BATCH);
      await prisma.$transaction(
        batch.map((family) => {
          const { min, max } = priceRange(family);
          const row = {
            title: family.title.slice(0, 500),
            category: family.category?.name ?? null,
            codes: family.codes.join(" ").slice(0, 2000),
            variantCount: family.variants.length,
            minPrice: min,
            maxPrice: max,
            imageUrl: family.images[0]?.url ?? null,
            data: JSON.stringify(family),
            hash: hashFamily(family),
            fetchedAt,
          };
          return prisma.vendorProduct.upsert({
            where: { vendor_familyKey: { vendor, familyKey: family.familyKey } },
            create: { vendor, familyKey: family.familyKey, ...row },
            update: row,
          });
        }),
      );
      onProgress?.(Math.min(i + BATCH, families.length));
    }
    const removed = await prisma.vendorProduct.deleteMany({ where: { vendor, fetchedAt: { lt: fetchedAt } } });
    return { stored: families.length, removed: removed.count, fetchedAt };
  },

  /** Lightweight rows (no JSON payload) filtered by text + category. Paging happens in the service. */
  listSummaries(vendor: VendorId, { q, category }: { q: string; category: string }): Promise<CatalogSummaryRow[]> {
    const where: Prisma.VendorProductWhereInput = { vendor };
    if (category) where.category = category;
    if (q) where.OR = [{ title: { contains: q } }, { codes: { contains: q } }, { familyKey: { contains: q } }];
    return prisma.vendorProduct.findMany({ where, select: summarySelect, orderBy: { title: "asc" } });
  },

  async categories(vendor: VendorId): Promise<string[]> {
    const rows = await prisma.vendorProduct.findMany({
      where: { vendor, category: { not: null } },
      select: { category: true },
      distinct: ["category"],
      orderBy: { category: "asc" },
    });
    return rows.map((r) => r.category).filter((c): c is string => Boolean(c));
  },

  async get(vendor: VendorId, familyKey: string) {
    const row = await prisma.vendorProduct.findUnique({ where: { vendor_familyKey: { vendor, familyKey } } });
    if (!row) return null;
    return { ...row, family: JSON.parse(row.data) as CatalogFamily };
  },

  count(vendor: VendorId) {
    return prisma.vendorProduct.count({ where: { vendor } });
  },

  async lastFetchedAt(vendor: VendorId): Promise<Date | null> {
    const row = await prisma.vendorProduct.findFirst({
      where: { vendor },
      orderBy: { fetchedAt: "desc" },
      select: { fetchedAt: true },
    });
    return row?.fetchedAt ?? null;
  },

  /** familyKey + hash for every snapshot row (used to plan a push). */
  listHashes(vendor: VendorId) {
    return prisma.vendorProduct.findMany({ where: { vendor }, select: { familyKey: true, hash: true }, orderBy: { familyKey: "asc" } });
  },

  async loadFamilies(vendor: VendorId, familyKeys: string[]): Promise<CatalogFamily[]> {
    const out: CatalogFamily[] = [];
    for (let i = 0; i < familyKeys.length; i += BATCH) {
      const rows = await prisma.vendorProduct.findMany({
        where: { vendor, familyKey: { in: familyKeys.slice(i, i + BATCH) } },
        select: { data: true },
      });
      out.push(...rows.map((r) => JSON.parse(r.data) as CatalogFamily));
    }
    return out;
  },
};
