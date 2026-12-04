/** POST /app/api/sanmar/uploads/:uploadId?offset=N — append one chunk (application/octet-stream). */
import type { ActionFunctionArgs } from "react-router";
import { z } from "zod";
import { apiRoute } from "../.server/http/api";
import { methodNotAllowed, toErrorResponse } from "../.server/http/errors";
import { readBodyLimited, uploadService } from "../.server/services/uploadService";
import { parseOrThrow, parseSearchParams } from "../.server/validation/schemas";
import { UPLOAD_CHUNK_BYTES, UPLOAD_MAX_BYTES } from "../shared/settings";

const uploadIdSchema = z.string().regex(/^[a-f0-9]{32}$/, "Invalid upload id");
const querySchema = z.object({ offset: z.coerce.number().int().min(0).max(UPLOAD_MAX_BYTES) });

export const loader = async () => toErrorResponse(methodNotAllowed());

export const action = ({ request, params }: ActionFunctionArgs) =>
  apiRoute(request, { method: "POST", limit: "uploads" }, async (admin) => {
    const id = parseOrThrow(uploadIdSchema, params.uploadId);
    const { offset } = parseSearchParams(querySchema, request);
    const bytes = await readBodyLimited(request, UPLOAD_CHUNK_BYTES);
    return uploadService.appendChunk(admin, id, offset, bytes);
  });
