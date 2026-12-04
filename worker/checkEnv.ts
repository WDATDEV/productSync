/**
 * Imported right after the .env loader and before anything that builds the
 * Shopify client, so a missing setting stops the worker with a clear message
 * instead of a library stack trace. Prints variable NAMES only, never values.
 */
const REQUIRED = ["SHOPIFY_API_KEY", "SHOPIFY_API_SECRET", "SHOPIFY_APP_URL", "ALLOWED_SHOPS"];

const missing = REQUIRED.filter((name) => !process.env[name]?.trim());
if (missing.length > 0) {
  console.error(
    `[worker] Missing in the root .env: ${missing.join(", ")}\n` +
      `         Run "npx shopify app env show" and copy SHOPIFY_API_KEY / SHOPIFY_API_SECRET into .env.\n` +
      `         SHOPIFY_APP_URL can be any non-empty URL locally (e.g. https://localhost).`,
  );
  process.exit(1);
}
