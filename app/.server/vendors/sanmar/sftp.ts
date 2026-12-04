/**
 * Downloads SanMar's catalog files (EPDD + SDL) from SanMar's SFTP server into
 * SANMAR_DATA_DIR. Files are written to a temp name and renamed, so a failed
 * download never leaves a half-written CSV for the next sync to read.
 */
import fs from "node:fs";
import path from "node:path";
import SftpClient from "ssh2-sftp-client";
import type { SanmarConfig } from "../../config/env";

export interface DownloadResult {
  file: string;
  status: "downloaded" | "unchanged";
  bytes: number;
}

export async function downloadSanmarFiles(
  config: SanmarConfig,
  log: (message: string) => void,
): Promise<DownloadResult[]> {
  if (!config.sftpEnabled) throw new Error("SanMar SFTP credentials are not configured");
  const sftp = new SftpClient();
  const results: DownloadResult[] = [];
  fs.mkdirSync(config.dataDir, { recursive: true });

  try {
    await sftp.connect({
      host: config.SANMAR_SFTP_HOST,
      port: config.SANMAR_SFTP_PORT,
      username: config.SANMAR_SFTP_USER,
      password: config.SANMAR_SFTP_PASSWORD,
      readyTimeout: 30_000,
    });
    const folder = `/${config.SANMAR_SFTP_FOLDER.replace(/^\/+|\/+$/g, "")}`;
    const listing = await sftp.list(folder);

    for (const wanted of [config.SANMAR_EPDD_FILE, config.SANMAR_SDL_FILE]) {
      const remote = listing.find((entry) => entry.type === "-" && entry.name.toLowerCase() === wanted.toLowerCase());
      if (!remote) {
        const available = listing.filter((e) => e.type === "-").map((e) => e.name).slice(0, 20).join(", ");
        throw new Error(`${wanted} not found in SFTP folder ${folder}. Files there: ${available || "none"}`);
      }
      const localPath = path.join(config.dataDir, path.basename(wanted));
      const local = fs.existsSync(localPath) ? fs.statSync(localPath) : null;
      if (local && local.size === remote.size && local.mtimeMs >= remote.modifyTime) {
        results.push({ file: wanted, status: "unchanged", bytes: remote.size });
        log(`${wanted} is up to date (${(remote.size / 1e6).toFixed(1)} MB)`);
        continue;
      }
      log(`Downloading ${wanted} (${(remote.size / 1e6).toFixed(1)} MB)…`);
      const tmpPath = `${localPath}.download`;
      await sftp.fastGet(`${folder}/${remote.name}`, tmpPath);
      fs.renameSync(tmpPath, localPath);
      results.push({ file: wanted, status: "downloaded", bytes: remote.size });
    }
  } finally {
    await sftp.end().catch(() => undefined);
  }
  return results;
}

export interface RemoteFileInfo {
  name: string;
  found: boolean;
  size: number | null;
  modifiedAt: number | null;
}

/** Connect, list the catalog folder and disconnect — used by "Test connection" in Settings. */
export async function listSanmarFiles(config: SanmarConfig): Promise<RemoteFileInfo[]> {
  if (!config.sftpEnabled) throw new Error("SanMar SFTP credentials are not configured");
  const sftp = new SftpClient();
  try {
    await sftp.connect({
      host: config.SANMAR_SFTP_HOST,
      port: config.SANMAR_SFTP_PORT,
      username: config.SANMAR_SFTP_USER,
      password: config.SANMAR_SFTP_PASSWORD,
      readyTimeout: 20_000,
    });
    const folder = `/${config.SANMAR_SFTP_FOLDER.replace(/^\/+|\/+$/g, "")}`;
    const listing = await sftp.list(folder);
    return [config.SANMAR_EPDD_FILE, config.SANMAR_SDL_FILE].map((wanted) => {
      const hit = listing.find((e) => e.type === "-" && e.name.toLowerCase() === wanted.toLowerCase());
      return { name: wanted, found: Boolean(hit), size: hit?.size ?? null, modifiedAt: hit?.modifyTime ?? null };
    });
  } finally {
    await sftp.end().catch(() => undefined);
  }
}
