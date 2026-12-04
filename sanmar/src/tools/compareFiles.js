import fs from "node:fs";
import path from "node:path";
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

async function sampleStats(file, maxRows = 3000) {
  const rl = readline.createInterface({ input: fs.createReadStream(file), crlfDelay: Infinity });
  let cols = null;
  const rows = [];
  for await (const raw of rl) {
    const line = raw.replace(/^\uFEFF/, "");
    if (!cols) {
      cols = parseCsvLine(line);
      continue;
    }
    rows.push(parseCsvLine(line));
    if (rows.length >= maxRows) break;
  }
  rl.close();

  const idx = Object.fromEntries(cols.map((c, i) => [c, i]));
  const get = (r, c) => r[idx[c]] ?? "";

  const styles = new Map();
  for (const r of rows) {
    const style = get(r, "STYLE#");
    if (!styles.has(style)) styles.set(style, []);
    styles.get(style).push({
      key: get(r, "UNIQUE_KEY"),
      title: get(r, "PRODUCT_TITLE"),
      color: get(r, "COLOR_NAME"),
      size: get(r, "SIZE"),
      qty: cols.includes("QTY") ? get(r, "QTY") : null,
      piece: get(r, "PIECE_PRICE"),
      thumb: get(r, "THUMBNAIL_IMAGE"),
      productImg: get(r, "PRODUCT_IMAGE"),
      colorImg: get(r, "COLOR_PRODUCT_IMAGE"),
      frontModel: get(r, "FRONT_MODEL_IMAGE_URL") || "",
      backModel: get(r, "BACK_MODEL_IMAGE_URL") || get(r, "BACK_MODEL_IMAGE") || "",
      frontFlat: get(r, "FRONT_FLAT_IMAGE_URL") || get(r, "FRONT_FLAT_IMAGE") || "",
      invKey: get(r, "INVENTORY_KEY"),
      cat: get(r, "CATEGORY_NAME"),
      sub: get(r, "SUBCATEGORY_NAME"),
      mill: get(r, "MILL"),
      gtin: get(r, "GTIN"),
      status: get(r, "PRODUCT_STATUS"),
      weight: get(r, "PIECE_WEIGHT"),
      msrp: get(r, "MSRP"),
      pms: get(r, "PMS_COLOR"),
      mainframeColor: get(r, "SANMAR_MAINFRAME_COLOR"),
    });
  }

  let best = null;
  for (const [style, items] of styles) {
    const colors = [...new Set(items.map((i) => i.color))];
    const sizes = [...new Set(items.map((i) => i.size))];
    if (colors.length > 1 && sizes.length > 1 && (!best || items.length > best.items.length)) {
      best = { style, items, colors, sizes };
    }
  }

  return {
    file: path.basename(file),
    cols,
    colCount: cols.length,
    hasQty: cols.includes("QTY"),
    sampleStyle: best,
  };
}

const epdd = await sampleStats(dataFile("SanMar_EPDD.csv"));
const sdl = await sampleStats(dataFile("SanMar_SDL_N.csv"));

const onlyE = epdd.cols.filter((c) => !sdl.cols.includes(c));
const onlyS = sdl.cols.filter((c) => !epdd.cols.includes(c));

function summarize(s) {
  if (!s.sampleStyle) return null;
  const i0 = s.sampleStyle.items[0];
  return {
    style: s.sampleStyle.style,
    title: i0.title,
    rowCountInSample: s.sampleStyle.items.length,
    colors: s.sampleStyle.colors.slice(0, 10),
    sizes: s.sampleStyle.sizes.slice(0, 12),
    sampleVariants: s.sampleStyle.items.slice(0, 5).map((i) => ({
      UNIQUE_KEY: i.key,
      COLOR: i.color,
      SIZE: i.size,
      QTY: i.qty,
      PIECE_PRICE: i.piece,
      THUMBNAIL_IMAGE: i.thumb,
      COLOR_PRODUCT_IMAGE: i.colorImg,
      FRONT_MODEL_IMAGE_URL: i.frontModel,
      GTIN: i.gtin,
    })),
    metafieldish: {
      CATEGORY_NAME: i0.cat,
      SUBCATEGORY_NAME: i0.sub,
      MILL: i0.mill,
      PRODUCT_STATUS: i0.status,
      PIECE_WEIGHT: i0.weight,
      MSRP: i0.msrp,
      PMS_COLOR: i0.pms,
      SANMAR_MAINFRAME_COLOR: i0.mainframeColor,
      INVENTORY_KEY: i0.invKey,
    },
  };
}

console.log(
  JSON.stringify(
    {
      epdd: { colCount: epdd.colCount, hasQty: epdd.hasQty, onlyInEPDD: onlyE, example: summarize(epdd) },
      sdl: { colCount: sdl.colCount, hasQty: sdl.hasQty, onlyInSDL: onlyS, example: summarize(sdl) },
    },
    null,
    2,
  ),
);
