/**
 * One-off, idempotent import of the existing catalog links from the old scripts:
 *   4over-sync/data/mapping.json (+ productFamilies.json for each family's category)
 *   sanmar/data/mapping.json
 * into the VendorMapping table, so the dashboard updates the ~2,800 products
 * already in Shopify instead of creating duplicates.
 *
 *   npm run import:legacy            # write
 *   npm run import:legacy -- --dry   # count only
 *   npm run import:legacy -- --shop=other-store.myshopify.com
 *
 * Re-running is safe: every row is an upsert keyed by (vendor, kind, externalKey).
 */
import fs from "node:fs";
import path from "node:path";
import prisma from "../app/db.server";
import { mappingRepository, SHARED_VENDOR, type MappingRow } from "../app/.server/repositories/mappingRepository";

const DRY = process.argv.includes("--dry");
/** The store the old scripts wrote to (SHOPIFY_STORE_DOMAIN in 4over-sync/.env and sanmar/.env). */
const SHOP = (process.argv.find((a) => a.startsWith("--shop="))?.slice(7) ?? "blue-crown-enterprise.myshopify.com").toLowerCase();
const root = process.cwd();

const gid = (type: string, id: string | number) => (String(id).startsWith("gid://") ? String(id) : `gid://shopify/${type}/${id}`);

function readJson<T>(relative: string): T | null {
  const file = path.join(root, relative);
  if (!fs.existsSync(file)) {
    console.warn(`  (missing ${relative} — skipped)`);
    return null;
  }
  return JSON.parse(fs.readFileSync(file, "utf8")) as T;
}

interface LegacyFamily {
  shopifyProductId: number | string;
  members: Record<string, { variantId: number | string; colorspecValue?: string; sku?: string }>;
}
interface LegacyMapping {
  categories?: Record<string, number | string>;
  families?: Record<string, LegacyFamily>;
  metaobjects?: Record<string, string>;
  files?: Record<string, string>;
  products?: Record<string, number | string>;
}

function fourOverRows(): { rows: MappingRow[]; report: string[] } {
  const mapping = readJson<LegacyMapping>("4over-sync/data/mapping.json");
  const familiesFile = readJson<{ familyKey: string; categoryUuids: string[] }[]>("4over-sync/data/productFamilies.json");
  if (!mapping) return { rows: [], report: [] };
  const categoryOf = new Map((familiesFile ?? []).map((f) => [f.familyKey, f.categoryUuids?.[0]]));
  const rows: MappingRow[] = [];
  let variants = 0;
  let noCategory = 0;

  for (const [uuid, id] of Object.entries(mapping.categories ?? {})) {
    rows.push({ shop: SHOP, vendor: "fourover", kind: "collection", externalKey: uuid, shopifyId: gid("Collection", id) });
  }
  for (const [familyKey, family] of Object.entries(mapping.families ?? {})) {
    if (!family.shopifyProductId) continue;
    rows.push({ shop: SHOP, vendor: "fourover", kind: "product", externalKey: familyKey, shopifyId: gid("Product", family.shopifyProductId) });
    const category = categoryOf.get(familyKey);
    if (!category) {
      // Product link is kept; its variants are matched by SKU on the next push instead.
      noCategory += 1;
      continue;
    }
    for (const [memberKey, member] of Object.entries(family.members ?? {})) {
      const [productUuid] = memberKey.split("::");
      const colorspec = member.colorspecValue ?? memberKey.split("::")[1] ?? "Standard";
      rows.push({
        shop: SHOP,
        vendor: "fourover",
        kind: "variant",
        externalKey: `${category}/${productUuid}::${colorspec}`,
        shopifyId: gid("ProductVariant", member.variantId),
        parentKey: familyKey,
      });
      variants += 1;
    }
  }
  return {
    rows,
    report: [
      `4over: ${Object.keys(mapping.categories ?? {}).length} collections, ${Object.keys(mapping.families ?? {}).length} products, ${variants} variants`,
      `4over: ${noCategory} products without category info (variants will be matched by SKU)`,
      `4over: ${Object.keys(mapping.products ?? {}).length} single products from the old flat script were NOT imported (superseded by families)`,
    ],
  };
}

function sanmarRows(): { rows: MappingRow[]; report: string[] } {
  const mapping = readJson<LegacyMapping>("sanmar/data/mapping.json");
  if (!mapping) return { rows: [], report: [] };
  const rows: MappingRow[] = [];
  let variants = 0;
  for (const [name, id] of Object.entries(mapping.categories ?? {})) {
    rows.push({ shop: SHOP, vendor: "sanmar", kind: "collection", externalKey: name, shopifyId: gid("Collection", id) });
  }
  for (const [familyKey, family] of Object.entries(mapping.families ?? {})) {
    if (!family.shopifyProductId) continue;
    rows.push({ shop: SHOP, vendor: "sanmar", kind: "product", externalKey: familyKey, shopifyId: gid("Product", family.shopifyProductId) });
    for (const [sku, member] of Object.entries(family.members ?? {})) {
      rows.push({ shop: SHOP, vendor: "sanmar", kind: "variant", externalKey: sku, shopifyId: gid("ProductVariant", member.variantId), parentKey: familyKey });
      variants += 1;
    }
  }
  return {
    rows,
    report: [
      `SanMar: ${Object.keys(mapping.categories ?? {}).length} collections, ${Object.keys(mapping.families ?? {}).length} products, ${variants} variants`,
    ],
  };
}

function sharedRows(): { rows: MappingRow[]; report: string[] } {
  const rows: MappingRow[] = [];
  const seen = new Set<string>();
  for (const file of ["4over-sync/data/mapping.json", "sanmar/data/mapping.json"]) {
    const mapping = readJson<LegacyMapping>(file);
    for (const [handle, id] of Object.entries(mapping?.metaobjects ?? {})) {
      if (seen.has(`m:${handle}`)) continue;
      seen.add(`m:${handle}`);
      rows.push({ shop: SHOP, vendor: SHARED_VENDOR, kind: "metaobject", externalKey: handle, shopifyId: id });
    }
    for (const [filename, id] of Object.entries(mapping?.files ?? {})) {
      if (seen.has(`f:${filename}`)) continue;
      seen.add(`f:${filename}`);
      rows.push({ shop: SHOP, vendor: SHARED_VENDOR, kind: "file", externalKey: filename, shopifyId: id });
    }
  }
  const metaobjects = rows.filter((r) => r.kind === "metaobject").length;
  return { rows, report: [`Shared: ${metaobjects} metaobjects, ${rows.length - metaobjects} files`] };
}

async function main() {
  console.log(`Importing legacy links for ${SHOP}`);
  const parts = [fourOverRows(), sanmarRows(), sharedRows()];
  for (const part of parts) for (const line of part.report) console.log(line);
  const rows = parts.flatMap((p) => p.rows);

  // A variant key must point at one variant — keep the first and report duplicates.
  const unique = new Map<string, MappingRow>();
  let duplicates = 0;
  for (const row of rows) {
    const key = `${row.shop}|${row.vendor}|${row.kind}|${row.externalKey}`;
    if (unique.has(key)) duplicates += 1;
    else unique.set(key, row);
  }
  if (duplicates) console.warn(`${duplicates} duplicate keys ignored (first occurrence kept)`);

  if (DRY) {
    console.log(`Dry run: ${unique.size} mapping rows would be written.`);
    return;
  }
  await mappingRepository.upsertMany([...unique.values()]);
  const counts = await prisma.vendorMapping.groupBy({ by: ["vendor", "kind"], where: { shop: SHOP }, _count: true });
  console.log("VendorMapping now contains:");
  for (const c of counts) console.log(`  ${c.vendor.padEnd(8)} ${c.kind.padEnd(10)} ${c._count}`);
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
