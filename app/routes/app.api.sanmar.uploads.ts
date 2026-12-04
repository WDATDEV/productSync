/** POST /app/api/sanmar/uploads — start a chunked catalog upload { kind, fileName, size }. */
import type { ActionFunctionArgs } from "react-router";
import { z } from "zod";
import { apiRoute } from "../.server/http/api";
import { methodNotAllowed, toErrorResponse } from "../.server/http/errors";
import { uploadService } from "../.server/services/uploadService";
import { parseJsonBody } from "../.server/validation/schemas";

const startSchema = z
  .object({
    kind: z.enum(["epdd", "sdl"]),
    fileName: z.string().min(1).max(255),
    size: z.number().int().positive(),
  })
  .strict();

export const loader = async () => toErrorResponse(methodNotAllowed());

export const action = ({ request }: ActionFunctionArgs) =>
  apiRoute(request, { method: "POST", limit: "uploads", status: 201 }, async (admin) => {
    const input = await parseJsonBody(startSchema, request);
    return uploadService.start(admin, input);
  });
