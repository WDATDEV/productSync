/**
 * Job use-cases for the dashboard: queue, inspect, cancel. Business rules live
 * here (one active job per vendor, vendor must be configured), not in routes.
 */
import type { SyncJob } from "@prisma/client";
import type { JobDetailDTO, JobDTO } from "../../shared/dto";
import type { JobStatus, JobType, VendorId } from "../../shared/vendors";
import type { AdminContext } from "../auth/guard";
import { conflict, notFound } from "../http/errors";
import { jobRepository, parseJobLog, parseJobOptions } from "../repositories/jobRepository";
import type { CreateJobInput } from "../validation/schemas";
import { vendorConfigStatus } from "./vendorStatus";

export function toJobDTO(job: SyncJob): JobDTO {
  return {
    id: job.id,
    vendor: job.vendor as VendorId,
    type: job.type as JobType,
    status: job.status as JobStatus,
    options: parseJobOptions(job),
    total: job.total,
    processed: job.processed,
    created: job.created,
    updated: job.updated,
    unchanged: job.unchanged,
    skipped: job.skipped,
    failed: job.failed,
    error: job.error,
    triggeredBy: job.triggeredBy,
    createdAt: job.createdAt.toISOString(),
    startedAt: job.startedAt?.toISOString() ?? null,
    finishedAt: job.finishedAt?.toISOString() ?? null,
  };
}

export const jobService = {
  async enqueue(admin: AdminContext, input: CreateJobInput): Promise<JobDTO> {
    const status = await vendorConfigStatus(input.vendor);
    if (!status.configured && input.type !== "push") {
      throw conflict(`${input.vendor} is not configured: ${status.issues.join("; ")}`);
    }
    const active = await jobRepository.findActive(input.vendor);
    if (active) throw conflict("A sync for this vendor is already queued or running");

    const job = await jobRepository.create({
      shop: admin.shop,
      vendor: input.vendor,
      type: input.type,
      triggeredBy: admin.staffEmail ?? admin.staffId,
      options: {
        dryRun: input.dryRun,
        force: input.force,
        overwriteContent: input.overwriteContent,
        limit: input.limit,
        familyKeys: input.familyKeys,
        useLocalFiles: input.useLocalFiles,
      },
    });
    return toJobDTO(job);
  },

  async get(admin: AdminContext, id: string): Promise<JobDetailDTO> {
    const job = await jobRepository.findById(id);
    // Jobs belong to a shop; another shop's job id is indistinguishable from a missing one.
    if (!job || job.shop !== admin.shop) throw notFound("Job not found");
    return { ...toJobDTO(job), log: parseJobLog(job) };
  },

  async list(admin: AdminContext, vendor?: VendorId): Promise<JobDTO[]> {
    const jobs = await jobRepository.listRecent({ vendor, take: 30 });
    return jobs.filter((j) => j.shop === admin.shop).map(toJobDTO);
  },

  async cancel(admin: AdminContext, id: string): Promise<JobDTO> {
    const job = await jobRepository.findById(id);
    if (!job || job.shop !== admin.shop) throw notFound("Job not found");
    const cancelled = await jobRepository.cancel(id);
    if (!cancelled) throw conflict("Only queued or running jobs can be cancelled");
    return toJobDTO((await jobRepository.findById(id))!);
  },
};
