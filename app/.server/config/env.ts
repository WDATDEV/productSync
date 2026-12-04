/**
 * Server-only configuration. Everything is read from process.env (loaded from
 * the project-root .env) and validated with zod. Nothing in this module is ever
 * serialized to the browser — the dashboard only learns *which variable names*
 * are missing, never their values.
 */
import path from "node:path";
import dotenv from "dotenv";
import { z } from "zod";

dotenv.config({ path: path.resolve(process.cwd(), ".env") });

const csv = (value: string | undefined) =>
  String(value ?? "")
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);

const appSchema = z.object({
  ALLOWED_SHOPS: z
    .string({ required_error: "ALLOWED_SHOPS is required (comma-separated *.myshopify.com domains)" })
    .transform(csv)
    .refine((shops) => shops.length > 0, "ALLOWED_SHOPS must list at least one shop")
    .refine(
      (shops) => shops.every((s) => /^[a-z0-9][a-z0-9-]*\.myshopify\.com$/.test(s)),
      "ALLOWED_SHOPS entries must be *.myshopify.com domains",
    ),
  /** Optional: restrict the dashboard to these staff emails (empty = any staff with app access). */
  ALLOWED_STAFF_EMAILS: z.string().optional().transform(csv),
});

let appConfig: z.infer<typeof appSchema> | null = null;

export function getAppConfig() {
  if (!appConfig) {
    const parsed = appSchema.safeParse(process.env);
    if (!parsed.success) {
      throw new Error(`Invalid app configuration: ${parsed.error.issues.map((i) => i.message).join("; ")}`);
    }
    appConfig = parsed.data;
  }
  return appConfig;
}

// ---------------------------------------------------------------------------
// Vendor configuration. Missing vendor config must not break the dashboard,
// so these return { ok, issues } instead of throwing at import time.
// ---------------------------------------------------------------------------

export interface ConfigResult<T> {
  ok: boolean;
  config: T | null;
  issues: string[];
}

const fourOverSchema = z.object({
  FOUROVER_PUBLIC_KEY: z.string().min(1, "4over public API key is not set (Settings)"),
  FOUROVER_PRIVATE_KEY: z.string().min(1, "4over private API key is not set (Settings)"),
  FOUROVER_API_BASE: z
    .string()
    .url()
    .default("https://api.4over.com")
    .refine((u) => /^https:\/\/([a-z0-9-]+\.)*4over\.com(\/|$)/i.test(u), "FOUROVER_API_BASE must be an https://…4over.com URL"),
  FOUROVER_CONCURRENCY: z.coerce.number().int().min(1).max(16).default(6),
  /** Outbound requests per second to 4over (shared by all concurrent workers). */
  FOUROVER_MAX_RPS: z.coerce.number().min(0.5).max(50).default(8),
});

export type FourOverConfig = z.infer<typeof fourOverSchema>;

/** Settings saved in the dashboard (decrypted, server-only) override the same names in .env. */
export type ConfigOverrides = Record<string, string | undefined>;

export function getFourOverConfig(overrides: ConfigOverrides = {}): ConfigResult<FourOverConfig> {
  const parsed = fourOverSchema.safeParse({ ...process.env, ...overrides });
  return parsed.success
    ? { ok: true, config: parsed.data, issues: [] }
    : { ok: false, config: null, issues: parsed.error.issues.map((i) => i.message) };
}

const sanmarSchema = z
  .object({
    /** Folder holding SanMar_EPDD.csv / SanMar_SDL_N.csv (+ optional PI/DIP inventory file). */
    SANMAR_DATA_DIR: z.string().default("sanmar/data"),
    SANMAR_EPDD_FILE: z.string().default("SanMar_EPDD.csv"),
    SANMAR_SDL_FILE: z.string().default("SanMar_SDL_N.csv"),
    SANMAR_IMAGE_CDN_BASE: z
      .string()
      .url()
      .default("https://cdnm.sanmar.com/imglib/mresjpg/")
      .refine((u) => u.startsWith("https://"), "SANMAR_IMAGE_CDN_BASE must use https://"),
    SANMAR_SFTP_HOST: z.string().default("ftp.sanmar.com"),
    SANMAR_SFTP_PORT: z.coerce.number().int().default(2200),
    SANMAR_SFTP_USER: z.string().optional(),
    SANMAR_SFTP_PASSWORD: z.string().optional(),
    SANMAR_SFTP_FOLDER: z.string().default("SanMarPDD"),
  })
  .transform((env) => ({
    ...env,
    dataDir: path.resolve(process.cwd(), env.SANMAR_DATA_DIR),
    sftpEnabled: Boolean(env.SANMAR_SFTP_USER && env.SANMAR_SFTP_PASSWORD),
  }));

export type SanmarConfig = z.output<typeof sanmarSchema>;

export function getSanmarConfig(overrides: ConfigOverrides = {}): ConfigResult<SanmarConfig> {
  const parsed = sanmarSchema.safeParse({ ...process.env, ...overrides });
  if (!parsed.success) {
    return { ok: false, config: null, issues: parsed.error.issues.map((i) => i.message) };
  }
  // SFTP is the intended source; local files are an accepted fallback, so a
  // missing SFTP login is reported but does not block the vendor.
  const issues = parsed.data.sftpEnabled
    ? []
    : ["SanMar SFTP login not set — products come from the catalog files uploaded on the SanMar page"];
  return { ok: true, config: parsed.data, issues };
}
