/**
 * Metafield + metaobject definitions the synced products reference.
 *
 * Port of the original scripts' schema step (sanmar/src/clients/shopifyMetafieldDefinitions.js):
 * same namespace/keys/types/names, pinned, storefront-readable. Without the two
 * metaobject definitions every `metaobjectUpsert` fails, so a push on a store that
 * never ran the old scripts (e.g. a dev store) failed every product.
 *
 * Differences from the original, on purpose:
 *  - create-if-missing only. A definition that exists with a different type is
 *    left alone (the old script deleted it *with all its values*); the key is
 *    skipped instead and reported.
 *  - dry runs only report what would be created.
 */
import type { VendorId } from "../../shared/vendors";
import { OPTION_GROUP_TYPE, PRODUCT_DETAIL_TYPE } from "./metaobjects";
import type { ShopifyClient, UserError } from "./transport";

interface MetafieldSpec {
  key: string;
  name: string;
  type: string;
  description?: string;
  /** Metaobject type the list.metaobject_reference must point at. */
  references?: string;
}

const text = (key: string, name: string): MetafieldSpec => ({ key, name, type: "single_line_text_field" });

/** Written for every vendor that has `details` (product_detail pills + bullets). */
const SHARED: MetafieldSpec[] = [
  {
    key: "product_details",
    name: "Product Details",
    type: "list.metaobject_reference",
    description: "Identity attributes as pills (Mill, Category, Style, …).",
    references: PRODUCT_DETAIL_TYPE,
  },
  { key: "item_details", name: "Item Details", type: "list.single_line_text_field" },
];

export const PRODUCT_METAFIELDS: Record<VendorId, MetafieldSpec[]> = {
  sanmar: [
    ...SHARED,
    text("mill", "Mill"),
    text("style_number", "Style Number"),
    text("category_name", "Category"),
    text("subcategory_name", "Subcategory"),
    text("product_status", "Product Status"),
    text("piece_weight", "Piece Weight"),
    text("msrp", "MSRP"),
    text("companion_styles", "Companion Styles"),
    text("available_sizes", "Available Sizes"),
    text("inventory_key", "Inventory Key"),
    text("case_size", "Case Size"),
    { key: "spec_sheet", name: "Spec Sheets", type: "list.file_reference", description: "SanMar spec / decoration PDFs for this style." },
  ],
  fourover: [
    ...SHARED,
    text("stock", "Stock"),
    text("coating", "Coating"),
    text("lamination", "Lamination"),
    text("spot_uv", "Spot UV"),
    text("majestic_type", "Majestic Type"),
    text("product_category", "Product Category"),
    text("code_prefix", "Code Prefix"),
    {
      key: "product_option_groups",
      name: "Product Option Groups",
      type: "list.metaobject_reference",
      description: "4over print options (Stock, Coating, Colorspec, …).",
      references: OPTION_GROUP_TYPE,
    },
  ],
};

const METAOBJECT_DEFINITIONS = [
  {
    name: "Product Detail",
    type: PRODUCT_DETAIL_TYPE,
    displayNameKey: "label",
    fieldDefinitions: [
      { key: "label", name: "Label", type: "single_line_text_field", required: true },
      { key: "value", name: "Value", type: "single_line_text_field", required: true },
    ],
  },
  {
    name: "Option Group",
    type: OPTION_GROUP_TYPE,
    displayNameKey: "display_name",
    fieldDefinitions: [
      { key: "display_name", name: "Display Name", type: "single_line_text_field", required: true },
      { key: "label", name: "Label", type: "single_line_text_field" },
      { key: "values", name: "Values", type: "list.single_line_text_field" },
    ],
  },
];

const SCHEMA_QUERY = `#graphql
  query SyncSchema($optionGroup: String!, $productDetail: String!) {
    optionGroup: metaobjectDefinitionByType(type: $optionGroup) { id }
    productDetail: metaobjectDefinitionByType(type: $productDetail) { id }
    metafieldDefinitions(first: 250, ownerType: PRODUCT, namespace: "custom") { nodes { key type { name } } }
  }
`;

const CREATE_METAOBJECT_DEFINITION = `#graphql
  mutation SyncMetaobjectDefinitionCreate($definition: MetaobjectDefinitionCreateInput!) {
    metaobjectDefinitionCreate(definition: $definition) {
      metaobjectDefinition { id }
      userErrors { field message code }
    }
  }
`;

const CREATE_METAFIELD_DEFINITION = `#graphql
  mutation SyncMetafieldDefinitionCreate($definition: MetafieldDefinitionInput!) {
    metafieldDefinitionCreate(definition: $definition) {
      createdDefinition { id }
      userErrors { field message code }
    }
  }
`;

interface SchemaData {
  optionGroup: { id: string } | null;
  productDetail: { id: string } | null;
  metafieldDefinitions: { nodes: { key: string; type: { name: string } }[] };
}

export interface SchemaResult {
  created: string[];
  warnings: string[];
  /** Keys whose existing definition has another type — writing them would fail the whole metafieldsSet call. */
  conflictingKeys: Set<string>;
}

const describe = (errors: UserError[]) => errors.map((e) => e.message).join("; ");

export async function ensureProductSchema(client: ShopifyClient, vendor: VendorId, dryRun: boolean): Promise<SchemaResult> {
  const result: SchemaResult = { created: [], warnings: [], conflictingKeys: new Set() };
  const data = await client.request<SchemaData>(SCHEMA_QUERY, { optionGroup: OPTION_GROUP_TYPE, productDetail: PRODUCT_DETAIL_TYPE });
  const specs = PRODUCT_METAFIELDS[vendor];

  // 1. Metaobject definitions (needed before list.metaobject_reference metafields can be validated against them).
  const metaobjectIds = new Map<string, string | null>([
    [PRODUCT_DETAIL_TYPE, data.productDetail?.id ?? null],
    [OPTION_GROUP_TYPE, data.optionGroup?.id ?? null],
  ]);
  const neededTypes = new Set(specs.map((s) => s.references).filter((t): t is string => Boolean(t)));
  for (const def of METAOBJECT_DEFINITIONS) {
    if (!neededTypes.has(def.type) || metaobjectIds.get(def.type)) continue;
    if (dryRun) {
      result.created.push(`metaobject definition "${def.type}" (would create)`);
      continue;
    }
    const res = await client.request<{ metaobjectDefinitionCreate: { metaobjectDefinition: { id: string } | null; userErrors: UserError[] } }>(
      CREATE_METAOBJECT_DEFINITION,
      { definition: { ...def, access: { storefront: "PUBLIC_READ" }, capabilities: { publishable: { enabled: true } } } },
    );
    const id = res.metaobjectDefinitionCreate.metaobjectDefinition?.id ?? null;
    if (id) {
      metaobjectIds.set(def.type, id);
      result.created.push(`metaobject definition "${def.type}"`);
    } else {
      result.warnings.push(`could not create metaobject definition "${def.type}": ${describe(res.metaobjectDefinitionCreate.userErrors)}`);
    }
  }

  // 2. Product metafield definitions under `custom`.
  const existing = new Map(data.metafieldDefinitions.nodes.map((n) => [n.key, n.type.name]));
  for (const spec of specs) {
    const existingType = existing.get(spec.key);
    if (existingType) {
      if (existingType !== spec.type) {
        result.conflictingKeys.add(spec.key);
        result.warnings.push(
          `custom.${spec.key} is defined as ${existingType} in this store but the sync writes ${spec.type} — skipping that metafield (definition left unchanged)`,
        );
      }
      continue;
    }
    if (dryRun) {
      result.created.push(`custom.${spec.key} (would create)`);
      continue;
    }
    const referenced = spec.references ? metaobjectIds.get(spec.references) : null;
    if (spec.references && !referenced) {
      result.warnings.push(`custom.${spec.key} not defined: metaobject definition "${spec.references}" is missing`);
      continue;
    }
    const definition = {
      name: spec.name,
      namespace: "custom",
      key: spec.key,
      type: spec.type,
      ownerType: "PRODUCT",
      ...(spec.description ? { description: spec.description } : {}),
      access: { storefront: "PUBLIC_READ" },
      ...(referenced ? { validations: [{ name: "metaobject_definition_id", value: referenced }] } : {}),
    };
    const create = (pin: boolean) =>
      client.request<{ metafieldDefinitionCreate: { createdDefinition: { id: string } | null; userErrors: UserError[] } }>(
        CREATE_METAFIELD_DEFINITION,
        { definition: { ...definition, pin } },
      );
    let res = await create(true);
    // Shopify caps pinned definitions per resource; fall back to an unpinned definition.
    if (!res.metafieldDefinitionCreate.createdDefinition && res.metafieldDefinitionCreate.userErrors.some((e) => /pin/i.test(e.message))) {
      res = await create(false);
    }
    if (res.metafieldDefinitionCreate.createdDefinition) result.created.push(`custom.${spec.key}`);
    else result.warnings.push(`could not create custom.${spec.key}: ${describe(res.metafieldDefinitionCreate.userErrors)}`);
  }

  return result;
}
