import { escapeEmailHtml } from "@/features/email/email";
import type { AppDictionary } from "@/i18n/dictionary";

// Account emails (verification and password reset) carry a secret in the link,
// so they are rendered and handed to the delivery provider in memory. The two
// tokens differ: a reset token is a random id stored hashed and consumed on
// first use (single-use); a verification token is a stateless signed value that
// stays valid until it expires and can be used more than once (idempotently).
// Neither is ever written to the email outbox,
// where the token would persist in plaintext.

export type AccountEmailKind = "verify-email" | "reset-password";

export type AccountEmailContent = {
  subject: string;
  text: string;
  html: string;
};

export function buildAccountEmail(
  kind: AccountEmailKind,
  url: string,
  dictionary: AppDictionary,
): AccountEmailContent {
  const copy =
    kind === "verify-email"
      ? dictionary.email.account.verifyEmail
      : dictionary.email.account.resetPassword;

  return {
    subject: copy.subject,
    text: `${copy.message}\n\n${copy.cta}: ${url}`,
    html:
      '<!doctype html><html><body style="font-family:Arial,sans-serif;color:#172033">' +
      `<p>${escapeEmailHtml(copy.message)}</p>` +
      `<p><a href="${escapeEmailHtml(url)}">${escapeEmailHtml(copy.cta)}</a></p>` +
      "</body></html>",
  };
}
