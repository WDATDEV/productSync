/**
 * GET  /app/api/vendors/:vendor/settings — settings view (secret values never included)
 * POST /app/api/vendors/:vendor/settings — save { values, clear }
 */
import type { ActionFunctionArgs, LoaderFunctionArgs } from "react-router";
import { apiRoute } from "../.server/http/api";
import { saveSettingsSchema, settingsService } from "../.server/services/settingsService";
import { parseJsonBody, parseOrThrow, vendorSchema } from "../.server/validation/schemas";

export const loader = ({ request, params }: LoaderFunctionArgs) =>
  apiRoute(request, { method: "GET" }, async () => {
    const vendor = parseOrThrow(vendorSchema, params.vendor);
    return { settings: await settingsService.view(vendor) };
  });

export const action = ({ request, params }: ActionFunctionArgs) =>
  apiRoute(request, { method: "POST", limit: "settings" }, async (admin) => {
    const vendor = parseOrThrow(vendorSchema, params.vendor);
    const input = await parseJsonBody(saveSettingsSchema, request);
    return { settings: await settingsService.save(admin, vendor, input), saved: true };
  });
