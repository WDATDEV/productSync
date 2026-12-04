/**
 * Which vendor settings can be edited in the dashboard. Shared with the browser:
 * names and labels only — values never live here.
 */
import type { VendorId } from "./vendors";

export interface SettingField {
  key: string;
  label: string;
  /** Secret fields are write-only: the browser only ever learns whether they are set. */
  secret: boolean;
  type: "text" | "password" | "number";
  placeholder?: string;
  help?: string;
}

export const VENDOR_SETTING_FIELDS: Record<VendorId, SettingField[]> = {
  fourover: [
    { key: "FOUROVER_PUBLIC_KEY", label: "Public API key", secret: true, type: "password" },
    { key: "FOUROVER_PRIVATE_KEY", label: "Private API key", secret: true, type: "password" },
  ],
  sanmar: [
    { key: "SANMAR_SFTP_HOST", label: "SFTP host", secret: false, type: "text", placeholder: "ftp.sanmar.com" },
    { key: "SANMAR_SFTP_PORT", label: "SFTP port", secret: false, type: "number", placeholder: "2200" },
    { key: "SANMAR_SFTP_USER", label: "SFTP username", secret: false, type: "text" },
    { key: "SANMAR_SFTP_PASSWORD", label: "SFTP password", secret: true, type: "password" },
    {
      key: "SANMAR_SFTP_FOLDER",
      label: "SFTP folder",
      secret: false,
      type: "text",
      placeholder: "SanMarPDD",
      help: "Folder on the SFTP server that holds SanMar_EPDD.csv and SanMar_SDL_N.csv",
    },
  ],
};

export type SettingSource = "dashboard" | "env" | "default";

export interface SettingFieldView extends SettingField {
  /** Current value for non-secret fields; always null for secret fields. */
  value: string | null;
  isSet: boolean;
  source: SettingSource | null;
  updatedAt: string | null;
  updatedBy: string | null;
}

export interface VendorSettingsView {
  vendor: VendorId;
  fields: SettingFieldView[];
  /** False when SETTINGS_ENCRYPTION_KEY is missing — secret fields can't be saved. */
  encryptionReady: boolean;
}

export interface ConnectionTestResult {
  ok: boolean;
  message: string;
  details: string[];
}

/** SanMar catalog files the dashboard can accept as uploads. */
export const SANMAR_UPLOAD_KINDS = {
  epdd: { label: "EPDD product data (SanMar_EPDD.csv)", required: true },
  sdl: { label: "SDL image links (SanMar_SDL_N.csv)", required: false },
} as const;
export type SanmarUploadKind = keyof typeof SANMAR_UPLOAD_KINDS;

export interface CatalogFileInfo {
  kind: SanmarUploadKind;
  fileName: string;
  present: boolean;
  sizeBytes: number | null;
  modifiedAt: string | null;
}

/** 8 MB chunks keep every request well under the dev tunnel's ~100 MB body limit. */
export const UPLOAD_CHUNK_BYTES = 8 * 1024 * 1024;
export const UPLOAD_MAX_BYTES = 1024 * 1024 * 1024;
