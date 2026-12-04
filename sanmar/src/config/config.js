import dotenv from "dotenv";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, "..", "..");
const DATA_DIR = path.join(ROOT, "data");

dotenv.config({ path: path.join(ROOT, ".env") });

function required(name) {
  const value = process.env[name];
  if (!value) {
    throw new Error(`Missing required environment variable: ${name}. Copy .env.example to .env and fill it in.`);
  }
  return value;
}

function optional(name, fallback) {
  const value = process.env[name];
  return value === undefined || value === "" ? fallback : value;
}

function resolveFromRoot(rawPath, fallbackAbsolute) {
  if (!rawPath) return fallbackAbsolute;
  return path.isAbsolute(rawPath) ? rawPath : path.join(ROOT, rawPath);
}

export const config = {
  sanmar: {
    dataDir: resolveFromRoot(optional("SANMAR_DATA_DIR", ""), DATA_DIR),
    epddPath: resolveFromRoot(optional("SANMAR_EPDD_PATH", ""), path.join(DATA_DIR, "SanMar_EPDD.csv")),
    sdlPath: resolveFromRoot(optional("SANMAR_SDL_PATH", ""), path.join(DATA_DIR, "SanMar_SDL_N.csv")),
    inventoryPath: resolveFromRoot(optional("SANMAR_INVENTORY_PATH", ""), ""),
    sftpHost: optional("SANMAR_SFTP_HOST", "ftp.sanmar.com"),
    sftpPort: Number(optional("SANMAR_SFTP_PORT", "2200")),
    sftpUser: process.env.SANMAR_SFTP_USER || "",
    sftpPassword: process.env.SANMAR_SFTP_PASSWORD || "",
    sftpFolder: optional("SANMAR_SFTP_FOLDER", "SanMarPDD"),
    imageCdnBase: optional("SANMAR_IMAGE_CDN_BASE", "https://cdnm.sanmar.com/imglib/mresjpg/"),
  },
  shopify: {
    storeDomain: process.env.SHOPIFY_STORE_DOMAIN || "",
    accessToken: process.env.SHOPIFY_ADMIN_ACCESS_TOKEN || "",
    apiVersion: process.env.SHOPIFY_API_VERSION || "2025-01",
  },
};

export function requireShopifyConfig() {
  required("SHOPIFY_STORE_DOMAIN");
  required("SHOPIFY_ADMIN_ACCESS_TOKEN");
  return config.shopify;
}

export function assertCatalogFiles() {
  if (!fs.existsSync(config.sanmar.epddPath)) {
    throw new Error(`SanMar EPDD not found: ${config.sanmar.epddPath}`);
  }
  if (!fs.existsSync(config.sanmar.sdlPath)) {
    console.warn(`SanMar SDL not found: ${config.sanmar.sdlPath} — image URLs will be built from EPDD filenames.`);
  }
  console.log(`SanMar catalog paths:`);
  console.log(`  dataDir: ${config.sanmar.dataDir}`);
  console.log(`  EPDD:    ${config.sanmar.epddPath}`);
  console.log(`  SDL:     ${config.sanmar.sdlPath}`);
}
