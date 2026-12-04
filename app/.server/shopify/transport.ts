/**
 * Shopify Admin GraphQL transport for background jobs.
 *
 * Uses this embedded app's own offline session for the shop (no static admin
 * token in .env). Adds cost-based pacing and THROTTLED retries on top of the
 * library's HTTP retries, and turns userErrors into exceptions.
 */
import { unauthenticated } from "../../shopify.server";

export interface ShopifyClient {
  shop: string;
  request<T = Record<string, unknown>>(query: string, variables?: Record<string, unknown>): Promise<T>;
}

interface CostExtension {
  requestedQueryCost?: number;
  throttleStatus?: { currentlyAvailable: number; restoreRate: number; maximumAvailable: number };
}

const MAX_THROTTLE_RETRIES = 8;

export const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function isThrottled(error: unknown): boolean {
  const body = (error as { body?: { errors?: { graphQLErrors?: { extensions?: { code?: string } }[] } } })?.body;
  const codes = body?.errors?.graphQLErrors?.map((e) => e.extensions?.code) ?? [];
  return codes.includes("THROTTLED") || /throttled/i.test(String((error as Error)?.message));
}

function describeError(error: unknown): string {
  const body = (error as { body?: { errors?: { graphQLErrors?: { message?: string }[] } } })?.body;
  const messages = body?.errors?.graphQLErrors?.map((e) => e.message).filter(Boolean);
  return messages?.length ? messages.join("; ") : String((error as Error)?.message ?? error);
}

export async function createShopifyClient(shop: string): Promise<ShopifyClient> {
  const { admin } = await unauthenticated.admin(shop);

  async function request<T>(query: string, variables?: Record<string, unknown>): Promise<T> {
    for (let attempt = 0; ; attempt += 1) {
      try {
        const response = await admin.graphql(query, { variables, tries: 3 });
        const json = (await response.json()) as { data: T; extensions?: { cost?: CostExtension } };
        await pace(json.extensions?.cost);
        return json.data;
      } catch (error) {
        if (isThrottled(error) && attempt < MAX_THROTTLE_RETRIES) {
          await sleep(Math.min(1000 * 2 ** attempt, 20_000));
          continue;
        }
        throw new Error(`Shopify GraphQL error: ${describeError(error)}`);
      }
    }
  }

  return { shop, request };
}

/** Sleep just long enough for the leaky bucket to refill when it's running low. */
async function pace(cost?: CostExtension) {
  const status = cost?.throttleStatus;
  if (!status) return;
  const reserve = Math.max((cost?.requestedQueryCost ?? 50) * 2, 100);
  if (status.currentlyAvailable >= reserve) return;
  const deficit = reserve - status.currentlyAvailable;
  await sleep(Math.ceil((deficit / Math.max(status.restoreRate, 1)) * 1000));
}

export interface UserError {
  field?: string[] | null;
  message: string;
  code?: string | null;
}

export function assertNoUserErrors(operation: string, errors: UserError[] | undefined | null) {
  if (errors && errors.length > 0) {
    throw new Error(`${operation} failed: ${errors.map((e) => `${e.field?.join(".") ?? ""} ${e.message}`.trim()).join("; ")}`);
  }
}

export const toGid = (type: string, id: string | number) =>
  String(id).startsWith("gid://") ? String(id) : `gid://shopify/${type}/${id}`;

/** Escape a value for Shopify search syntax (`sku:'…'`) so vendor data can't alter the query. */
export function searchValue(value: string): string {
  return `'${String(value).replace(/\\/g, "\\\\").replace(/'/g, "\\'")}'`;
}
