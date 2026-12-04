/**
 * SyncJob persistence. Prisma's query builder parameterizes every value, and
 * this layer never uses $queryRawUnsafe / $executeRawUnsafe (enforced by lint).
 */
import type { SyncJob } from "@prisma/client";
import prisma from "../../db.server";
import type { JobLogLine } from "../../shared/dto";
import type { JobStatus, JobType, VendorId } from "../../shared/vendors";

export interface JobOptions {
  dryRun: boolean;
  force: boolean;
  overwriteContent: boolean;
  limit: number | null;
  familyKeys: string[];
  useLocalFiles: boolean;
}

export interface JobCounters {
  total?: number;
  processed?: number;
  created?: number;
  updated?: number;
  unchanged?: number;
  skipped?: number;
  failed?: number;
}

const MAX_LOG_LINES = 200;

export function parseJobOptions(job: Pick<SyncJob, "options">): JobOptions {
  const raw = safeJson<Partial<JobOptions>>(job.options, {});
  return {
    dryRun: Boolean(raw.dryRun),
    force: Boolean(raw.force),
    overwriteContent: Boolean(raw.overwriteContent),
    limit: typeof raw.limit === "number" ? raw.limit : null,
    familyKeys: Array.isArray(raw.familyKeys) ? raw.familyKeys.map(String) : [],
    useLocalFiles: Boolean(raw.useLocalFiles),
  };
}

export function parseJobLog(job: Pick<SyncJob, "log">): JobLogLine[] {
  return safeJson<JobLogLine[]>(job.log, []);
}

function safeJson<T>(text: string, fallback: T): T {
  try {
    return JSON.parse(text) as T;
  } catch {
    return fallback;
  }
}

export const jobRepository = {
  create(input: { shop: string; vendor: VendorId; type: JobType; options: JobOptions; triggeredBy: string | null }) {
    return prisma.syncJob.create({
      data: {
        shop: input.shop,
        vendor: input.vendor,
        type: input.type,
        options: JSON.stringify(input.options),
        triggeredBy: input.triggeredBy,
      },
    });
  },

  findById(id: string) {
    return prisma.syncJob.findUnique({ where: { id } });
  },

  findActive(vendor: VendorId) {
    return prisma.syncJob.findFirst({
      where: { vendor, status: { in: ["queued", "running"] } },
      orderBy: { createdAt: "asc" },
    });
  },

  findLatest(vendor: VendorId) {
    return prisma.syncJob.findFirst({ where: { vendor }, orderBy: { createdAt: "desc" } });
  },

  listRecent({ vendor, take = 25 }: { vendor?: VendorId; take?: number } = {}) {
    return prisma.syncJob.findMany({
      where: vendor ? { vendor } : undefined,
      orderBy: { createdAt: "desc" },
      take: Math.min(Math.max(take, 1), 100),
    });
  },

  /**
   * Atomically claim the oldest queued job whose vendor has nothing running.
   * The conditional updateMany (status = queued) makes the claim race-safe if
   * more than one worker is ever started.
   */
  async claimNext(): Promise<SyncJob | null> {
    const running = await prisma.syncJob.findMany({ where: { status: "running" }, select: { vendor: true } });
    const busyVendors = running.map((r) => r.vendor);
    const candidate = await prisma.syncJob.findFirst({
      where: { status: "queued", vendor: { notIn: busyVendors } },
      orderBy: { createdAt: "asc" },
    });
    if (!candidate) return null;
    const now = new Date();
    const claimed = await prisma.syncJob.updateMany({
      where: { id: candidate.id, status: "queued" },
      data: { status: "running", startedAt: now, heartbeatAt: now },
    });
    return claimed.count === 1 ? prisma.syncJob.findUnique({ where: { id: candidate.id } }) : null;
  },

  /** Persist counters + log. Returns the current status so the worker can notice cancellation. */
  async saveProgress(id: string, counters: JobCounters, log: JobLogLine[]): Promise<JobStatus | null> {
    await prisma.syncJob.updateMany({
      where: { id, status: "running" },
      data: { ...counters, log: JSON.stringify(log.slice(-MAX_LOG_LINES)), heartbeatAt: new Date() },
    });
    const row = await prisma.syncJob.findUnique({ where: { id }, select: { status: true } });
    return (row?.status as JobStatus | undefined) ?? null;
  },

  async finish(id: string, status: Extract<JobStatus, "succeeded" | "failed">, error: string | null) {
    await prisma.syncJob.updateMany({
      where: { id, status: "running" },
      data: { status, error, finishedAt: new Date() },
    });
  },

  /** Queued jobs are cancelled immediately; running jobs stop at their next progress save. */
  async cancel(id: string) {
    const result = await prisma.syncJob.updateMany({
      where: { id, status: { in: ["queued", "running"] } },
      data: { status: "cancelled", finishedAt: new Date() },
    });
    return result.count === 1;
  },

  /** On worker start: jobs left "running" by a crashed worker are marked failed. */
  async failStale(olderThanMs: number) {
    const cutoff = new Date(Date.now() - olderThanMs);
    const result = await prisma.syncJob.updateMany({
      where: { status: "running", OR: [{ heartbeatAt: null }, { heartbeatAt: { lt: cutoff } }] },
      data: { status: "failed", error: "Worker stopped before the job finished", finishedAt: new Date() },
    });
    return result.count;
  },
};
