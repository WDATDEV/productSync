import { isRouteErrorResponse } from "react-router";

/**
 * Errors our own loaders throw are JSON responses: { error: "safe public message" }.
 * Returns that message, or null for anything else (e.g. Shopify auth responses).
 */
export function appErrorMessage(error: unknown): { status: number; message: string } | null {
  if (!isRouteErrorResponse(error)) return null;
  const data = error.data as unknown;
  if (data && typeof data === "object" && "error" in data && typeof (data as { error: unknown }).error === "string") {
    return { status: error.status, message: (data as { error: string }).error };
  }
  return null;
}

/** Plain-text error page — the message is rendered as text, never as HTML. */
export function AppErrorPage({ status, message }: { status: number; message: string }) {
  const heading = status === 403 ? "Access denied" : status === 404 ? "Not found" : "Something went wrong";
  return (
    <s-page heading={heading}>
      <s-section>
        <s-stack direction="block" gap="base">
          <s-banner tone="critical">{message}</s-banner>
          {status >= 500 && (
            <s-paragraph color="subdued">
              Details are in the terminal running <code>npm run dev</code>.
            </s-paragraph>
          )}
          <s-link href="/app">Back to dashboard</s-link>
        </s-stack>
      </s-section>
    </s-page>
  );
}
