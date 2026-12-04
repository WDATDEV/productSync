import { BarChart } from "@shopify/polaris-viz";
import { SECURITY_EVENT_LABELS, SECURITY_EVENT_TYPES, type SecurityOverviewDTO } from "../../../shared/health";
import { ChartFrame } from "./ChartFrame";

const shortDay = (day: string) =>
  new Date(`${day}T00:00:00Z`).toLocaleDateString(undefined, { month: "short", day: "numeric", timeZone: "UTC" });

/**
 * Stacked daily bars, one series per reason. Every reason is always present
 * (zero-filled) in a fixed order, so each keeps the same theme color even on
 * days when others are empty. Colors come from the polaris-viz categorical theme.
 */
export function BlockedRequestsChart({ daily }: { daily: SecurityOverviewDTO["daily"] }) {
  const data = SECURITY_EVENT_TYPES.map((type) => ({
    name: SECURITY_EVENT_LABELS[type],
    data: daily.map((d) => ({ key: shortDay(d.day), value: d.counts[type] })),
  }));
  return (
    <ChartFrame height={240} label="Blocked requests per day, by reason">
      <BarChart data={data} type="stacked" showLegend xAxisOptions={{ labelFormatter: (v) => String(v) }} />
    </ChartFrame>
  );
}
