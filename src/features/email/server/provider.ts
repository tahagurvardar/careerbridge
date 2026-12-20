import "server-only";

import { randomUUID } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

export type EmailProviderMessage = {
  to: string;
  subject: string;
  text: string;
  html: string;
  idempotencyKey: string;
};

export type EmailProviderResult = {
  provider: string;
  providerMessageId: string | null;
};

export interface EmailDeliveryProvider {
  readonly name: string;
  send(message: EmailProviderMessage): Promise<EmailProviderResult>;
}

export class EmailProviderFailure extends Error {
  constructor(
    readonly code: string,
    readonly retryable: boolean,
  ) {
    super("Email provider request failed.");
    this.name = "EmailProviderFailure";
  }
}

function required(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) throw new EmailProviderFailure("PROVIDER_CONFIG_MISSING", false);
  return value;
}

function formatSender(): string {
  const address = required("EMAIL_FROM_ADDRESS");
  const name = (process.env.EMAIL_FROM_NAME ?? "CareerBridge").trim();
  return name ? `${name.replaceAll(/[<>\r\n]/g, "")} <${address}>` : address;
}

export function createLogEmailProvider(): EmailDeliveryProvider {
  if (process.env.NODE_ENV === "production") {
    throw new EmailProviderFailure("LOG_DRIVER_FORBIDDEN", false);
  }
  return {
    name: "log",
    async send() {
      console.info("Email delivery simulated.");
      return {
        provider: "log",
        providerMessageId: `simulated-${randomUUID()}`,
      };
    },
  };
}

const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "::1", "[::1]"]);

/**
 * Local-only synthetic mail adapter for browser end-to-end tests: writes each
 * message to a JSON file instead of delivering it. It can only be enabled when
 * the application is addressed over loopback, no Vercel environment is set,
 * and a capture directory is configured, so it can never be active in a real
 * deployment (which always has a public origin and sets VERCEL_ENV).
 */
export function createCaptureEmailProvider(
  env: Record<string, string | undefined> = process.env,
): EmailDeliveryProvider {
  const directory = env.EMAIL_CAPTURE_DIR?.trim();
  let loopback = false;
  try {
    loopback = LOOPBACK_HOSTS.has(
      new URL(env.BETTER_AUTH_URL ?? "").hostname.toLowerCase(),
    );
  } catch {
    loopback = false;
  }
  if (!directory || !loopback || env.VERCEL_ENV) {
    throw new EmailProviderFailure("CAPTURE_DRIVER_FORBIDDEN", false);
  }
  return {
    name: "capture",
    async send(message) {
      mkdirSync(directory, { recursive: true });
      const id = `${Date.now()}-${randomUUID()}`;
      writeFileSync(
        path.join(directory, `${id}.json`),
        JSON.stringify({ ...message, capturedAt: new Date().toISOString() }),
      );
      return { provider: "capture", providerMessageId: id };
    },
  };
}

export function createResendEmailProvider(
  fetchImplementation: typeof fetch = fetch,
): EmailDeliveryProvider {
  return {
    name: "resend",
    async send(message) {
      const apiKey = required("EMAIL_RESEND_API_KEY");
      const payload: Record<string, unknown> = {
        from: formatSender(),
        to: [message.to],
        subject: message.subject,
        text: message.text,
        html: message.html,
      };
      const replyTo = process.env.EMAIL_REPLY_TO?.trim();
      if (replyTo) payload.reply_to = replyTo;

      let response: Response;
      try {
        response = await fetchImplementation("https://api.resend.com/emails", {
          method: "POST",
          headers: {
            Authorization: `Bearer ${apiKey}`,
            "Content-Type": "application/json",
            "Idempotency-Key": message.idempotencyKey,
          },
          body: JSON.stringify(payload),
          signal: AbortSignal.timeout(15_000),
        });
      } catch {
        throw new EmailProviderFailure("PROVIDER_NETWORK", true);
      }

      if (!response.ok) {
        if (response.status === 429) {
          throw new EmailProviderFailure("PROVIDER_RATE_LIMITED", true);
        }
        if (response.status >= 500) {
          throw new EmailProviderFailure("PROVIDER_UNAVAILABLE", true);
        }
        throw new EmailProviderFailure(
          `PROVIDER_REJECTED_${response.status}`,
          false,
        );
      }

      let messageId: string | null = null;
      try {
        const responseBody = (await response.json()) as { id?: unknown };
        if (typeof responseBody.id === "string") {
          messageId = responseBody.id.slice(0, 255);
        }
      } catch {
        // A successful response without usable JSON is still accepted. The
        // provider message id is optional and no raw response is retained.
      }
      return { provider: "resend", providerMessageId: messageId };
    },
  };
}

export function getEmailDeliveryProvider(): EmailDeliveryProvider {
  const driver = (process.env.EMAIL_DELIVERY_DRIVER ?? "log").trim();
  if (driver === "capture") return createCaptureEmailProvider();
  if (process.env.NODE_ENV === "production" && driver !== "resend") {
    throw new EmailProviderFailure("PRODUCTION_DRIVER_REQUIRED", false);
  }
  if (driver === "log") return createLogEmailProvider();
  if (driver === "resend") return createResendEmailProvider();
  throw new EmailProviderFailure("UNKNOWN_EMAIL_DRIVER", false);
}

export function sanitizeProviderFailure(error: unknown): {
  code: string;
  retryable: boolean;
} {
  if (error instanceof EmailProviderFailure) {
    return { code: error.code.slice(0, 120), retryable: error.retryable };
  }
  return { code: "PROVIDER_EXCEPTION", retryable: true };
}
