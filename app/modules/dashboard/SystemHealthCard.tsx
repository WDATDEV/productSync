import type { SystemHealthDTO } from "../../shared/health";
import { ExpandableRow } from "../shared/ExpandableRow";
import { formatRelative } from "../shared/format";
import type { PillTone } from "../shared/StatusPill";
import { GroupHeading } from "./CardParts";
import { JobOutcomesDonut } from "./charts/JobOutcomesDonut";

type Status = { tone: PillTone; icon: string; label: string };

/** green = working, black = needs action, gray = informational. */
const WORKER: Record<SystemHealthDTO["worker"]["state"], Status> = {
  online: { tone: "pass", icon: "check-circle", label: "Online" },
  offline: { tone: "action", icon: "x-circle", label: "Offline" },
  never: { tone: "action", icon: "alert-triangle", label: "Not started" },
};

const CONFIGURED: Status = { tone: "pass", icon: "check-circle", label: "Configured" };
const NEEDS_SETUP: Status = { tone: "action", icon: "alert-triangle", label: "Needs setup" };

const JOB_STATUS: Record<string, string> = {
  succeeded: "last sync succeeded",
  failed: "last sync failed",
  cancelled: "last sync was cancelled",
  running: "a sync is running",
  queued: "a sync is queued",
};

export function SystemHealthCard({ health }: { health: SystemHealthDTO }) {
  const worker = WORKER[health.worker.state];
  const configured = health.vendors.filter((v) => v.configured).length;
  // Vendors that need setup first.
  const vendors = [...health.vendors].sort((a, b) => Number(a.configured) - Number(b.configured));

  return (
    <s-section heading="System health">
      <s-stack direction="block" gap="base">
        <s-stack direction="block" gap="small-200">
          <GroupHeading title={`Sync jobs · last ${health.windowDays} days`} summary="Finished jobs by outcome" tone="info" />
          <JobOutcomesDonut outcomes={health.jobOutcomes} windowDays={health.windowDays} />
        </s-stack>

        <s-stack direction="block" gap="small-100">
          <s-divider />
          <GroupHeading
            title="Sync worker"
            summary={health.worker.state === "online" ? "Processing jobs" : "Not processing jobs"}
            tone={worker.tone}
          />
          <ExpandableRow label="Background worker" status={worker} defaultOpen={health.worker.state !== "online"}>
            {health.worker.state === "never"
              ? "Run npm run worker so queued syncs are processed."
              : health.worker.state === "offline"
                ? `Last seen ${formatRelative(health.worker.lastSeenAt)} — queued syncs won't run until it's restarted.`
                : `Running since ${formatRelative(health.worker.startedAt)}; checks in every 15 seconds.`}
          </ExpandableRow>
        </s-stack>

        <s-stack direction="block" gap="small-100">
          <s-divider />
          <GroupHeading
            title="Vendors"
            summary={`${configured} of ${health.vendors.length} configured`}
            tone={configured === health.vendors.length ? "pass" : "action"}
          />
          {vendors.map((v) => (
            <ExpandableRow key={v.vendor} label={v.label} defaultOpen={!v.configured} status={v.configured ? CONFIGURED : NEEDS_SETUP}>
              Catalog fetched {formatRelative(v.catalogFetchedAt)}
              {v.lastJobStatus && JOB_STATUS[v.lastJobStatus] ? ` · ${JOB_STATUS[v.lastJobStatus]}` : ""}
              {v.configured ? "" : " · add the connection details in Settings"}
            </ExpandableRow>
          ))}
        </s-stack>
      </s-stack>
    </s-section>
  );
}
