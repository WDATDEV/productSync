/**
 * Product metaobjects + metafields shared by both vendors.
 *
 * Handles (./handles.ts) are deterministic and match what the original scripts
 * created, so `metaobjectUpsert` reuses the ~5,500 existing entries instead of duplicating.
 */
import type { CatalogFamily } from "../domain/catalog";
import { mappingRepository, SHARED_VENDOR } from "../repositories/mappingRepository";
import { optionGroupHandle, productDetailHandle } from "./handles";
import type { StoreContext } from "./storeContext";
import { assertNoUserErrors, type UserError } from "./transport";

export { handleize, optionGroupHandle, productDetailHandle } from "./handles";

export const OPTION_GROUP_TYPE = "option_group";
export const PRODUCT_DETAIL_TYPE = "product_detail";

const METAOBJECT_UPSERT = `#graphql
  mutation SyncMetaobjectUpsert($handle: MetaobjectHandleInput!, $metaobject: MetaobjectUpsertInput!) {
    metaobjectUpsert(handle: $handle, metaobject: $metaobject) {
      metaobject { id }
      userErrors { field message }
    }
  }
`;

const METAFIELDS_SET = `#graphql
  mutation SyncMetafieldsSet($metafields: [MetafieldsSetInput!]!) {
    metafieldsSet(metafields: $metafields) {
      metafields { id }
      userErrors { field message }
    }
  }
`;

async function upsertMetaobject(
  ctx: StoreContext,
  type: string,
  handle: string,
  fields: { key: string; value: string }[],
): Promise<string> {
  const cached = await mappingRepository.get(ctx.shop, SHARED_VENDOR, "metaobject", handle);
  if (cached) return cached.shopifyId;
  const data = await ctx.client.request<{ metaobjectUpsert: { metaobject: { id: string } | null; userErrors: UserError[] } }>(
    METAOBJECT_UPSERT,
    {
      handle: { type, handle },
      metaobject: { capabilities: { publishable: { status: "ACTIVE" } }, fields },
    },
  );
  assertNoUserErrors(`metaobjectUpsert ${handle}`, data.metaobjectUpsert.userErrors);
  const id = data.metaobjectUpsert.metaobject!.id;
  await mappingRepository.upsert({ shop: ctx.shop, vendor: SHARED_VENDOR, kind: "metaobject", externalKey: handle, shopifyId: id });
  return id;
}

interface MetafieldInput {
  ownerId: string;
  namespace: "custom";
  key: string;
  type: string;
  value: string;
}

/**
 * Writes the family's metafields with metafieldsSet (upsert per key). Keys the
 * family doesn't mention are left alone — unlike productSet's `metafields`,
 * which would delete every metafield not in the list.
 */
export async function writeProductMetafields(
  ctx: StoreContext,
  productId: string,
  family: CatalogFamily,
  fileIds: string[],
): Promise<void> {
  const metafields: MetafieldInput[] = family.metafields.map((m) => ({
    ownerId: productId,
    namespace: "custom",
    key: m.key,
    type: m.type,
    value: m.value,
  }));

  if (family.optionGroups.length > 0) {
    const ids: string[] = [];
    for (const group of family.optionGroups) {
      ids.push(
        await upsertMetaobject(ctx, OPTION_GROUP_TYPE, optionGroupHandle(group.name, group.values), [
          { key: "display_name", value: group.name },
          { key: "label", value: group.name },
          { key: "values", value: JSON.stringify(group.values) },
        ]),
      );
    }
    metafields.push({
      ownerId: productId,
      namespace: "custom",
      key: "product_option_groups",
      type: "list.metaobject_reference",
      value: JSON.stringify(ids),
    });
  }

  if (family.details.length > 0) {
    const ids: string[] = [];
    for (const detail of family.details) {
      ids.push(
        await upsertMetaobject(ctx, PRODUCT_DETAIL_TYPE, productDetailHandle(detail.label, detail.value), [
          { key: "label", value: detail.label },
          { key: "value", value: detail.value },
        ]),
      );
    }
    metafields.push(
      {
        ownerId: productId,
        namespace: "custom",
        key: "product_details",
        type: "list.metaobject_reference",
        value: JSON.stringify(ids),
      },
      {
        ownerId: productId,
        namespace: "custom",
        key: "item_details",
        type: "list.single_line_text_field",
        value: JSON.stringify(family.details.map((d) => `${d.label}: ${d.value}`)),
      },
    );
  }

  if (fileIds.length > 0) {
    metafields.push({
      ownerId: productId,
      namespace: "custom",
      key: "spec_sheet",
      type: "list.file_reference",
      value: JSON.stringify(fileIds),
    });
  }

  // A type mismatch with the store's definition would reject the whole metafieldsSet call.
  const writable = metafields.filter((m) => !ctx.skipMetafieldKeys.has(m.key));
  for (let i = 0; i < writable.length; i += 25) {
    const data = await ctx.client.request<{ metafieldsSet: { userErrors: UserError[] } }>(METAFIELDS_SET, {
      metafields: writable.slice(i, i + 25),
    });
    assertNoUserErrors("metafieldsSet", data.metafieldsSet.userErrors);
  }
}
