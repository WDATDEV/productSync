import type { JobDTO } from "../../shared/dto";
import { JOB_TYPE_LABELS, VENDOR_LABELS, isJobActive } from "../../shared/vendors";
import { formatDuration } from "../shared/format";
import { JobStatusBadge } from "../shared/StatusBadges";
import { useCancelJob } from "./api";

export function JobProgress({ job, showLink = true }: { job: JobDTO; showLink?: boolean }) {
  const { cancelJob, pending, error } = useCancelJob();
  const active = isJobActive(job.status);
  const verb = job.options.dryRun ? "would be " : "";
  const pct = job.total > 0 ? Math.min(100, Math.round((job.processed / job.total) * 100)) : 0;

  return (
    <s-stack direction="block" gap="small-200">
      <s-stack direction="inline" gap="small-200" alignItems="center">
        <JobStatusBadge status={job.status} />
        <s-text type="strong">
          {VENDOR_LABELS[job.vendor]} · {JOB_TYPE_LABELS[job.type]}
          {job.options.dryRun ? " (preview)" : ""}
        </s-text>
        <s-text color="subdued">{formatDuration(job.startedAt, job.finishedAt)}</s-text>
      </s-stack>

      {active && job.total > 0 && (
        <s-progress value={pct} max={100} accessibilityLabel={`${pct}% complete`} />
      )}

      <s-text color="subdued">
        {job.processed.toLocaleString()} of {job.total ? job.total.toLocaleString() : "?"} checked · {job.created} {verb}added ·{" "}
        {job.updated} {verb}updated · {job.unchanged} already up to date · {job.skipped} skipped · {job.failed} failed
      </s-text>

      {job.error && (
        <s-banner tone="critical" heading="Job failed">
          {job.error}
        </s-banner>
      )}
      {error && <s-banner tone="critical">{error}</s-banner>}

      <s-stack direction="inline" gap="small-200">
        {showLink && <s-link href={`/app/jobs/${job.id}`}>View log</s-link>}
        {active && (
          <s-button variant="tertiary" tone="critical" loading={pending} onClick={() => cancelJob(job.id)}>
            Cancel
          </s-button>
        )}
      </s-stack>
    </s-stack>
  );
}
