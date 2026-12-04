/** POST /app/api/sanmar/uploads/:uploadId/complete — validate the CSV and replace the catalog file. */
import type { ActionFunctionArgs } from "react-router";
import { z } from "zod";
import { apiRoute } from "../.server/http/api";
import { methodNotAllowed, toErrorResponse } from "../.server/http/errors";
import { uploadService } from "../.server/services/uploadService";
import { parseOrThrow } from "../.server/validation/schemas";

const uploadIdSchema = z.string().regex(/^[a-f0-9]{32}$/, "Invalid upload id");

export const loader = async () => toErrorResponse(methodNotAllowed());

export const action = ({ request, params }: ActionFunctionArgs) =>
  apiRoute(request, { method: "POST", limit: "uploads" }, async (admin) => {
    const id = parseOrThrow(uploadIdSchema, params.uploadId);
    return { file: await uploadService.complete(admin, id) };
  });
