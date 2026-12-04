/**
 * The single entry point for authorizing dashboard requests.
 *
 * Every /app page loader/action and every /app/api resource route calls
 * requireAdmin() first. It:
 *   1. validates the Shopify session token (a JWT signed with the app secret) or
 *      the embedded-app session — unauthenticated requests are redirected to
 *      OAuth or rejected with 401 by the Shopify library;
 *   2. rejects shops that are not in ALLOWED_SHOPS (403);
 *   3. optionally rejects staff not in ALLOWED_STAFF_EMAILS (403);
 *   4. applies rate limits: per client address before authentication, per
 *      store after it (429 with Retry-After).
 *
 * Session tokens are short-lived (1 minute) JWTs signed with the app secret and
 * verified on every request; the browser never holds a long-lived credential.
 */
import { authenticate } from "../../shopify.server";
import { getAppConfig } from "../config/env";
import { forbidden } from "../http/errors";
import { securityRepository } from "../repositories/securityRepository";
import { clientKey, consume } from "../security/rateLimit";

export interface AdminContext {
  shop: string;
  /** Shopify staff user id from the session token (`sub`), when present. */
  staffId: string | null;
  staffEmail: string | null;
}

export async function requireAdmin(request: Request): Promise<AdminContext> {
  consume("preAuth", clientKey(request));
  // Throws a redirect / 401 Response when the request is not authenticated.
  let context: Awaited<ReturnType<typeof authenticate.admin>>;
  try {
    context = await authenticate.admin(request);
  } catch (error) {
    // Redirects (3xx) are the normal embedded-auth flow; 4xx means the session/token was rejected.
    if (error instanceof Response && error.status >= 400) securityRepository.record("invalid_session");
    throw error;
  }
  const { session } = context;
  const shop = session.shop.toLowerCase();
  consume("all", shop);
  const { ALLOWED_SHOPS, ALLOWED_STAFF_EMAILS } = getAppConfig();

  if (!ALLOWED_SHOPS.includes(shop)) {
    console.warn(`[auth] rejected shop ${shop}`);
    securityRepository.record("shop_not_allowed");
    throw forbidden("This app is not enabled for this store");
  }

  const sessionToken = "sessionToken" in context ? context.sessionToken : undefined;
  const staffId = sessionToken?.sub ? String(sessionToken.sub) : null;
  const staffEmail = session.onlineAccessInfo?.associated_user?.email?.toLowerCase() ?? null;

  if (ALLOWED_STAFF_EMAILS.length > 0) {
    // Staff email is only available with online access tokens (useOnlineTokens: true).
    if (!staffEmail || !ALLOWED_STAFF_EMAILS.includes(staffEmail)) {
      console.warn(`[auth] rejected staff ${staffId ?? "unknown"} on ${shop}`);
      securityRepository.record("staff_not_allowed");
      throw forbidden();
    }
  }

  return { shop, staffId, staffEmail };
}

/** For mutating endpoints: only POST is accepted, everything else is 405. */
export function requireMethod(request: Request, method: "POST" | "DELETE" = "POST") {
  if (request.method.toUpperCase() !== method) {
    securityRepository.record("wrong_method");
    throw new Response(JSON.stringify({ error: "Method not allowed" }), {
      status: 405,
      headers: { "Content-Type": "application/json", Allow: method, "Cache-Control": "no-store" },
    });
  }
}
