/**
 * POST /app/api/jobs — queue a sync job.   GET — recent jobs.
 * apiRoute: same-origin only, Shopify session token + shop allowlist, rate limited.
 */
import type { ActionFunctionArgs, LoaderFunctionArgs } from "react-router";
import { apiRoute } from "../.server/http/api";
import { jobService } from "../.server/services/jobService";
import { createJobSchema, parseJsonBody } from "../.server/validation/schemas";

export const loader = ({ request }: LoaderFunctionArgs) =>
  apiRoute(request, { method: "GET" }, async (admin) => ({ jobs: await jobService.list(admin) }));

export const action = ({ request }: ActionFunctionArgs) =>
  apiRoute(request, { method: "POST", limit: "jobs", status: 201 }, async (admin) => {
    const input = await parseJsonBody(createJobSchema, request);
    return { job: await jobService.enqueue(admin, input) };
  });
