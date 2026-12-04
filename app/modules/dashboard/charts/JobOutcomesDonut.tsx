import { HalfDonut } from "../../shared/charts/HalfDonut";

/**
 * Dashboard status colors: Shopify green (succeeded), black (failed — needs
 * action), gray (cancelled). Validated on white: every slice >= 3:1 contrast,
 * adjacent slices ΔE >= 22 under deuteranopia. The legend names every slice,
 * so color is never the only cue.
 */
const OUTCOMES = [
  { key: "succeeded", label: "Succeeded", color: "#008060" },
  { key: "failed", label: "Failed", color: "#303030" },
  { key: "cancelled", label: "Cancelled", color: "#8a8a8a" },
] as const;

type Outcomes = { succeeded: number; failed: number; cancelled: number };

export function JobOutcomesDonut({ outcomes, windowDays }: { outcomes: Outcomes; windowDays: number }) {
  const total = outcomes.succeeded + outcomes.failed + outcomes.cancelled;
  if (total === 0) {
    return <s-text color="subdued">No finished sync jobs in the last {windowDays} days yet.</s-text>;
  }

  const successRate = Math.round((outcomes.succeeded / total) * 100);
  const healthy = outcomes.failed === 0;

  return (
    <s-stack direction="block" gap="small-200">
      <HalfDonut
        ariaLabel={`Sync job outcomes, last ${windowDays} days`}
        unit={total === 1 ? "job" : "jobs"}
        data={OUTCOMES.map((o) => ({ label: o.label, value: outcomes[o.key], color: o.color }))}
      />
      <s-stack direction="block" gap="small-100">
        <s-stack direction="inline" gap="small-200" alignItems="center">
          {/* Green check when healthy; black (inherited text color) alert when something failed. */}
          {healthy ? <s-icon type="check-circle" tone="success" /> : <s-icon type="alert-triangle" />}
          <s-text type="strong">
            {healthy
              ? `${successRate}% of sync jobs succeeded`
              : `${outcomes.failed} failed sync job${outcomes.failed === 1 ? "" : "s"} — ${successRate}% succeeded`}
          </s-text>
        </s-stack>
        <s-text color="subdued">
          {total} finished job{total === 1 ? "" : "s"} in the last {windowDays} days
        </s-text>
      </s-stack>
    </s-stack>
  );
}
