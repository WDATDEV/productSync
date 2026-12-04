/**
 * The one wrapper every /app/api/* resource route uses, so each endpoint gets
 * the same checks in the same order:
 *   1. method        — wrong method → 405
 *   2. CORS policy   — cross-origin browser requests → 403 (security/origin.ts)
 *   3. authenticate  — Shopify session token + shop/staff allowlists (auth/guard.ts),
 *                      which also applies the per-client and per-store rate limits
 *   4. rate limit    — the endpoint's own bucket (security/rateLimit.ts) → 429
 *   5. handler       — validated input, service call, DTO out
 * Errors become safe JSON; every response gets the API security headers.
 */
import type { AdminContext } from "../auth/guard";
import { requireAdmin, requireMethod } from "../auth/guard";
import { consume, type RateLimitName } from "../security/rateLimit";
import { requireSameOrigin } from "../security/origin";
import { toErrorResponse } from "./errors";
import { applyApiHeaders } from "./headers";

interface ApiOptions {
  method: "GET" | "POST" | "DELETE";
  /** Endpoint-specific bucket, on top of the per-store "all" bucket. */
  limit?: RateLimitName;
  status?: number;
}

export async function apiRoute(
  request: Request,
  options: ApiOptions,
  handler: (admin: AdminContext) => Promise<unknown>,
): Promise<Response> {
  try {
    if (options.method !== "GET") requireMethod(request, options.method);
    requireSameOrigin(request);
    const admin = await requireAdmin(request);
    if (options.limit) consume(options.limit, admin.shop);
    const result = await handler(admin);
    const response = result instanceof Response ? result : Response.json(result, { status: options.status ?? 200 });
    return applyApiHeaders(response);
  } catch (error) {
    return applyApiHeaders(toErrorResponse(error));
  }
}
