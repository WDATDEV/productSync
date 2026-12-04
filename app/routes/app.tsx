import type { HeadersFunction, LoaderFunctionArgs } from "react-router";
import { Outlet, useLoaderData, useRouteError, useRouteLoaderData } from "react-router";
import { boundary } from "@shopify/shopify-app-react-router/server";
import { AppProvider } from "@shopify/shopify-app-react-router/react";
import { requireAdmin } from "../.server/auth/guard";
import { handle } from "../.server/http/errors";
import { VENDOR_LABELS, VENDORS } from "../shared/vendors";
import { AppErrorPage, appErrorMessage } from "../modules/shared/AppErrorPage";

/**
 * Layout for every /app/* page. requireAdmin() here plus in each child loader
 * means no dashboard page renders without a valid Shopify admin session for an
 * allow-listed shop.
 */
export const loader = async ({ request }: LoaderFunctionArgs) =>
  handle(async () => {
    await requireAdmin(request);
    // The API key is public by design (App Bridge needs it in the browser); the secret never leaves the server.
    return { apiKey: process.env.SHOPIFY_API_KEY || "" };
  });

export default function App() {
  const { apiKey } = useLoaderData<typeof loader>();

  return (
    <AppProvider apiKey={apiKey}>
      <s-app-nav>
        <s-link href="/app">Dashboard</s-link>
        {VENDORS.map((vendor) => (
          <s-link key={vendor} href={`/app/vendors/${vendor}`}>
            {VENDOR_LABELS[vendor]}
          </s-link>
        ))}
        <s-link href="/app/jobs">Sync history</s-link>
        <s-link href="/app/settings">Settings</s-link>
      </s-app-nav>
      <Outlet />
    </AppProvider>
  );
}

// Our own errors ({ error }) get a plain-text page. Everything else goes to Shopify's
// boundary, which must handle its auth responses so their headers reach the browser.
export function ErrorBoundary() {
  const error = useRouteError();
  const layout = useRouteLoaderData<typeof loader>("routes/app");
  const appError = appErrorMessage(error);
  if (appError) {
    const page = <AppErrorPage status={appError.status} message={appError.message} />;
    return layout?.apiKey ? <AppProvider apiKey={layout.apiKey}>{page}</AppProvider> : page;
  }
  return boundary.error(error);
}

export const headers: HeadersFunction = (headersArgs) => {
  return boundary.headers(headersArgs);
};
