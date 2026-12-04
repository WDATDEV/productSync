/** System health + API security shapes sent to the dashboard (counts and states only). */
import type { VendorId } from "./vendors";

export const SECURITY_EVENT_TYPES = [
  "invalid_session",
  "shop_not_allowed",
  "staff_not_allowed",
  "invalid_input",
  "wrong_method",
  "cross_origin",
  "rate_limited",
] as const;
export type SecurityEventType = (typeof SECURITY_EVENT_TYPES)[number];

/** Fixed order = fixed chart color per reason, whatever the counts are. */
export const SECURITY_EVENT_LABELS: Record<SecurityEventType, string> = {
  invalid_session: "Invalid or expired session",
  shop_not_allowed: "Store not allowed",
  staff_not_allowed: "Staff not allowed",
  invalid_input: "Invalid input",
  wrong_method: "Wrong request method",
  cross_origin: "Cross-origin request",
  rate_limited: "Rate limit exceeded",
};

export type CheckState = "pass" | "warn" | "fail" | "info";

export type SecurityGroup = "access" | "network" | "data";

/** Display order + headings for the API security card. */
export const SECURITY_GROUPS: { id: SecurityGroup; label: string }[] = [
  { id: "access", label: "Access control" },
  { id: "network", label: "Network & transport" },
  { id: "data", label: "Secrets & data" },
];

export interface SecurityCheck {
  group: SecurityGroup;
  id: string;
  label: string;
  state: CheckState;
  detail: string;
}

export interface SystemHealthDTO {
  windowDays: number;
  jobOutcomes: { succeeded: number; failed: number; cancelled: number };
  worker: { state: "online" | "offline" | "never"; lastSeenAt: string | null; startedAt: string | null };
  vendors: { vendor: VendorId; label: string; configured: boolean; catalogFetchedAt: string | null; lastJobStatus: string | null }[];
}

export interface SecurityOverviewDTO {
  windowDays: number;
  /** One entry per day (oldest first), zero-filled, with a count per reason. */
  daily: { day: string; counts: Record<SecurityEventType, number> }[];
  totalBlocked: number;
  checks: SecurityCheck[];
}
