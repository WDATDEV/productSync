import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { buildProductCatalog } from "./buildProductCatalog.js";
import {
  attachOneColorImage,
  collectBadImageIds,
  getProduct,
} from "../clients/shopifyProducts.js";
import { getMapping } from "../store/mappingStore.js";
import { clearCatalogCache } from "../clients/sanmarClient.js";
import { rateLimitConfig } from "../config/rateLimitConfig.js";
import { colorSwatchCandidates } from "../domain/images.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, "..", "..");
const CHECKPOINT_PATH = path.join(ROOT, "data", "variantImageCheckpoint.json");
const CSV_PATH = path.join(ROOT, "exports", "sanmar-variant-images.csv");

const CSV_COLUMNS = [
  "shopify_product_id",
  "shopify_variant_id",
  "title",
  "sku",
  "color",
  "size",
  "price",
  "qty",
  "style_number",
  "family_key",
  "image_status",
  "image_id",
];

const {
  maxFamiliesPerRun: MAX_FAMILIES_PER_RUN,
  skipFamiliesPerRun: SKIP_FAMILIES_PER_RUN,
} = rateLimitConfig.productSync;

function capMembers(members, max = 100) {
  if (members.length <= max) return members;
  return members.slice(0, max);
}

function escapeCsvCell(value) {
  const text = value == null ? "" : String(value);
  if (/[",\r\n]/.test(text)) return `"${text.replace(/"/g, '""')}"`;
  return text;
}

function loadCheckpoint() {
  if (!fs.existsSync(CHECKPOINT_PATH)) return null;
  try {
    return JSON.parse(fs.readFileSync(CHECKPOINT_PATH, "utf8"));
  } catch {
    return null;
  }
}

function saveCheckpoint(checkpoint) {
  fs.mkdirSync(path.dirname(CHECKPOINT_PATH), { recursive: true });
  fs.writeFileSync(
    CHECKPOINT_PATH,
    JSON.stringify({ ...checkpoint, updatedAt: new Date().toISOString() }, null, 2),
    "utf8",
  );
}

function loadCsvRows() {
  if (!fs.existsSync(CSV_PATH)) return [];
  const text = fs.readFileSync(CSV_PATH, "utf8").replace(/^\uFEFF/, "");
  const lines = text.split(/\r?\n/).filter(Boolean);
  if (lines.length < 2) return [];
  const header = lines[0].split(",");
  const skuIdx = header.indexOf("sku");
  return lines.slice(1).map((line) => {
    const cells = [];
    let cur = "";
    let q = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"') q = !q;
      else if (ch === "," && !q) {
        cells.push(cur);
        cur = "";
      } else cur += ch;
    }
    cells.push(cur);
    const row = {};
    header.forEach((key, i) => {
      row[key] = cells[i] ?? "";
    });
    row._sku = skuIdx >= 0 ? cells[skuIdx] : row.sku;
    return row;
  });
}

function writeCsv(rows) {
  const lines = [CSV_COLUMNS.join(",")];
  for (const p of rows) {
    lines.push(
      [
        p.shopify_product_id,
        p.shopify_variant_id,
        p.title,
        p.sku,
        p.color,
        p.size,
        p.price,
        p.qty,
        p.style_number,
        p.family_key,
        p.image_status,
        p.image_id,
      ]
        .map(escapeCsvCell)
        .join(","),
    );
  }
  fs.mkdirSync(path.dirname(CSV_PATH), { recursive: true });
  fs.writeFileSync(CSV_PATH, `\uFEFF${lines.join("\r\n")}\r\n`, "utf8");
}

function upsertRows(allRows, incoming) {
  const bySku = new Map(allRows.map((r) => [String(r.sku || r._sku || ""), r]));
  for (const row of incoming) {
    bySku.set(String(row.sku), row);
  }
  return [...bySku.values()];
}

export async function syncVariantImages() {
  const { families } = await buildProductCatalog();
  clearCatalogCache();

  const mapped = getMapping().families || {};
  let candidates = families.filter((f) => mapped[f.familyKey]?.shopifyProductId);
  const retryGaps = process.argv.includes("--retry-gaps") || process.env.SANMAR_RETRY_GAPS === "1";
  const csvSnapshot = loadCsvRows();
  const csvBySku = new Map(csvSnapshot.map((r) => [String(r.sku || r._sku || ""), r]));
  const gapColorsByFamily = new Map();

  function markGap(familyKey, colorValue) {
    if (!familyKey || !colorValue) return;
    if (!gapColorsByFamily.has(familyKey)) gapColorsByFamily.set(familyKey, new Set());
    gapColorsByFamily.get(familyKey).add(colorValue);
  }

  if (retryGaps) {
    for (const row of csvSnapshot) {
      const status = String(row.image_status || "").toLowerCase();
      const imageId = String(row.image_id || "").trim();
      const variantId = String(row.shopify_variant_id || "").trim();
      if (!variantId) continue;
      if (status === "pending" || (status === "skipped" && !imageId)) {
        markGap(row.family_key, row.color);
      }
    }
    candidates = candidates.filter((f) => gapColorsByFamily.has(f.familyKey));
    console.log(
      `Retry skipped/missed images: ${candidates.length} style(s), ${
        [...gapColorsByFamily.values()].reduce((n, set) => n + set.size, 0)
      } color(s).`,
    );
  } else {
    const pendingFamilies = new Set(
      csvSnapshot
        .filter((r) => String(r.image_status || "").toLowerCase() === "pending")
        .map((r) => r.family_key)
        .filter(Boolean),
    );
    if (pendingFamilies.size > 0) {
      candidates = candidates.filter((f) => pendingFamilies.has(f.familyKey));
      console.log(`Resuming ${candidates.length} style(s) that still have pending variant rows.`);
    }
  }
  const checkpoint = loadCheckpoint();
  const envSkip = SKIP_FAMILIES_PER_RUN || 0;
  let startIndex = envSkip;
  if (!retryGaps && checkpoint?.familyKey) {
    const idx = candidates.findIndex((f) => f.familyKey === checkpoint.familyKey);
    if (idx >= 0) startIndex = Math.max(startIndex, idx);
  }

  const sliceEnd =
    MAX_FAMILIES_PER_RUN == null ? candidates.length : Math.min(candidates.length, startIndex + MAX_FAMILIES_PER_RUN);
  const slice = candidates.slice(startIndex, sliceEnd);

  console.log(
    `Variant images: ${slice.length} style(s) from index ${startIndex} of ${candidates.length}` +
      (checkpoint?.familyKey
        ? ` — resume ${checkpoint.familyKey} after color ${checkpoint.colorValue || "(start)"} sku ${checkpoint.sku || ""}`
        : "") +
      `. CSV: ${CSV_PATH}`,
  );

  let csvRows = loadCsvRows();
  let done = 0;

  for (let i = 0; i < slice.length; i++) {
    const family = slice[i];
    const familyIndex = startIndex + i;
    const shopifyProductId = mapped[family.familyKey].shopifyProductId;
    const members = retryGaps ? family.members || [] : capMembers(family.members || []);
    const resumeColor =
      !retryGaps && checkpoint?.familyKey === family.familyKey ? String(checkpoint.colorValue || "") : "";
    const gapColors = retryGaps ? gapColorsByFamily.get(family.familyKey) : null;

    try {
      const product = await getProduct(shopifyProductId);
      const byOptions = new Map();
      for (const v of product.variants || []) {
        byOptions.set(`${v.option1}::${v.option2 ?? ""}`, v);
      }
      const bySku = new Map((product.variants || []).map((v) => [String(v.sku || ""), v]));
      for (const member of members) {
        const live =
          bySku.get(String(member.sku || "")) ||
          byOptions.get(`${member.colorValue}::${member.sizeValue}`);
        member.variantId = live?.id;
      }

      const pendingMembers = gapColors
        ? members.filter((m) => gapColors.has(m.colorValue))
        : members;
      const pendingRows = pendingMembers.map((m) => ({
        shopify_product_id: shopifyProductId,
        shopify_variant_id: m.variantId || "",
        title: family.title,
        sku: m.sku,
        color: m.colorValue,
        size: m.sizeValue,
        price: m.price ?? "",
        qty: m.qty ?? 0,
        style_number: family.styleNumber,
        family_key: family.familyKey,
        image_status: "pending",
        image_id: "",
      }));
      if (pendingRows.length) {
        csvRows = upsertRows(csvRows, pendingRows);
        writeCsv(csvRows);
      }

      const swatches = [...(family.colorSwatches || [])];
      if (gapColors) {
        const have = new Set(swatches.map((s) => s.colorValue));
        for (const colorValue of gapColors) {
          if (have.has(colorValue)) continue;
          const member = members.find((m) => m.colorValue === colorValue);
          const candidates = colorSwatchCandidates(member?.images || {});
          if (!candidates.length) continue;
          swatches.push({
            colorValue,
            colorName: member?.colorName || colorValue,
            src: candidates[0],
            candidates,
          });
        }
      }
      let started = !resumeColor;
      const badImageIds = await collectBadImageIds(product);
      let attached = 0;
      let skipped = 0;

      for (const swatch of swatches) {
        const colorValue = String(swatch.colorValue || "").trim();
        if (gapColors && !gapColors.has(colorValue)) continue;
        if (!started) {
          if (colorValue === resumeColor) started = true;
          continue;
        }

        const colorMembersForForce = members.filter((m) => m.colorValue === colorValue);
        const colorRows = colorMembersForForce.map((m) => csvBySku.get(String(m.sku || "")));
        const liveAlreadyHasImage = colorMembersForForce.some((m) => {
          const live = bySku.get(String(m.sku || "")) || byOptions.get(`${m.colorValue}::${m.sizeValue}`);
          return Boolean(live?.image_id);
        });
        const force = Boolean(
          retryGaps &&
            !liveAlreadyHasImage &&
            colorRows.some((row) => !row || !String(row.image_id || "").trim()),
        );
        const result = await attachOneColorImage(shopifyProductId, product, swatch, badImageIds, {
          force,
        });
        if (result.status === "attached") attached += 1;
        else skipped += 1;

        const colorMembers = members.filter((m) => m.colorValue === colorValue);
        const updated = colorMembers.map((m) => ({
          shopify_product_id: shopifyProductId,
          shopify_variant_id: m.variantId || "",
          title: family.title,
          sku: m.sku,
          color: m.colorValue,
          size: m.sizeValue,
          price: m.price ?? "",
          qty: m.qty ?? 0,
          style_number: family.styleNumber,
          family_key: family.familyKey,
          image_status: result.status,
          image_id: result.imageId || "",
        }));
        csvRows = upsertRows(csvRows, updated);
        writeCsv(csvRows);
        saveCheckpoint({
          familyKey: family.familyKey,
          familyIndex,
          colorValue,
          sku: colorMembers[0]?.sku || "",
          shopifyProductId,
          title: family.title,
        });
        console.log(
          `  ${family.styleNumber} color "${colorValue}" ${result.status}` +
            ` (${colorMembers.length} variant(s))`,
        );
      }

      done += 1;
      console.log(
        `[${familyIndex + 1}/${candidates.length}] ${family.title} — attached ${attached}, skipped ${skipped}`,
      );
    } catch (error) {
      done += 1;
      console.warn(`[${familyIndex + 1}/${candidates.length}] ${family.title}: ${error.message}`);
      saveCheckpoint({
        familyKey: family.familyKey,
        familyIndex,
        colorValue: resumeColor,
        sku: checkpoint?.sku || "",
        shopifyProductId,
        title: family.title,
        error: error.message,
      });
    }
  }

  if (slice.length && startIndex + slice.length >= candidates.length) {
    saveCheckpoint({
      familyKey: "",
      familyIndex: candidates.length,
      colorValue: "",
      sku: "",
      done: true,
    });
  }

  console.log(`Variant image sync complete. Wrote ${csvRows.length} variant row(s) to ${CSV_PATH}`);
}

syncVariantImages().catch((error) => {
  console.error("Variant image sync failed:", error.message);
  process.exit(1);
});
