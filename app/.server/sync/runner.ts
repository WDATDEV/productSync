import type { SyncJob } from "@prisma/client";
import { isVendorId } from "../../shared/vendors";
import { jobRepository, parseJobLog, parseJobOptions } from "../repositories/jobRepository";
import { runFetch } from "./fetchJob";
import { JobCancelledError, JobReporter } from "./jobReporter";
import { runPush } from "./pushJob";
import { redactMessage } from "../security/redact";

/** Execute one claimed job end-to-end. Never throws — the outcome is recorded on the job. */
export async function runJob(job: SyncJob): Promise<void> {
  const reporter = new JobReporter(job.id, parseJobLog(job));
  const options = parseJobOptions(job);
  try {
    if (!isVendorId(job.vendor)) throw new Error(`Unknown vendor ${job.vendor}`);
    reporter.log("info", `Started ${job.type} for ${job.vendor}${options.dryRun ? " (dry run)" : ""}.`);
    if (job.type === "fetch" || job.type === "full") await runFetch(job.shop, job.vendor, options, reporter);
    if (job.type === "push" || job.type === "full") await runPush(job, options, reporter);
    await reporter.flush(true);
    await jobRepository.finish(job.id, "succeeded", null);
  } catch (error) {
    if (error instanceof JobCancelledError || reporter.cancelled) {
      reporter.log("warn", "Job cancelled.");
      await reporter.flush(true).catch(() => undefined);
      return;
    }
    const message = redactMessage(error);
    reporter.log("error", message);
    await reporter.flush(true).catch(() => undefined);
    await jobRepository.finish(job.id, "failed", message.slice(0, 1000));
  }
}
