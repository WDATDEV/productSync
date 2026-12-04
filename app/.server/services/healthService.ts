/**
 * System health + API security overview for the dashboard. Reports states and
 * counts only — never secret values, IPs or request contents.
 */
import tls from "node:tls";
import prisma from "../../db.server";
import type { VendorSummaryDTO } from "../../shared/dto";
import {
  SECURITY_EVENT_TYPES,
  type SecurityCheck,
  type SecurityEventType,
  type SecurityOverviewDTO,
  type SystemHealthDTO,
} from "../../shared/health";
import type { AdminContext } from "../auth/guard";
import { getAppConfig } from "../config/env";
import { decryptSecret, isEncryptionConfigured } from "../config/secretBox";
import { securityRepository } from "../repositories/securityRepository";
import { tlsVerificationDisabled } from "../security/hardening";
import { appOrigin } from "../security/origin";
import { RATE_LIMITS } from "../security/rateLimit";
import { redactText } from "../security/redact";

/** Feeds known-bad strings through the redactor; any surviving canary means masking is broken. */
function redactionSelfTest() {
  const canary = "zq9CanaryValue7x";
  const samples = [
    `GET https://api.4over.com/printproducts/products?apikey=${canary}&signature=${canary}`,
    `Authorization: Bearer ${canary}${canary}`,
    `{"password":"${canary}"}`,
    `FOUROVER_PRIVATE_KEY=${canary}`,
    `shpat_${"a".repeat(32)}`,
    "staff jane.doe@example.com",
  ];
  const out = samples.map(redactText).join("\n");
  return !out.includes(canary) && !out.includes("shpat_") && !out.includes("jane.doe@");
}

const JOB_WINDOW_DAYS = 30;
const SECURITY_WINDOW_DAYS = 14;
/** Worker beats every 15 s; allow a few missed beats before calling it offline. */
const WORKER_OFFLINE_AFTER_MS = 60_000;

const dayString = (d: Date) => d.toISOString().slice(0, 10);

function lastDays(n: number): string[] {
  const days: string[] = [];
  const now = Date.now();
  for (let i = n - 1; i >= 0; i -= 1) days.push(dayString(new Date(now - i * 86_400_000)));
  return days;
}

async function securityChecks(): Promise<SecurityCheck[]> {
  const { ALLOWED_SHOPS, ALLOWED_STAFF_EMAILS } = getAppConfig();
  const checks: SecurityCheck[] = [];

  checks.push({
    id: "shops",
    group: "access",
    label: "Store allowlist",
    state: "pass",
    detail: `${ALLOWED_SHOPS.length} store${ALLOWED_SHOPS.length === 1 ? "" : "s"} allowed; every other store is refused`,
  });

  const encryption = isEncryptionConfigured();
  checks.push({
    id: "encryption",
    group: "data",
    label: "Credential encryption key",
    state: encryption ? "pass" : "fail",
    detail: encryption ? "SETTINGS_ENCRYPTION_KEY is set (AES-256-GCM)" : "SETTINGS_ENCRYPTION_KEY is missing from .env",
  });

  const secrets = await prisma.vendorSetting.findMany({ where: { secret: true }, select: { vendor: true, key: true, value: true } });
  const unreadable = encryption
    ? secrets.filter((s) => {
        try {
          decryptSecret(s.value, `${s.vendor}:${s.key}`);
          return false;
        } catch {
          return true;
        }
      }).length
    : secrets.length;
  checks.push({
    id: "secrets",
    group: "data",
    label: "Saved credentials",
    state: secrets.length === 0 ? "info" : unreadable ? "fail" : "pass",
    detail:
      secrets.length === 0
        ? "No API keys or passwords saved in the dashboard"
        : unreadable
          ? `${unreadable} of ${secrets.length} can't be decrypted — re-enter them in Settings`
          : `${secrets.length} stored encrypted, never sent to the browser`,
  });

  checks.push({
    id: "staff",
    group: "access",
    label: "Staff access",
    state: ALLOWED_STAFF_EMAILS.length ? "pass" : "info",
    detail: ALLOWED_STAFF_EMAILS.length
      ? `Limited to ${ALLOWED_STAFF_EMAILS.length} staff email${ALLOWED_STAFF_EMAILS.length === 1 ? "" : "s"}`
      : "Any staff member with access to this app (set ALLOWED_STAFF_EMAILS to restrict)",
  });

  const appUrl = process.env.SHOPIFY_APP_URL ?? "";
  checks.push({
    id: "https",
    group: "network",
    label: "HTTPS app URL",
    state: appUrl.startsWith("https://") ? "pass" : "fail",
    detail: appUrl.startsWith("https://")
      ? "App is served over HTTPS, with HSTS and nosniff headers"
      : "SHOPIFY_APP_URL is not an https:// URL",
  });

  const tlsMinOk = ["TLSv1.2", "TLSv1.3"].includes(tls.DEFAULT_MIN_VERSION);
  const tlsOk = tlsMinOk && !tlsVerificationDisabled();
  checks.push({
    id: "tls",
    group: "network",
    label: "Outbound HTTPS (TLS 1.2+)",
    state: tlsOk ? "pass" : "fail",
    detail: tlsOk
      ? `Calls to 4over, SanMar and Shopify require ${tls.DEFAULT_MIN_VERSION} or newer with certificate checks; 4over only over https://…4over.com`
      : "TLS is below 1.2 or certificate checks are disabled (NODE_TLS_REJECT_UNAUTHORIZED=0)",
  });

  const origin = appOrigin();
  checks.push({
    id: "cors",
    group: "access",
    label: "CORS policy",
    state: origin ? "pass" : "fail",
    detail: origin
      ? `Internal API accepts same-origin requests from ${origin} only; no cross-origin access is granted`
      : "SHOPIFY_APP_URL is missing, so the allowed origin can't be determined",
  });

  checks.push({
    id: "rate-limit",
    group: "access",
    label: "Rate limits",
    state: "pass",
    detail:
      `Per store: ${RATE_LIMITS.all.limit} requests/min, ${RATE_LIMITS.jobs.limit} job starts/min, ` +
      `${RATE_LIMITS.vendorTest.limit} connection tests/min. Catalogs are served from the local database, ` +
      `never fetched live on page load.`,
  });

  const redactionOk = redactionSelfTest();
  checks.push({
    id: "log-redaction",
    group: "data",
    label: "Secrets masked in logs",
    state: redactionOk ? "pass" : "fail",
    detail: redactionOk
      ? "API keys, signatures, tokens, passwords and emails are scrubbed from logs, stack traces and job messages"
      : "Log redaction self-test failed — check app/.server/security/redact.ts",
  });

  const ipConfirmed = /^(1|true|yes)$/i.test(process.env.FOUROVER_IP_ALLOWLIST_CONFIRMED ?? "");
  checks.push({
    id: "ip-allowlist",
    group: "network",
    label: "4over key IP restriction",
    state: ipConfirmed ? "pass" : "info",
    detail: ipConfirmed
      ? "4over has restricted the API keys to this server's static IP"
      : "Optional: once the app runs on a host with a static IP, ask 4over support to restrict the keys to it, then set FOUROVER_IP_ALLOWLIST_CONFIRMED=true",
  });

  return checks;
}

export const healthService = {
  async systemHealth(admin: AdminContext, vendors: VendorSummaryDTO[]): Promise<SystemHealthDTO> {
    const since = new Date(Date.now() - JOB_WINDOW_DAYS * 86_400_000);
    const [grouped, beat] = await Promise.all([
      prisma.syncJob.groupBy({
        by: ["status"],
        where: { shop: admin.shop, createdAt: { gte: since }, status: { in: ["succeeded", "failed", "cancelled"] } },
        _count: true,
      }),
      securityRepository.lastHeartbeat(),
    ]);
    const count = (status: string) => grouped.find((g) => g.status === status)?._count ?? 0;
    const workerState = !beat ? "never" : Date.now() - beat.lastSeenAt.getTime() < WORKER_OFFLINE_AFTER_MS ? "online" : "offline";

    return {
      windowDays: JOB_WINDOW_DAYS,
      jobOutcomes: { succeeded: count("succeeded"), failed: count("failed"), cancelled: count("cancelled") },
      worker: {
        state: workerState,
        lastSeenAt: beat?.lastSeenAt.toISOString() ?? null,
        startedAt: beat?.startedAt.toISOString() ?? null,
      },
      vendors: vendors.map((v) => ({
        vendor: v.vendor,
        label: v.label,
        configured: v.configured,
        catalogFetchedAt: v.catalogFetchedAt,
        lastJobStatus: v.lastJob?.status ?? null,
      })),
    };
  },

  async securityOverview(): Promise<SecurityOverviewDTO> {
    const days = lastDays(SECURITY_WINDOW_DAYS);
    const rows = await securityRepository.dailyCounts(days[0]);
    const daily = days.map((day) => {
      const counts = Object.fromEntries(SECURITY_EVENT_TYPES.map((t) => [t, 0])) as Record<SecurityEventType, number>;
      for (const row of rows) {
        if (row.day === day && (SECURITY_EVENT_TYPES as readonly string[]).includes(row.type)) {
          counts[row.type as SecurityEventType] = row.count;
        }
      }
      return { day, counts };
    });
    return {
      windowDays: SECURITY_WINDOW_DAYS,
      daily,
      totalBlocked: daily.reduce((sum, d) => sum + Object.values(d.counts).reduce((a, b) => a + b, 0), 0),
      checks: await securityChecks(),
    };
  },
};
