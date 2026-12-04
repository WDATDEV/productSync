/**
 * Checks the 4over grouping rules in app/.server/vendors/fourover/grouping.ts
 * against what the old sync actually produced (4over-sync/data/productFamilies.json,
 * mapping.json, fourOverProducts.csv). Run before trusting a 4over push:
 *
 *   npm run validate:fourover-rules
 */
import fs from "node:fs";
import path from "node:path";
import type { FourOverDetail } from "../app/.server/vendors/fourover/client";
import { optionGroupHandle, productDetailHandle } from "../app/.server/shopify/handles";
import { baseTitleOf, codePrefixOf, familyKeyOf, groupFourOverProducts, identityOf, slug } from "../app/.server/vendors/fourover/grouping";

const dataDir = path.join(process.cwd(), "4over-sync", "data");

interface LegacyFamily {
  familyKey: string;
  categoryUuids: string[];
  codePrefix: string;
  baseTitle: string;
  identity: Record<string, string>;
  optionGroups: FourOverDetail["product_option_groups"];
  members: { productUuid: string; productCode: string; sku: string; colorspecValue: string }[];
}

function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cur = "";
  let quoted = false;
  for (let i = 0; i < text.length; i += 1) {
    const c = text[i];
    if (quoted) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          cur += '"';
          i += 1;
        } else quoted = false;
      } else cur += c;
    } else if (c === '"') quoted = true;
    else if (c === ",") {
      row.push(cur);
      cur = "";
    } else if (c === "\n") {
      row.push(cur.replace(/\r$/, ""));
      rows.push(row);
      row = [];
      cur = "";
    } else cur += c;
  }
  return rows;
}

const pct = (ok: number, n: number) => `${ok}/${n} (${n ? ((ok / n) * 100).toFixed(1) : "0"}%)`;

function main() {
  const families: LegacyFamily[] = JSON.parse(fs.readFileSync(path.join(dataDir, "productFamilies.json"), "utf8"));
  const listings = new Map<string, string>();
  const csvPath = path.join(dataDir, "fourOverProducts.csv");
  if (fs.existsSync(csvPath)) {
    for (const r of parseCsv(fs.readFileSync(csvPath, "utf8").trimStart() /* strips the UTF-8 BOM too */).slice(1)) if (r.length > 2) listings.set(r[0], r[2]);
  }

  let skuOk = 0, skuN = 0, prefixOk = 0, prefixN = 0, idOk = 0, titleOk = 0, titleN = 0;
  const keyOwners = new Map<string, string>();
  const collisions: string[] = [];

  for (const f of families) {
    // identity — run the real rule on the family's option groups
    const detail = { product_option_groups: f.optionGroups ?? [] } as FourOverDetail;
    const identity = identityOf(detail);
    const same = JSON.stringify(Object.entries(identity).sort()) === JSON.stringify(Object.entries(f.identity ?? {}).sort());
    if (same) idOk += 1;

    // SKU — code, or code-slug(colorspec) when a product has several colorspecs
    const perProduct = new Map<string, number>();
    for (const m of f.members) perProduct.set(m.productUuid, (perProduct.get(m.productUuid) ?? 0) + 1);
    for (const m of f.members) {
      skuN += 1;
      const expected = (perProduct.get(m.productUuid) ?? 0) > 1 ? `${m.productCode}-${slug(m.colorspecValue)}` : m.productCode;
      if (expected === m.sku) skuOk += 1;
    }

    prefixN += 1;
    if (codePrefixOf(f.members[0].productCode) === f.codePrefix) prefixOk += 1;

    const description = listings.get(f.members[0].productUuid);
    if (description) {
      titleN += 1;
      if (baseTitleOf(description) === f.baseTitle) titleOk += 1;
    }

    // Two legacy families must not collapse into one new family key.
    const key = familyKeyOf(f.categoryUuids[0], f.codePrefix, f.identity ?? {});
    const owner = keyOwners.get(key);
    if (owner) collisions.push(`${owner} + ${f.familyKey}`);
    else keyOwners.set(key, f.familyKey);
  }

  // Metaobjects: run the real grouping on each legacy family and check that the
  // option_group / product_detail handles it would upsert are ones the old sync created.
  const legacyMapping = JSON.parse(fs.readFileSync(path.join(dataDir, "mapping.json"), "utf8")) as { metaobjects?: Record<string, string> };
  const knownHandles = new Set(Object.keys(legacyMapping.metaobjects ?? {}));
  let groupOk = 0, groupN = 0, detailOk = 0, detailN = 0;
  const groupMisses = new Map<string, number>();
  for (const f of families) {
    const m = f.members[0];
    const detail = {
      product_uuid: m.productUuid,
      product_code: m.productCode,
      product_description: f.baseTitle,
      categories: [{ category_uuid: f.categoryUuids[0], category_name: "x" }],
      product_option_groups: f.optionGroups ?? [],
    } as unknown as FourOverDetail;
    const [family] = groupFourOverProducts([{ detail, prices: [] }]).families;
    for (const g of family.optionGroups) {
      groupN += 1;
      if (knownHandles.has(optionGroupHandle(g.name, g.values))) groupOk += 1;
      else groupMisses.set(g.name, (groupMisses.get(g.name) ?? 0) + 1);
    }
    for (const d of family.details) {
      detailN += 1;
      if (knownHandles.has(productDetailHandle(d.label, d.value))) detailOk += 1;
    }
  }
  const topMisses = [...groupMisses].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([n, c]) => `${n} ${c}`).join(", ");

  console.log(`families checked        ${families.length}`);
  console.log(`option_group handles    ${pct(groupOk, groupN)}   (misses by group: ${topMisses || "none"})`);
  console.log(`product_detail handles  ${pct(detailOk, detailN)}`);
  console.log(`SKU rule                ${pct(skuOk, skuN)}`);
  console.log(`code prefix rule        ${pct(prefixOk, prefixN)}`);
  console.log(`identity rule           ${pct(idOk, families.length)}`);
  console.log(`base title rule         ${pct(titleOk, titleN)}   (titles are only used for NEW products)`);
  console.log(`family key collisions   ${collisions.length}${collisions.length ? ` e.g. ${collisions.slice(0, 3).join("; ")}` : ""}`);
  if (skuOk !== skuN || prefixOk !== prefixN || collisions.length) process.exitCode = 1;
}

main();
