import { config, requireShopifyConfig } from "../config/config.js";
import { rateLimitConfig } from "../config/rateLimitConfig.js";

export function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

const {
  maxRetries: MAX_RETRIES,
  baseBackoffMs: BASE_BACKOFF_MS,
  restThrottleMs: THROTTLE_MS,
  graphqlThrottleMs: GRAPHQL_THROTTLE_MS,
} = rateLimitConfig.shopify;

export async function request(method, path, body, attempt = 0) {
  requireShopifyConfig();
  const { storeDomain, accessToken, apiVersion } = config.shopify;
  const url = `https://${storeDomain}/admin/api/${apiVersion}${path}`;

  let response;
  try {
    response = await fetch(url, {
      method,
      headers: {
        "X-Shopify-Access-Token": accessToken,
        "Content-Type": "application/json",
      },
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch (error) {
    if (attempt < MAX_RETRIES) {
      await sleep(BASE_BACKOFF_MS * 2 ** attempt);
      return request(method, path, body, attempt + 1);
    }
    throw new Error(`Shopify ${method} ${path} failed after ${MAX_RETRIES} retries: ${error.message}`);
  }

  const text = await response.text();
  const json = text ? JSON.parse(text) : {};
  await sleep(THROTTLE_MS);

  if ((response.status === 429 || response.status >= 500) && attempt < MAX_RETRIES) {
    await sleep(BASE_BACKOFF_MS * 2 ** attempt);
    return request(method, path, body, attempt + 1);
  }

  if (!response.ok) {
    throw new Error(`Shopify ${method} ${path} failed (${response.status}): ${JSON.stringify(json)}`);
  }

  return json;
}

export async function graphqlRequest(query, variables, attempt = 0) {
  requireShopifyConfig();
  const { storeDomain, accessToken, apiVersion } = config.shopify;
  const url = `https://${storeDomain}/admin/api/${apiVersion}/graphql.json`;

  let response;
  try {
    response = await fetch(url, {
      method: "POST",
      headers: {
        "X-Shopify-Access-Token": accessToken,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ query, variables }),
    });
  } catch (error) {
    if (attempt < MAX_RETRIES) {
      await sleep(BASE_BACKOFF_MS * 2 ** attempt);
      return graphqlRequest(query, variables, attempt + 1);
    }
    throw new Error(`Shopify GraphQL request failed after ${MAX_RETRIES} retries: ${error.message}`);
  }

  const text = await response.text();
  const json = text ? JSON.parse(text) : {};
  await sleep(GRAPHQL_THROTTLE_MS);

  if ((response.status === 429 || response.status >= 500) && attempt < MAX_RETRIES) {
    await sleep(BASE_BACKOFF_MS * 2 ** attempt);
    return graphqlRequest(query, variables, attempt + 1);
  }

  if (!response.ok || json.errors) {
    throw new Error(`Shopify GraphQL request failed: ${JSON.stringify(json.errors || json)}`);
  }

  return json.data;
}

export function toProductGid(id) {
  return String(id).startsWith("gid://") ? id : `gid://shopify/Product/${id}`;
}

export function toCollectionGid(id) {
  return String(id).startsWith("gid://") ? id : `gid://shopify/Collection/${id}`;
}
