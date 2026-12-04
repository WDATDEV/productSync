/**
 * CORS policy for the dashboard's internal endpoints (/app/api/*): same-origin only.
 *
 * The embedded dashboard runs inside Shopify admin in an iframe served from
 * SHOPIFY_APP_URL, so its fetch() calls are same-origin. No other site may
 * call these endpoints from a browser:
 *   - no Access-Control-Allow-* header is ever sent, so browsers refuse to
 *     expose responses to other origins;
 *   - requests a browser marks as cross-site (Sec-Fetch-Site) or that carry a
 *     foreign Origin header are rejected with 403 before any work is done;
 *   - CORS preflights (OPTIONS) are rejected.
 */
import { forbidden } from "../http/errors";
import { securityRepository } from "../repositories/securityRepository";

let cachedAppOrigin: string | null | undefined;

export function appOrigin(): string | null {
  if (cachedAppOrigin === undefined) {
    try {
      cachedAppOrigin = process.env.SHOPIFY_APP_URL ? new URL(process.env.SHOPIFY_APP_URL).origin : null;
    } catch {
      cachedAppOrigin = null;
    }
  }
  return cachedAppOrigin;
}

function requestOrigin(request: Request): string | null {
  // Behind a tunnel/proxy the public host arrives in X-Forwarded-Host.
  const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host");
  if (!host) return null;
  const proto = request.headers.get("x-forwarded-proto") ?? new URL(request.url).protocol.replace(":", "");
  return `${proto.split(",")[0].trim()}://${host.split(",")[0].trim()}`;
}

export function isAllowedOrigin(origin: string, request: Request) {
  return origin === appOrigin() || origin === requestOrigin(request);
}

/** Throws 403 for cross-origin browser requests. Server-to-server calls (no Origin / Sec-Fetch headers) pass. */
export function requireSameOrigin(request: Request) {
  const site = request.headers.get("sec-fetch-site");
  const origin = request.headers.get("origin");
  const crossSite = site !== null && site !== "same-origin" && site !== "none";
  const foreignOrigin = origin !== null && origin !== "null" && !isAllowedOrigin(origin, request);
  const preflight = request.method.toUpperCase() === "OPTIONS";
  if (crossSite || foreignOrigin || preflight || origin === "null") {
    securityRepository.record("cross_origin");
    throw forbidden("Cross-origin requests are not allowed");
  }
}
