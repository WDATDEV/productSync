/** POST /app/api/vendors/:vendor/test — try the saved credentials (4over API / SanMar SFTP). */
import type { ActionFunctionArgs } from "react-router";
import { apiRoute } from "../.server/http/api";
import { methodNotAllowed, toErrorResponse } from "../.server/http/errors";
import { settingsService } from "../.server/services/settingsService";
import { parseOrThrow, vendorSchema } from "../.server/validation/schemas";

export const loader = async () => toErrorResponse(methodNotAllowed());

export const action = ({ request, params }: ActionFunctionArgs) =>
  apiRoute(request, { method: "POST", limit: "vendorTest" }, async () => {
    const vendor = parseOrThrow(vendorSchema, params.vendor);
    return { test: await settingsService.testConnection(vendor) };
  });
