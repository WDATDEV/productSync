import type { HeadersFunction, LoaderFunctionArgs } from "react-router";
import { useLoaderData } from "react-router";
import { boundary } from "@shopify/shopify-app-react-router/server";
import { requireAdmin } from "../.server/auth/guard";
import { handle } from "../.server/http/errors";
import { catalogService } from "../.server/services/catalogService";
import { familyKeySchema, parseOrThrow, vendorSchema } from "../.server/validation/schemas";
import { VENDOR_LABELS } from "../shared/vendors";
import { ProductDetail } from "../modules/vendors/ProductDetail";

export const loader = async ({ request, params }: LoaderFunctionArgs) =>
  handle(async () => {
    const admin = await requireAdmin(request);
    const vendor = parseOrThrow(vendorSchema, params.vendor);
    const familyKey = parseOrThrow(familyKeySchema, params.familyKey);
    return { vendor, product: await catalogService.productDetail(admin, vendor, familyKey) };
  });

export default function VendorProductPage() {
  const { vendor, product } = useLoaderData<typeof loader>();
  return (
    <s-page heading={product.title} inlineSize="large">
      <s-link slot="breadcrumb-actions" href={`/app/vendors/${vendor}`}>
        {VENDOR_LABELS[vendor]}
      </s-link>
      <ProductDetail product={product} />
    </s-page>
  );
}

export const headers: HeadersFunction = (headersArgs) => boundary.headers(headersArgs);
