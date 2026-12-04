/**
 * Spec-sheet PDFs -> Shopify Files (ported from sanmar/src/clients/shopifyFiles.js).
 * Each filename is uploaded once and remembered in VendorMapping (kind=file).
 */
import type { CatalogFile } from "../domain/catalog";
import { mappingRepository, SHARED_VENDOR } from "../repositories/mappingRepository";
import type { StoreContext } from "./storeContext";
import { assertNoUserErrors, sleep, type UserError } from "./transport";

const STAGED_UPLOADS_CREATE = `#graphql
  mutation SyncStagedUpload($input: [StagedUploadInput!]!) {
    stagedUploadsCreate(input: $input) {
      stagedTargets { url resourceUrl parameters { name value } }
      userErrors { field message }
    }
  }
`;

const FILE_CREATE = `#graphql
  mutation SyncFileCreate($files: [FileCreateInput!]!) {
    fileCreate(files: $files) {
      files { id fileStatus }
      userErrors { field message }
    }
  }
`;

const FILE_STATUS = `#graphql
  query SyncFileStatus($id: ID!) { node(id: $id) { ... on File { id fileStatus } } }
`;

/** Only SanMar's own PDF endpoints are fetched — never arbitrary URLs from the feed. */
const ALLOWED_PDF_ORIGINS = ["https://www.sanmar.com"];

async function downloadPdf(url: string): Promise<Buffer | null> {
  if (!url || !ALLOWED_PDF_ORIGINS.some((origin) => url.startsWith(`${origin}/`))) return null;
  const res = await fetch(url, {
    redirect: "follow",
    headers: { Accept: "application/pdf,*/*" },
    signal: AbortSignal.timeout(30_000),
  });
  if (!res.ok) return null;
  const buffer = Buffer.from(await res.arrayBuffer());
  return buffer.subarray(0, 4).toString("utf8") === "%PDF" ? buffer : null;
}

async function waitUntilReady(ctx: StoreContext, id: string) {
  for (let attempt = 0; attempt < 20; attempt += 1) {
    const data = await ctx.client.request<{ node: { fileStatus: string } | null }>(FILE_STATUS, { id });
    if (data.node?.fileStatus === "READY") return;
    if (data.node?.fileStatus === "FAILED") throw new Error(`Shopify file ${id} failed processing`);
    await sleep(1000);
  }
  throw new Error(`Shopify file ${id} did not become READY`);
}

async function uploadPdf(ctx: StoreContext, file: CatalogFile, buffer: Buffer): Promise<string> {
  const staged = await ctx.client.request<{
    stagedUploadsCreate: {
      stagedTargets: { url: string; resourceUrl: string; parameters: { name: string; value: string }[] }[];
      userErrors: UserError[];
    };
  }>(STAGED_UPLOADS_CREATE, {
    input: [
      { resource: "FILE", filename: file.filename, mimeType: "application/pdf", httpMethod: "POST", fileSize: String(buffer.length) },
    ],
  });
  assertNoUserErrors("stagedUploadsCreate", staged.stagedUploadsCreate.userErrors);
  const target = staged.stagedUploadsCreate.stagedTargets[0];

  const form = new FormData();
  for (const p of target.parameters) form.append(p.name, p.value);
  form.append("file", new Blob([new Uint8Array(buffer)], { type: "application/pdf" }), file.filename);
  const upload = await fetch(target.url, { method: "POST", body: form });
  if (!upload.ok) throw new Error(`Staged upload failed for ${file.filename} (${upload.status})`);

  const created = await ctx.client.request<{ fileCreate: { files: { id: string }[]; userErrors: UserError[] } }>(FILE_CREATE, {
    files: [{ contentType: "FILE", originalSource: target.resourceUrl, filename: file.filename, alt: file.label }],
  });
  assertNoUserErrors("fileCreate", created.fileCreate.userErrors);
  const id = created.fileCreate.files[0].id;
  await waitUntilReady(ctx, id);
  return id;
}

/** Returns Shopify file GIDs for the family's PDFs; individual failures become warnings. */
export async function ensureFiles(ctx: StoreContext, files: CatalogFile[], warn: (m: string) => void): Promise<string[]> {
  const ids: string[] = [];
  for (const file of files) {
    try {
      const cached = await mappingRepository.get(ctx.shop, SHARED_VENDOR, "file", file.filename);
      if (cached) {
        ids.push(cached.shopifyId);
        continue;
      }
      const buffer = await downloadPdf(file.url);
      if (!buffer) continue;
      const id = await uploadPdf(ctx, file, buffer);
      await mappingRepository.upsert({ shop: ctx.shop, vendor: SHARED_VENDOR, kind: "file", externalKey: file.filename, shopifyId: id });
      ids.push(id);
    } catch (error) {
      warn(`PDF ${file.filename} skipped: ${(error as Error).message}`);
    }
  }
  return ids;
}
