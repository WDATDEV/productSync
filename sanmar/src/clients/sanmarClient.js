// Catalog source for SanMar is local SFTP downloads (EPDD + SDL CSVs),
// not a paginated HTTP API. This client is the 4overClient equivalent:
// listings, categories, and "detail" all come from those files.

import fs from "node:fs";
import path from "node:path";
import { config, assertCatalogFiles } from "../config/config.js";
import { readCsvRows } from "../utils/csv.js";
import { extractQty, extractQtyFromInventoryRow } from "../domain/pricing.js";
import { resolveRowImageUrls, toPublicImageUrl } from "../domain/images.js";
import { assertCatalogReady } from "../domain/catalogPreflight.js";

const SDL_IMAGE_KEYS = [
  "FRONT_MODEL_IMAGE_URL",
  "BACK_MODEL_IMAGE_URL",
  "SIDE_MODEL_IMAGE_URL",
  "FRONT_FLAT_IMAGE_URL",
  "BACK_FLAT_IMAGE_URL",
  "THUMBNAIL_IMAGE",
  "COLOR_PRODUCT_IMAGE",
  "COLOR_SWATCH_IMAGE",
  "COLOR_SQUARE_IMAGE",
  "COLOR_PRODUCT_IMAGE_THUMBNAIL",
  "PRODUCT_IMAGE",
];

function isInventoryFilename(name) {
  if (!/\.(csv|txt)$/i.test(name)) return false;
  if (/epdd|sdl/i.test(name)) return false;
  return /(?:^|[_\-])(?:pi|dip|inventory)(?:[_\-.]|$)|sanmarpi|sanmardip/i.test(name);
}

function resolveInventoryPath() {
  const configured = config.sanmar.inventoryPath;
  if (configured && fs.existsSync(configured)) return configured;

  const dataDir = config.sanmar.dataDir;
  if (!fs.existsSync(dataDir)) return null;

  const names = fs.readdirSync(dataDir);
  const match = names.find((name) => isInventoryFilename(name));
  return match ? path.join(dataDir, match) : null;
}

function inventoryJoinKey(row) {
  return String(row.UNIQUE_KEY || row.INVENTORY_KEY || row.SKU || "").trim();
}

function mergeInventoryOntoRows(productRows, inventoryRows) {
  const byUnique = new Map();
  const byInvKey = new Map();
  for (const inv of inventoryRows) {
    const qty = extractQtyFromInventoryRow(inv);
    const unique = String(inv.UNIQUE_KEY || inv.SKU || "").trim();
    const invKey = String(inv.INVENTORY_KEY || "").trim();
    if (unique) byUnique.set(unique, (byUnique.get(unique) || 0) + qty);
    if (invKey) byInvKey.set(invKey, (byInvKey.get(invKey) || 0) + qty);
  }

  let hits = 0;
  const merged = productRows.map((row) => {
    const unique = String(row.UNIQUE_KEY || "").trim();
    const invKey = String(row.INVENTORY_KEY || "").trim();
    let qty;
    if (unique && byUnique.has(unique)) qty = byUnique.get(unique);
    else if (invKey && byInvKey.has(invKey)) qty = byInvKey.get(invKey);
    if (qty == null) return row;
    hits += 1;
    return { ...row, QTY: String(qty), _inventoryQty: qty, _inventorySource: "pi" };
  });

  return { rows: merged, hits, inventoryRows: inventoryRows.length };
}

function preferHttp(current, incoming) {
  const next = incoming == null ? "" : String(incoming).trim();
  if (!next) return current;
  const cur = current == null ? "" : String(current).trim();
  if (!cur) return next;
  if (!/^https?:\/\//i.test(cur) && /^https?:\/\//i.test(next)) return next;
  return cur;
}

async function collectStyleNumbers(epddPath, { limit = null, allow = null } = {}) {
  const styles = [];
  const seen = new Set();
  await readCsvRows(epddPath, {
    onRow(row) {
      const style = String(row["STYLE#"] || "").trim();
      if (!style || seen.has(style)) return;
      if (allow && !allow.has(style)) return;
      if (limit != null && styles.length >= limit) return;
      seen.add(style);
      styles.push(style);
    },
    stopWhen: () => (limit != null && !allow ? styles.length >= limit : false),
  });
  return styles;
}

function shuffle(array) {
  const pool = array.slice();
  for (let i = pool.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  return pool;
}

async function mergeSdlByStreaming(epddRows, sdlPath) {
  const byKey = new Map();
  for (const row of epddRows) {
    const key = String(row.UNIQUE_KEY || "").trim();
    if (key) byKey.set(key, row);
  }

  let hits = 0;
  const needed = byKey.size;
  await readCsvRows(sdlPath, {
    stopWhen: () => hits >= needed && needed > 0,
    onRow(sdl) {
      const row = byKey.get(String(sdl.UNIQUE_KEY || "").trim());
      if (!row) return;
      hits += 1;
      for (const key of SDL_IMAGE_KEYS) {
        row[key] = preferHttp(row[key], sdl[key]);
      }
      row.BACK_MODEL_IMAGE_URL = preferHttp(
        row.BACK_MODEL_IMAGE_URL || row.BACK_MODEL_IMAGE,
        sdl.BACK_MODEL_IMAGE_URL || sdl.BACK_MODEL_IMAGE,
      );
      row.FRONT_FLAT_IMAGE_URL = preferHttp(
        row.FRONT_FLAT_IMAGE_URL || row.FRONT_FLAT_IMAGE,
        sdl.FRONT_FLAT_IMAGE_URL || sdl.FRONT_FLAT_IMAGE,
      );
      row.BACK_FLAT_IMAGE_URL = preferHttp(
        row.BACK_FLAT_IMAGE_URL || row.BACK_FLAT_IMAGE,
        sdl.BACK_FLAT_IMAGE_URL || sdl.BACK_FLAT_IMAGE,
      );
    },
  });

  return { rows: epddRows.map((row) => resolveRowImageUrls(row)), hits };
}

async function mergeInventoryByStreaming(productRows, inventoryPath) {
  const wantedUnique = new Set(productRows.map((r) => String(r.UNIQUE_KEY || "").trim()).filter(Boolean));
  const wantedInvKey = new Set(productRows.map((r) => String(r.INVENTORY_KEY || "").trim()).filter(Boolean));
  const inventoryRows = [];
  await readCsvRows(inventoryPath, {
    keepRow(inv) {
      const unique = String(inv.UNIQUE_KEY || inv.SKU || "").trim();
      const invKey = String(inv.INVENTORY_KEY || "").trim();
      return (unique && wantedUnique.has(unique)) || (invKey && wantedInvKey.has(invKey));
    },
    onRow(inv) {
      inventoryRows.push(inv);
    },
  });
  return mergeInventoryOntoRows(productRows, inventoryRows);
}

let cachedRows = null;
let cachedScopeKey = null;

export function clearCatalogCache() {
  cachedRows = null;
  cachedScopeKey = null;
}

function scopeKey(options = {}) {
  return JSON.stringify({
    styleLimit: options.styleLimit ?? null,
    randomSampleSize: options.randomSampleSize ?? null,
    pilotStyles: options.pilotStyles ?? null,
  });
}

export async function loadCatalogRows({
  force = false,
  styleLimit = null,
  randomSampleSize = null,
  pilotStyles = null,
} = {}) {
  const key = scopeKey({ styleLimit, randomSampleSize, pilotStyles });
  if (cachedRows && !force && cachedScopeKey === key) return cachedRows;

  assertCatalogFiles();
  await assertCatalogReady();
  const { epddPath, sdlPath } = config.sanmar;
  const allow = Array.isArray(pilotStyles) && pilotStyles.length > 0 ? new Set(pilotStyles.map(String)) : null;

  let keepStyles = null;
  if (allow || styleLimit != null || randomSampleSize != null) {
    let styles = allow ? [...allow] : await collectStyleNumbers(epddPath, { limit: styleLimit, allow });
    if (styleLimit != null && !allow) {
      console.log(`SANMAR_LISTING_FETCH_LIMIT=${styleLimit}: found ${styles.length} style(s) in EPDD.`);
    }
    if (randomSampleSize != null && styles.length > randomSampleSize) {
      styles = shuffle(styles).slice(0, randomSampleSize);
      console.log(`SANMAR_RANDOM_SAMPLE=${randomSampleSize}: loading ${styles.length} style(s).`);
    }
    keepStyles = new Set(styles);
  }

  const { rows: epddRows } = await readCsvRows(epddPath, {
    keepRow(row) {
      if (!keepStyles) return true;
      return keepStyles.has(String(row["STYLE#"] || "").trim());
    },
  });

  let rows = epddRows;
  console.log(`Loaded ${rows.length} EPDD variant row(s).`);

  if (fs.existsSync(sdlPath)) {
    const merged = await mergeSdlByStreaming(rows, sdlPath);
    rows = merged.rows;
    const withFront = rows.filter((r) => /^https?:\/\//i.test(String(r.FRONT_MODEL_IMAGE_URL || ""))).length;
    console.log(
      `Merged SDL image URLs onto ${merged.hits} SKU(s); ${withFront} row(s) have a public FRONT_MODEL_IMAGE_URL.`,
    );
  } else {
    rows = rows.map((row) => resolveRowImageUrls(row));
    console.log(`No SDL file at ${sdlPath} — built image URLs from EPDD filenames.`);
  }

  const inventoryPath = resolveInventoryPath();
  if (inventoryPath) {
    const merged = await mergeInventoryByStreaming(rows, inventoryPath);
    rows = merged.rows;
    console.log(
      `Merged inventory from ${path.basename(inventoryPath)}: ${merged.inventoryRows} matching row(s), ` +
        `${merged.hits} product SKU(s) updated.`,
    );
  } else {
    const withQty = rows.filter((r) => extractQty(r) > 0).length;
    console.log(
      `No SanMar PI/DIP file under ${config.sanmar.dataDir} — using EPDD QTY ` +
        `(${withQty} of ${rows.length} row(s) have qty > 0).`,
    );
  }

  cachedRows = rows;
  cachedScopeKey = key;
  return rows;
}

export { resolveInventoryPath, inventoryJoinKey, toPublicImageUrl };

export async function fetchAllCategories() {
  const rows = await loadCatalogRows();
  const byName = new Map();
  for (const row of rows) {
    const name = String(row.CATEGORY_NAME || "").trim();
    if (!name) continue;
    if (!byName.has(name)) {
      byName.set(name, { category_uuid: name, category_name: name });
    }
  }
  return [...byName.values()];
}

export async function fetchProductsPage(offset = 0, limit = 20) {
  const rows = await loadCatalogRows();
  const styles = [...new Set(rows.map((r) => r["STYLE#"]).filter(Boolean))];
  const slice = styles.slice(offset, offset + limit);
  return {
    entities: slice.map((style) => ({
      style_number: style,
      rows: rows.filter((r) => r["STYLE#"] === style),
    })),
    totalResults: styles.length,
  };
}

export async function fetchProductDetail(styleNumber) {
  const rows = await loadCatalogRows();
  const styleRows = rows.filter((r) => r["STYLE#"] === String(styleNumber));
  if (styleRows.length === 0) {
    throw new Error(`Style ${styleNumber} not found in EPDD`);
  }
  return { style_number: styleNumber, rows: styleRows, listing: styleRows[0] };
}
