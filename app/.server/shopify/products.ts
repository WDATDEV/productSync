/**
 * Product reads + the productSet write. productSet replaces *list* fields
 * wholesale, so the payload built here only ever includes productOptions and
 * variants (which this sync owns). Collections, metafields, tags and media are
 * written through additive mutations elsewhere so merchant edits survive.
 */
import type { StoreContext } from "./storeContext";
import { assertNoUserErrors, searchValue, type UserError } from "./transport";

export interface LiveVariant {
  id: string;
  sku: string;
  selectedOptions: { name: string; value: string }[];
  inventoryItemId: string;
  /** True when the variant already has a featured image (never replaced by the sync). */
  hasMedia: boolean;
}

export interface LiveProduct {
  id: string;
  handle: string;
  options: { id: string; name: string; optionValues: { id: string; name: string }[] }[];
  variants: LiveVariant[];
  /** Product media (first 250) — used to link variants that have no image yet. */
  media: { id: string; alt: string }[];
}

const PRODUCT_FOR_SYNC = `#graphql
  query SyncProduct($id: ID!, $after: String) {
    product(id: $id) {
      id
      handle
      options { id name optionValues { id name } }
      media(first: 250) { nodes { id alt } }
      variants(first: 250, after: $after) {
        pageInfo { hasNextPage endCursor }
        nodes { id sku selectedOptions { name value } inventoryItem { id } media(first: 1) { nodes { id } } }
      }
    }
  }
`;

interface ProductForSyncData {
  product: {
    id: string;
    handle: string;
    options: LiveProduct["options"];
    media: { nodes: { id: string; alt: string | null }[] };
    variants: {
      pageInfo: { hasNextPage: boolean; endCursor: string | null };
      nodes: {
        id: string;
        sku: string | null;
        selectedOptions: LiveVariant["selectedOptions"];
        inventoryItem: { id: string };
        media: { nodes: { id: string }[] };
      }[];
    };
  } | null;
}

/** Full product incl. every variant (up to Shopify's 2048), or null if it no longer exists. */
export async function getLiveProduct(ctx: StoreContext, id: string): Promise<LiveProduct | null> {
  let after: string | null = null;
  let product: LiveProduct | null = null;
  do {
    const data: ProductForSyncData = await ctx.client.request<ProductForSyncData>(PRODUCT_FOR_SYNC, { id, after });
    if (!data.product) return null;
    product ??= {
      id: data.product.id,
      handle: data.product.handle,
      options: data.product.options,
      media: data.product.media.nodes.map((m) => ({ id: m.id, alt: m.alt ?? "" })),
      variants: [],
    };
    for (const v of data.product.variants.nodes) {
      product.variants.push({
        id: v.id,
        sku: v.sku ?? "",
        selectedOptions: v.selectedOptions,
        inventoryItemId: v.inventoryItem.id,
        hasMedia: v.media.nodes.length > 0,
      });
    }
    after = data.product.variants.pageInfo.hasNextPage ? data.product.variants.pageInfo.endCursor : null;
  } while (after);
  return product;
}

const VARIANTS_BY_SKU = `#graphql
  query SyncVariantsBySku($query: String!) {
    productVariants(first: 20, query: $query) { nodes { sku product { id } } }
  }
`;

/** Product ids that already own any of these SKUs (used to adopt products the mapping lost). */
export async function findProductIdsBySku(ctx: StoreContext, skus: string[]): Promise<Set<string>> {
  const ids = new Set<string>();
  const sample = skus.filter(Boolean).slice(0, 5);
  if (sample.length === 0) return ids;
  const query = sample.map((sku) => `sku:${searchValue(sku)}`).join(" OR ");
  const data = await ctx.client.request<{ productVariants: { nodes: { sku: string | null; product: { id: string } }[] } }>(
    VARIANTS_BY_SKU,
    { query },
  );
  for (const node of data.productVariants.nodes) {
    if (node.sku && sample.includes(node.sku)) ids.add(node.product.id);
  }
  return ids;
}

const PRODUCT_SET = `#graphql
  mutation SyncProductSet($input: ProductSetInput!, $identifier: ProductSetIdentifiers) {
    productSet(input: $input, identifier: $identifier, synchronous: true) {
      product { id }
      userErrors { field message code }
    }
  }
`;

export async function productSet(
  ctx: StoreContext,
  input: Record<string, unknown>,
  existingId: string | null,
): Promise<string> {
  const data = await ctx.client.request<{ productSet: { product: { id: string } | null; userErrors: UserError[] } }>(
    PRODUCT_SET,
    { input, identifier: existingId ? { id: existingId } : null },
  );
  assertNoUserErrors("productSet", data.productSet.userErrors);
  if (!data.productSet.product) throw new Error("productSet returned no product");
  return data.productSet.product.id;
}

const VARIANT_APPEND_MEDIA = `#graphql
  mutation SyncVariantAppendMedia($productId: ID!, $variantMedia: [ProductVariantAppendMediaInput!]!) {
    productVariantAppendMedia(productId: $productId, variantMedia: $variantMedia) {
      userErrors { field message }
    }
  }
`;

/** Sets the featured image of variants that have none (existing images are never replaced). */
export async function appendVariantMedia(ctx: StoreContext, productId: string, links: { variantId: string; mediaId: string }[]) {
  for (let i = 0; i < links.length; i += 100) {
    const data = await ctx.client.request<{ productVariantAppendMedia: { userErrors: UserError[] } }>(VARIANT_APPEND_MEDIA, {
      productId,
      variantMedia: links.slice(i, i + 100).map((l) => ({ variantId: l.variantId, mediaIds: [l.mediaId] })),
    });
    assertNoUserErrors("productVariantAppendMedia", data.productVariantAppendMedia.userErrors);
  }
}
