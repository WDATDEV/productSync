/** POST /app/api/jobs/:jobId/cancel — cancel a queued or running job. */
import type { ActionFunctionArgs } from "react-router";
import { apiRoute } from "../.server/http/api";
import { methodNotAllowed, toErrorResponse } from "../.server/http/errors";
import { jobService } from "../.server/services/jobService";
import { jobIdSchema, parseOrThrow } from "../.server/validation/schemas";

export const loader = async () => toErrorResponse(methodNotAllowed());

export const action = ({ request, params }: ActionFunctionArgs) =>
  apiRoute(request, { method: "POST", limit: "jobs" }, async (admin) => {
    const id = parseOrThrow(jobIdSchema, params.jobId);
    return { job: await jobService.cancel(admin, id) };
  });
