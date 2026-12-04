import {
  SECURITY_GROUPS,
  type CheckState,
  type SecurityCheck,
  type SecurityOverviewDTO,
} from "../../shared/health";
import { ExpandableRow } from "../shared/ExpandableRow";
import type { PillTone } from "../shared/StatusPill";
import { BlockedRequestsChart } from "./charts/BlockedRequestsChart";
import { GroupHeading, StatTile } from "./CardParts";

/** green = passing, black = needs action, gray = informational / optional. */
const CHECK: Record<CheckState, { tone: PillTone; icon: string; label: string }> = {
  pass: { tone: "pass", icon: "check-circle", label: "Pass" },
  warn: { tone: "action", icon: "alert-triangle", label: "Review" },
  fail: { tone: "action", icon: "x-circle", label: "Fix" },
  info: { tone: "info", icon: "info", label: "Info" },
};

/** Needs-action rows first, then passing, then informational. */
const ORDER: Record<CheckState, number> = { fail: 0, warn: 1, pass: 2, info: 3 };

const needsAction = (c: SecurityCheck) => c.state === "fail" || c.state === "warn";

export function ApiSecurityCard({ security }: { security: SecurityOverviewDTO }) {
  const scored = security.checks.filter((c) => c.state !== "info");
  const passing = scored.filter((c) => c.state === "pass").length;
  const actions = security.checks.filter(needsAction).length;

  return (
    <s-section heading="API security">
      <s-stack direction="block" gap="base">
        <s-grid gridTemplateColumns="1fr 1fr" gap="base">
          <StatTile
            label={`Blocked requests · ${security.windowDays} days`}
            value={String(security.totalBlocked)}
            note={security.totalBlocked === 0 ? "Nothing blocked" : "Rejected before reaching the app"}
          />
          <StatTile
            label="Security checks"
            value={`${passing} of ${scored.length}`}
            note={actions === 0 ? "All passing" : `${actions} need${actions === 1 ? "s" : ""} action`}
            tone={actions === 0 ? "pass" : "action"}
          />
        </s-grid>

        {security.totalBlocked > 0 ? (
          <BlockedRequestsChart daily={security.daily} />
        ) : (
          <s-text color="subdued">
            No blocked requests in the last {security.windowDays} days. Requests without a valid Shopify session, from
            other stores, from other websites, over the rate limit or with invalid input are counted here.
          </s-text>
        )}

        {SECURITY_GROUPS.map((group) => {
          const checks = security.checks
            .filter((c) => c.group === group.id)
            .sort((a, b) => ORDER[a.state] - ORDER[b.state]);
          if (checks.length === 0) return null;
          const groupScored = checks.filter((c) => c.state !== "info");
          const groupPassing = groupScored.filter((c) => c.state === "pass").length;
          return (
            <s-stack key={group.id} direction="block" gap="small-100">
              <s-divider />
              <GroupHeading
                title={group.label}
                summary={groupScored.length ? `${groupPassing} of ${groupScored.length} passing` : "Info only"}
                tone={checks.some(needsAction) ? "action" : groupScored.length ? "pass" : "info"}
              />
              {checks.map((check) => (
                <ExpandableRow key={check.id} label={check.label} status={CHECK[check.state]} defaultOpen={needsAction(check)}>
                  {check.detail}
                </ExpandableRow>
              ))}
            </s-stack>
          );
        })}
      </s-stack>
    </s-section>
  );
}
