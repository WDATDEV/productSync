import type { JobDTO } from "../../shared/dto";
import { JOB_TYPE_LABELS, VENDOR_LABELS } from "../../shared/vendors";
import { formatDateTime, formatDuration } from "../shared/format";
import { JobStatusBadge } from "../shared/StatusBadges";

export function JobTable({ jobs }: { jobs: JobDTO[] }) {
  if (jobs.length === 0) {
    return <s-paragraph color="subdued">No sync jobs yet.</s-paragraph>;
  }
  return (
    <s-table>
      <s-table-header-row>
        <s-table-header listSlot="primary">Job</s-table-header>
        <s-table-header>Status</s-table-header>
        <s-table-header format="numeric">Created</s-table-header>
        <s-table-header format="numeric">Updated</s-table-header>
        <s-table-header format="numeric">Skipped / failed</s-table-header>
        <s-table-header>Started</s-table-header>
        <s-table-header>Duration</s-table-header>
      </s-table-header-row>
      <s-table-body>
        {jobs.map((job) => (
          <s-table-row key={job.id}>
            <s-table-cell>
              <s-link href={`/app/jobs/${job.id}`}>
                {VENDOR_LABELS[job.vendor]} · {JOB_TYPE_LABELS[job.type]}
                {job.options.dryRun ? " (preview)" : ""}
              </s-link>
            </s-table-cell>
            <s-table-cell>
              <JobStatusBadge status={job.status} />
            </s-table-cell>
            <s-table-cell>{job.created}</s-table-cell>
            <s-table-cell>{job.updated}</s-table-cell>
            <s-table-cell>
              {job.skipped} / {job.failed}
            </s-table-cell>
            <s-table-cell>{formatDateTime(job.startedAt ?? job.createdAt)}</s-table-cell>
            <s-table-cell>{formatDuration(job.startedAt, job.finishedAt)}</s-table-cell>
          </s-table-row>
        ))}
      </s-table-body>
    </s-table>
  );
}
