import { useEffect, useState, type ReactNode } from "react";
import { PolarisVizProvider } from "@shopify/polaris-viz";
import "@shopify/polaris-viz/build/esm/styles.css";

/**
 * polaris-viz measures the DOM, so charts render only in the browser. During
 * server rendering (and the first client paint) a same-height placeholder keeps
 * the layout from jumping. The Light theme matches the Shopify admin.
 */
export function ChartFrame({ height, label, children }: { height: number; label: string; children: ReactNode }) {
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  return (
    // overflow hidden + own stacking context: the chart (incl. its legend) can never paint over
    // the sections next to or below it — that was the old donut's legend overlapping the worker rows.
    <div style={{ height, width: "100%", position: "relative", overflow: "hidden", isolation: "isolate" }} aria-label={label}>
      {mounted ? <PolarisVizProvider defaultTheme="Light">{children}</PolarisVizProvider> : null}
    </div>
  );
}
