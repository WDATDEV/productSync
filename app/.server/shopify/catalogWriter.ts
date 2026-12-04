/**
 * The ONE Shopify write path for every vendor: CatalogFamily -> Shopify product.
 *
 * Safety rules (these protect the ~2,800 products already in the store):
 *  - Existing products are found through VendorMapping, then by SKU; never re-created.
 *  - A product already owned by another family is a conflict and is skipped.
 *  - An update that would delete more than half of a product's variants is
 *    skipped unless the job runs with `force`.
 *  - Title/description are only written on create, or with `overwriteContent`.
 *  - Collections, tags, media and unrelated metafields are never removed.
 */
import type { VendorId } from "../../shared/vendors";
import type { CatalogFamily, CatalogVariant } from "../domain/catalog";
import { mappingRepository } from "../repositories/mappingRepository";
import { ensureCollection } from "./collections";
import { ensureFiles } from "./files";
import { filterUsableImages } from "./images";
import { setAvailableQuantities } from "./inventory";
import { writeProductMetafields } from "./metaobjects";
import { appendVariantMedia, findProductIdsBySku, getLiveProduct, productSet, type LiveProduct } from "./products";
import { sanitizeDescription } from "../security/html";
import { publishToOnlineStore, type StoreContext } from "./storeContext";
import { toGid } from "./transport";

export type WriteAction = "created" | "updated" | "unchanged" | "skipped" | "failed";

export interface WriteOptions {
  dryRun: boolean;
  force: boolean;
  overwriteContent: boolean;
}

export interface WriteResult {
  action: WriteAction;
  productId: string | null;
  collectionId: string | null;
  message: string;
  warnings: string[];
}

const MAX_VARIANTS = 2048;

type Target =
  | { kind: "existing"; product: LiveProduct; syncedHash: string | null; adopted: boolean }
  | { kind: "new" }
  | { kind: "conflict"; reason: string };

async function resolveTarget(ctx: StoreContext, vendor: VendorId, family: CatalogFamily): Promise<Target> {
  const mapped = await mappingRepository.get(ctx.shop, vendor, "product", family.familyKey);
  if (mapped) {
    const product = await getLiveProduct(ctx, toGid("Product", mapped.shopifyId));
    if (product) return { kind: "existing", product, syncedHash: mapped.syncedHash, adopted: false };
    // Deleted in Shopify: forget the stale mapping and fall through to SKU adoption / create.
    await mappingRepository.deleteProduct(ctx.shop, vendor, family.familyKey);
  }

  const owners = await findProductIdsBySku(ctx, family.variants.map((v) => v.sku));
  if (owners.size > 1) {
    return { kind: "conflict", reason: `its SKUs are spread across ${owners.size} Shopify products` };
  }
  if (owners.size === 1) {
    const [productId] = [...owners];
    const otherFamily = await mappingRepository.findFamilyByProduct(ctx.shop, vendor, productId);
    if (otherFamily && otherFamily !== family.familyKey) {
      return { kind: "conflict", reason: `Shopify product is already linked to ${otherFamily}` };
    }
    const product = await getLiveProduct(ctx, productId);
    if (product) return { kind: "existing", product, syncedHash: null, adopted: true };
  }
  return { kind: "new" };
}

/** Drop duplicate option combinations (Shopify rejects them) and cap at 2048 variants. */
function normalizeVariants(family: CatalogFamily, warnings: string[]): CatalogVariant[] {
  const seen = new Set<string>();
  const out: CatalogVariant[] = [];
  for (const variant of family.variants) {
    const combo = variant.optionValues.join("\u0000");
    if (seen.has(combo)) {
      warnings.push(`duplicate option combination dropped: ${variant.optionValues.join(" / ")} (${variant.sku})`);
      continue;
    }
    seen.add(combo);
    out.push(variant);
  }
  if (out.length > MAX_VARIANTS) {
    warnings.push(`truncated to ${MAX_VARIANTS} of ${out.length} variants (Shopify limit)`);
    return out.slice(0, MAX_VARIANTS);
  }
  return out;
}

function matchLiveVariants(family: CatalogFamily, variants: CatalogVariant[], live: LiveProduct | null) {
  const bySku = new Map<string, string>();
  const byOptions = new Map<string, string>();
  for (const v of live?.variants ?? []) {
    if (v.sku) bySku.set(v.sku, v.id);
    const values = family.options.map((name) => v.selectedOptions.find((o) => o.name === name)?.value ?? "");
    byOptions.set(values.join("\u0000"), v.id);
  }
  const ids = new Map<string, string>();
  for (const variant of variants) {
    const id = bySku.get(variant.sku) ?? byOptions.get(variant.optionValues.join("\u0000"));
    if (id) ids.set(variant.key, id);
  }
  return ids;
}

type FileInput = { originalSource: string; alt: string; contentType: "IMAGE" };

function buildInput(
  family: CatalogFamily,
  variants: CatalogVariant[],
  live: LiveProduct | null,
  liveIds: Map<string, string>,
  opts: WriteOptions,
  variantFiles: Map<string, FileInput>,
) {
  const productOptions = family.options.map((name, index) => {
    const values = [...new Set(variants.map((v) => v.optionValues[index]))];
    const existing = live?.options.find((o) => o.name === name);
    return {
      ...(existing ? { id: existing.id } : {}),
      name,
      position: index + 1,
      values: values.map((value) => ({ name: value })),
    };
  });

  const variantInputs = variants.map((variant) => ({
    ...(liveIds.has(variant.key) ? { id: liveIds.get(variant.key) } : {}),
    optionValues: family.options.map((optionName, i) => ({ optionName, name: variant.optionValues[i] })),
    sku: variant.sku,
    price: variant.price,
    inventoryPolicy: "DENY",
    inventoryItem: {
      tracked: family.inventoryTracked,
      ...(variant.weightLb ? { measurement: { weight: { value: variant.weightLb, unit: "POUNDS" } } } : {}),
    },
    ...(variant.barcode ? { barcodes: [{ type: "GTIN", value: variant.barcode }] } : {}),
    // Only on create: the same file must also be in the product's `files` list.
    ...(variantFiles.has(variant.key) ? { file: variantFiles.get(variant.key) } : {}),
  }));

  const input: Record<string, unknown> = {
    vendor: family.vendorName,
    productType: family.productType,
    productOptions,
    variants: variantInputs,
  };
  if (!live || opts.overwriteContent) {
    input.title = family.title;
    input.descriptionHtml = sanitizeDescription(family.descriptionHtml);
  }
  if (!live) {
    input.status = "ACTIVE";
    input.tags = family.tags;
  }
  return input;
}

export async function writeFamily(
  ctx: StoreContext,
  family: CatalogFamily,
  hash: string,
  opts: WriteOptions,
): Promise<WriteResult> {
  const vendor = family.vendor;
  const warnings: string[] = [];
  const result = (action: WriteAction, productId: string | null, message: string, collectionId: string | null = null): WriteResult => ({
    action,
    productId,
    collectionId,
    message,
    warnings,
  });

  // Cheap pre-check before any Shopify call: unchanged since the last successful push.
  // (`force` re-checks Shopify even when the hash matches, e.g. after manual deletes.)
  if (!opts.force) {
    const mapped = await mappingRepository.get(ctx.shop, vendor, "product", family.familyKey);
    if (mapped?.syncedHash === hash) return result("unchanged", mapped.shopifyId, "no changes since last sync");
  }

  const target = await resolveTarget(ctx, vendor, family);
  if (target.kind === "conflict") return result("skipped", null, `conflict — ${target.reason}`);

  const live = target.kind === "existing" ? target.product : null;

  const variants = normalizeVariants(family, warnings);
  if (variants.length === 0) return result("skipped", live?.id ?? null, "no sellable variants");

  const liveIds = matchLiveVariants(family, variants, live);
  if (live && !opts.force) {
    const kept = new Set(liveIds.values());
    const removed = live.variants.filter((v) => !kept.has(v.id)).length;
    if (removed > 2 && removed > live.variants.length / 2) {
      return result("skipped", live.id, `would remove ${removed} of ${live.variants.length} variants — re-run with "force" if intended`);
    }
  }

  const collectionId = family.category ? await ensureCollection(ctx, vendor, family.category, opts) : null;

  if (opts.dryRun) {
    const verb = live ? (target.kind === "existing" && target.adopted ? "would adopt + update" : "would update") : "would create";
    return result(live ? "updated" : "created", live?.id ?? null, `${verb} (${variants.length} variants) — dry run`, collectionId);
  }

  // New products: gallery + each variant's color image (first usable candidate that is in the gallery).
  const variantFiles = new Map<string, FileInput>();
  let files: FileInput[] = [];
  if (!live && family.images.length > 0) {
    const images = await filterUsableImages(family.images);
    files = images.slice(0, 250).map((img) => ({ originalSource: img.url, alt: img.alt, contentType: "IMAGE" as const }));
    const byUrl = new Map(files.map((f) => [f.originalSource, f]));
    for (const variant of variants) {
      const url = variant.imageUrls?.find((u) => byUrl.has(u));
      if (url) variantFiles.set(variant.key, byUrl.get(url)!);
    }
  }
  const input = buildInput(family, variants, live, liveIds, opts, variantFiles);
  if (files.length) input.files = files;

  const productId = await productSet(ctx, input, live?.id ?? null);

  // Record product + variant ids so the next sync is an update, not a create.
  const fresh = await getLiveProduct(ctx, productId);
  if (!fresh) throw new Error(`Product ${productId} disappeared right after productSet`);
  const freshBySku = new Map(fresh.variants.map((v) => [v.sku, v]));
  await mappingRepository.upsert({ shop: ctx.shop, vendor, kind: "product", externalKey: family.familyKey, shopifyId: productId });
  const previous = await mappingRepository.listVariants(ctx.shop, vendor, family.familyKey);
  await mappingRepository.upsertMany(
    variants
      .map((v) => ({ v, live: freshBySku.get(v.sku) }))
      .filter((x) => x.live)
      .map(({ v, live: lv }) => ({ shop: ctx.shop, vendor, kind: "variant" as const, externalKey: v.key, shopifyId: lv!.id, parentKey: family.familyKey })),
  );
  const currentKeys = new Set(variants.map((v) => v.key));
  await mappingRepository.deleteVariants(ctx.shop, vendor, previous.map((p) => p.externalKey).filter((k) => !currentKeys.has(k)));

  // Existing products: give variants without an image their color's gallery image (matched by alt).
  // Variants that already have one are never touched — merchants may have picked it by hand.
  if (live) {
    const mediaByAlt = new Map<string, string>();
    for (const m of fresh.media) if (m.alt && !mediaByAlt.has(m.alt)) mediaByAlt.set(m.alt, m.id);
    const links = variants
      .map((v) => ({ v, lv: freshBySku.get(v.sku) }))
      .filter(({ v, lv }) => lv && !lv.hasMedia && v.imageAlt && mediaByAlt.has(v.imageAlt))
      .map(({ v, lv }) => ({ variantId: lv!.id, mediaId: mediaByAlt.get(v.imageAlt!)! }));
    if (links.length) {
      try {
        await appendVariantMedia(ctx, productId, links);
      } catch (error) {
        warnings.push(`variant images not linked: ${(error as Error).message}`);
      }
    }
  }

  if (!live) {
    const publishWarning = await publishToOnlineStore(ctx, productId);
    if (publishWarning) warnings.push(publishWarning);
  }

  if (family.inventoryTracked) {
    const quantities = variants
      .map((v) => ({ inventoryItemId: freshBySku.get(v.sku)?.inventoryItemId, quantity: v.quantity ?? 0 }))
      .filter((q): q is { inventoryItemId: string; quantity: number } => Boolean(q.inventoryItemId));
    if (!ctx.locationId) warnings.push("no active location — inventory not set");
    else await setAvailableQuantities(ctx, quantities);
  }

  const fileIds = family.files.length ? await ensureFiles(ctx, family.files, (m) => warnings.push(m)) : [];
  await writeProductMetafields(ctx, productId, family, fileIds);

  // Only now is the product fully in sync — record the hash last.
  await mappingRepository.setSyncedHash(ctx.shop, vendor, family.familyKey, hash);

  const adopted = target.kind === "existing" && target.adopted ? " (adopted existing product by SKU)" : "";
  return result(live ? "updated" : "created", productId, `${variants.length} variants${adopted}`, collectionId);
}
