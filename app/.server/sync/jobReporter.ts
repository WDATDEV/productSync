/**
 * Buffers a running job's log + counters and flushes them to the database
 * (throttled). Each flush also reads the job's status back, which is how a
 * "Cancel" click in the dashboard reaches the worker.
 */
import type { JobLogLine } from "../../shared/dto";
import { jobRepository, type JobCounters } from "../repositories/jobRepository";
import { redactText } from "../security/redact";

export class JobCancelledError extends Error {
  constructor() {
    super("Job cancelled");
  }
}

const FLUSH_INTERVAL_MS = 1500;

export class JobReporter {
  private lines: JobLogLine[];
  private counters: Required<JobCounters> = { total: 0, processed: 0, created: 0, updated: 0, unchanged: 0, skipped: 0, failed: 0 };
  private lastFlush = 0;
  cancelled = false;

  constructor(
    private readonly jobId: string,
    initialLog: JobLogLine[] = [],
  ) {
    this.lines = initialLog;
  }

  log(level: JobLogLine["level"], message: string) {
    // Vendor/Shopify messages can be long; keep the stored log bounded.
    // Scrubbed before it is stored (the log is shown in the dashboard) or printed.
    const line = { at: new Date().toISOString(), level, message: redactText(message).slice(0, 500) };
    this.lines.push(line);
    if (this.lines.length > 400) this.lines = this.lines.slice(-200);
    const out = level === "error" ? console.error : level === "warn" ? console.warn : console.log;
    out(`[job ${this.jobId}] ${line.message}`);
  }

  set(counters: JobCounters) {
    Object.assign(this.counters, counters);
  }

  increment(field: keyof JobCounters, by = 1) {
    this.counters[field] += by;
  }

  async flush(force = false) {
    if (!force && Date.now() - this.lastFlush < FLUSH_INTERVAL_MS) return;
    this.lastFlush = Date.now();
    const status = await jobRepository.saveProgress(this.jobId, this.counters, this.lines);
    if (status === "cancelled") this.cancelled = true;
  }

  /** Flush, then throw if the job was cancelled — call between units of work. */
  async checkpoint() {
    await this.flush();
    if (this.cancelled) throw new JobCancelledError();
  }
}
