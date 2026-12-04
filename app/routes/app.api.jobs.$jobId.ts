/** GET /app/api/jobs/:jobId — job status + log (polled by the dashboard while a job runs). */
import type { LoaderFunctionArgs } from "react-router";
import { apiRoute } from "../.server/http/api";
import { methodNotAllowed, toErrorResponse } from "../.server/http/errors";
import { jobService } from "../.server/services/jobService";
import { jobIdSchema, parseOrThrow } from "../.server/validation/schemas";

export const loader = ({ request, params }: LoaderFunctionArgs) =>
  apiRoute(request, { method: "GET" }, async (admin) => {
    const id = parseOrThrow(jobIdSchema, params.jobId);
    return { job: await jobService.get(admin, id) };
  });

export const action = async () => toErrorResponse(methodNotAllowed());
