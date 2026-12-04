/**
 * Client-side calls to the dashboard's own API. Requests are same-origin and
 * App Bridge attaches the Shopify session token automatically; the server
 * re-validates every request, so nothing here is trusted.
 */
import { useEffect, useRef, useState } from "react";
import { useFetcher } from "react-router";
import type { JobDetailDTO, JobDTO } from "../../shared/dto";
import { isJobActive, type JobType, type VendorId } from "../../shared/vendors";

export interface CreateJobRequest {
  vendor: VendorId;
  type: JobType;
  dryRun?: boolean;
  force?: boolean;
  overwriteContent?: boolean;
  limit?: number | null;
  familyKeys?: string[];
  /** SanMar: read the uploaded CSVs instead of downloading from SFTP. */
  useLocalFiles?: boolean;
}

type JobResponse = { job?: JobDTO; error?: string };

/** Queue a job. Exposes the created job, the error message and a pending flag. */
export function useCreateJob() {
  const fetcher = useFetcher<JobResponse>();
  return {
    createJob: (request: CreateJobRequest) =>
      fetcher.submit(request as unknown as Record<string, string>, {
        method: "post",
        action: "/app/api/jobs",
        encType: "application/json",
      }),
    pending: fetcher.state !== "idle",
    job: fetcher.data?.job ?? null,
    error: fetcher.data?.error ?? null,
  };
}

export function useCancelJob() {
  const fetcher = useFetcher<JobResponse>();
  return {
    cancelJob: (id: string) =>
      fetcher.submit({}, { method: "post", action: `/app/api/jobs/${encodeURIComponent(id)}/cancel`, encType: "application/json" }),
    pending: fetcher.state !== "idle",
    error: fetcher.data?.error ?? null,
  };
}

/** Poll a job every `intervalMs` while it is queued/running. */
export function useJobPolling(initial: JobDetailDTO | JobDTO | null, intervalMs = 2000) {
  const fetcher = useFetcher<{ job?: JobDetailDTO; error?: string }>();
  const [job, setJob] = useState(initial);
  const loadRef = useRef(fetcher.load);
  loadRef.current = fetcher.load;

  useEffect(() => setJob(initial), [initial]);
  useEffect(() => {
    if (fetcher.data?.job) setJob(fetcher.data.job);
  }, [fetcher.data]);

  const id = job?.id;
  const active = job ? isJobActive(job.status) : false;
  useEffect(() => {
    if (!id || !active) return;
    const timer = setInterval(() => {
      loadRef.current(`/app/api/jobs/${encodeURIComponent(id)}`);
    }, intervalMs);
    return () => clearInterval(timer);
  }, [id, active, intervalMs]);

  return job;
}
