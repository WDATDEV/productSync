/**
 * Security headers.
 *   - Documents: HSTS (HTTPS only, 1 year), nosniff, referrer and permissions
 *     policies. Framing is governed by the CSP frame-ancestors header that
 *     Shopify's addDocumentResponseHeaders sets (only the shop's admin may embed us).
 *   - API responses: the same plus no-store (they carry store data) and a
 *     same-origin resource policy. No Access-Control-Allow-* header is ever set.
 */

const isHttps = () => (process.env.SHOPIFY_APP_URL ?? "").startsWith("https://");

export function applyDocumentHeaders(headers: Headers) {
  if (isHttps()) headers.set("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
  headers.set("X-Content-Type-Options", "nosniff");
  headers.set("Referrer-Policy", "strict-origin-when-cross-origin");
  headers.set("Permissions-Policy", "camera=(), microphone=(), geolocation=(), payment=()");
}

export function applyApiHeaders(response: Response): Response {
  try {
    const h = response.headers;
    applyDocumentHeaders(h);
    h.set("Cache-Control", "no-store");
    h.set("Cross-Origin-Resource-Policy", "same-origin");
    h.append("Vary", "Origin");
    h.delete("Access-Control-Allow-Origin");
    h.delete("Access-Control-Allow-Credentials");
  } catch {
    // Immutable headers (a Response passed through from fetch) — leave as is.
  }
  return response;
}
