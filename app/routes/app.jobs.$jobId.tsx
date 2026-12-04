import type { HeadersFunction, LoaderFunctionArgs } from "react-router";
import { useLoaderData } from "react-router";
import { boundary } from "@shopify/shopify-app-react-router/server";
import { requireAdmin } from "../.server/auth/guard";
import { handle } from "../.server/http/errors";
import { jobService } from "../.server/services/jobService";
import { jobIdSchema, parseOrThrow } from "../.server/validation/schemas";
import type { JobDetailDTO } from "../shared/dto";
import { useJobPolling } from "../modules/jobs/api";
import { JobLog } from "../modules/jobs/JobLog";
import { JobProgress } from "../modules/jobs/JobProgress";
import { formatDateTime } from "../modules/shared/format";

export const loader = async ({ request, params }: LoaderFunctionArgs) =>
  handle(async () => {
    const admin = await requireAdmin(request);
    const id = parseOrThrow(jobIdSchema, params.jobId);
    return { job: await jobService.get(admin, id) };
  });

export default function JobPage() {
  const { job: initial } = useLoaderData<typeof loader>();
  const job = (useJobPolling(initial) ?? initial) as JobDetailDTO;
  return (
    <s-page heading="Sync job" inlineSize="large">
      <s-link slot="breadcrumb-actions" href="/app/jobs">
        Sync history
      </s-link>
      <s-section heading="Progress">
        <JobProgress job={job} showLink={false} />
      </s-section>
      <s-section heading="Log (newest first)">
        <JobLog lines={job.log ?? []} />
      </s-section>
      <s-section slot="aside" heading="Details">
        <s-unordered-list>
          <s-list-item>Queued {formatDateTime(job.createdAt)}</s-list-item>
          <s-list-item>Started {formatDateTime(job.startedAt)}</s-list-item>
          <s-list-item>Finished {formatDateTime(job.finishedAt)}</s-list-item>
          <s-list-item>Triggered by {job.triggeredBy ?? "unknown"}</s-list-item>
          <s-list-item>
            Options: {job.options.dryRun ? "preview only" : "store updated"}
            {job.options.force ? ", force" : ""}
            {job.options.overwriteContent ? ", overwrite content" : ""}
            {job.options.limit ? `, limit ${job.options.limit}` : ""}
            {job.options.familyKeys.length ? `, ${job.options.familyKeys.length} selected` : ""}
          </s-list-item>
        </s-unordered-list>
      </s-section>
    </s-page>
  );
}

export const headers: HeadersFunction = (headersArgs) => boundary.headers(headersArgs);
