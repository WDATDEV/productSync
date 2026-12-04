import crypto from "node:crypto";
import { graphqlRequest, toProductGid } from "./shopifyTransport.js";
import { isMeaningfulOptionValue } from "../domain/familyGrouping.js";
import { PRODUCT_DETAIL_METAOBJECT_TYPE } from "./shopifyMetafieldDefinitions.js";
import { getMetaobjectGid, setMetaobjectGid } from "../store/mappingStore.js";

function handleize(str) {
  return String(str)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function sha1(str) {
  return crypto.createHash("sha1").update(str).digest("hex");
}

const METAOBJECT_UPSERT_MUTATION = `
  mutation metaobjectUpsert($handle: MetaobjectHandleInput!, $metaobject: MetaobjectUpsertInput!) {
    metaobjectUpsert(handle: $handle, metaobject: $metaobject) {
      metaobject { id handle }
      userErrors { field message }
    }
  }
`;

const METAFIELDS_SET_MUTATION = `
  mutation metafieldsSet($metafields: [MetafieldsSetInput!]!) {
    metafieldsSet(metafields: $metafields) {
      metafields { id }
      userErrors { field message }
    }
  }
`;

export async function setProductIdentityMetafields(productId, { identity = {} } = {}) {
  const fields = [
    ["mill", identity.mill],
    ["style_number", identity.styleNumber],
    ["category_name", identity.categoryName],
    ["subcategory_name", identity.subcategoryName],
    ["product_status", identity.productStatus],
    ["piece_weight", identity.pieceWeight],
    ["msrp", identity.msrp],
    ["companion_styles", identity.companionStyles],
    ["available_sizes", identity.availableSizes],
    ["inventory_key", identity.inventoryKey],
    ["case_size", identity.caseSize],
  ];

  const metafields = fields
    .filter(([, value]) => isMeaningfulOptionValue(value))
    .map(([key, value]) => ({
      ownerId: toProductGid(productId),
      namespace: "custom",
      key,
      type: "single_line_text_field",
      value: String(value).trim(),
    }));

  if (metafields.length === 0) return [];

  const data = await graphqlRequest(METAFIELDS_SET_MUTATION, { metafields });
  const errors = data.metafieldsSet.userErrors;
  if (errors.length > 0) {
    throw new Error(`metafieldsSet identity failed for product ${productId}: ${JSON.stringify(errors)}`);
  }
  return metafields.map((m) => m.key);
}

export async function setProductSpecSheetFiles(productId, fileGids) {
  if (!fileGids?.length) return;
  const data = await graphqlRequest(METAFIELDS_SET_MUTATION, {
    metafields: [
      {
        ownerId: toProductGid(productId),
        namespace: "custom",
        key: "spec_sheet",
        type: "list.file_reference",
        value: JSON.stringify(fileGids),
      },
    ],
  });
  const errors = data.metafieldsSet.userErrors;
  if (errors.length > 0) {
    throw new Error(`metafieldsSet spec_sheet files failed for product ${productId}: ${JSON.stringify(errors)}`);
  }
}

function computeProductDetailHandle(label, value) {
  return handleize(`detail-${label}-${sha1(`${label}|${value}`).slice(0, 10)}`);
}

export async function upsertProductDetailMetaobject(label, value) {
  const handle = computeProductDetailHandle(label, value);
  const cached = getMetaobjectGid(handle);
  if (cached) return { handle, gid: cached };

  const data = await graphqlRequest(METAOBJECT_UPSERT_MUTATION, {
    handle: { type: PRODUCT_DETAIL_METAOBJECT_TYPE, handle },
    metaobject: {
      capabilities: { publishable: { status: "ACTIVE" } },
      fields: [
        { key: "label", value: label },
        { key: "value", value: String(value).trim() },
      ],
    },
  });

  const errors = data.metaobjectUpsert.userErrors;
  if (errors.length > 0) {
    throw new Error(`metaobjectUpsert failed for product detail "${label}": ${JSON.stringify(errors)}`);
  }

  const gid = data.metaobjectUpsert.metaobject.id;
  setMetaobjectGid(handle, gid);
  return { handle, gid };
}

export async function setProductDetailsAndItemDetails(productId, { identity = {} } = {}) {
  const detailEntries = [
    ["Mill", identity.mill],
    ["Style", identity.styleNumber],
    ["Category", identity.categoryName],
    ["Subcategory", identity.subcategoryName],
    ["Status", identity.productStatus],
    ["Weight", identity.pieceWeight],
    ["MSRP", identity.msrp],
    ["Companion styles", identity.companionStyles],
    ["Available sizes", identity.availableSizes],
    ["Case size", identity.caseSize],
  ].filter(([, value]) => isMeaningfulOptionValue(value));

  if (detailEntries.length === 0) return { productDetails: [], itemDetails: [] };

  const gids = [];
  const bullets = [];
  for (const [label, value] of detailEntries) {
    const trimmed = String(value).trim();
    const { gid } = await upsertProductDetailMetaobject(label, trimmed);
    gids.push(gid);
    bullets.push(`${label}: ${trimmed}`);
  }

  const metafields = [
    {
      ownerId: toProductGid(productId),
      namespace: "custom",
      key: "product_details",
      type: "list.metaobject_reference",
      value: JSON.stringify(gids),
    },
    {
      ownerId: toProductGid(productId),
      namespace: "custom",
      key: "item_details",
      type: "list.single_line_text_field",
      value: JSON.stringify(bullets),
    },
  ];

  const data = await graphqlRequest(METAFIELDS_SET_MUTATION, { metafields });
  const errors = data.metafieldsSet.userErrors;
  if (errors.length > 0) {
    throw new Error(`metafieldsSet product_details failed for product ${productId}: ${JSON.stringify(errors)}`);
  }

  return { productDetails: detailEntries.map(([label]) => label), itemDetails: bullets };
}
