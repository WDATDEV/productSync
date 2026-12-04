/**
 * Sync worker — a separate Node process (`npm run worker`) that executes the
 * jobs the dashboard queues. Long syncs (hours, large CSVs) never run inside
 * the web server, and the dashboard stays responsive while they run.
 *
 * Needs the same root .env as the app (SHOPIFY_API_KEY / SHOPIFY_API_SECRET /
 * SHOPIFY_APP_URL / SCOPES for the offline session, plus vendor credentials).
 */
import "../app/.server/config/env";
import "../app/.server/security/install";
import "./checkEnv";
import prisma from "../app/db.server";
import { jobRepository } from "../app/.server/repositories/jobRepository";
import { securityRepository } from "../app/.server/repositories/securityRepository";
import { runJob } from "../app/.server/sync/runner";

const POLL_MS = 3000;
/** A running job whose heartbeat is older than this was orphaned by a crashed worker. */
const STALE_MS = 5 * 60 * 1000;
/** Liveness signal for the dashboard's System health card (independent of job progress). */
const HEARTBEAT_MS = 15_000;

let stopping = false;

async function main() {
  // WAL lets the dashboard read while the worker writes; busy_timeout avoids "database is locked".
  await prisma.$queryRaw`PRAGMA journal_mode = WAL`;
  await prisma.$queryRaw`PRAGMA busy_timeout = 5000`;

  const recovered = await jobRepository.failStale(STALE_MS);
  if (recovered) console.warn(`[worker] marked ${recovered} orphaned job(s) as failed`);
  const startedAt = new Date();
  const beat = () => securityRepository.heartbeat(process.pid, startedAt).catch((e) => console.warn("[worker] heartbeat failed:", e.message));
  await beat();
  const heartbeat = setInterval(beat, HEARTBEAT_MS);

  console.log("[worker] ready — waiting for sync jobs");

  while (!stopping) {
    const job = await jobRepository.claimNext().catch((error) => {
      console.error("[worker] claim failed:", error);
      return null;
    });
    if (!job) {
      await new Promise((r) => setTimeout(r, POLL_MS));
      continue;
    }
    console.log(`[worker] running job ${job.id} (${job.vendor} ${job.type})`);
    await runJob(job);
    console.log(`[worker] finished job ${job.id}`);
  }
  clearInterval(heartbeat);
  await prisma.$disconnect();
}

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, () => {
    if (stopping) process.exit(1);
    stopping = true;
    console.log(
      `[worker] ${signal} received — exiting after the current job. Press Ctrl+C again to stop now ` +
        `(the interrupted job is marked failed when the worker next starts; re-running it is safe).`,
    );
  });
}

main().catch((error) => {
  console.error("[worker] fatal:", error);
  process.exit(1);
});
