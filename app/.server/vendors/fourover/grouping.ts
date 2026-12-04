/**
 * 4over products -> CatalogFamily. Pure functions, no I/O.
 *
 * These rules were reverse-engineered from the families already synced to
 * Shopify (4over-sync/data/productFamilies.json + mapping.json) and validated
 * against them — see scripts/validate-fourover-rules.ts:
 *   - family   = one category × code prefix × identity (Stock/Coating/… singletons)
 *   - variants = Size × Colorspec;  SKU = code, or code-{slug(colorspec)} when a
 *                product has several colorspecs (17,407 / 17,407 SKUs match)
 *   - code prefix = product code minus its trailing -WxH size (1,527 / 1,527 match)
 *   - identity    = Stock/Coating/Lamination/Spot UV/Majestic/Category groups, multi-values joined " / " (1,526 / 1,527)
 */
import crypto from "node:crypto";
import { isMeaningfulValue, type CatalogFamily, type CatalogVariant } from "../../domain/catalog";
import type { FourOverBasePrice, FourOverDetail, FourOverOptionGroup } from "./client";

export interface FourOverProduct {
  detail: FourOverDetail;
  prices: FourOverBasePrice[];
}

export interface GroupingWarning {
  type: string;
  message: string;
}

/**
 * Which 4over option groups become `option_group` metaobjects, matching what the
 * old sync wrote (checked against the 2,279 handles in 4over-sync/data/mapping.json):
 *   - every group except size-like ones (Size, Runsize, Product Size, Shirt Size …)
 *     and Turn Around Time. Colorspec IS included, even though it is also a variant option;
 *   - values sorted (plain JS sort) — the handle hashes the sorted list;
 *   - groups with no meaningful value ("N/A", "NA") are left out.
 */
export const isOptionGroupMetaobject = (name: string) => !/size/i.test(name) && name.trim().toLowerCase() !== "turn around time";

export function finalizeOptionGroups(groups: Map<string, string[]>): { name: string; values: string[] }[] {
  return [...groups.entries()]
    .map(([name, values]) => ({ name, values: values.filter(isMeaningfulValue).sort() }))
    .filter((g) => g.values.length > 0);
}

/** Single-valued option groups that define a family's identity, in display order. */
const IDENTITY_GROUPS: { groups: string[]; key: string; label: string; metafield: string }[] = [
  { groups: ["stock"], key: "stock", label: "Stock", metafield: "stock" },
  { groups: ["coating"], key: "coating", label: "Coating", metafield: "coating" },
  { groups: ["lamination"], key: "lamination", label: "Lamination", metafield: "lamination" },
  { groups: ["spot uv sides", "raised spot uv side"], key: "spotUv", label: "Spot UV", metafield: "spot_uv" },
  { groups: ["majestic type"], key: "majesticType", label: "Majestic Type", metafield: "majestic_type" },
  { groups: ["product category"], key: "productCategory", label: "Product Category", metafield: "product_category" },
];

const SIZE_SUFFIX = /-(\d+(?:\.\d+)?)X(\d+(?:\.\d+)?)$/i;

export const slug = (value: string) =>
  value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");

export const codePrefixOf = (code: string) => code.replace(SIZE_SUFFIX, "");

export function baseTitleOf(description: string): string {
  let t = description.replace(/\s+/g, " ").trim();
  t = t.replace(/\s*-\s*\d+(?:\.\d+)?\s*X\s*\d+(?:\.\d+)?\s*$/i, "");
  t = t.replace(/-\d+(?:\.\d+)?X\d+(?:\.\d+)?$/i, "");
  t = t.replace(/\d+(?:\.\d+)?"\s*[xX]\s*\d+(?:\.\d+)?"\s*/, "");
  t = t.replace(/^-\s*/, "");
  t = t.replace(/\s+with no coating\s*$/i, "");
  return t.trim();
}

const groupName = (g: FourOverOptionGroup) => g.product_option_group_name.trim();
const optionNames = (g: FourOverOptionGroup) => [...new Set(g.options.map((o) => o.option_name.trim()).filter(Boolean))];
const findGroup = (detail: FourOverDetail, name: string) =>
  detail.product_option_groups.find((g) => groupName(g).toLowerCase() === name);

/** Identity = the family-defining option groups; several values are joined with " / " (as the old sync did). */
export function identityOf(detail: FourOverDetail): Record<string, string> {
  const identity: Record<string, string> = {};
  for (const { groups, key } of IDENTITY_GROUPS) {
    const g = groups.map((name) => findGroup(detail, name)).find(Boolean);
    if (!g) continue;
    const values = optionNames(g).filter(isMeaningfulValue);
    if (values.length > 0) identity[key] = values.join(" / ");
  }
  return identity;
}

function sizeOf(detail: FourOverDetail, warnings: GroupingWarning[]): string {
  const g = findGroup(detail, "size");
  const values = g ? optionNames(g) : [];
  if (values.length > 0) return values[0];
  const match = detail.product_code.match(SIZE_SUFFIX);
  warnings.push({ type: "size-extraction", message: `${detail.product_code}: no Size option group found` });
  return match ? `${match[1]}" x ${match[2]}"` : "One Size";
}

function lowestRunsizePrice(prices: FourOverBasePrice[]) {
  return [...prices]
    .filter((p) => Number.isFinite(Number(p.product_baseprice)))
    .sort((a, b) => Number(a.runsize ?? Infinity) - Number(b.runsize ?? Infinity))[0];
}

/** Price for one colorspec at the lowest runsize; falls back to the product's cheapest price. */
function priceFor(prices: FourOverBasePrice[], colorspec: { uuid: string; name: string }, code: string, warnings: GroupingWarning[]) {
  const matching = prices.filter((p) => p.colorspec_uuid === colorspec.uuid || p.colorspec?.trim() === colorspec.name);
  const hit = lowestRunsizePrice(matching);
  if (hit) return Number(hit.product_baseprice).toFixed(2);
  const cheapest = [...prices].map((p) => Number(p.product_baseprice)).filter(Number.isFinite).sort((a, b) => a - b)[0];
  warnings.push({
    type: "colorspec-price-missing",
    message: `${code}: no price for colorspec "${colorspec.name}" — using cheapest ${cheapest ?? 0}`,
  });
  return (cheapest ?? 0).toFixed(2);
}

/** Stable key for a new family: category × prefix × identity. Legacy keys are reconciled separately. */
export function familyKeyOf(categoryUuid: string, codePrefix: string, identity: Record<string, string>) {
  const basis = JSON.stringify([categoryUuid, codePrefix, Object.entries(identity).sort()]);
  return `fam_${crypto.createHash("sha1").update(basis).digest("hex").slice(0, 16)}`;
}

interface Draft {
  familyKey: string;
  category: { key: string; name: string };
  codePrefix: string;
  identity: Record<string, string>;
  baseTitle: string;
  optionGroups: Map<string, string[]>;
  variants: CatalogVariant[];
  codes: Set<string>;
  usedCombos: Set<string>;
}

export function groupFourOverProducts(products: FourOverProduct[]): { families: CatalogFamily[]; warnings: GroupingWarning[] } {
  const warnings: GroupingWarning[] = [];
  const drafts = new Map<string, Draft>();

  for (const { detail, prices } of products) {
    const code = detail.product_code?.trim();
    if (!code || !detail.product_uuid) continue;
    const codePrefix = codePrefixOf(code);
    const identity = identityOf(detail);
    const size = sizeOf(detail, warnings);
    const colorspecGroup = findGroup(detail, "colorspec");
    const colorspecs = (colorspecGroup?.options ?? [])
      .map((o) => ({ uuid: o.option_uuid, name: o.option_name.trim() }))
      .filter((c, i, all) => c.name && all.findIndex((x) => x.name === c.name) === i);
    if (colorspecs.length === 0) colorspecs.push({ uuid: "", name: "Standard" });

    // A product listed in two categories becomes two Shopify products (as before).
    for (const category of detail.categories ?? []) {
      const familyKey = familyKeyOf(category.category_uuid, codePrefix, identity);
      let draft = drafts.get(familyKey);
      if (!draft) {
        draft = {
          familyKey,
          category: { key: category.category_uuid, name: category.category_name.trim() },
          codePrefix,
          identity,
          baseTitle: baseTitleOf(detail.product_description || code),
          optionGroups: new Map(),
          variants: [],
          codes: new Set([codePrefix]),
          usedCombos: new Set(),
        };
        drafts.set(familyKey, draft);
      }
      draft.codes.add(code);

      for (const group of detail.product_option_groups ?? []) {
        const name = groupName(group);
        if (!isOptionGroupMetaobject(name)) continue;
        const existing = draft.optionGroups.get(name) ?? [];
        for (const value of optionNames(group)) if (!existing.includes(value)) existing.push(value);
        draft.optionGroups.set(name, existing);
      }

      for (const colorspec of colorspecs) {
        let sizeValue = size;
        if (draft.usedCombos.has(`${sizeValue}::${colorspec.name}`)) {
          warnings.push({ type: "duplicate-size-value", message: `${code}: "${size}" already used in family — disambiguated` });
          sizeValue = `${size} (${code})`;
        }
        draft.usedCombos.add(`${sizeValue}::${colorspec.name}`);
        draft.variants.push({
          key: `${category.category_uuid}/${detail.product_uuid}::${colorspec.name}`,
          sku: colorspecs.length > 1 ? `${code}-${slug(colorspec.name)}` : code,
          price: priceFor(prices, colorspec, code, warnings),
          optionValues: [sizeValue, colorspec.name],
          quantity: null,
        });
      }
    }
  }

  // Disambiguate titles shared by several families, matching the live format:
  //   "16PT Hang Tags with Akuafoil uncoated — No Coating · 16PT C2S (16PT-HTAKFO)"
  const titleCounts = new Map<string, number>();
  for (const d of drafts.values()) titleCounts.set(d.baseTitle, (titleCounts.get(d.baseTitle) ?? 0) + 1);

  const families = [...drafts.values()].map((d): CatalogFamily => {
    const qualifiers = [d.identity.coating, d.identity.stock].filter(Boolean).join(" · ");
    const title =
      (titleCounts.get(d.baseTitle) ?? 0) > 1 ? `${d.baseTitle} — ${qualifiers ? `${qualifiers} ` : ""}(${d.codePrefix})` : d.baseTitle;
    const identityEntries = IDENTITY_GROUPS.filter(({ key }) => d.identity[key]);
    return {
      vendor: "fourover",
      familyKey: d.familyKey,
      title,
      descriptionHtml: "",
      vendorName: "4over",
      productType: d.category.name,
      tags: [d.codePrefix],
      category: d.category,
      options: ["Size", "Colorspec"],
      variants: d.variants,
      images: [],
      metafields: [
        ...identityEntries.map(({ key, metafield }) => ({ key: metafield, type: "single_line_text_field" as const, value: d.identity[key] })),
        { key: "code_prefix", type: "single_line_text_field", value: d.codePrefix },
      ],
      details: [
        ...identityEntries.map(({ key, label }) => ({ label, value: d.identity[key] })),
        { label: "Code Prefix", value: d.codePrefix },
      ],
      optionGroups: finalizeOptionGroups(d.optionGroups),
      files: [],
      inventoryTracked: false,
      codes: [...d.codes],
    };
  });

  return { families, warnings };
}
