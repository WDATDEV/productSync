/**
 * Blocked-request counters (one row per UTC day and reason) + worker heartbeat.
 * Recording must never break or slow a request, so failures are swallowed.
 */
import prisma from "../../db.server";
import type { SecurityEventType } from "../../shared/health";

const today = () => new Date().toISOString().slice(0, 10);

export const securityRepository = {
  /** Fire-and-forget: increments today's counter for `type`. */
  record(type: SecurityEventType): void {
    const now = new Date();
    prisma.securityEventDaily
      .upsert({
        where: { day_type: { day: today(), type } },
        create: { day: today(), type, count: 1, lastAt: now },
        update: { count: { increment: 1 }, lastAt: now },
      })
      .catch((error: unknown) => console.warn("[security] could not record event:", (error as Error).message));
  },

  dailyCounts(sinceDay: string) {
    return prisma.securityEventDaily.findMany({ where: { day: { gte: sinceDay } }, orderBy: { day: "asc" } });
  },

  async heartbeat(pid: number, startedAt: Date) {
    const now = new Date();
    await prisma.workerHeartbeat.upsert({
      where: { id: "worker" },
      create: { id: "worker", startedAt, lastSeenAt: now, pid },
      update: { startedAt, lastSeenAt: now, pid },
    });
  },

  lastHeartbeat() {
    return prisma.workerHeartbeat.findUnique({ where: { id: "worker" } });
  },
};
