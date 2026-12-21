import "dotenv/config";

import { summarizeVerificationRollout } from "@/features/auth/server/verification-rollout";
import { createPrismaClientForConnectionString } from "@/lib/prisma";

// Read-only preflight for enforcing email verification. Prints aggregate
// counts only. Run it against the database you intend to enforce on, and keep
// AUTH_REQUIRE_EMAIL_VERIFICATION off until real email delivery is verified.
const url = process.env.DIRECT_URL ?? process.env.DATABASE_URL;

if (!url) {
  console.error("DATABASE_URL (or DIRECT_URL) is required.");
  process.exit(1);
}

const prisma = createPrismaClientForConnectionString(url);

try {
  const summary = await summarizeVerificationRollout(prisma);
  console.log(JSON.stringify(summary, null, 2));
  console.log(
    summary.unverified === 0
      ? "No active unverified accounts: enforcement would not affect existing users."
      : `${summary.unverified} active account(s) would be asked to verify on their next sign-in; each receives a fresh link automatically.`,
  );
} finally {
  await prisma.$disconnect();
}
