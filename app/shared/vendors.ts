/**
 * Vendor + job vocabulary shared by the browser and the server.
 * Pure constants only — never import server code or secrets here.
 */

export const VENDORS = ["fourover", "sanmar"] as const;
export type VendorId = (typeof VENDORS)[number];

export const VENDOR_LABELS: Record<VendorId, string> = {
  fourover: "4over",
  sanmar: "SanMar",
};

export const VENDOR_DESCRIPTIONS: Record<VendorId, string> = {
  fourover: "Print products from the 4over REST API",
  sanmar: "Apparel from SanMar's EPDD/SDL catalog feed (SFTP)",
};

export function isVendorId(value: unknown): value is VendorId {
  return typeof value === "string" && (VENDORS as readonly string[]).includes(value);
}

/** fetch = pull vendor catalog into the dashboard; push = write it to Shopify; full = both. */
export const JOB_TYPES = ["fetch", "push", "full"] as const;
export type JobType = (typeof JOB_TYPES)[number];

export const JOB_TYPE_LABELS: Record<JobType, string> = {
  fetch: "Get latest products",
  push: "Update store",
  full: "Get latest + update store",
};

export const JOB_STATUSES = ["queued", "running", "succeeded", "failed", "cancelled"] as const;
export type JobStatus = (typeof JOB_STATUSES)[number];

export const ACTIVE_JOB_STATUSES: readonly JobStatus[] = ["queued", "running"];

export function isJobActive(status: string): boolean {
  return (ACTIVE_JOB_STATUSES as readonly string[]).includes(status);
}
