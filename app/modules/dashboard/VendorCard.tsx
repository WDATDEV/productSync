import type { VendorSummaryDTO } from "../../shared/dto";
import { JobProgress } from "../jobs/JobProgress";
import { formatRelative } from "../shared/format";

export function VendorCard({ summary }: { summary: VendorSummaryDTO }) {
  const job = summary.activeJob ?? summary.lastJob;
  return (
    <s-section heading={summary.label}>
      <s-stack direction="block" gap="base">
        <s-text color="subdued">{summary.description}</s-text>
        {!summary.configured && (
          <s-banner tone="warning" heading="Not configured">
            {summary.configIssues.join(" · ")}
          </s-banner>
        )}
        <s-grid gridTemplateColumns="1fr 1fr 1fr" gap="base">
          <s-stack direction="block" gap="none">
            <s-text color="subdued">In dashboard</s-text>
            <s-heading>{summary.catalogCount}</s-heading>
          </s-stack>
          <s-stack direction="block" gap="none">
            <s-text color="subdued">Linked in this store</s-text>
            <s-heading>{summary.syncedCount}</s-heading>
            {summary.linkedElsewhere.map((s) => (
              <s-text key={s.shop} color="subdued">
                {s.count} in {s.shop.replace(/\.myshopify\.com$/, "")}
              </s-text>
            ))}
          </s-stack>
          <s-stack direction="block" gap="none">
            <s-text color="subdued">Catalog fetched</s-text>
            <s-heading>{formatRelative(summary.catalogFetchedAt)}</s-heading>
          </s-stack>
        </s-grid>
        {job && <JobProgress job={job} />}
        <s-button href={`/app/vendors/${summary.vendor}`} variant="primary">
          Open {summary.label}
        </s-button>
      </s-stack>
    </s-section>
  );
}
