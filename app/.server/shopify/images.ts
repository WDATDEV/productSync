/**
 * Gallery image filtering before product create (ported from
 * sanmar/src/clients/shopifyProducts.js): drops URLs that 404 and SanMar's
 * shared "IMAGE NOT YET AVAILABLE" placeholder.
 */
import crypto from "node:crypto";

const SANMAR_PLACEHOLDER_SHA256 = "a20b3135d0fed80e2e670d16aebdc916bd5110197b9d63062622107c36ed9846";
const SANMAR_PLACEHOLDER_BYTES = 12287;
const SANMAR_PLACEHOLDER_SIZE = { w: 300, h: 343 };

function readImageDimensions(buf: Buffer): { w: number; h: number } | null {
  if (buf.length < 24) return null;
  if (buf[0] === 0xff && buf[1] === 0xd8) {
    let i = 2;
    while (i < buf.length - 8) {
      if (buf[i] !== 0xff) {
        i += 1;
        continue;
      }
      const marker = buf[i + 1];
      if (marker === 0xc0 || marker === 0xc1 || marker === 0xc2) {
        return { w: buf.readUInt16BE(i + 7), h: buf.readUInt16BE(i + 5) };
      }
      if (marker === 0xd9 || marker === 0xda) break;
      const len = buf.readUInt16BE(i + 2);
      if (len < 2) break;
      i += 2 + len;
    }
    return null;
  }
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) {
    return { w: buf.readUInt32BE(16), h: buf.readUInt32BE(20) };
  }
  return null;
}

function isPlaceholder(buf: Buffer): boolean {
  if (buf.length < 32) return true;
  if (buf.length === SANMAR_PLACEHOLDER_BYTES) {
    const sha = crypto.createHash("sha256").update(buf).digest("hex");
    if (sha === SANMAR_PLACEHOLDER_SHA256) return true;
  }
  const dims = readImageDimensions(buf);
  return dims?.w === SANMAR_PLACEHOLDER_SIZE.w && dims?.h === SANMAR_PLACEHOLDER_SIZE.h;
}

/**
 * Feed URLs are vendor data, so the server only downloads from known vendor CDNs
 * (no internal addresses / arbitrary hosts). Shopify fetches the final images itself.
 */
const ALLOWED_IMAGE_HOSTS = [/(^|\.)sanmar\.com$/i];

function isAllowedHost(url: string): boolean {
  try {
    const { protocol, hostname } = new URL(url);
    return protocol === "https:" && ALLOWED_IMAGE_HOSTS.some((re) => re.test(hostname));
  } catch {
    return false;
  }
}

async function isUsable(url: string): Promise<boolean> {
  if (!isAllowedHost(url)) return false;
  try {
    const res = await fetch(url, { redirect: "follow", signal: AbortSignal.timeout(15_000) });
    if (!res.ok) return false;
    return !isPlaceholder(Buffer.from(await res.arrayBuffer()));
  } catch {
    return false;
  }
}

export async function filterUsableImages<T extends { url: string }>(images: T[]): Promise<T[]> {
  const out: T[] = [];
  for (const image of images) {
    if (await isUsable(image.url)) out.push(image);
  }
  return out;
}
