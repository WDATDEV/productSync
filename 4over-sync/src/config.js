import "dotenv/config";

function required(name) {
  const value = process.env[name];
  if (!value) {
    throw new Error(`Missing required environment variable: ${name}. Copy .env.example to .env and fill it in.`);
  }
  return value;
}

export const config = {
  fourOver: {
    publicKey: required("FOUROVER_PUBLIC_KEY"),
    privateKey: required("FOUROVER_PRIVATE_KEY"),
    baseUrl: "https://api.4over.com",
  },
  shopify: {
    storeDomain: required("SHOPIFY_STORE_DOMAIN"),
    accessToken: required("SHOPIFY_ADMIN_ACCESS_TOKEN"),
    apiVersion: process.env.SHOPIFY_API_VERSION || "2025-01",
  },
};
