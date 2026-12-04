import { graphqlRequest } from "./shopifyTransport.js";

export const PRODUCT_DETAIL_METAOBJECT_TYPE = "product_detail";

const FIND_METAOBJECT_DEFINITION = `
  query ($type: String!) {
    metaobjectDefinitionByType(type: $type) {
      id
    }
  }
`;

const CREATE_METAOBJECT_DEFINITION = `
  mutation metaobjectDefinitionCreate($definition: MetaobjectDefinitionCreateInput!) {
    metaobjectDefinitionCreate(definition: $definition) {
      metaobjectDefinition { id type }
      userErrors { field message code }
    }
  }
`;

const FIND_METAFIELD_DEFINITION = `
  query ($key: String!, $namespace: String!, $ownerType: MetafieldOwnerType!) {
    metafieldDefinitions(first: 1, ownerType: $ownerType, namespace: $namespace, key: $key) {
      nodes { id name key type { name } }
    }
  }
`;

const CREATE_METAFIELD_DEFINITION = `
  mutation metafieldDefinitionCreate($definition: MetafieldDefinitionInput!) {
    metafieldDefinitionCreate(definition: $definition) {
      createdDefinition { id name key type { name } }
      userErrors { field message code }
    }
  }
`;

const DELETE_METAFIELD_DEFINITION = `
  mutation metafieldDefinitionDelete($id: ID!, $deleteAllAssociatedMetafields: Boolean) {
    metafieldDefinitionDelete(id: $id, deleteAllAssociatedMetafields: $deleteAllAssociatedMetafields) {
      deletedDefinitionId
      userErrors { field message }
    }
  }
`;

async function ensureProductDetailMetaobjectDefinition() {
  const existing = await graphqlRequest(FIND_METAOBJECT_DEFINITION, {
    type: PRODUCT_DETAIL_METAOBJECT_TYPE,
  });
  if (existing.metaobjectDefinitionByType?.id) {
    return existing.metaobjectDefinitionByType.id;
  }

  const data = await graphqlRequest(CREATE_METAOBJECT_DEFINITION, {
    definition: {
      name: "Product Detail",
      type: PRODUCT_DETAIL_METAOBJECT_TYPE,
      access: { storefront: "PUBLIC_READ" },
      capabilities: { publishable: { enabled: true } },
      displayNameKey: "label",
      fieldDefinitions: [
        { key: "label", name: "Label", type: "single_line_text_field", required: true },
        { key: "value", name: "Value", type: "single_line_text_field", required: true },
      ],
    },
  });

  const errors = data.metaobjectDefinitionCreate.userErrors;
  if (errors.length > 0) {
    const again = await graphqlRequest(FIND_METAOBJECT_DEFINITION, {
      type: PRODUCT_DETAIL_METAOBJECT_TYPE,
    });
    if (again.metaobjectDefinitionByType?.id) return again.metaobjectDefinitionByType.id;
    throw new Error(`metaobjectDefinitionCreate failed: ${JSON.stringify(errors)}`);
  }

  return data.metaobjectDefinitionCreate.metaobjectDefinition.id;
}

async function findMetafieldDefinition(namespace, key) {
  const data = await graphqlRequest(FIND_METAFIELD_DEFINITION, {
    namespace,
    key,
    ownerType: "PRODUCT",
  });
  return data.metafieldDefinitions.nodes[0] || null;
}

async function deleteMetafieldDefinition(id) {
  const data = await graphqlRequest(DELETE_METAFIELD_DEFINITION, {
    id,
    deleteAllAssociatedMetafields: true,
  });
  const errors = data.metafieldDefinitionDelete.userErrors;
  if (errors.length > 0) {
    throw new Error(`metafieldDefinitionDelete failed: ${JSON.stringify(errors)}`);
  }
}

async function createMetafieldDefinition(definition) {
  const existing = await findMetafieldDefinition(definition.namespace, definition.key);
  if (existing) {
    if (existing.type?.name === definition.type) return existing;
    await deleteMetafieldDefinition(existing.id);
  }

  const data = await graphqlRequest(CREATE_METAFIELD_DEFINITION, { definition });
  const errors = data.metafieldDefinitionCreate.userErrors;
  if (errors.length > 0) {
    const again = await findMetafieldDefinition(definition.namespace, definition.key);
    if (again && again.type?.name === definition.type) return again;
    throw new Error(`metafieldDefinitionCreate failed for custom.${definition.key}: ${JSON.stringify(errors)}`);
  }
  return data.metafieldDefinitionCreate.createdDefinition;
}

export async function ensureProductMetafieldSchema() {
  const productDetailDefinitionId = await ensureProductDetailMetaobjectDefinition();

  const productDetails = await createMetafieldDefinition({
    name: "Product Details",
    namespace: "custom",
    key: "product_details",
    description: "SanMar identity attributes as pills (Mill, Category, Style, …).",
    type: "list.metaobject_reference",
    ownerType: "PRODUCT",
    pin: true,
    access: { storefront: "PUBLIC_READ" },
    validations: [{ name: "metaobject_definition_id", value: productDetailDefinitionId }],
  });

  const itemDetails = await createMetafieldDefinition({
    name: "Item Details",
    namespace: "custom",
    key: "item_details",
    type: "list.single_line_text_field",
    ownerType: "PRODUCT",
    pin: true,
    access: { storefront: "PUBLIC_READ" },
  });

  const singleLineKeys = [
    ["mill", "Mill"],
    ["style_number", "Style Number"],
    ["category_name", "Category"],
    ["subcategory_name", "Subcategory"],
    ["product_status", "Product Status"],
    ["piece_weight", "Piece Weight"],
    ["msrp", "MSRP"],
    ["companion_styles", "Companion Styles"],
    ["available_sizes", "Available Sizes"],
    ["inventory_key", "Inventory Key"],
    ["case_size", "Case Size"],
  ];

  const specSheets = await createMetafieldDefinition({
    name: "Spec Sheets",
    namespace: "custom",
    key: "spec_sheet",
    description: "SanMar spec / decoration PDFs for this style.",
    type: "list.file_reference",
    ownerType: "PRODUCT",
    pin: true,
    access: { storefront: "PUBLIC_READ" },
  });

  const leftoverDecorationUrl = await findMetafieldDefinition("custom", "decoration_spec_sheet");
  if (leftoverDecorationUrl) {
    await deleteMetafieldDefinition(leftoverDecorationUrl.id);
  }

  const singles = [];
  for (const [key, name] of singleLineKeys) {
    singles.push(
      await createMetafieldDefinition({
        name,
        namespace: "custom",
        key,
        type: "single_line_text_field",
        ownerType: "PRODUCT",
        pin: true,
        access: { storefront: "PUBLIC_READ" },
      }),
    );
  }

  return { productDetailDefinitionId, productDetails, itemDetails, singles, specSheets };
}
