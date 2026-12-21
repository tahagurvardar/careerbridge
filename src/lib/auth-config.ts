import "server-only";

import { prismaAdapter } from "@better-auth/prisma-adapter";
import { APIError } from "better-auth/api";
import { betterAuth } from "better-auth/minimal";
import { nextCookies } from "better-auth/next-js";
import { after } from "next/server";

import { isPublicRole } from "@/features/auth/roles";
import { createAccountEmailSender } from "@/features/auth/server/account-email-sender";
import type { EmailDeliveryProvider } from "@/features/email/server/provider";
import {
  resolveAuthRuntimeConfiguration,
  resolveClientIpConfiguration,
  resolveEmailVerificationEnforcement,
  type ClientIpConfiguration,
} from "@/lib/env/server";
import { getPrismaClient } from "@/lib/prisma";

const serverOwnedModerationFields = [
  "accountStatus",
  "moderationVersion",
  "suspendedAt",
  "restoredAt",
] as const;

// preferredLocale is mutable only through the dedicated validated locale
// action (src/i18n/actions.ts) — never through generic auth user updates.
const serverOwnedPreferenceFields = ["preferredLocale"] as const;

/** Password-reset links work once and expire after 30 minutes. */
export const PASSWORD_RESET_TOKEN_TTL_SECONDS = 30 * 60;
/** Email-verification links expire after one hour. */
export const EMAIL_VERIFICATION_TTL_SECONDS = 60 * 60;

// Account emails are sent after the response so an existing account cannot be
// told apart from an unknown one by response time. `after` is best-effort and
// only exists inside a request scope; outside one (tests, scripts) the promise
// simply continues in the background. Delivery failures never reach the caller.
function runInBackground(task: Promise<unknown>) {
  const guarded = task.catch(() => undefined);
  try {
    after(guarded);
  } catch {
    void guarded;
  }
}

export function createAuth({
  enableNextCookies = true,
  prismaClient,
  accountEmailProvider,
  enforceEmailVerification = resolveEmailVerificationEnforcement(),
  clientIp = resolveClientIpConfiguration(),
}: {
  enableNextCookies?: boolean;
  prismaClient?: ReturnType<typeof getPrismaClient>;
  /** Test seam: replaces the configured delivery provider for account email. */
  accountEmailProvider?: EmailDeliveryProvider;
  /** Defaults to AUTH_REQUIRE_EMAIL_VERIFICATION; overridable for tests. */
  enforceEmailVerification?: boolean;
  /** Defaults to AUTH_CLIENT_IP_HEADERS / AUTH_TRUSTED_PROXY_CIDRS. */
  clientIp?: ClientIpConfiguration;
} = {}) {
  const { baseURL, secret, trustedOrigins, secureCookies } =
    resolveAuthRuntimeConfiguration();
  const databaseClient = prismaClient ?? getPrismaClient();
  const accountEmail = createAccountEmailSender({
    prisma: databaseClient,
    provider: accountEmailProvider,
    appOrigin: new URL(baseURL).origin,
  });

  return betterAuth({
    appName: "CareerBridge",
    baseURL,
    secret,
    database: prismaAdapter(databaseClient, {
      provider: "postgresql",
    }),
    trustedOrigins,
    emailAndPassword: {
      enabled: true,
      autoSignIn: true,
      minPasswordLength: 12,
      maxPasswordLength: 128,
      // Off by default: enforcing verification before real email delivery is
      // proven would lock accounts out. When enabled (see
      // resolveEmailVerificationEnforcement), Better Auth also answers
      // duplicate sign-ups with a synthetic user, so registration stops
      // revealing which addresses already have an account.
      requireEmailVerification: enforceEmailVerification,
      // Existing unverified accounts that hit the new gate are sent a fresh
      // link on their next (correct-password) sign-in, so they can recover.
      customSyntheticUser: ({ coreFields, additionalFields, id }) => ({
        ...coreFields,
        ...additionalFields,
        id,
      }),
      resetPasswordTokenExpiresIn: PASSWORD_RESET_TOKEN_TTL_SECONDS,
      // A reset proves control of the mailbox, not of existing sessions: end
      // every session so a thief holding an old cookie is signed out.
      revokeSessionsOnPasswordReset: true,
      // Once any reset link is used, every other outstanding link for the
      // account dies with it. Reset tokens are the only rows whose `value`
      // is a user id (verification links are stateless signed tokens).
      onPasswordReset: async ({ user }) => {
        await databaseClient.verification.deleteMany({
          where: { value: user.id },
        });
      },
      sendResetPassword: async ({ user, token }, request) => {
        await accountEmail.send({
          kind: "reset-password",
          user,
          token,
          request,
        });
      },
    },
    emailVerification: {
      sendOnSignUp: true,
      sendOnSignIn: true,
      autoSignInAfterVerification: false,
      expiresIn: EMAIL_VERIFICATION_TTL_SECONDS,
      sendVerificationEmail: async ({ user, token }, request) => {
        await accountEmail.send({
          kind: "verify-email",
          user,
          token,
          request,
        });
      },
    },
    verification: {
      // Reset tokens are bearer secrets: store only their hash so a database
      // read (backup, replica, another injection bug) cannot be replayed.
      storeIdentifier: "hashed",
    },
    user: {
      additionalFields: {
        role: {
          type: "string",
          required: true,
          defaultValue: "CANDIDATE",
          input: true,
        },
      },
    },
    databaseHooks: {
      user: {
        create: {
          before: async (user) => {
            if (!isPublicRole(user.role)) {
              throw new APIError("BAD_REQUEST", {
                message: "This account type is not available for registration.",
              });
            }
          },
        },
        update: {
          before: async (user) => {
            if (Object.prototype.hasOwnProperty.call(user, "role")) {
              throw new APIError("FORBIDDEN", {
                code: "ROLE_UPDATE_FORBIDDEN",
                message: "Platform roles cannot be changed through auth APIs.",
              });
            }
            if (
              serverOwnedModerationFields.some((field) =>
                Object.prototype.hasOwnProperty.call(user, field),
              )
            ) {
              throw new APIError("FORBIDDEN", {
                code: "ACCOUNT_MODERATION_UPDATE_FORBIDDEN",
                message:
                  "Account moderation cannot be changed through auth APIs.",
              });
            }
            if (
              serverOwnedPreferenceFields.some((field) =>
                Object.prototype.hasOwnProperty.call(user, field),
              )
            ) {
              throw new APIError("FORBIDDEN", {
                code: "LOCALE_PREFERENCE_UPDATE_FORBIDDEN",
                message:
                  "Language preference is changed through the dedicated locale action.",
              });
            }
          },
        },
      },
      session: {
        create: {
          before: async (session) => {
            const user = await databaseClient.user.findUnique({
              where: { id: session.userId },
              select: { accountStatus: true },
            });

            if (user?.accountStatus !== "ACTIVE") {
              throw new APIError("FORBIDDEN", {
                message: "The authentication request could not be completed.",
              });
            }
          },
        },
      },
    },
    session: {
      expiresIn: 60 * 60 * 24 * 7,
      updateAge: 60 * 60 * 24,
    },
    // Database storage is shared by every serverless instance. The default
    // in-memory store is per instance and would let an attacker multiply the
    // limit by the number of warm instances. Keys are per client IP and path,
    // so the client IP must come from a trusted proxy (see deployment docs).
    rateLimit: {
      enabled: true,
      window: 60,
      max: 100,
      storage: "database",
      customRules: {
        "/sign-in/email": { window: 60, max: 10 },
        "/sign-up/email": { window: 60, max: 5 },
        "/request-password-reset": { window: 15 * 60, max: 5 },
        "/reset-password": { window: 15 * 60, max: 10 },
        "/send-verification-email": { window: 15 * 60, max: 5 },
        "/verify-email": { window: 15 * 60, max: 20 },
      },
    },
    advanced: {
      cookiePrefix: "careerbridge",
      // The rate limiter keys on this address. Any client can send these
      // headers, so they must be ones the platform overwrites; see
      // resolveClientIpConfiguration and docs/deployment.md.
      ipAddress: {
        ipAddressHeaders: clientIp.ipAddressHeaders,
        ...(clientIp.trustedProxies.length > 0
          ? { trustedProxies: clientIp.trustedProxies }
          : {}),
      },
      backgroundTasks: { handler: runInBackground },
      // Better Auth silently turns origin/CSRF validation off when
      // NODE_ENV=test. State it explicitly so tests exercise the production
      // behavior and a changed default can never disable it unnoticed.
      disableOriginCheck: false,
      disableCSRFCheck: false,
      useSecureCookies: secureCookies,
      defaultCookieAttributes: {
        httpOnly: true,
        sameSite: "lax",
        secure: secureCookies,
      },
    },
    plugins: enableNextCookies ? [nextCookies()] : [],
  });
}

export type CareerBridgeAuth = ReturnType<typeof createAuth>;
