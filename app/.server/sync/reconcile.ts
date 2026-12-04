/**
 * Keeps family keys stable across grouping changes.
 *
 * Products created by the old scripts are keyed by their old familyKey (e.g.
 * 4over `fam_f3203717…`, whose hash input is unknown). After a fetch, each new
 * family looks up its variant keys in VendorMapping: if they belong to exactly
 * one existing family, the new family takes over that key — so the dashboard
 * shows it as synced and the next push updates that Shopify product in place.
 */
import type { VendorId } from "../../shared/vendors";
import type { CatalogFamily } from "../domain/catalog";
import { mappingRepository } from "../repositories/mappingRepository";

export async function reconcileFamilyKeys(shop: string, vendor: VendorId, families: CatalogFamily[], log: (m: string) => void) {
  const allKeys = families.flatMap((f) => f.variants.map((v) => v.key));
  const variantMap = await mappingRepository.getMany(shop, vendor, "variant", allKeys);
  const products = await mappingRepository.productIndex(shop, vendor);

  const claimed = new Set<string>();
  let renamed = 0;
  let ambiguous = 0;

  // Families whose current key is already mapped keep it and claim it first.
  for (const family of families) if (products.has(family.familyKey)) claimed.add(family.familyKey);

  for (const family of families) {
    if (products.has(family.familyKey)) continue;
    const votes = new Map<string, number>();
    for (const variant of family.variants) {
      const parent = variantMap.get(variant.key)?.parentKey;
      if (parent && products.has(parent)) votes.set(parent, (votes.get(parent) ?? 0) + 1);
    }
    if (votes.size === 0) continue;
    const ranked = [...votes.entries()].sort((a, b) => b[1] - a[1]);
    const [winner] = ranked[0];
    if (ranked.length > 1) ambiguous += 1;
    if (claimed.has(winner)) continue; // another family already took this product
    claimed.add(winner);
    family.familyKey = winner;
    renamed += 1;
  }

  if (renamed) log(`Matched ${renamed} families to products already in Shopify.`);
  if (ambiguous) log(`${ambiguous} families had variants spread over several existing products (largest match used).`);
}
