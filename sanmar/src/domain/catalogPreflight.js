import fs from "node:fs";
import path from "node:path";
import { config } from "../config/config.js";
import { readCsvHeaders } from "../utils/csv.js";

export const REQUIRED_EPDD_COLUMNS = [
  "STYLE#",
  "PRODUCT_TITLE",
  "UNIQUE_KEY",
  "COLOR_NAME",
  "SIZE",
  "PIECE_PRICE",
  "QTY",
  "CATEGORY_NAME",
  "MILL",
];

export const RECOMMENDED_EPDD_COLUMNS = [
  "PRODUCT_DESCRIPTION",
  "SUBCATEGORY_NAME",
  "GTIN",
  "MSRP",
  "PIECE_WEIGHT",
  "PRODUCT_STATUS",
  "FRONT_MODEL_IMAGE_URL",
  "THUMBNAIL_IMAGE",
  "COLOR_PRODUCT_IMAGE",
  "INVENTORY_KEY",
  "COMPANION_STYLES",
  "AVAILABLE_SIZES",
  "SPEC_SHEET",
  "PRODUCT_MEASUREMENTS",
  "DECORATION_SPEC_SHEET",
  "PMS_COLOR",
  "SANMAR_MAINFRAME_COLOR",
];

export const REQUIRED_SDL_COLUMNS = ["UNIQUE_KEY", "FRONT_MODEL_IMAGE_URL"];

function missing(have, need) {
  const set = new Set(have);
  return need.filter((col) => !set.has(col));
}

export async function assertCatalogReady() {
  const { epddPath, sdlPath, dataDir } = config.sanmar;

  if (!fs.existsSync(epddPath)) {
    throw new Error(`SanMar EPDD is required for sync: ${epddPath}`);
  }

  const epddCols = await readCsvHeaders(epddPath);
  const requiredMissing = missing(epddCols, REQUIRED_EPDD_COLUMNS);
  if (requiredMissing.length > 0) {
    throw new Error(
      `EPDD is missing required columns: ${requiredMissing.join(", ")}. ` +
        `Sync cannot write complete Color×Size products.`,
    );
  }

  const recommendedMissing = missing(epddCols, RECOMMENDED_EPDD_COLUMNS);
  console.log(`EPDD ready: ${path.basename(epddPath)} (${epddCols.length} columns).`);
  if (recommendedMissing.length > 0) {
    console.warn(`EPDD recommended columns missing (sync continues): ${recommendedMissing.join(", ")}`);
  }

  if (!fs.existsSync(sdlPath)) {
    console.warn(`SDL not found at ${sdlPath} — image URLs will be built from EPDD filenames.`);
    return { epddCols, sdlCols: [], sdlPresent: false };
  }

  const sdlCols = await readCsvHeaders(sdlPath);
  const sdlMissing = missing(sdlCols, REQUIRED_SDL_COLUMNS);
  if (sdlMissing.length > 0) {
    console.warn(`SDL is present but missing ${sdlMissing.join(", ")} — falling back to EPDD image fields.`);
  } else {
    console.log(`SDL ready: ${path.basename(sdlPath)} (merged onto EPDD by UNIQUE_KEY).`);
  }

  const inventoryHint = fs
    .readdirSync(dataDir)
    .find((name) => /\.(csv|txt)$/i.test(name) && /pi|dip|inventory/i.test(name) && !/epdd|sdl/i.test(name));
  if (inventoryHint) {
    console.log(`Inventory overlay found: ${inventoryHint}`);
  } else {
    console.log("No PI/DIP inventory file — EPDD QTY is the stock source.");
  }

  return { epddCols, sdlCols, sdlPresent: true };
}
