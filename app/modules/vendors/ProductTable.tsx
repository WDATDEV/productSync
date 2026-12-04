import { useNavigate, useSearchParams } from "react-router";
import type { ProductListDTO } from "../../shared/dto";
import type { VendorId } from "../../shared/vendors";
import { formatPriceRange } from "../shared/format";
import { SyncStateBadge } from "../shared/StatusBadges";

interface Props {
  vendor: VendorId;
  list: ProductListDTO;
  selected: Set<string>;
  onToggle: (familyKey: string) => void;
  /** Products in the dashboard for this vendor, before filters. */
  catalogCount: number;
}

export function ProductTable({ vendor, list, selected, onToggle, catalogCount }: Props) {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const pages = Math.max(1, Math.ceil(list.total / list.pageSize));

  const goTo = (page: number) => {
    const next = new URLSearchParams(params);
    next.set("page", String(page));
    navigate(`?${next.toString()}`);
  };

  if (list.total === 0) {
    return (
      catalogCount === 0 ? (
        <s-empty-state heading="No catalog yet">
          <s-paragraph>
            {vendor === "sanmar"
              ? "Upload the SanMar CSVs under Catalog files, or click Fetch catalog in the Sync section."
              : "Click Fetch catalog in the Sync section to load this vendor's products."}
          </s-paragraph>
        </s-empty-state>
      ) : (
        <s-empty-state heading="No synced products" />
      )
    );
  }

  return (
    <s-stack direction="block" gap="small-200">
      <s-table
        paginate
        hasPreviousPage={list.page > 1}
        hasNextPage={list.page < pages}
        onPreviousPage={() => goTo(list.page - 1)}
        onNextPage={() => goTo(list.page + 1)}
      >
        <s-table-header-row>
          <s-table-header>Select</s-table-header>
          <s-table-header listSlot="primary">Product</s-table-header>
          <s-table-header>Category</s-table-header>
          <s-table-header format="numeric">Variants</s-table-header>
          <s-table-header format="currency">Price</s-table-header>
          <s-table-header>Shopify</s-table-header>
        </s-table-header-row>
        <s-table-body>
          {list.items.map((item) => (
            <s-table-row key={item.familyKey}>
              <s-table-cell>
                <s-checkbox
                  accessibilityLabel={`Select ${item.title}`}
                  checked={selected.has(item.familyKey)}
                  onChange={() => onToggle(item.familyKey)}
                />
              </s-table-cell>
              <s-table-cell>
                <s-stack direction="inline" gap="small-200" alignItems="center">
                  {item.imageUrl && <s-thumbnail src={item.imageUrl} alt="" size="small" />}
                  <s-stack direction="block" gap="none">
                    <s-link href={`/app/vendors/${vendor}/${encodeURIComponent(item.familyKey)}`}>{item.title}</s-link>
                    <s-text color="subdued">{item.codes.split(" ").slice(0, 3).join(" · ")}</s-text>
                  </s-stack>
                </s-stack>
              </s-table-cell>
              <s-table-cell>{item.category ?? "—"}</s-table-cell>
              <s-table-cell>{item.variantCount}</s-table-cell>
              <s-table-cell>{formatPriceRange(item.minPrice, item.maxPrice)}</s-table-cell>
              <s-table-cell>
                <SyncStateBadge state={item.syncState} />
              </s-table-cell>
            </s-table-row>
          ))}
        </s-table-body>
      </s-table>
      <s-text color="subdued">
        Page {list.page} of {pages} · {list.total} products
      </s-text>
    </s-stack>
  );
}
