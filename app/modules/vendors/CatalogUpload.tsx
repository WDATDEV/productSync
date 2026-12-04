import { useState } from "react";
import { useRevalidator } from "react-router";
import {
  SANMAR_UPLOAD_KINDS,
  UPLOAD_MAX_BYTES,
  type CatalogFileInfo,
  type SanmarUploadKind,
} from "../../shared/settings";
import { useCreateJob } from "../jobs/api";
import { formatDateTime } from "../shared/format";

type Status =
  | { state: "idle" }
  | { state: "uploading"; sent: number; total: number }
  | { state: "done"; kind: SanmarUploadKind }
  | { state: "error"; message: string };

const MB = (n: number) => `${(n / 1e6).toFixed(1)} MB`;

async function jsonOrThrow(res: Response) {
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(body.error ?? `Request failed (${res.status})`), { status: res.status });
  return body;
}

/**
 * Same-origin fetch: App Bridge attaches the Shopify session token, and every
 * endpoint re-checks it, so this component is never trusted on its own.
 */
async function uploadFile(file: File, kind: SanmarUploadKind, onProgress: (sent: number) => void) {
  const start = await jsonOrThrow(
    await fetch("/app/api/sanmar/uploads", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ kind, fileName: file.name, size: file.size }),
    }),
  );
  const { uploadId, chunkSize } = start as { uploadId: string; chunkSize: number };

  let offset = 0;
  let retries = 0;
  while (offset < file.size) {
    const res = await fetch(`/app/api/sanmar/uploads/${uploadId}?offset=${offset}`, {
      method: "POST",
      headers: { "Content-Type": "application/octet-stream" },
      body: file.slice(offset, offset + chunkSize),
    });
    if (res.status === 409) {
      // Server says which offset it has — resume from there.
      const body = await res.json().catch(() => ({}));
      const match = /Expected offset (\d+)/.exec(body.error ?? "");
      if (!match || ++retries > 5) throw new Error(body.error ?? "Upload out of sync");
      offset = Number(match[1]);
      continue;
    }
    if (!res.ok && res.status >= 500 && ++retries <= 5) continue; // transient — retry same chunk
    const { received } = (await jsonOrThrow(res)) as { received: number };
    offset = received;
    retries = 0;
    onProgress(offset);
  }

  return jsonOrThrow(await fetch(`/app/api/sanmar/uploads/${uploadId}/complete`, { method: "POST" }));
}

export function CatalogUpload({ files }: { files: CatalogFileInfo[] }) {
  const [kind, setKind] = useState<SanmarUploadKind>("epdd");
  const [status, setStatus] = useState<Status>({ state: "idle" });
  const revalidator = useRevalidator();
  const { createJob, pending: fetchPending, job, error: jobError } = useCreateJob();
  const uploading = status.state === "uploading";

  const onFiles = async (e: Event) => {
    const picked = (e.currentTarget as unknown as { files?: readonly File[] }).files?.[0];
    if (!picked || uploading) return;
    if (picked.size > UPLOAD_MAX_BYTES) {
      setStatus({ state: "error", message: "File is larger than 1 GB" });
      return;
    }
    setStatus({ state: "uploading", sent: 0, total: picked.size });
    try {
      await uploadFile(picked, kind, (sent) => setStatus({ state: "uploading", sent, total: picked.size }));
      setStatus({ state: "done", kind });
      revalidator.revalidate();
    } catch (error) {
      setStatus({ state: "error", message: (error as Error).message });
    }
  };

  return (
    <s-section heading="Catalog files">
      <s-stack direction="block" gap="base">
        <s-text color="subdued">
          Upload the SanMar CSVs here instead of (or in addition to) SFTP. The EPDD file is required; SDL adds the
          better product images.
        </s-text>

        <s-table>
          <s-table-header-row>
            <s-table-header listSlot="primary">File</s-table-header>
            <s-table-header format="numeric">Size</s-table-header>
            <s-table-header>Last updated</s-table-header>
          </s-table-header-row>
          <s-table-body>
            {files.map((f) => (
              <s-table-row key={f.kind}>
                <s-table-cell>{SANMAR_UPLOAD_KINDS[f.kind].label}</s-table-cell>
                <s-table-cell>{f.present && f.sizeBytes != null ? MB(f.sizeBytes) : "—"}</s-table-cell>
                <s-table-cell>{f.present ? formatDateTime(f.modifiedAt) : "Not uploaded"}</s-table-cell>
              </s-table-row>
            ))}
          </s-table-body>
        </s-table>

        <s-select
          label="File type"
          value={kind}
          disabled={uploading}
          onChange={(e: Event) => setKind((e.currentTarget as HTMLSelectElement).value as SanmarUploadKind)}
        >
          {(Object.keys(SANMAR_UPLOAD_KINDS) as SanmarUploadKind[]).map((k) => (
            <s-option key={k} value={k}>
              {SANMAR_UPLOAD_KINDS[k].label}
            </s-option>
          ))}
        </s-select>

        <s-drop-zone
          label="Drop the CSV here or click to choose"
          accessibilityLabel="Upload SanMar catalog CSV"
          accept=".csv,.txt"
          disabled={uploading}
          onInput={onFiles}
        />

        {status.state === "uploading" && (
          <s-stack direction="block" gap="small-200">
            <s-progress
              value={Math.round((status.sent / status.total) * 100)}
              max={100}
              accessibilityLabel="Upload progress"
            />
            <s-text color="subdued">
              Uploading {MB(status.sent)} of {MB(status.total)} — keep this page open
            </s-text>
          </s-stack>
        )}
        {status.state === "error" && <s-banner tone="critical">{status.message}</s-banner>}
        {status.state === "done" && (
          <s-banner tone="success" heading="Upload complete">
            The {SANMAR_UPLOAD_KINDS[status.kind].label} file was checked and saved.
          </s-banner>
        )}

        <s-stack direction="inline" gap="small-200" alignItems="center">
          <s-button
            variant={status.state === "done" ? "primary" : "secondary"}
            disabled={uploading || fetchPending || !files.find((f) => f.kind === "epdd")?.present}
            loading={fetchPending}
            onClick={() => createJob({ vendor: "sanmar", type: "fetch", useLocalFiles: true })}
          >
            Fetch catalog from uploaded files
          </s-button>
          {job && <s-link href={`/app/jobs/${job.id}`}>View fetch job</s-link>}
        </s-stack>
        {jobError && <s-banner tone="critical">{jobError}</s-banner>}
      </s-stack>
    </s-section>
  );
}
