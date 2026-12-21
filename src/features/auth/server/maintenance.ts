import "server-only";

import type { PrismaClient } from "@/generated/prisma/client";

/**
 * Rate-limit counters only matter for the longest configured window (15
 * minutes). Rows are kept for an hour past their last hit, then removed.
 */
export const RATE_LIMIT_RETENTION_MS = 60 * 60 * 1000;

export type MaintenanceResult = {
  rateLimits: number;
  verifications: number;
  sessions: number;
};

/**
 * Removes expired short-lived authentication state. Better Auth prunes
 * rate-limit rows only opportunistically (when another key's window rolls over)
 * and expired verification or session rows only when they are looked up, so
 * rows for clients that never return would otherwise stay forever.
 *
 * Only rows that can no longer affect behavior are deleted: counters older than
 * the retention period, verification values past their expiry, and sessions
 * past their expiry.
 */
export async function pruneExpiredAuthState(
  prisma: PrismaClient,
  now: number = Date.now(),
): Promise<MaintenanceResult> {
  const [rateLimits, verifications, sessions] = await Promise.all([
    prisma.rateLimit.deleteMany({
      where: { lastRequest: { lt: BigInt(now - RATE_LIMIT_RETENTION_MS) } },
    }),
    prisma.verification.deleteMany({
      where: { expiresAt: { lt: new Date(now) } },
    }),
    prisma.session.deleteMany({ where: { expiresAt: { lt: new Date(now) } } }),
  ]);

  return {
    rateLimits: rateLimits.count,
    verifications: verifications.count,
    sessions: sessions.count,
  };
}
