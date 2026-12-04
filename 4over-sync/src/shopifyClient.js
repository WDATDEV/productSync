import { config } from "./config.js";

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// Shopify's REST Admin API allows ~2 requests/second per store.
// A small fixed delay after every call keeps us comfortably under that.
const THROTTLE_MS = 550;

async function request(method, path, body) {
  const { storeDomain, accessToken, apiVersion } = config.shopify;
  const url = `https://${storeDomain}/admin/api/${apiVersion}${path}`;

  const response = await fetch(url, {
    method,
    headers: {
      "X-Shopify-Access-Token": accessToken,
      "Content-Type": "application/json",
    },
    body: body ? JSON.stringify(body) : undefined,
  });

  const text = await response.text();
  const json = text ? JSON.parse(text) : {};

  await sleep(THROTTLE_MS);

  if (!response.ok) {
    throw new Error(`Shopify ${method} ${path} failed (${response.status}): ${JSON.stringify(json)}`);
  }

  return json;
}

export async function createCollection(title) {
  const json = await request("POST", "/custom_collections.json", {
    custom_collection: { title },
  });
  return json.custom_collection;
}

export async function updateCollection(collectionId, title) {
  const json = await request("PUT", `/custom_collections/${collectionId}.json`, {
    custom_collection: { id: collectionId, title },
  });
  return json.custom_collection;
}

export async function createProduct({ title, bodyHtml, tags, price }) {
  const json = await request("POST", "/products.json", {
    product: {
      title,
      body_html: bodyHtml || "",
      vendor: "4over",
      tags: tags || "",
      // Print products are made to order: don't track stock, so they never show "Sold out".
      variants: [{ price: price ?? "0.00", inventory_management: null, inventory_policy: "continue" }],
    },
  });
  return json.product;
}

export async function updateProduct(productId, { title, bodyHtml, tags }) {
  const json = await request("PUT", `/products/${productId}.json`, {
    product: {
      id: productId,
      title,
      body_html: bodyHtml || "",
      tags: tags || "",
    },
  });
  return json.product;
}

export async function addProductToCollection(productId, collectionId) {
  try {
    await request("POST", "/collects.json", {
      collect: { product_id: productId, collection_id: collectionId },
    });
  } catch (error) {
    // Shopify returns 422 if the product is already in the collection - safe to ignore.
    if (!String(error.message).includes("422")) {
      throw error;
    }
  }
}
