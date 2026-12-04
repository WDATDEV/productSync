/**
 * Category -> Shopify collection. Collections are created once and remembered
 * in VendorMapping; products are only ever *added* (never removed), so
 * collections merchants add by hand (e.g. "All") are left untouched.
 */
import type { VendorId } from "../../shared/vendors";
import { mappingRepository } from "../repositories/mappingRepository";
import { publishToOnlineStore, type StoreContext } from "./storeContext";
import { assertNoUserErrors, toGid, type UserError } from "./transport";

const COLLECTION_CREATE = `#graphql
  mutation SyncCollectionCreate($input: CollectionInput!) {
    collectionCreate(input: $input) {
      collection { id }
      userErrors { field message }
    }
  }
`;

const COLLECTION_EXISTS = `#graphql
  query SyncCollectionExists($id: ID!) { collection(id: $id) { id } }
`;

const COLLECTION_ADD = `#graphql
  mutation SyncCollectionAdd($id: ID!, $productIds: [ID!]!) {
    collectionAddProductsV2(id: $id, productIds: $productIds) {
      job { id }
      userErrors { field message }
    }
  }
`;

export async function ensureCollection(
  ctx: StoreContext,
  vendor: VendorId,
  category: { key: string; name: string },
  { dryRun }: { dryRun: boolean },
): Promise<string | null> {
  const mapped = await mappingRepository.get(ctx.shop, vendor, "collection", category.key);
  if (mapped) {
    const gid = toGid("Collection", mapped.shopifyId);
    const exists = await ctx.client.request<{ collection: { id: string } | null }>(COLLECTION_EXISTS, { id: gid });
    if (exists.collection) return gid;
  }
  if (dryRun) return null;

  const data = await ctx.client.request<{ collectionCreate: { collection: { id: string } | null; userErrors: UserError[] } }>(
    COLLECTION_CREATE,
    { input: { title: category.name } },
  );
  assertNoUserErrors("collectionCreate", data.collectionCreate.userErrors);
  const id = data.collectionCreate.collection!.id;
  await publishToOnlineStore(ctx, id);
  await mappingRepository.upsert({ shop: ctx.shop, vendor, kind: "collection", externalKey: category.key, shopifyId: id });
  return id;
}

/** Adds products in chunks of 250 (async on Shopify's side). Returns warnings, never throws. */
export async function addProductsToCollection(ctx: StoreContext, collectionId: string, productIds: string[]) {
  const warnings: string[] = [];
  for (let i = 0; i < productIds.length; i += 250) {
    try {
      const data = await ctx.client.request<{ collectionAddProductsV2: { userErrors: UserError[] } }>(COLLECTION_ADD, {
        id: collectionId,
        productIds: productIds.slice(i, i + 250),
      });
      const errors = data.collectionAddProductsV2.userErrors;
      if (errors.length) warnings.push(errors.map((e) => e.message).join("; "));
    } catch (error) {
      warnings.push((error as Error).message);
    }
  }
  return warnings;
}
