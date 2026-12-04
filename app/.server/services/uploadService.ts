/**
 * Chunked upload of SanMar catalog CSVs from the dashboard.
 *
 *   start    -> reserves an upload id (random, 128-bit) and an empty .part file
 *   chunk    -> appends bytes at the expected offset only (in-order, resumable)
 *   complete -> checks size + CSV header columns, then atomically replaces the
 *               catalog file (SanMar_EPDD.csv / SanMar_SDL_N.csv)
 *
 * Files are written only inside SANMAR_DATA_DIR under fixed names; the client's
 * file name is never used as a path. A wrong or interrupted upload never
 * replaces the current file.
 */
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import {
  SANMAR_UPLOAD_KINDS,
  UPLOAD_CHUNK_BYTES,
  UPLOAD_MAX_BYTES,
  type CatalogFileInfo,
  type SanmarUploadKind,
} from "../../shared/settings";
import type { AdminContext } from "../auth/guard";
import type { SanmarConfig } from "../config/env";
import { badRequest, conflict, notFound } from "../http/errors";
import { jobRepository } from "../repositories/jobRepository";
import { parseCsvLine } from "../vendors/sanmar/csv.js";
import { REQUIRED_EPDD_COLUMNS, SDL_IMAGE_KEYS } from "../vendors/sanmar/source";
import { resolveSanmarConfig } from "./settingsService";

const UPLOAD_ID = /^[a-f0-9]{32}$/;
const STALE_MS = 24 * 60 * 60 * 1000;

interface UploadMeta {
  kind: SanmarUploadKind;
  originalName: string;
  size: number;
  shop: string;
  createdBy: string | null;
  createdAt: string;
}

async function sanmarConfig(): Promise<SanmarConfig> {
  const { config, issues } = await resolveSanmarConfig();
  if (!config) throw badRequest(`SanMar settings are invalid: ${issues.join("; ")}`);
  return config;
}

const uploadsDir = (config: SanmarConfig) => path.join(config.dataDir, ".uploads");

function targetFile(config: SanmarConfig, kind: SanmarUploadKind) {
  return path.join(config.dataDir, path.basename(kind === "epdd" ? config.SANMAR_EPDD_FILE : config.SANMAR_SDL_FILE));
}

function paths(config: SanmarConfig, id: string) {
  if (!UPLOAD_ID.test(id)) throw notFound("Upload not found");
  const dir = uploadsDir(config);
  return { part: path.join(dir, `${id}.part`), meta: path.join(dir, `${id}.json`) };
}

function readMeta(config: SanmarConfig, admin: AdminContext, id: string): { meta: UploadMeta; part: string } {
  const p = paths(config, id);
  if (!fs.existsSync(p.meta) || !fs.existsSync(p.part)) throw notFound("Upload not found or expired — start again");
  const meta = JSON.parse(fs.readFileSync(p.meta, "utf8")) as UploadMeta;
  if (meta.shop !== admin.shop) throw notFound("Upload not found or expired — start again");
  return { meta, part: p.part };
}

function removeStaleUploads(config: SanmarConfig) {
  const dir = uploadsDir(config);
  if (!fs.existsSync(dir)) return;
  for (const name of fs.readdirSync(dir)) {
    const file = path.join(dir, name);
    if (Date.now() - fs.statSync(file).mtimeMs > STALE_MS) fs.rmSync(file, { force: true });
  }
}

/** First line of a file (up to 64 KB), BOM stripped. */
function readHeaderLine(file: string): string {
  const fd = fs.openSync(file, "r");
  try {
    const buf = Buffer.alloc(64 * 1024);
    const n = fs.readSync(fd, buf, 0, buf.length, 0);
    const text = buf.subarray(0, n).toString("utf8").replace(/^\uFEFF/, "");
    const end = text.search(/\r?\n/);
    return end === -1 ? text : text.slice(0, end);
  } finally {
    fs.closeSync(fd);
  }
}

function validateHeader(kind: SanmarUploadKind, file: string) {
  const columns: string[] = parseCsvLine(readHeaderLine(file)).map((c: string) => c.trim());
  if (kind === "epdd") {
    const missing = REQUIRED_EPDD_COLUMNS.filter((c) => !columns.includes(c));
    if (missing.length) {
      throw badRequest(`This doesn't look like SanMar_EPDD.csv — missing columns: ${missing.join(", ")}`);
    }
  } else {
    if (!columns.includes("UNIQUE_KEY") || !SDL_IMAGE_KEYS.some((c) => columns.includes(c))) {
      throw badRequest("This doesn't look like SanMar_SDL_N.csv — it needs UNIQUE_KEY and image URL columns");
    }
  }
}

/** Read a request body, refusing anything larger than `max` bytes (even without Content-Length). */
export async function readBodyLimited(request: Request, max: number): Promise<Buffer> {
  const declared = Number(request.headers.get("content-length") ?? 0);
  if (declared > max) throw badRequest(`Chunk too large (max ${max} bytes)`);
  if (!request.body) return Buffer.alloc(0);
  const reader = request.body.getReader();
  const parts: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > max) {
      await reader.cancel();
      throw badRequest(`Chunk too large (max ${max} bytes)`);
    }
    parts.push(value);
  }
  return Buffer.concat(parts);
}

export const uploadService = {
  async catalogFiles(): Promise<CatalogFileInfo[]> {
    const config = await sanmarConfig();
    return (Object.keys(SANMAR_UPLOAD_KINDS) as SanmarUploadKind[]).map((kind) => {
      const file = targetFile(config, kind);
      const stat = fs.existsSync(file) ? fs.statSync(file) : null;
      return {
        kind,
        fileName: path.basename(file),
        present: Boolean(stat),
        sizeBytes: stat?.size ?? null,
        modifiedAt: stat?.mtime.toISOString() ?? null,
      };
    });
  },

  async start(admin: AdminContext, input: { kind: SanmarUploadKind; fileName: string; size: number }) {
    if (input.size < 1 || input.size > UPLOAD_MAX_BYTES) throw badRequest("File must be between 1 byte and 1 GB");
    if (!/\.(csv|txt)$/i.test(input.fileName)) throw badRequest("Only .csv or .txt files can be uploaded");
    const config = await sanmarConfig();
    fs.mkdirSync(uploadsDir(config), { recursive: true });
    removeStaleUploads(config);

    const id = crypto.randomBytes(16).toString("hex");
    const p = paths(config, id);
    const meta: UploadMeta = {
      kind: input.kind,
      originalName: input.fileName.slice(0, 200),
      size: input.size,
      shop: admin.shop,
      createdBy: admin.staffEmail ?? admin.staffId,
      createdAt: new Date().toISOString(),
    };
    fs.writeFileSync(p.part, "");
    fs.writeFileSync(p.meta, JSON.stringify(meta));
    return { uploadId: id, chunkSize: UPLOAD_CHUNK_BYTES };
  },

  async appendChunk(admin: AdminContext, id: string, offset: number, bytes: Buffer) {
    const config = await sanmarConfig();
    const { meta, part } = readMeta(config, admin, id);
    const received = fs.statSync(part).size;
    // Chunks must arrive in order. A mismatch tells the client where to resume.
    if (offset !== received) throw conflict(`Expected offset ${received}`);
    if (received + bytes.length > meta.size) throw badRequest("More data than the declared file size");
    fs.appendFileSync(part, bytes);
    return { received: received + bytes.length, size: meta.size };
  },

  async complete(admin: AdminContext, id: string): Promise<CatalogFileInfo> {
    const config = await sanmarConfig();
    const upload = readMeta(config, admin, id);
    const { meta, part } = upload;
    const received = fs.statSync(part).size;
    if (received !== meta.size) throw badRequest(`Upload incomplete (${received} of ${meta.size} bytes)`);

    try {
      validateHeader(meta.kind, part);
    } catch (error) {
      fs.rmSync(part, { force: true });
      fs.rmSync(paths(config, id).meta, { force: true });
      throw error;
    }

    // Never swap the file under a running SanMar fetch.
    if (await jobRepository.findActive("sanmar")) {
      throw conflict("A SanMar sync is queued or running — finish or cancel it, then click Upload again");
    }

    const target = targetFile(config, meta.kind);
    fs.renameSync(part, target);
    fs.rmSync(paths(config, id).meta, { force: true });
    console.info(`[upload] sanmar ${meta.kind} replaced (${meta.size} bytes) by ${meta.createdBy ?? "unknown"} (${admin.shop})`);

    const stat = fs.statSync(target);
    return {
      kind: meta.kind,
      fileName: path.basename(target),
      present: true,
      sizeBytes: stat.size,
      modifiedAt: stat.mtime.toISOString(),
    };
  },
};
