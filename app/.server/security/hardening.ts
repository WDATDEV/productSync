/**
 * Process-wide hardening, installed once by the web server (shopify.server.ts)
 * and by the worker (worker/index.ts):
 *   - outbound TLS: TLS 1.2 is the minimum for every HTTPS call (4over, SanMar
 *     CDN, Shopify) and certificate verification may not be disabled;
 *   - log redaction: every console.* call is scrubbed of secrets and emails.
 */
import tls from "node:tls";
import { installConsoleRedaction, registerEnvSecrets } from "./redact";

const INSTALLED = Symbol.for("productsync.hardening");

export function tlsVerificationDisabled() {
  return process.env.NODE_TLS_REJECT_UNAUTHORIZED === "0";
}

export function installHardening() {
  const g = globalThis as { [INSTALLED]?: boolean };
  if (g[INSTALLED]) return;
  g[INSTALLED] = true;

  installConsoleRedaction();
  registerEnvSecrets();

  // Node 22 already defaults to TLS 1.2; pin it so a --tls-min-v1.0 flag or an
  // old OpenSSL config can't silently downgrade credentialed requests.
  tls.DEFAULT_MIN_VERSION = "TLSv1.2";

  if (tlsVerificationDisabled()) {
    // With verification off, anyone on the network path could read the 4over keys.
    throw new Error(
      "NODE_TLS_REJECT_UNAUTHORIZED=0 disables HTTPS certificate checks. Remove it from the environment before starting the app.",
    );
  }
}
