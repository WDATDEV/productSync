import { useEffect, useRef, useState } from "react";
import { useRevalidator } from "react-router";
import type { JobDTO, VendorSummaryDTO } from "../../shared/dto";
import { isJobActive, type JobType } from "../../shared/vendors";
import { useCreateJob, useJobPolling } from "../jobs/api";
import { JobProgress } from "../jobs/JobProgress";
import { formatRelative } from "../shared/format";

interface Props {
  summary: VendorSummaryDTO;
  /** Products ticked in the table — "Sync selected" pushes only these. */
  selectedKeys: string[];
  onClearSelection: () => void;
}

type Mode = "preview" | "live";

const checked = (event: Event) => (event.currentTarget as HTMLInputElement).checked;
const storeName = (shop: string) => shop.replace(/\.myshopify\.com$/, "");
const count = (n: number) => n.toLocaleString();

function Stat({ value, label }: { value: string; label: string }) {
  return (
    <s-box padding="small-200" background="subdued" borderRadius="base">
      <s-stack direction="block" gap="none">
        <s-text type="strong">{value}</s-text>
        <s-text color="subdued">{label}</s-text>
      </s-stack>
    </s-box>
  );
}

export function SyncPanel({ summary, selectedKeys, onClearSelection }: Props) {
  const { createJob, pending, job: createdJob, error } = useCreateJob();
  const [mode, setMode] = useState<Mode>("preview");
  const [force, setForce] = useState(false);
  const [overwriteContent, setOverwriteContent] = useState(false);
  const [limit, setLimit] = useState("");
  const [showMore, setShowMore] = useState(false);

  const current: JobDTO | null = createdJob ?? summary.activeJob;
  const job = useJobPolling(current);
  const active = job ? isJobActive(job.status) : false;
  const busy = pending || active;
  const preview = mode === "preview";
  const store = storeName(summary.shop);
  const vendor = summary.label;

  // When a job finishes, reload the page data (counts, sync states).
  const revalidator = useRevalidator();
  const wasActive = useRef(active);
  useEffect(() => {
    if (wasActive.current && !active) revalidator.revalidate();
    wasActive.current = active;
  }, [active, revalidator]);

  const start = (type: JobType, familyKeys: string[] = []) => {
    const parsedLimit = Number.parseInt(limit, 10);
    createJob({
      vendor: summary.vendor,
      type,
      dryRun: type === "fetch" ? false : preview,
      force,
      overwriteContent,
      limit: Number.isFinite(parsedLimit) && parsedLimit > 0 ? parsedLimit : null,
      familyKeys,
    });
    if (familyKeys.length) onClearSelection();
  };

  const otherStores = summary.linkedElsewhere.map((s) => `${count(s.count)} in ${storeName(s.shop)}`).join(", ");

  return (
    <s-section heading={`Sync ${vendor} with Shopify`}>
      <s-stack direction="block" gap="base">
        {!summary.configured && (
          <s-banner tone="warning" heading={`${vendor} isn't connected yet`}>
            <s-stack direction="block" gap="small-200">
              <s-text>
                Add the {vendor} login details in <s-link href="/app/settings">Settings</s-link> to download products.
              </s-text>
              {summary.configIssues.length > 0 && <s-text color="subdued">Details: {summary.configIssues.join(" · ")}</s-text>}
            </s-stack>
          </s-banner>
        )}

        <s-grid gridTemplateColumns="1fr 1fr 1fr" gap="small-200">
          <Stat value={count(summary.catalogCount)} label={`${vendor} products`} />
          <Stat value={count(summary.syncedCount)} label={`in ${store}`} />
          <Stat value={formatRelative(summary.catalogFetchedAt)} label="last download" />
        </s-grid>

        {summary.configured && summary.configIssues.length > 0 && (
          <s-text color="subdued">
            {summary.vendor === "sanmar"
              ? "Products come from the SanMar files uploaded on this page. Add the SanMar SFTP login in Settings to download them automatically."
              : summary.configIssues.join(" · ")}
          </s-text>
        )}

        {summary.linkedElsewhere.length > 0 && (
          <s-banner tone="info">
            You're working in <s-text type="strong">{store}</s-text>. {vendor} products already in other stores ({otherStores}) are
            not touched by anything you do here.
          </s-banner>
        )}

        <s-divider />

        {/* Step 1 */}
        <s-stack direction="block" gap="small-200">
          <s-heading>1. Get the latest products</s-heading>
          <s-text color="subdued">
            Download {vendor}'s current products, prices and stock into this app. Your store doesn't change.
          </s-text>
          <s-stack direction="inline" gap="small-200">
            <s-button disabled={busy || !summary.configured} loading={pending} onClick={() => start("fetch")}>
              Get latest products
            </s-button>
          </s-stack>
        </s-stack>

        <s-divider />

        {/* Step 2 */}
        <s-stack direction="block" gap="small-200">
          <s-heading>2. Update your store</s-heading>
          <s-choice-list
            label="What should happen?"
            labelAccessibilityVisibility="exclusive"
            values={[mode]}
            onChange={(e: Event) => {
              const values = (e.currentTarget as unknown as { values: string[] }).values;
              setMode(values[0] === "live" ? "live" : "preview");
            }}
          >
            <s-choice value="preview">
              Preview first
              <s-text slot="details">See what would be added or changed. Nothing in your store changes.</s-text>
            </s-choice>
            <s-choice value="live">
              Update my store
              <s-text slot="details">Add new products and update existing ones in {store}.</s-text>
            </s-choice>
          </s-choice-list>

          <s-stack direction="inline" gap="small-200">
            <s-button variant="primary" disabled={busy || summary.catalogCount === 0} onClick={() => start("push")}>
              {preview ? "Preview changes" : "Update store"}
            </s-button>
            <s-button disabled={busy || !summary.configured} onClick={() => start("full")}>
              {preview ? "Get latest, then preview" : "Get latest, then update"}
            </s-button>
            {selectedKeys.length > 0 && (
              <s-button disabled={busy} onClick={() => start("push", selectedKeys)}>
                {preview ? "Preview" : "Update"} {selectedKeys.length} selected
              </s-button>
            )}
          </s-stack>
          {!preview && (
            <s-text color="subdued">Tip: preview first if you haven't checked the changes yet.</s-text>
          )}
        </s-stack>

        <s-stack direction="inline">
          <s-button variant="tertiary" icon={showMore ? "chevron-up" : "chevron-down"} onClick={() => setShowMore((v) => !v)}>
            {showMore ? "Hide options" : "More options"}
          </s-button>
        </s-stack>

        {showMore && (
          <s-box padding="base" background="subdued" borderRadius="base">
            <s-stack direction="block" gap="base">
              <s-number-field
                label="How many products"
                placeholder="All products"
                details="Only handle this many products — handy for a quick test."
                min={1}
                value={limit}
                onInput={(e: Event) => setLimit((e.currentTarget as HTMLInputElement).value)}
              />
              <s-checkbox
                label={`Replace titles and descriptions with ${vendor}'s`}
                details="Leave off to keep any edits your team made in Shopify. New products always get the vendor's text."
                checked={overwriteContent}
                onChange={(e: Event) => setOverwriteContent(checked(e))}
              />
              <s-checkbox
                label="Re-check every product"
                details="Also checks products that look unchanged, and allows removing many colors or sizes at once. Slower."
                checked={force}
                onChange={(e: Event) => setForce(checked(e))}
              />
            </s-stack>
          </s-box>
        )}

        {error && <s-banner tone="critical">{error}</s-banner>}
        {job && <JobProgress job={job} />}
      </s-stack>
    </s-section>
  );
}
