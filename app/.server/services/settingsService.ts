/**
 * Vendor credentials entered in the dashboard.
 *
 * - Values are validated per field, secrets are encrypted before they are stored.
 * - The browser only ever receives non-secret values plus "is set" flags.
 * - Saved values override .env; clearing a field falls back to .env / defaults.
 */
import { z } from "zod";
import {
  VENDOR_SETTING_FIELDS,
  type ConnectionTestResult,
  type SettingFieldView,
  type VendorSettingsView,
} from "../../shared/settings";
import type { VendorId } from "../../shared/vendors";
import type { AdminContext } from "../auth/guard";
import {
  getFourOverConfig,
  getSanmarConfig,
  type ConfigOverrides,
  type ConfigResult,
  type FourOverConfig,
  type SanmarConfig,
} from "../config/env";
import { decryptSecret, encryptSecret, isEncryptionConfigured } from "../config/secretBox";
import { badRequest } from "../http/errors";
import { settingsRepository } from "../repositories/settingsRepository";
import { redactMessage, registerSecret } from "../security/redact";

const DEFAULTS: Record<string, string> = {
  SANMAR_SFTP_HOST: "ftp.sanmar.com",
  SANMAR_SFTP_PORT: "2200",
  SANMAR_SFTP_FOLDER: "SanMarPDD",
};

// Printable, single-line text only (no control characters / newlines).
const singleLine = (max: number) =>
  z
    .string()
    .max(max)
    // eslint-disable-next-line no-control-regex
    .regex(/^[^\u0000-\u001f\u007f]*$/, "must be a single line without control characters");

const FIELD_SCHEMAS: Record<string, z.ZodTypeAny> = {
  FOUROVER_PUBLIC_KEY: singleLine(200),
  FOUROVER_PRIVATE_KEY: singleLine(200),
  SANMAR_SFTP_HOST: singleLine(253).regex(/^[A-Za-z0-9.-]+$/, "must be a host name such as ftp.sanmar.com"),
  SANMAR_SFTP_PORT: z.string().regex(/^\d{1,5}$/, "must be a number").refine((v) => Number(v) >= 1 && Number(v) <= 65535, "must be 1–65535"),
  SANMAR_SFTP_USER: singleLine(200),
  SANMAR_SFTP_PASSWORD: singleLine(500),
  SANMAR_SFTP_FOLDER: singleLine(200)
    .regex(/^[A-Za-z0-9_./ -]+$/, "may only contain letters, numbers, spaces and _ . / -")
    .refine((v) => !v.split("/").includes(".."), "may not contain .."),
};

export const saveSettingsSchema = z
  .object({
    /** Field -> new value. Omitted or "" secret = keep the stored secret. "" non-secret = clear. */
    values: z.record(z.string(), z.string()).default({}),
    /** Fields to remove from the dashboard (fall back to .env / defaults). */
    clear: z.array(z.string()).max(20).default([]),
  })
  .strict();
export type SaveSettingsInput = z.infer<typeof saveSettingsSchema>;

/** Decrypted dashboard overrides for a vendor. Server-only — never returned to a client. */
async function loadOverrides(vendor: VendorId): Promise<{ overrides: ConfigOverrides; problems: string[] }> {
  const rows = await settingsRepository.list(vendor);
  const overrides: ConfigOverrides = {};
  const problems: string[] = [];
  for (const row of rows) {
    if (!row.secret) {
      overrides[row.key] = row.value;
      continue;
    }
    try {
      overrides[row.key] = decryptSecret(row.value, `${vendor}:${row.key}`);
      // Mask this exact value in every log line and job message from now on.
      registerSecret(overrides[row.key]);
    } catch {
      problems.push(`Saved ${row.key} can't be decrypted (was SETTINGS_ENCRYPTION_KEY changed?) — re-enter it in Settings`);
    }
  }
  return { overrides, problems };
}

export async function resolveFourOverConfig(): Promise<ConfigResult<FourOverConfig>> {
  const { overrides, problems } = await loadOverrides("fourover");
  const result = getFourOverConfig(overrides);
  return { ...result, issues: [...problems, ...result.issues] };
}

export async function resolveSanmarConfig(): Promise<ConfigResult<SanmarConfig>> {
  const { overrides, problems } = await loadOverrides("sanmar");
  const result = getSanmarConfig(overrides);
  return { ...result, issues: [...problems, ...result.issues] };
}

export const settingsService = {
  async view(vendor: VendorId): Promise<VendorSettingsView> {
    const rows = new Map((await settingsRepository.list(vendor)).map((r) => [r.key, r]));
    const fields: SettingFieldView[] = VENDOR_SETTING_FIELDS[vendor].map((field) => {
      const row = rows.get(field.key);
      const envValue = process.env[field.key]?.trim() || null;
      const source = row ? "dashboard" : envValue ? "env" : DEFAULTS[field.key] ? "default" : null;
      const plain = row ? row.value : envValue ?? DEFAULTS[field.key] ?? null;
      return {
        ...field,
        value: field.secret ? null : plain,
        isSet: Boolean(source),
        source,
        updatedAt: row?.updatedAt.toISOString() ?? null,
        updatedBy: row?.updatedBy ?? null,
      };
    });
    return { vendor, fields, encryptionReady: isEncryptionConfigured() };
  },

  async save(admin: AdminContext, vendor: VendorId, input: SaveSettingsInput): Promise<VendorSettingsView> {
    const known = new Map(VENDOR_SETTING_FIELDS[vendor].map((f) => [f.key, f]));
    const unknown = [...Object.keys(input.values), ...input.clear].filter((k) => !known.has(k));
    if (unknown.length) throw badRequest(`Unknown setting(s): ${unknown.join(", ")}`);

    const writes: { key: string; value: string; secret: boolean }[] = [];
    const removals = new Set(input.clear);
    for (const [key, raw] of Object.entries(input.values)) {
      const field = known.get(key)!;
      const value = raw.trim();
      if (!value) {
        if (!field.secret) removals.add(key); // empty secret = keep the stored one
        continue;
      }
      const parsed = FIELD_SCHEMAS[key].safeParse(value);
      if (!parsed.success) throw badRequest(`${field.label} ${parsed.error.issues[0]?.message ?? "is invalid"}`);
      if (field.secret && !isEncryptionConfigured()) {
        throw badRequest("SETTINGS_ENCRYPTION_KEY is missing from .env, so secrets can't be stored safely");
      }
      if (field.secret) registerSecret(value);
      writes.push({ key, value: field.secret ? encryptSecret(value, `${vendor}:${key}`) : value, secret: field.secret });
      removals.delete(key);
    }

    await settingsRepository.upsertMany(vendor, writes, admin.staffEmail ?? admin.staffId);
    await settingsRepository.remove(vendor, [...removals]);
    // Log which settings changed and by whom — never the values.
    console.info(
      `[settings] ${vendor}: ${[...writes.map((w) => w.key), ...[...removals].map((k) => `-${k}`)].join(", ") || "no changes"} ` +
        `by ${admin.staffEmail ?? admin.staffId ?? "unknown"} (${admin.shop})`,
    );
    return this.view(vendor);
  },

  async testConnection(vendor: VendorId): Promise<ConnectionTestResult> {
    try {
      if (vendor === "fourover") {
        const { config, issues } = await resolveFourOverConfig();
        if (!config) return { ok: false, message: "4over is not configured", details: issues };
        const { createFourOverClient } = await import("../vendors/fourover/client");
        const { totalResults } = await createFourOverClient(config).ping();
        return {
          ok: true,
          message: "Connected to the 4over API",
          details: totalResults != null ? [`${totalResults} products available`] : [],
        };
      }

      const { config, issues } = await resolveSanmarConfig();
      if (!config) return { ok: false, message: "SanMar settings are invalid", details: issues };
      if (!config.sftpEnabled) return { ok: false, message: "Enter the SFTP username and password first", details: [] };
      const { listSanmarFiles } = await import("../vendors/sanmar/sftp");
      const files = await listSanmarFiles(config);
      return {
        ok: true,
        message: `Connected to ${config.SANMAR_SFTP_HOST}`,
        details: files.map((f) =>
          f.found
            ? `${f.name}: ${(f.size! / 1e6).toFixed(1)} MB, updated ${new Date(f.modifiedAt!).toLocaleString()}`
            : `${f.name}: not found in /${config.SANMAR_SFTP_FOLDER}`,
        ),
      };
    } catch (error) {
      // Shown to staff: scrub it in case a library echoed a URL, header or credential.
      return { ok: false, message: redactMessage(error).slice(0, 300), details: [] };
    }
  },
};
