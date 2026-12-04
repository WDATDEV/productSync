import type { HeadersFunction, LoaderFunctionArgs } from "react-router";
import { useLoaderData } from "react-router";
import { boundary } from "@shopify/shopify-app-react-router/server";
import { requireAdmin } from "../.server/auth/guard";
import { handle } from "../.server/http/errors";
import { settingsService } from "../.server/services/settingsService";
import { VENDORS } from "../shared/vendors";
import { VendorSettingsForm } from "../modules/settings/VendorSettingsForm";

export const loader = async ({ request }: LoaderFunctionArgs) =>
  handle(async () => {
    await requireAdmin(request);
    return { settings: await Promise.all(VENDORS.map((v) => settingsService.view(v))) };
  });

export default function SettingsPage() {
  const { settings } = useLoaderData<typeof loader>();
  return (
    <s-page heading="Settings">
      {settings.map((view) => (
        <VendorSettingsForm key={view.vendor} initial={view} />
      ))}
      <s-section slot="aside" heading="How credentials are stored">
        <s-paragraph>
          Values saved here override the server&apos;s .env file. Passwords and API keys are encrypted before they are
          stored and are never shown again — to change one, type the new value.
        </s-paragraph>
        <s-paragraph>Settings apply to every store this app is used on.</s-paragraph>
      </s-section>
    </s-page>
  );
}

export const headers: HeadersFunction = (headersArgs) => boundary.headers(headersArgs);
