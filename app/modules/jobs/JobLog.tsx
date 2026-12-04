import type { JobLogLine } from "../../shared/dto";

const LEVEL_TONE = { info: "auto", warn: "caution", error: "critical" } as const;

/** Log lines are plain text rendered as React text nodes — never as HTML. */
export function JobLog({ lines }: { lines: JobLogLine[] }) {
  if (lines.length === 0) return <s-text color="subdued">No log output yet.</s-text>;
  return (
    <s-box padding="base" background="subdued" borderRadius="base">
      <s-stack direction="block" gap="small-400">
        {[...lines].reverse().map((line, i) => (
          <s-text key={`${line.at}-${i}`} tone={LEVEL_TONE[line.level]} fontVariantNumeric="tabular-nums">
            {new Date(line.at).toLocaleTimeString()} {line.level === "info" ? "" : `[${line.level}] `}
            {line.message}
          </s-text>
        ))}
      </s-stack>
    </s-box>
  );
}
