import { useState } from "react";
import type { HeadersFunction, LoaderFunctionArgs } from "react-router";
import { useLoaderData } from "react-router";
import { boundary } from "@shopify/shopify-app-react-router/server";
import { requireAdmin } from "../.server/auth/guard";
import { handle } from "../.server/http/errors";
import { catalogService } from "../.server/services/catalogService";
import { uploadService } from "../.server/services/uploadService";
import { parseOrThrow, parseSearchParams, productListQuerySchema, vendorSchema } from "../.server/validation/schemas";
import { ProductFilters } from "../modules/vendors/ProductFilters";
import { ProductTable } from "../modules/vendors/ProductTable";
import { SyncPanel } from "../modules/vendors/SyncPanel";
import { CatalogUpload } from "../modules/vendors/CatalogUpload";

export const loader = async ({ request, params }: LoaderFunctionArgs) =>
  handle(async () => {
    const admin = await requireAdmin(request);
    const vendor = parseOrThrow(vendorSchema, params.vendor);
    const query = parseSearchParams(productListQuerySchema, request);
    const [summary, list, files] = await Promise.all([
      catalogService.vendorSummary(admin, vendor),
      catalogService.listProducts(admin, vendor, query),
      vendor === "sanmar" ? uploadService.catalogFiles() : Promise.resolve(null),
    ]);
    return { summary, list, query, files };
  });

export default function VendorProducts() {
  const { summary, list, query, files } = useLoaderData<typeof loader>();
  const [selected, setSelected] = useState<Set<string>>(new Set());

  const toggle = (key: string) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });

  return (
    <s-page heading={`${summary.label} products`} inlineSize="large">
      {files ? (
        // SanMar: Sync and Catalog files side by side; stacked when the page is narrow.
        <s-query-container>
          <s-grid gridTemplateColumns="@container (inline-size > 900px) 1fr 1fr, 1fr" gap="base">
            <SyncPanel summary={summary} selectedKeys={[...selected]} onClearSelection={() => setSelected(new Set())} />
            <CatalogUpload files={files} />
          </s-grid>
        </s-query-container>
      ) : (
        <SyncPanel summary={summary} selectedKeys={[...selected]} onClearSelection={() => setSelected(new Set())} />
      )}
      <s-section heading={`Synced products (${summary.syncedCount.toLocaleString()})`}>
        <s-stack direction="block" gap="base">
          <ProductFilters q={query.q} category={query.category} categories={list.categories} />
          <ProductTable vendor={summary.vendor} list={list} selected={selected} onToggle={toggle} catalogCount={summary.catalogCount} />
        </s-stack>
      </s-section>
    </s-page>
  );
}

export const headers: HeadersFunction = (headersArgs) => boundary.headers(headersArgs);
