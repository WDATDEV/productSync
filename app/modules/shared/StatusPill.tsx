/**
 * Fixed-width status tag. Polaris <s-badge> always sizes to its text, so a list of
 * tags ends up ragged; this keeps every tag the same width.
 *
 * Three tones only, used the same way on every dashboard card:
 *   pass   — green  — working / passing
 *   action — black  — needs someone to act (failed, offline, needs setup, review)
 *   info   — gray   — informational or optional
 * The icon + word carry the meaning too, so it never relies on color alone.
 */
export type PillTone = "pass" | "action" | "info";

export const PILL_TONES: Record<PillTone, { bg: string; fg: string }> = {
  pass: { bg: "#cdfee1", fg: "#0c5132" },
  action: { bg: "#303030", fg: "#ffffff" },
  info: { bg: "#ebebeb", fg: "#616161" },
};

export const PILL_WIDTH = 112;

export function StatusPill({ tone, icon, label }: { tone: PillTone; icon: string; label: string }) {
  const { bg, fg } = PILL_TONES[tone];
  return (
    <span
      style={{
        display: "inline-flex",
        alignItems: "center",
        justifyContent: "center",
        gap: 4,
        width: PILL_WIDTH,
        flex: "none",
        boxSizing: "border-box",
        padding: "2px 8px",
        borderRadius: 8,
        background: bg,
        color: fg,
        fontSize: 12,
        fontWeight: 550,
        lineHeight: "20px",
        whiteSpace: "nowrap",
      }}
    >
      {/* s-icon ignores the inherited text color, so on the black tag it is forced to white. */}
      <span style={{ display: "inline-flex", filter: tone === "action" ? "brightness(0) invert(1)" : undefined }}>
        <s-icon type={icon as never} size="small" />
      </span>
      {label}
    </span>
  );
}
