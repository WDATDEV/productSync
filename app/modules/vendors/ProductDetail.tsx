import type { MetafieldRowDTO, ProductDetailDTO } from "../../shared/dto";
import { formatDateTime, formatPriceRange } from "../shared/format";
import { SyncStateBadge } from "../shared/StatusBadges";

/**
 * Vendor data is rendered as text only. The description is shown as plain text
 * (tags stripped) rather than injected as HTML, so feed content can't run script
 * inside the admin.
 */
const toPlainText = (html: string) => html.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();

const METAFIELD_STATUS: Record<MetafieldRowDTO["status"], { tone: "success" | "warning" | "caution" | "neutral"; label: string } | null> = {
  match: { tone: "success", label: "In sync" },
  differs: { tone: "warning", label: "Will update" },
  "not-in-shopify": { tone: "caution", label: "Will add" },
  unknown: null,
  empty: null,
};

function Lines({ lines, links, empty = "—" }: { lines: string[]; links?: (string | null)[]; empty?: string }) {
  if (lines.length === 0) return <s-text color="subdued">{empty}</s-text>;
  return (
    <s-stack direction="block" gap="none">
      {lines.map((line, i) =>
        links?.[i] ? (
          <s-link key={i} href={links[i]!} target="_blank">
            {line}
          </s-link>
        ) : (
          <s-text key={i}>{line}</s-text>
        ),
      )}
    </s-stack>
  );
}

function MetafieldsSection({ product }: { product: ProductDetailDTO }) {
  const showShopify = product.metafields.some((m) => m.shopifyValue !== null);
  const filled = product.metafields.filter((m) => m.syncValue.length > 0).length;
  return (
    <s-section heading={`Product metafields (${filled} of ${product.metafields.length} set)`}>
      <s-stack direction="block" gap="small-200">
        {product.shopifyNote && <s-text color="subdued">{product.shopifyNote}</s-text>}
        <s-table>
          <s-table-header-row>
            <s-table-header listSlot="primary">Metafield</s-table-header>
            <s-table-header>From vendor (next push)</s-table-header>
            {showShopify && <s-table-header>In Shopify now</s-table-header>}
            {showShopify && <s-table-header>Status</s-table-header>}
          </s-table-header-row>
          <s-table-body>
            {product.metafields.map((m) => {
              const status = METAFIELD_STATUS[m.status];
              return (
                <s-table-row key={m.key}>
                  <s-table-cell>
                    <s-stack direction="block" gap="none">
                      <s-text type="strong">{m.name}</s-text>
                      <s-text color="subdued">
                        custom.{m.key} · {m.type}
                      </s-text>
                    </s-stack>
                  </s-table-cell>
                  <s-table-cell>
                    <Lines lines={m.syncValue} links={m.syncLinks} empty="Not set by this vendor" />
                  </s-table-cell>
                  {showShopify && (
                    <s-table-cell>
                      <Lines lines={m.shopifyValue ?? []} empty="Empty" />
                    </s-table-cell>
                  )}
                  {showShopify && <s-table-cell>{status ? <s-badge tone={status.tone}>{status.label}</s-badge> : null}</s-table-cell>}
                </s-table-row>
              );
            })}
          </s-table-body>
        </s-table>
      </s-stack>
    </s-section>
  );
}

export function ProductDetail({ product }: { product: ProductDetailDTO }) {
  const hasImages = product.variants.some((v) => v.imageUrl);
  const hasBarcodes = product.variants.some((v) => v.barcode);
  const hasWeights = product.variants.some((v) => v.weightLb);
  return (
    <>
      <s-section heading="Overview">
        <s-stack direction="block" gap="small-200">
          <s-stack direction="inline" gap="small-200" alignItems="center">
            <SyncStateBadge state={product.syncState} />
            {product.shopifyAdminUrl && (
              <s-link href={product.shopifyAdminUrl} target="_blank">
                Open in Shopify admin
              </s-link>
            )}
          </s-stack>
          <s-text>
            {product.vendorName} · {product.productType ?? "—"} · {product.variantCount} variants ·{" "}
            {formatPriceRange(product.minPrice, product.maxPrice)}
          </s-text>
          <s-text color="subdued">
            Key {product.familyKey} · fetched {formatDateTime(product.fetchedAt)}
          </s-text>
          {product.descriptionHtml && <s-paragraph>{toPlainText(product.descriptionHtml)}</s-paragraph>}
        </s-stack>
      </s-section>

      <s-section heading="Product organization">
        <s-table>
          <s-table-header-row>
            <s-table-header listSlot="primary">Field</s-table-header>
            <s-table-header>Value</s-table-header>
          </s-table-header-row>
          <s-table-body>
            <s-table-row>
              <s-table-cell>Vendor</s-table-cell>
              <s-table-cell>{product.vendorName}</s-table-cell>
            </s-table-row>
            <s-table-row>
              <s-table-cell>Type</s-table-cell>
              <s-table-cell>{product.productType ?? "—"}</s-table-cell>
            </s-table-row>
            <s-table-row>
              <s-table-cell>Collection</s-table-cell>
              <s-table-cell>{product.collection ?? "—"}</s-table-cell>
            </s-table-row>
            <s-table-row>
              <s-table-cell>Tags</s-table-cell>
              <s-table-cell>{product.tags.length ? product.tags.join(", ") : "—"}</s-table-cell>
            </s-table-row>
            <s-table-row>
              <s-table-cell>Options</s-table-cell>
              <s-table-cell>{product.options.join(" × ")}</s-table-cell>
            </s-table-row>
            <s-table-row>
              <s-table-cell>Inventory</s-table-cell>
              <s-table-cell>{product.inventoryTracked ? "Tracked (vendor stock)" : "Not tracked (made to order)"}</s-table-cell>
            </s-table-row>
          </s-table-body>
        </s-table>
      </s-section>

      {product.images.length > 0 && (
        <s-section heading={`Images (${product.images.length})`}>
          <s-stack direction="block" gap="small-200">
            <s-stack direction="inline" gap="small-200">
              {product.images.map((img) => (
                <s-thumbnail key={img.url} src={img.url} alt={img.alt} size="large" />
              ))}
            </s-stack>
            <s-text color="subdued">Missing images and SanMar's “image not available” placeholders are dropped when the product is created.</s-text>
          </s-stack>
        </s-section>
      )}

      <s-section heading={`Variants (${product.variantCount})`}>
        <s-table>
          <s-table-header-row>
            {hasImages && <s-table-header>Image</s-table-header>}
            {product.options.map((name) => (
              <s-table-header key={name}>{name}</s-table-header>
            ))}
            <s-table-header listSlot="primary">SKU</s-table-header>
            {hasBarcodes && <s-table-header>Barcode</s-table-header>}
            {hasWeights && <s-table-header format="numeric">Weight</s-table-header>}
            <s-table-header format="currency">Price</s-table-header>
            <s-table-header format="numeric">Inventory</s-table-header>
            <s-table-header>Shopify</s-table-header>
          </s-table-header-row>
          <s-table-body>
            {product.variants.map((v) => (
              <s-table-row key={v.key}>
                {hasImages && (
                  <s-table-cell>{v.imageUrl ? <s-thumbnail src={v.imageUrl} alt={v.optionValues[0] ?? ""} size="small" /> : "—"}</s-table-cell>
                )}
                {v.optionValues.map((value, i) => (
                  <s-table-cell key={i}>{value}</s-table-cell>
                ))}
                <s-table-cell>{v.sku}</s-table-cell>
                {hasBarcodes && <s-table-cell>{v.barcode ?? "—"}</s-table-cell>}
                {hasWeights && <s-table-cell>{v.weightLb ? `${v.weightLb} lb` : "—"}</s-table-cell>}
                <s-table-cell>${v.price}</s-table-cell>
                <s-table-cell>{v.inventory ?? "Made to order"}</s-table-cell>
                <s-table-cell>
                  <s-badge tone={v.synced ? "success" : "neutral"}>{v.synced ? "Linked" : "New"}</s-badge>
                </s-table-cell>
              </s-table-row>
            ))}
          </s-table-body>
        </s-table>
        {product.variants.length < product.variantCount && (
          <s-text color="subdued">Showing the first {product.variants.length} variants.</s-text>
        )}
      </s-section>

      <MetafieldsSection product={product} />
    </>
  );
}
