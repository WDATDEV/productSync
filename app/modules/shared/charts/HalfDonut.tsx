import { useState } from "react";
import { arc, pie, type PieArcDatum } from "d3-shape";

export interface HalfDonutSlice {
  label: string;
  value: number;
  /** Fixed per entity (never by rank), so a slice keeps its color as values change. */
  color: string;
}

interface Props {
  data: HalfDonutSlice[];
  /** Accessible name for the whole chart. */
  ariaLabel: string;
  /** Text under the total in the center, e.g. "jobs". */
  unit: string;
  size?: number;
  thickness?: number;
}

const GROW = 8; // px a hovered slice grows outwards
const START = -Math.PI / 2; // 9 o'clock …
const END = Math.PI / 2; // … to 3 o'clock, over the top
const PAD = 0.03; // spacing between slices (radians)
const CORNER = 4; // rounded slice ends

const pct = (value: number, total: number) => (total ? Math.round((value / total) * 100) : 0);

/**
 * Half donut (9 → 3 o'clock) with rounded, spaced slices. Hovering or focusing a
 * slice grows it outwards (it doesn't move) and shows its value in the center;
 * the legend below always lists every value, so nothing depends on hover or color.
 */
export function HalfDonut({ data, ariaLabel, unit, size = 260, thickness = 48 }: Props) {
  const [active, setActive] = useState<number | null>(null);
  const total = data.reduce((sum, d) => sum + d.value, 0);
  const outer = size / 2;
  const inner = outer - thickness;
  const cx = outer + GROW;
  const cy = outer + GROW;

  // Zero-value slices are left out of the ring (they'd be empty slivers) but stay in the legend.
  const arcs = pie<HalfDonutSlice>()
    .value((d) => d.value)
    .sort(null)
    .startAngle(START)
    .endAngle(END)
    .padAngle(PAD)(data.filter((d) => d.value > 0));

  const path = (d: PieArcDatum<HalfDonutSlice>, grown: boolean) =>
    arc<PieArcDatum<HalfDonutSlice>>()
      .innerRadius(inner)
      .outerRadius(grown ? outer + GROW : outer)
      .cornerRadius(CORNER)(d) ?? "";

  const focused = active !== null ? data[active] : null;

  return (
    <div style={{ width: "100%" }}>
      <svg
        role="img"
        aria-label={`${ariaLabel}: ${data.map((d) => `${d.label} ${d.value}`).join(", ")}`}
        viewBox={`0 0 ${size + GROW * 2} ${outer + GROW + 4}`}
        style={{ display: "block", width: "100%", maxWidth: size + GROW * 2, margin: "0 auto", overflow: "visible" }}
      >
        <g transform={`translate(${cx}, ${cy})`}>
          {arcs.map((a) => {
            const index = data.indexOf(a.data);
            const isActive = active === index;
            return (
              <path
                key={a.data.label}
                d={path(a, isActive)}
                fill={a.data.color}
                opacity={active === null || isActive ? 1 : 0.55}
                tabIndex={0}
                role="button"
                aria-label={`${a.data.label}: ${a.data.value} (${pct(a.data.value, total)}%)`}
                style={{ cursor: "default", outline: "none", transition: "d 150ms ease, opacity 150ms ease" }}
                onMouseEnter={() => setActive(index)}
                onMouseLeave={() => setActive(null)}
                onFocus={() => setActive(index)}
                onBlur={() => setActive(null)}
              />
            );
          })}
          <text textAnchor="middle" y={-22} style={{ fontSize: 28, fontWeight: 650, fill: "currentColor" }}>
            {focused ? focused.value : total}
          </text>
          <text textAnchor="middle" y={-4} style={{ fontSize: 12, fill: "currentColor", opacity: 0.65 }}>
            {focused ? `${focused.label} · ${pct(focused.value, total)}%` : unit}
          </text>
        </g>
      </svg>

      <ul style={{ listStyle: "none", padding: 0, margin: "12px 0 0", display: "flex", flexWrap: "wrap", justifyContent: "center", gap: "8px 20px" }}>
        {data.map((d, index) => (
          <li
            key={d.label}
            style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 13, opacity: active === null || active === index ? 1 : 0.6 }}
            onMouseEnter={() => setActive(index)}
            onMouseLeave={() => setActive(null)}
          >
            <span aria-hidden="true" style={{ width: 10, height: 10, borderRadius: 3, background: d.color, flex: "none" }} />
            <span>{d.label}</span>
            <span style={{ fontWeight: 600, fontVariantNumeric: "tabular-nums" }}>{d.value}</span>
            <span style={{ opacity: 0.65, fontVariantNumeric: "tabular-nums" }}>{pct(d.value, total)}%</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
