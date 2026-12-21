import { describe, expect, it, vi } from "vitest";

import { buildAccountEmail } from "@/features/auth/account-email";
import {
  createForgotPasswordSchema,
  createResetPasswordSchema,
} from "@/features/auth/schemas";
import type { AppDictionary } from "@/i18n/dictionary";
import { dictionary as az } from "@/i18n/dictionaries/az";
import { dictionary as en } from "@/i18n/dictionaries/en";
import { dictionary as ru } from "@/i18n/dictionaries/ru";
import { dictionary as tr } from "@/i18n/dictionaries/tr";

vi.mock("server-only", () => ({}));

const dictionaries: AppDictionary[] = [en, tr, az, ru];
const validToken = "abcdefghijklmnopqrstuvwx";

describe("forgot-password schema", () => {
  const schema = createForgotPasswordSchema(en.validation);

  it("normalizes the address and rejects malformed or oversized input", () => {
    expect(schema.parse({ email: "  USER@Example.COM " }).email).toBe(
      "user@example.com",
    );
    expect(schema.safeParse({ email: "not-an-email" }).success).toBe(false);
    expect(schema.safeParse({ email: `${"a".repeat(250)}@x.io` }).success).toBe(
      false,
    );
    expect(schema.safeParse({}).success).toBe(false);
  });
});

describe("reset-password schema", () => {
  const schema = createResetPasswordSchema(en.validation);
  const base = {
    token: validToken,
    password: "a very long passphrase",
    confirmPassword: "a very long passphrase",
  };

  it("accepts a well-formed reset", () => {
    expect(schema.safeParse(base).success).toBe(true);
  });

  it.each([
    ["short password", { password: "short", confirmPassword: "short" }],
    [
      "password over 128 characters",
      { password: "a".repeat(129), confirmPassword: "a".repeat(129) },
    ],
    ["mismatched confirmation", { confirmPassword: "something else entirely" }],
    ["empty token", { token: "" }],
    ["token with path characters", { token: "../../etc/passwd-aaaaaaaa" }],
    ["token with whitespace", { token: "abcdefghijklmnop qrstuvwx" }],
    ["oversized token", { token: "a".repeat(129) }],
  ])("rejects %s", (_label, override) => {
    expect(schema.safeParse({ ...base, ...override }).success).toBe(false);
  });
});

describe("account emails", () => {
  const url = "https://app.example.test/en/reset-password?token=abc&x=<y>";

  it("renders a localized subject, the link, and no outbox placeholder", () => {
    const subjects = new Set<string>();
    for (const dictionary of dictionaries) {
      for (const kind of ["verify-email", "reset-password"] as const) {
        const mail = buildAccountEmail(kind, url, dictionary);
        expect(mail.subject.length).toBeGreaterThan(5);
        expect(mail.text).toContain(url);
        expect(mail.text).not.toContain("{{");
        subjects.add(mail.subject);
      }
    }
    // Four locales x two kinds, all distinct copy.
    expect(subjects.size).toBe(8);
  });

  it("HTML-escapes the link so it cannot break out of the attribute", () => {
    const hostile = 'https://app.example.test/?a="><script>alert(1)</script>';
    const mail = buildAccountEmail("reset-password", hostile, en);

    expect(mail.html).not.toContain("<script>");
    expect(mail.html).toContain("&quot;&gt;&lt;script&gt;");
  });
});

describe("auth HTTP route allowlist", () => {
  async function route() {
    vi.resetModules();
    return import("@/app/api/auth/[...all]/route");
  }

  const post = (path: string) =>
    new Request(`https://app.example.test${path}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "{}",
    });

  it.each([
    "/api/auth/sign-up/email",
    "/api/auth/request-password-reset",
    "/api/auth/reset-password",
    "/api/auth/send-verification-email",
    "/api/auth/update-user",
    "/api/auth/change-password",
    "/api/auth/change-email",
    "/api/auth/delete-user",
    "/api/auth/list-sessions",
  ])("does not mount POST %s over HTTP", async (path) => {
    const { POST } = await route();
    expect((await POST(post(path))).status).toBe(404);
  });

  it.each([
    "/api/auth/reset-password/some-token",
    "/api/auth/list-sessions",
    "/api/auth/ok",
    "/api/auth/error",
  ])("does not mount GET %s over HTTP", async (path) => {
    const { GET } = await route();
    const response = await GET(new Request(`https://app.example.test${path}`));
    expect(response.status).toBe(404);
  });
});
