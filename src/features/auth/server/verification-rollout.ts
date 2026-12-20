import type { PrismaClient } from "@/generated/prisma/client";

export type VerificationRolloutSummary = {
  activeUsers: number;
  verified: number;
  unverified: number;
  /** Share of active accounts that would hit the gate on their next sign-in. */
  unverifiedPercent: number;
};

/**
 * Read-only counts used before turning on AUTH_REQUIRE_EMAIL_VERIFICATION.
 * Returns aggregates only — no addresses, names or ids.
 */
export async function summarizeVerificationRollout(
  prisma: PrismaClient,
): Promise<VerificationRolloutSummary> {
  const [activeUsers, verified] = await Promise.all([
    prisma.user.count({ where: { accountStatus: "ACTIVE" } }),
    prisma.user.count({
      where: { accountStatus: "ACTIVE", emailVerified: true },
    }),
  ]);
  const unverified = activeUsers - verified;

  return {
    activeUsers,
    verified,
    unverified,
    unverifiedPercent:
      activeUsers === 0
        ? 0
        : Math.round((unverified / activeUsers) * 1000) / 10,
  };
}
