/**
 * Small layout pieces shared by the System health and API security cards, so
 * both cards are organised the same way: stat tiles on top, then titled groups
 * of status rows.
 *
 * Text stays in the theme's text inks; only a small dot carries the group's
 * status color (green / black / gray), next to words that say the same thing.
 */
import { PILL_TONES, type PillTone } from "../shared/StatusPill";

const DOT: Record<PillTone, string> = {
  pass: "#008060",
  action: PILL_TONES.action.bg,
  info: "#8a8a8a",
};

export function StatTile({ label, value, note, tone }: { label: string; value: string; note?: string; tone?: PillTone }) {
  return (
    <s-box padding="small-200 base" borderRadius="base" background="subdued">
      <s-stack direction="block" gap="none">
        <s-text color="subdued">{label}</s-text>
        <s-heading>{value}</s-heading>
        {note && (
          <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
            {tone && <StatusDot tone={tone} />}
            <s-text color="subdued">{note}</s-text>
          </span>
        )}
      </s-stack>
    </s-box>
  );
}

export function GroupHeading({ title, summary, tone }: { title: string; summary: string; tone: PillTone }) {
  return (
    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, paddingTop: 4 }}>
      <s-text type="strong">{title}</s-text>
      <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
        <StatusDot tone={tone} />
        <s-text color="subdued">{summary}</s-text>
      </span>
    </div>
  );
}

function StatusDot({ tone }: { tone: PillTone }) {
  return (
    <span aria-hidden="true" style={{ width: 8, height: 8, borderRadius: "50%", background: DOT[tone], flex: "none" }} />
  );
}
