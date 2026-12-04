/**
 * Read-only checks before a push: the app has the scopes the writer needs.
 * Metafield/metaobject definitions are handled by shopify/schema.ts
 * (create-if-missing; never deletes — the original SanMar script deleted
 * mismatched definitions *with their values*).
 */
import type { ShopifyClient } from "../shopify/transport";
import { mappingRepository } from "../repositories/mappingRepository";

export const REQUIRED_SCOPES = [
  "write_products",
  "write_inventory",
  "read_locations",
  "write_publications",
  "write_metaobjects",
  "write_files",
];

const PREFLIGHT_QUERY = `#graphql
  query SyncPreflight {
    currentAppInstallation { accessScopes { handle } }
  }
`;

interface PreflightData {
  currentAppInstallation: { accessScopes: { handle: string }[] };
}

const NODES_EXIST = `#graphql
  query SyncNodesExist($ids: [ID!]!) { nodes(ids: $ids) { id } }
`;

/**
 * Cached metaobject/file ids (imported from the old mapping files) may point at
 * entries someone deleted in Shopify. Check them in bulk and forget the dead
 * ones, so they're re-upserted instead of written as broken references.
 */
export async function pruneStaleSharedMappings(client: ShopifyClient): Promise<number> {
  const rows = await mappingRepository.listShared(client.shop);
  let removed = 0;
  for (let i = 0; i < rows.length; i += 250) {
    const batch = rows.slice(i, i + 250);
    const data = await client.request<{ nodes: ({ id: string } | null)[] }>(NODES_EXIST, { ids: batch.map((r) => r.shopifyId) });
    const dead = batch.filter((_, idx) => !data.nodes[idx]);
    if (dead.length) removed += await mappingRepository.deleteShared(client.shop, dead);
  }
  return removed;
}

export async function runPushPreflight(client: ShopifyClient) {
  const data = await client.request<PreflightData>(PREFLIGHT_QUERY);
  const granted = new Set(data.currentAppInstallation.accessScopes.map((s) => s.handle));
  // write_* implies read_*; a granted write scope satisfies a required read scope.
  const has = (scope: string) => granted.has(scope) || granted.has(scope.replace(/^read_/, "write_"));
  const missingScopes = REQUIRED_SCOPES.filter((s) => !has(s));
  if (missingScopes.length) {
    throw new Error(
      `The app is missing Shopify scopes: ${missingScopes.join(", ")}. Deploy the updated shopify.app.toml and re-approve the app in the store.`,
    );
  }

  // Creating the definitions (shopify/schema.ts) needs this one; without it pushes still run
  // against stores whose definitions already exist (e.g. created by the old scripts).
  if (!has("write_metaobject_definitions")) {
    return ["The app lacks write_metaobject_definitions — missing metaobject definitions can't be created. Re-approve the app's scopes."];
  }
  return [];
}
