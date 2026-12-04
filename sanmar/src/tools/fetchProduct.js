import fs from "node:fs";
import readline from "node:readline";
import { dataFile } from "./paths.js";

function parseCsvLine(line) {
  const cells = [];
  let cur = "";
  let q = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (q && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else q = !q;
    } else if (ch === "," && !q) {
      cells.push(cur);
      cur = "";
    } else cur += ch;
  }
  cells.push(cur);
  return cells;
}

const STYLE = process.argv[2] || "1717";
const EPDD = dataFile("SanMar_EPDD.csv");
const SDL = dataFile("SanMar_SDL_N.csv");

async function loadStyle(file, style) {
  const rl = readline.createInterface({ input: fs.createReadStream(file), crlfDelay: Infinity });
  let cols = null;
  const rows = [];
  for await (const raw of rl) {
    const line = raw.replace(/^\uFEFF/, "");
    if (!cols) {
      cols = parseCsvLine(line);
      continue;
    }
    const values = parseCsvLine(line);
    const obj = Object.fromEntries(cols.map((c, i) => [c, values[i] ?? ""]));
    if (obj["STYLE#"] === style) rows.push(obj);
  }
  rl.close();
  return { cols, rows };
}

const epdd = await loadStyle(EPDD, STYLE);
const sdl = await loadStyle(SDL, STYLE);

if (!epdd.rows.length) {
  console.error(`Style ${STYLE} not found in EPDD`);
  process.exit(1);
}

const first = epdd.rows[0];
const colors = [...new Set(epdd.rows.map((r) => r.COLOR_NAME))];
const sizes = [...new Set(epdd.rows.map((r) => r.SIZE))];

// Prefer SDL image URLs when available, keyed by UNIQUE_KEY
const sdlByKey = new Map(sdl.rows.map((r) => [r.UNIQUE_KEY, r]));

const variants = epdd.rows.map((r) => {
  const s = sdlByKey.get(r.UNIQUE_KEY) || {};
  return {
    sku: r.UNIQUE_KEY,
    color: r.COLOR_NAME,
    size: r.SIZE,
    qty: Number(r.QTY || 0),
    price: r.PIECE_PRICE,
    gtin: r.GTIN,
    images: {
      thumbnail: r.THUMBNAIL_IMAGE || s.THUMBNAIL_IMAGE,
      colorProduct: r.COLOR_PRODUCT_IMAGE || s.COLOR_PRODUCT_IMAGE,
      frontModelUrl: s.FRONT_MODEL_IMAGE_URL || r.FRONT_MODEL_IMAGE_URL,
      backModelUrl: s.BACK_MODEL_IMAGE_URL || r.BACK_MODEL_IMAGE,
      frontFlatUrl: s.FRONT_FLAT_IMAGE_URL || r.FRONT_FLAT_IMAGE,
      backFlatUrl: s.BACK_FLAT_IMAGE_URL || r.BACK_FLAT_IMAGE,
      colorSwatch: r.COLOR_SWATCH_IMAGE || s.COLOR_SWATCH_IMAGE,
    },
  };
});

const product = {
  style: STYLE,
  title: first.PRODUCT_TITLE,
  description: first.PRODUCT_DESCRIPTION?.slice(0, 280) + (first.PRODUCT_DESCRIPTION?.length > 280 ? "…" : ""),
  brand: first.MILL,
  category: first.CATEGORY_NAME?.trim(),
  subcategory: first.SUBCATEGORY_NAME?.trim(),
  status: first.PRODUCT_STATUS,
  optionAxes: { Color: colors.length, Size: sizes.length },
  colors,
  sizes,
  variantCount: variants.length,
  inventoryTotal: variants.reduce((n, v) => n + v.qty, 0),
  metafields: {
    style_number: STYLE,
    mill: first.MILL,
    category_name: first.CATEGORY_NAME?.trim(),
    subcategory_name: first.SUBCATEGORY_NAME?.trim(),
    product_status: first.PRODUCT_STATUS,
    piece_weight: first.PIECE_WEIGHT,
    msrp: first.MSRP,
    inventory_key_prefix: first.INVENTORY_KEY,
    companion_styles: first.COMPANION_STYLES || first.COMPANION_STYLE || "",
  },
  // show a few variants across colors, not only first color
  sampleVariants: [
    ...variants.filter((v) => v.color === colors[0]).slice(0, 3),
    ...variants.filter((v) => v.color === colors[1]).slice(0, 2),
  ],
};

console.log(JSON.stringify(product, null, 2));
console.log(`\nFetched style ${STYLE}: ${variants.length} variants (${colors.length} colors × sizes), inventory total ${product.inventoryTotal}`);
