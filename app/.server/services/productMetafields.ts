/**
 * Metafield view for the product page: every `custom.*` key the vendor's sync
 * owns (same list the push creates definitions for), with the value the next
 * push writes next to the value Shopify holds now.
 */
import type { MetafieldRowDTO } from "../../shared/dto";
import type { VendorId } from "../../shared/vendors";
import type { CatalogFamily } from "../domain/catalog";
import { PRODUCT_METAFIELDS } from "../shopify/schema";
import type { ShopifyClient } from "../shopify/transport";

const optionGroupLine = (name: string, values: string[]) =>
  `${name}: ${values.slice(0, 8).join(", ")}${values.length > 8 ? ` +${values.length - 8} more` : ""}`;

/** What writeProductMetafields() would write for this family, as display lines. */
function syncLines(family: CatalogFamily, key: string): { lines: string[]; links: (string | null)[] } {
  const plain = (lines: string[]) => ({ lines, links: lines.map(() => null) });
  switch (key) {
    case "product_details":
    case "item_details":
      return plain(family.details.map((d) => `${d.label}: ${d.value}`));
    case "product_option_groups":
      return plain(family.optionGroups.map((g) => optionGroupLine(g.name, g.values)));
    case "spec_sheet":
      return { lines: family.files.map((f) => f.filename), links: family.files.map((f) => f.url || null) };
    default: {
      const m = family.metafields.find((x) => x.key === key);
      return plain(m ? [m.value] : []);
    }
  }
}

const LIVE_METAFIELDS = `#graphql
  query ProductPageMetafields($id: ID!) {
    product(id: $id) {
      metafields(first: 60, namespace: "custom") {
        nodes {
          key
          type
          value
          references(first: 60) {
            nodes {
              __typename
              ... on Metaobject { type fields { key value } }
              ... on GenericFile { url }
              ... on MediaImage { image { url } }
            }
          }
        }
      }
    }
  }
`;

type RefNode =
  | { __typename: "Metaobject"; type: string; fields: { key: string; value: string | null }[] }
  | { __typename: "GenericFile"; url: string | null }
  | { __typename: "MediaImage"; image: { url: string } | null }
  | { __typename: string };

interface LiveData {
  product: {
    metafields: { nodes: { key: string; type: string; value: string; references: { nodes: RefNode[] } | null }[] };
  } | null;
}

const parseList = (value: string): string[] => {
  try {
    const parsed = JSON.parse(value);
    return Array.isArray(parsed) ? parsed.map(String) : [value];
  } catch {
    return [value];
  }
};

const fileName = (url: string | null | undefined) => (url ? decodeURIComponent(url.split("?")[0].split("/").pop() ?? url) : "file");

function refLine(node: RefNode): string {
  if (node.__typename === "Metaobject" && "fields" in node) {
    const f = Object.fromEntries(node.fields.map((x) => [x.key, x.value ?? ""]));
    if (node.type === "option_group") return optionGroupLine(f.display_name || f.label || "?", parseList(f.values || "[]"));
    return `${f.label ?? "?"}: ${f.value ?? ""}`;
  }
  if (node.__typename === "GenericFile" && "url" in node) return fileName(node.url);
  if (node.__typename === "MediaImage" && "image" in node) return fileName(node.image?.url);
  return node.__typename;
}

/** Current `custom.*` values in Shopify as display lines, keyed by metafield key. Null if the product is gone. */
export async function readLiveMetafields(client: ShopifyClient, productGid: string): Promise<Map<string, string[]> | null> {
  const data = await client.request<LiveData>(LIVE_METAFIELDS, { id: productGid });
  if (!data.product) return null;
  const out = new Map<string, string[]>();
  for (const mf of data.product.metafields.nodes) {
    const refs = mf.references?.nodes ?? [];
    if (mf.type.endsWith("_reference")) out.set(mf.key, refs.map(refLine));
    else if (mf.type.startsWith("list.")) out.set(mf.key, parseList(mf.value));
    else out.set(mf.key, [mf.value]);
  }
  return out;
}

/** Shopify may suffix re-uploaded file names (`_a1b2c3`); compare on the stem. */
const fileStem = (name: string) => name.replace(/(_[0-9a-f-]{6,})?\.pdf$/i, "").toLowerCase();

function statusOf(key: string, sync: string[], live: string[] | null | undefined, liveKnown: boolean): MetafieldRowDTO["status"] {
  if (!liveKnown) return sync.length ? "unknown" : "empty";
  if (!live || live.length === 0) return sync.length ? "not-in-shopify" : "empty";
  if (key === "spec_sheet") {
    // The push skips PDFs SanMar can't serve, so Shopify holding a subset is expected.
    const synced = new Set(sync.map(fileStem));
    return live.every((l) => synced.has(fileStem(l))) ? "match" : "differs";
  }
  return JSON.stringify(sync) === JSON.stringify(live) ? "match" : "differs";
}

export function buildMetafieldRows(vendor: VendorId, family: CatalogFamily, live: Map<string, string[]> | null): MetafieldRowDTO[] {
  return PRODUCT_METAFIELDS[vendor].map((spec) => {
    const { lines, links } = syncLines(family, spec.key);
    const shopifyValue = live ? live.get(spec.key) ?? [] : null;
    return {
      key: spec.key,
      name: spec.name,
      type: spec.type,
      syncValue: lines,
      syncLinks: links,
      shopifyValue,
      status: statusOf(spec.key, lines, shopifyValue, live !== null),
    };
  });
}
