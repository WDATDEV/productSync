import { graphqlRequest, sleep } from "./shopifyTransport.js";
import { collectProductPdfs } from "../domain/pdfs.js";
import { getFileGid, setFileGid } from "../store/mappingStore.js";

const FILES_SCOPE_ERROR =
  "Shopify app is missing write_files. Grant write_files (and read_files) on the custom app, then re-run npm run products:backfill-pdfs.";

export async function assertFilesAccess() {
  const data = await graphqlRequest(`
    query {
      currentAppInstallation {
        accessScopes { handle }
      }
    }
  `);
  const scopes = new Set((data.currentAppInstallation?.accessScopes || []).map((s) => s.handle));
  if (!scopes.has("write_files")) {
    throw new Error(FILES_SCOPE_ERROR);
  }
}

const STAGED_UPLOADS_CREATE = `
  mutation stagedUploadsCreate($input: [StagedUploadInput!]!) {
    stagedUploadsCreate(input: $input) {
      stagedTargets {
        url
        resourceUrl
        parameters { name value }
      }
      userErrors { field message }
    }
  }
`;

const FILE_CREATE = `
  mutation fileCreate($files: [FileCreateInput!]!) {
    fileCreate(files: $files) {
      files {
        id
        fileStatus
        ... on GenericFile { url }
      }
      userErrors { field message }
    }
  }
`;

const FILE_STATUS = `
  query fileStatus($id: ID!) {
    node(id: $id) {
      ... on File {
        id
        fileStatus
        ... on GenericFile { url }
      }
    }
  }
`;

async function downloadPdf(url) {
  if (!url) return null;
  const response = await fetch(url, {
    redirect: "follow",
    headers: { Accept: "application/pdf,*/*", "User-Agent": "BlueCrownSanMarSync/1.0" },
  });
  if (!response.ok) return null;
  const buffer = Buffer.from(await response.arrayBuffer());
  if (buffer.length < 5 || buffer.subarray(0, 4).toString("utf8") !== "%PDF") return null;
  return buffer;
}

async function waitUntilReady(fileId) {
  for (let attempt = 0; attempt < 20; attempt += 1) {
    const data = await graphqlRequest(FILE_STATUS, { id: fileId });
    const status = data.node?.fileStatus;
    if (status === "READY") return data.node;
    if (status === "FAILED") {
      throw new Error(`Shopify file ${fileId} failed processing`);
    }
    await sleep(1000);
  }
  throw new Error(`Shopify file ${fileId} did not become READY`);
}

async function uploadPdfBuffer(filename, buffer, alt) {
  const stagedData = await graphqlRequest(STAGED_UPLOADS_CREATE, {
    input: [
      {
        resource: "FILE",
        filename,
        mimeType: "application/pdf",
        httpMethod: "POST",
        fileSize: String(buffer.length),
      },
    ],
  });
  const stagedErrors = stagedData.stagedUploadsCreate.userErrors;
  if (stagedErrors.length > 0) {
    throw new Error(`stagedUploadsCreate failed for ${filename}: ${JSON.stringify(stagedErrors)}`);
  }
  const target = stagedData.stagedUploadsCreate.stagedTargets?.[0];
  if (!target?.url || !target.resourceUrl) {
    throw new Error(`stagedUploadsCreate returned no target for ${filename}`);
  }

  const form = new FormData();
  for (const parameter of target.parameters || []) {
    form.append(parameter.name, parameter.value);
  }
  form.append("file", new Blob([new Uint8Array(buffer)], { type: "application/pdf" }), filename);

  const upload = await fetch(target.url, { method: "POST", body: form });
  if (!upload.ok) {
    const text = await upload.text();
    throw new Error(`Staged upload failed for ${filename} (${upload.status}): ${text.slice(0, 200)}`);
  }

  const created = await graphqlRequest(FILE_CREATE, {
    files: [
      {
        contentType: "FILE",
        originalSource: target.resourceUrl,
        filename,
        alt: alt || filename,
      },
    ],
  });
  const createErrors = created.fileCreate.userErrors;
  if (createErrors.length > 0) {
    throw new Error(`fileCreate failed for ${filename}: ${JSON.stringify(createErrors)}`);
  }
  const file = created.fileCreate.files?.[0];
  if (!file?.id) throw new Error(`fileCreate returned no file for ${filename}`);
  await waitUntilReady(file.id);
  return file.id;
}

export async function ensureShopifyFileForPdf(doc) {
  const cached = getFileGid(doc.filename);
  if (cached) return cached;

  const buffer = await downloadPdf(doc.url);
  if (!buffer) return null;

  const gid = await uploadPdfBuffer(doc.filename, buffer, doc.label);
  setFileGid(doc.filename, gid);
  return gid;
}

export async function uploadProductPdfs(identity) {
  const docs = collectProductPdfs(identity);
  const gids = [];
  for (const doc of docs) {
    try {
      const gid = await ensureShopifyFileForPdf(doc);
      if (gid) gids.push(gid);
    } catch (error) {
      if (/ACCESS_DENIED|Access denied for (stagedUploadsCreate|fileCreate)/i.test(error.message)) {
        throw new Error(FILES_SCOPE_ERROR);
      }
      console.warn(`  skipped PDF "${doc.filename}": ${error.message}`);
    }
  }
  return gids;
}
