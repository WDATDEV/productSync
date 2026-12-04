/**
 * In-memory fixed-window rate limits for the dashboard's endpoints.
 *
 * The web app runs as a single process, so memory is the right store: no
 * extra service, nothing persisted, and counters reset on restart. Keys are
 * the shop (after authentication) or the client address (before it); neither
 * is logged or stored.
 *
 * If the app is ever scaled to several instances, swap this for a shared store
 * (Redis) behind the same `consume()` signature.
 */
import { AppError } from "../http/errors";
import { securityRepository } from "../repositories/securityRepository";

export const RATE_LIMITS = {
  /** Unauthenticated traffic per client address — stops token-guessing floods before JWT work. */
  preAuth: { limit: 600, windowMs: 60_000 },
  /** Every authenticated page load / API call per store (job polling is ~30/min). */
  all: { limit: 600, windowMs: 60_000 },
  /** Starting a sync job (4over fetches, SanMar downloads, Shopify pushes). */
  jobs: { limit: 10, windowMs: 60_000 },
  /** "Test connection" makes a live 4over / SFTP request. */
  vendorTest: { limit: 6, windowMs: 60_000 },
  settings: { limit: 30, windowMs: 60_000 },
  /** 8 MB chunks — 300/min is far above a real upload. */
  uploads: { limit: 300, windowMs: 60_000 },
} as const;

export type RateLimitName = keyof typeof RATE_LIMITS;

interface Window {
  count: number;
  resetAt: number;
}

const windows = new Map<string, Window>();
const MAX_KEYS = 50_000;
let lastSweep = Date.now();

function sweep(now: number) {
  if (now - lastSweep < 60_000 && windows.size < MAX_KEYS) return;
  lastSweep = now;
  for (const [key, w] of windows) if (w.resetAt <= now) windows.delete(key);
  // Still huge (flood of distinct keys): drop everything rather than grow without bound.
  if (windows.size >= MAX_KEYS) windows.clear();
}

export class RateLimitError extends AppError {
  constructor(readonly retryAfterSeconds: number) {
    super(429, `Too many requests — try again in ${retryAfterSeconds} s`);
    this.headers = { "Retry-After": String(retryAfterSeconds) };
  }
}

/** Count one request; throws 429 (and records a security event) once the window is full. */
export function consume(name: RateLimitName, key: string, now = Date.now()) {
  sweep(now);
  const { limit, windowMs } = RATE_LIMITS[name];
  const id = `${name}:${key}`;
  let w = windows.get(id);
  if (!w || w.resetAt <= now) {
    w = { count: 0, resetAt: now + windowMs };
    windows.set(id, w);
  }
  w.count += 1;
  if (w.count > limit) {
    if (w.count === limit + 1) securityRepository.record("rate_limited"); // once per window, not per request
    throw new RateLimitError(Math.max(1, Math.ceil((w.resetAt - now) / 1000)));
  }
}

/** Client address as seen through the Cloudflare tunnel / reverse proxy (memory-only key). */
export function clientKey(request: Request) {
  const h = request.headers;
  return (
    h.get("cf-connecting-ip") ||
    h.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    h.get("x-real-ip") ||
    "unknown"
  );
}

/** Test helper. */
export function resetRateLimits() {
  windows.clear();
}
