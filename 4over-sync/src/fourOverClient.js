import crypto from "node:crypto";
import { config } from "./config.js";

function computeSignature(method, privateKey) {
  const hashedPrivateKey = crypto.createHash("sha256").update(privateKey).digest("hex");
  return crypto.createHmac("sha256", hashedPrivateKey).update(method).digest("hex");
}

async function get(path, searchParams = {}) {
  const { publicKey, privateKey, baseUrl } = config.fourOver;
  const signature = computeSignature("GET", privateKey);

  const url = new URL(baseUrl + path);
  url.searchParams.set("apikey", publicKey);
  url.searchParams.set("signature", signature);
  for (const [key, value] of Object.entries(searchParams)) {
    url.searchParams.set(key, value);
  }

  const response = await fetch(url);
  const body = await response.json();

  if (!response.ok) {
    throw new Error(`4over GET ${path} failed (${response.status}): ${JSON.stringify(body)}`);
  }

  return body;
}

export async function fetchAllCategories() {
  const body = await get("/printproducts/categories");
  return body.entities || [];
}

export async function fetchProductsPage(page) {
  // NOTE: the docs sample response shows currentPage/maximumPages but doesn't
  // spell out the query param name for requesting a specific page. "page" is
  // assumed here - if pagination doesn't advance, check the 4over docs for
  // the exact param name and update this one line.
  const body = await get("/printproducts/products", { page });
  return {
    entities: body.entities || [],
    currentPage: body.currentPage ?? page,
    maximumPages: body.maximumPages ?? 1,
  };
}

export async function fetchProductDetail(productUuid) {
  return get(`/printproducts/products/${productUuid}`);
}

export async function fetchProductBasePrices(basePricesUrl) {
  // basePricesUrl is the absolute "product_base_prices" link from the product detail response.
  // We still need to sign it ourselves since it's a plain GET.
  const path = new URL(basePricesUrl).pathname;
  return get(path);
}
