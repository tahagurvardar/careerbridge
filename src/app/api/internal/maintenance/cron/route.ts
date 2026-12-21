import { pruneExpiredAuthState } from "@/features/auth/server/maintenance";
import { isCronRequestAuthorized } from "@/features/email/server/cron";
import { getPrismaClient } from "@/lib/prisma";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const HEADERS = {
  "cache-control": "private, no-store",
  "content-type": "application/json; charset=utf-8",
} as const;

/**
 * Scheduled retention for short-lived authentication state. Protected by the
 * same constant-time CRON_SECRET bearer check as the email dispatcher; returns
 * only aggregate counts.
 */
export async function GET(request: Request): Promise<Response> {
  if (!isCronRequestAuthorized(request, process.env)) {
    return Response.json({ ok: false }, { status: 401, headers: HEADERS });
  }

  try {
    const result = await pruneExpiredAuthState(getPrismaClient());
    return Response.json({ ok: true, ...result }, { headers: HEADERS });
  } catch {
    return Response.json({ ok: false }, { status: 503, headers: HEADERS });
  }
}
