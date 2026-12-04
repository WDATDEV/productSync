/**
 * Per-job Shopify lookups that every family write needs: the stocking location
 * and the Online Store publication. Resolved once per job.
 */
import type { ShopifyClient } from "./transport";

export interface StoreContext {
  shop: string;
  client: ShopifyClient;
  locationId: string | null;
  onlineStorePublicationId: string | null;
  /** custom.* keys whose store definition has a different type; never written (set by shopify/schema.ts). */
  skipMetafieldKeys: Set<string>;
}

const STORE_CONTEXT_QUERY = `#graphql
  query SyncStoreContext {
    locations(first: 20) { nodes { id isActive fulfillsOnlineOrders } }
    publications(first: 20) { nodes { id catalog { title } } }
  }
`;

interface StoreContextData {
  locations: { nodes: { id: string; isActive: boolean; fulfillsOnlineOrders: boolean }[] };
  publications: { nodes: { id: string; catalog: { title: string } | null }[] };
}

export async function loadStoreContext(client: ShopifyClient): Promise<StoreContext> {
  const data = await client.request<StoreContextData>(STORE_CONTEXT_QUERY);
  const active = data.locations.nodes.filter((l) => l.isActive);
  const location = active.find((l) => l.fulfillsOnlineOrders) ?? active[0] ?? null;
  const onlineStore = data.publications.nodes.find((p) => /online store/i.test(p.catalog?.title ?? ""));
  return {
    shop: client.shop,
    client,
    locationId: location?.id ?? null,
    onlineStorePublicationId: onlineStore?.id ?? null,
    skipMetafieldKeys: new Set(),
  };
}

const PUBLISH_MUTATION = `#graphql
  mutation SyncPublish($id: ID!, $input: [PublicationInput!]!) {
    publishablePublish(id: $id, input: $input) {
      userErrors { field message }
    }
  }
`;

/** Publish a product/collection to the Online Store (REST creates used to do this implicitly). */
export async function publishToOnlineStore(ctx: StoreContext, resourceId: string): Promise<string | null> {
  if (!ctx.onlineStorePublicationId) return "No Online Store publication found — left unpublished";
  const data = await ctx.client.request<{ publishablePublish: { userErrors: { message: string }[] } }>(
    PUBLISH_MUTATION,
    { id: resourceId, input: [{ publicationId: ctx.onlineStorePublicationId }] },
  );
  const errors = data.publishablePublish.userErrors;
  return errors.length ? errors.map((e) => e.message).join("; ") : null;
}
