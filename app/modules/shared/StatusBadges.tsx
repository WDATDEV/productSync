import type { SyncState } from "../../shared/dto";
import type { JobStatus } from "../../shared/vendors";

type Tone = "auto" | "neutral" | "info" | "success" | "caution" | "warning" | "critical";

const JOB_TONES: Record<JobStatus, Tone> = {
  queued: "info",
  running: "info",
  succeeded: "success",
  failed: "critical",
  cancelled: "neutral",
};

export function JobStatusBadge({ status }: { status: JobStatus }) {
  return <s-badge tone={JOB_TONES[status]}>{status}</s-badge>;
}

const SYNC_LABELS: Record<SyncState, { label: string; tone: Tone }> = {
  new: { label: "Not in this store", tone: "neutral" },
  synced: { label: "Synced", tone: "success" },
  changed: { label: "Changed", tone: "warning" },
};

export function SyncStateBadge({ state }: { state: SyncState }) {
  const { label, tone } = SYNC_LABELS[state];
  return <s-badge tone={tone}>{label}</s-badge>;
}
