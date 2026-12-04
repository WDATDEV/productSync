/**
 * 4over Print Products API client (signed GET requests).
 * Signature = HMAC-SHA256(method, key = SHA256(privateKey)) — same scheme as
 * 4over-sync/src/fourOverClient.js.
 *
 * Security:
 *   - HTTPS only, to *.4over.com only (TLS 1.2+ is enforced process-wide);
 *     redirects are refused so signed requests can't be bounced elsewhere.
 *   - Keys and the signature are registered with the log redactor and never
 *     appear in errors: messages name the path, never the signed URL.
 *   - Every value placed in a URL is validated first (UUIDs, numeric paging).
 *   - Outbound rate limit (FOUROVER_MAX_RPS), 429/5xx backoff that honours
 *     Retry-After, and a per-client request budget that stops runaway loops.
 *   - Responses are validated with zod and reduced to the fields we use.
 */
import crypto from "node:crypto";
import { z } from "zod";
import type { FourOverConfig } from "../../config/env";
import { registerSecret } from "../../security/redact";

const uuid = z.string().regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i, "not a 4over UUID");
const text = (max: number) => z.coerce.string().max(max).catch("");
const id64 = z.string().max(64).catch("");

const listingSchema = z.object({
  product_uuid: uuid,
  product_code: text(200),
  product_description: text(2000),
});

const optionSchema = z.object({ option_uuid: id64, option_name: text(500) });
const optionGroupSchema = z.object({
  product_option_group_uuid: id64,
  product_option_group_name: text(200),
  options: z.array(optionSchema).max(5000).catch([]),
});

const detailSchema = listingSchema.extend({
  categories: z.array(z.object({ category_uuid: id64, category_name: text(200) })).max(100).catch([]),
  product_option_groups: z.array(optionGroupSchema).max(200).catch([]),
});

const numberish = z.union([z.string().max(50), z.number()]).optional().catch(undefined);
const basePriceSchema = z.object({
  product_baseprice: numberish,
  runsize: numberish,
  colorspec_uuid: z.string().max(64).optional().catch(undefined),
  colorspec: z.string().max(200).optional().catch(undefined),
});

function pageSchema<T extends z.ZodTypeAny>(entity: T) {
  return z
    .object({
      entities: z.array(z.unknown()).max(1000).default([]),
      totalResults: z.coerce.number().int().nonnegative().optional().catch(undefined),
      maximumPages: z.coerce.number().int().nonnegative().optional().catch(undefined),
    })
    .transform((page) => {
      // Keep valid entities, drop malformed ones (counted so the job log can say so).
      const valid: z.output<T>[] = [];
      let invalid = 0;
      for (const e of page.entities) {
        const parsed = entity.safeParse(e);
        if (parsed.success) valid.push(parsed.data);
        else invalid += 1;
      }
      return { totalResults: page.totalResults, maximumPages: page.maximumPages, entities: valid, invalid };
    });
}

export type FourOverListing = z.output<typeof listingSchema>;
export type FourOverOption = z.output<typeof optionSchema>;
export type FourOverOptionGroup = z.output<typeof optionGroupSchema>;
export type FourOverDetail = z.output<typeof detailSchema>;
export type FourOverBasePrice = z.output<typeof basePriceSchema>;

const PAGE_SIZE = 100;
const MAX_RETRIES = 4;
/** Far above a full catalog fetch (about 2 requests per product + paging); stops accidental loops. */
const REQUEST_BUDGET = 40_000;
const ALLOWED_HOST = /(^|\.)4over\.com$/i;

export class FourOverAuthError extends Error {
  constructor() {
    super("4over rejected the API keys (401/403). Re-copy both keys from your 4over account into Settings → 4over.");
    this.name = "FourOverAuthError";
  }
}

export class FourOverResponseError extends Error {}

/** Base URL must be https://…4over.com — refuses plain HTTP, look-alike hosts and embedded credentials. */
export function assertFourOverBase(base: string): URL {
  const url = new URL(base);
  if (url.protocol !== "https:") throw new Error("FOUROVER_API_BASE must use https://");
  if (!ALLOWED_HOST.test(url.hostname)) throw new Error("FOUROVER_API_BASE must be a 4over.com host");
  if (url.username || url.password) throw new Error("FOUROVER_API_BASE must not contain credentials");
  return url;
}

/** Spaces requests out to at most `rps` per second across all concurrent callers. */
function createThrottle(rps: number) {
  const gap = 1000 / rps;
  let next = 0;
  return async () => {
    const now = Date.now();
    const at = Math.max(now, next);
    next = at + gap;
    if (at > now) await new Promise((r) => setTimeout(r, at - now));
  };
}

function retryDelayMs(response: Response | null, attempt: number) {
  const header = response?.headers.get("retry-after");
  if (header && /^\d+$/.test(header)) return Math.min(Number(header), 120) * 1000;
  return 500 * 2 ** attempt;
}

export function createFourOverClient(config: FourOverConfig) {
  const base = assertFourOverBase(config.FOUROVER_API_BASE);
  const signature = crypto
    .createHmac("sha256", crypto.createHash("sha256").update(config.FOUROVER_PRIVATE_KEY).digest("hex"))
    .update("GET")
    .digest("hex");
  registerSecret(config.FOUROVER_PUBLIC_KEY);
  registerSecret(config.FOUROVER_PRIVATE_KEY);
  registerSecret(signature);

  const throttle = createThrottle(config.FOUROVER_MAX_RPS);
  let requests = 0;

  async function get<T extends z.ZodTypeAny>(
    path: string,
    schema: T,
    query: Record<string, number> = {},
    attempt = 0,
  ): Promise<z.output<T>> {
    if (!/^\/printproducts\/[A-Za-z0-9/_-]+$/.test(path)) throw new Error("Refusing unexpected 4over path");
    requests += 1;
    if (requests > REQUEST_BUDGET) {
      throw new Error(`Stopped after ${REQUEST_BUDGET} 4over requests in one run (safety limit)`);
    }
    const url = new URL(path, base);
    for (const [key, value] of Object.entries(query)) {
      if (!Number.isInteger(value) || value < 0) throw new Error(`Invalid 4over ${key}`);
      url.searchParams.set(key, String(value));
    }
    url.searchParams.set("apikey", config.FOUROVER_PUBLIC_KEY);
    url.searchParams.set("signature", signature);

    const retry = async (delay: number) => {
      await new Promise((r) => setTimeout(r, delay));
      return get(path, schema, query, attempt + 1);
    };

    await throttle();
    let response: Response;
    try {
      response = await fetch(url, {
        redirect: "error",
        headers: { Accept: "application/json" },
        signal: AbortSignal.timeout(30_000),
      });
    } catch (error) {
      if (attempt < MAX_RETRIES) return retry(retryDelayMs(null, attempt));
      // Deliberately not including the URL or the cause: the URL carries the key + signature.
      throw new Error(`4over GET ${path} failed: ${(error as Error).name === "TimeoutError" ? "timed out" : "network error"}`);
    }
    if (response.status === 401 || response.status === 403) throw new FourOverAuthError();
    if ((response.status === 429 || response.status >= 500) && attempt < MAX_RETRIES) {
      await response.body?.cancel().catch(() => undefined);
      return retry(retryDelayMs(response, attempt));
    }
    if (!response.ok) throw new Error(`4over GET ${path} failed (${response.status})`);
    if (!(response.headers.get("content-type") ?? "").includes("json")) {
      throw new FourOverResponseError(`4over GET ${path} returned a non-JSON response`);
    }
    const parsed = schema.safeParse(await response.json());
    if (!parsed.success) throw new FourOverResponseError(`4over GET ${path} returned an unexpected response`);
    return parsed.data;
  }

  const productPath = (id: string, suffix = "") => {
    if (!uuid.safeParse(id).success) throw new Error("Refusing to request a 4over product with an invalid UUID");
    return `/printproducts/products/${id}${suffix}`;
  };

  return {
    /** One cheap authenticated request — used by "Test connection". */
    async ping(): Promise<{ totalResults: number | null }> {
      const body = await get("/printproducts/products", pageSchema(listingSchema), { max: 1, offset: 0 });
      return { totalResults: body.totalResults ?? null };
    },

    /**
     * Every product listing. 4over pages with max/offset; if the API ignores
     * offset (same first item twice) we fall back to the `page` parameter.
     * Listings that fail validation (e.g. a malformed UUID) are dropped and counted.
     */
    async listProducts(onPage?: (count: number) => void, onInvalid?: (count: number) => void): Promise<FourOverListing[]> {
      const all: FourOverListing[] = [];
      const seen = new Set<string>();
      let mode: "offset" | "page" = "offset";
      let invalid = 0;
      for (let index = 0; index < 1000; index += 1) {
        const query: Record<string, number> =
          mode === "offset" ? { max: PAGE_SIZE, offset: index * PAGE_SIZE } : { max: PAGE_SIZE, page: index };
        const body = await get("/printproducts/products", pageSchema(listingSchema), query);
        const entities = body.entities;
        const fresh = entities.filter((e) => !seen.has(e.product_uuid));
        if (fresh.length === 0 && entities.length > 0 && mode === "offset" && index === 1) {
          mode = "page"; // offset ignored — restart paging by page number
          index = 0;
          continue;
        }
        invalid += body.invalid;
        for (const e of fresh) {
          seen.add(e.product_uuid);
          all.push(e);
        }
        onPage?.(all.length);
        if (entities.length + body.invalid < PAGE_SIZE || fresh.length === 0) break;
        if (body.totalResults && all.length >= body.totalResults) break;
        if (mode === "page" && body.maximumPages && index + 1 >= body.maximumPages) break;
      }
      if (invalid) onInvalid?.(invalid);
      return all;
    },

    async productDetail(id: string): Promise<FourOverDetail> {
      return get(productPath(id), detailSchema);
    },

    async basePrices(id: string): Promise<FourOverBasePrice[]> {
      const body = await get(productPath(id, "/baseprices"), pageSchema(basePriceSchema));
      return body.entities;
    },
  };
}

export type FourOverClient = ReturnType<typeof createFourOverClient>;
