import "server-only";

import { randomUUID } from "node:crypto";

import { buildAccountEmail } from "@/features/auth/account-email";
import { logAuthFailure } from "@/features/auth/server/logging";
import {
  getEmailDeliveryProvider,
  type EmailDeliveryProvider,
} from "@/features/email/server/provider";
import type { PrismaClient } from "@/generated/prisma/client";
import {
  dbLocaleToRoute,
  isRouteLocale,
  type RouteLocale,
} from "@/i18n/config";
import { getDictionary } from "@/i18n/server";

type AccountEmailUser = { id: string; email: string };

type SendInput = {
  kind: "verify-email" | "reset-password";
  user: AccountEmailUser;
  token: string;
  request?: Request;
};

async function resolveLocale(
  prisma: PrismaClient,
  user: AccountEmailUser,
  request?: Request,
): Promise<RouteLocale> {
  // The proxy stamps the validated URL locale on page requests; Server Actions
  // forward it. It is validated again here — it only selects email language.
  const header = request?.headers.get("x-cb-locale");
  if (isRouteLocale(header)) return header;

  try {
    const stored = await prisma.user.findUnique({
      where: { id: user.id },
      select: { preferredLocale: true },
    });
    return dbLocaleToRoute(stored?.preferredLocale);
  } catch {
    return "en";
  }
}

/**
 * Sends account emails (verification, password reset) straight through the
 * existing delivery provider. The link carries a secret, so the message is
 * never persisted in the outbox. Failures are logged without the token, the
 * address, or the URL, and never change the caller's response: a failed or slow
 * send must not distinguish existing accounts from unknown ones.
 */
export function createAccountEmailSender({
  prisma,
  provider,
  appOrigin,
}: {
  prisma: PrismaClient;
  provider?: EmailDeliveryProvider;
  appOrigin: string;
}) {
  async function send({ kind, user, token, request }: SendInput) {
    try {
      const locale = await resolveLocale(prisma, user, request);
      const dictionary = await getDictionary(locale);
      const encoded = encodeURIComponent(token);
      const finalUrl =
        kind === "reset-password"
          ? new URL(
              `/${locale}/reset-password?token=${encoded}`,
              appOrigin,
            ).toString()
          : new URL(
              `/api/auth/verify-email?token=${encoded}&callbackURL=${encodeURIComponent(`/${locale}/email-verified`)}`,
              appOrigin,
            ).toString();
      const content = buildAccountEmail(kind, finalUrl, dictionary);

      await (provider ?? getEmailDeliveryProvider()).send({
        to: user.email,
        subject: content.subject,
        text: content.text,
        html: content.html,
        idempotencyKey: randomUUID(),
      });
    } catch (error) {
      logAuthFailure(`account_email.${kind}.delivery_failed`, error, {
        category: "infrastructure",
      });
    }
  }

  return { send };
}
