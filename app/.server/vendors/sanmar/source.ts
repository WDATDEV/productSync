/**
 * Reads SanMar's EPDD (+ SDL image URLs, + optional PI/DIP inventory) into rows.
 * Port of sanmar/src/clients/sanmarClient.js#loadCatalogRows for the full catalog,
 * with rows projected to the columns the grouping uses to keep memory bounded.
 */
import fs from "node:fs";
import path from "node:path";
import type { SanmarConfig } from "../../config/env";
import { readCsvHeaders, readCsvRows } from "./csv.js";
import { resolveRowImageUrls } from "./domain/images.js";
import { extractQtyFromInventoryRow } from "./domain/pricing.js";

export type SanmarRow = Record<string, string | number | undefined>;

export const REQUIRED_EPDD_COLUMNS = ["STYLE#", "PRODUCT_TITLE", "UNIQUE_KEY", "COLOR_NAME", "SIZE", "PIECE_PRICE", "QTY", "CATEGORY_NAME", "MILL"];

const KEEP_COLUMNS = new Set([
  ...REQUIRED_EPDD_COLUMNS,
  "PRODUCT_DESCRIPTION", "SUBCATEGORY_NAME", "GTIN", "MSRP", "PIECE_WEIGHT", "PRODUCT_STATUS", "INVENTORY_KEY",
  "COMPANION_STYLES", "COMPANION_STYLE", "AVAILABLE_SIZES", "SPEC_SHEET", "PRODUCT_MEASUREMENTS", "DECORATION_SPEC_SHEET",
  "CASE_SIZE", "PMS_COLOR", "SANMAR_MAINFRAME_COLOR", "PRICE",
  "FRONT_MODEL_IMAGE_URL", "BACK_MODEL_IMAGE_URL", "SIDE_MODEL_IMAGE_URL", "FRONT_FLAT_IMAGE_URL", "BACK_FLAT_IMAGE_URL",
  "COLOR_PRODUCT_IMAGE", "COLOR_SQUARE_IMAGE", "THUMBNAIL_IMAGE", "PRODUCT_IMAGE", "COLOR_SWATCH_IMAGE",
  "COLOR_PRODUCT_IMAGE_THUMBNAIL", "BRAND_LOGO_IMAGE", "BACK_MODEL_IMAGE", "FRONT_FLAT_IMAGE", "BACK_FLAT_IMAGE",
]);
const QTY_LIKE = /qty|avail|on_?hand|stock/i;

export const SDL_IMAGE_KEYS = [
  "FRONT_MODEL_IMAGE_URL", "BACK_MODEL_IMAGE_URL", "SIDE_MODEL_IMAGE_URL", "FRONT_FLAT_IMAGE_URL", "BACK_FLAT_IMAGE_URL",
  "THUMBNAIL_IMAGE", "COLOR_PRODUCT_IMAGE", "COLOR_SWATCH_IMAGE", "COLOR_SQUARE_IMAGE", "COLOR_PRODUCT_IMAGE_THUMBNAIL", "PRODUCT_IMAGE",
];

function project(row: Record<string, string>): SanmarRow {
  const out: SanmarRow = {};
  for (const [key, value] of Object.entries(row)) {
    if (value !== "" && (KEEP_COLUMNS.has(key) || QTY_LIKE.test(key))) out[key] = value;
  }
  return out;
}

const isHttp = (v: unknown) => /^https?:\/\//i.test(String(v ?? "").trim());

function preferHttp(current: unknown, incoming: unknown) {
  const next = String(incoming ?? "").trim();
  const cur = String(current ?? "").trim();
  if (!next) return cur || undefined;
  if (!cur || (!isHttp(cur) && isHttp(next))) return next;
  return cur;
}

function findInventoryFile(dataDir: string): string | null {
  if (!fs.existsSync(dataDir)) return null;
  const match = fs
    .readdirSync(dataDir)
    .find((name) => /\.(csv|txt)$/i.test(name) && !/epdd|sdl/i.test(name) && /(?:^|[_-])(?:pi|dip|inventory)(?:[_.-]|$)|sanmarpi|sanmardip/i.test(name));
  return match ? path.join(dataDir, match) : null;
}

export async function loadSanmarRows(config: SanmarConfig, log: (m: string) => void): Promise<SanmarRow[]> {
  const epddPath = path.join(config.dataDir, path.basename(config.SANMAR_EPDD_FILE));
  const sdlPath = path.join(config.dataDir, path.basename(config.SANMAR_SDL_FILE));
  if (!fs.existsSync(epddPath)) throw new Error(`SanMar EPDD file not found (${path.basename(epddPath)} in SANMAR_DATA_DIR)`);

  const headers: string[] = await readCsvHeaders(epddPath);
  const missing = REQUIRED_EPDD_COLUMNS.filter((c) => !headers.includes(c));
  if (missing.length) throw new Error(`EPDD is missing required columns: ${missing.join(", ")}`);

  const rows: SanmarRow[] = [];
  const byKey = new Map<string, SanmarRow>();
  await readCsvRows(epddPath, {
    onRow(raw: Record<string, string>) {
      const row = project(raw);
      rows.push(row);
      const key = String(row.UNIQUE_KEY ?? "").trim();
      if (key) byKey.set(key, row);
    },
  });
  log(`Loaded ${rows.length} EPDD variant rows.`);

  if (fs.existsSync(sdlPath)) {
    let hits = 0;
    await readCsvRows(sdlPath, {
      onRow(sdl: Record<string, string>) {
        const row = byKey.get(String(sdl.UNIQUE_KEY ?? "").trim());
        if (!row) return;
        hits += 1;
        for (const key of SDL_IMAGE_KEYS) row[key] = preferHttp(row[key], sdl[key]);
        row.BACK_MODEL_IMAGE_URL = preferHttp(row.BACK_MODEL_IMAGE_URL ?? row.BACK_MODEL_IMAGE, sdl.BACK_MODEL_IMAGE_URL ?? sdl.BACK_MODEL_IMAGE);
        row.FRONT_FLAT_IMAGE_URL = preferHttp(row.FRONT_FLAT_IMAGE_URL ?? row.FRONT_FLAT_IMAGE, sdl.FRONT_FLAT_IMAGE_URL ?? sdl.FRONT_FLAT_IMAGE);
        row.BACK_FLAT_IMAGE_URL = preferHttp(row.BACK_FLAT_IMAGE_URL ?? row.BACK_FLAT_IMAGE, sdl.BACK_FLAT_IMAGE_URL ?? sdl.BACK_FLAT_IMAGE);
      },
    });
    log(`Merged SDL image URLs onto ${hits} SKUs.`);
  } else {
    log("No SDL file — image URLs are built from EPDD filenames.");
  }

  const inventoryPath = findInventoryFile(config.dataDir);
  if (inventoryPath) {
    const qtyByKey = new Map<string, number>();
    await readCsvRows(inventoryPath, {
      onRow(inv: Record<string, string>) {
        const key = String(inv.UNIQUE_KEY || inv.SKU || "").trim();
        if (key && byKey.has(key)) qtyByKey.set(key, (qtyByKey.get(key) ?? 0) + extractQtyFromInventoryRow(inv));
      },
    });
    for (const [key, qty] of qtyByKey) {
      const row = byKey.get(key)!;
      row.QTY = String(qty);
      row._inventoryQty = qty;
    }
    log(`Applied inventory from ${path.basename(inventoryPath)} to ${qtyByKey.size} SKUs.`);
  } else {
    log("No PI/DIP inventory file — using EPDD QTY.");
  }

  return rows.map((row) => resolveRowImageUrls(row) as SanmarRow);
}
