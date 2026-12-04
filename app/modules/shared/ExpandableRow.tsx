import { useId, useState, type ReactNode } from "react";
import { StatusPill, type PillTone } from "./StatusPill";

interface Props {
  label: string;
  status: { tone: PillTone; icon: string; label: string };
  /** Start expanded — used for rows that need attention. */
  defaultOpen?: boolean;
  children: ReactNode;
}

/**
 * A status row: [chevron] label ……… [status tag]. The chevron on the left toggles
 * the details underneath. It's a real <button> with aria-expanded, so it works by
 * keyboard and is announced by screen readers.
 */
export function ExpandableRow({ label, status, defaultOpen = false, children }: Props) {
  const [open, setOpen] = useState(defaultOpen);
  const detailsId = useId();

  return (
    <div>
      <div style={{ display: "flex", alignItems: "center", gap: 8, minHeight: 28 }}>
        <button
          type="button"
          aria-expanded={open}
          aria-controls={detailsId}
          onClick={() => setOpen((o) => !o)}
          style={{
            display: "flex",
            alignItems: "center",
            gap: 6,
            flex: 1,
            minWidth: 0,
            padding: "4px 0",
            border: 0,
            background: "none",
            color: "inherit",
            font: "inherit",
            textAlign: "left",
            cursor: "pointer",
          }}
        >
          <s-icon type={open ? "chevron-down" : "chevron-right"} size="small" />
          <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{label}</span>
        </button>
        <StatusPill tone={status.tone} icon={status.icon} label={status.label} />
      </div>
      <div id={detailsId} hidden={!open} style={{ padding: "0 0 6px 22px" }}>
        <s-text color="subdued">{children}</s-text>
      </div>
    </div>
  );
}
