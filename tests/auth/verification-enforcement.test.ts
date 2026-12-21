import { describe, expect, it, vi } from "vitest";

import { resolveEmailVerificationEnforcement } from "@/lib/env/server";

vi.mock("server-only", () => ({}));

const deliverable = {
  VERCEL_ENV: "production",
  NODE_ENV: "production",
  EMAIL_DELIVERY_DRIVER: "resend",
  EMAIL_RESEND_API_KEY: "re_live_0123456789abcdef",
  EMAIL_FROM_ADDRESS: "no-reply@careers.example.org",
};

describe("email verification enforcement flag", () => {
  it("is off unless explicitly enabled, in every environment", () => {
    expect(resolveEmailVerificationEnforcement({})).toBe(false);
    expect(
      resolveEmailVerificationEnforcement({
        ...deliverable,
        AUTH_REQUIRE_EMAIL_VERIFICATION: "false",
      }),
    ).toBe(false);
    expect(
      resolveEmailVerificationEnforcement({
        ...deliverable,
        AUTH_REQUIRE_EMAIL_VERIFICATION: "yes",
      }),
    ).toBe(false);
  });

  it("can be enabled locally for development and tests", () => {
    expect(
      resolveEmailVerificationEnforcement({
        NODE_ENV: "development",
        AUTH_REQUIRE_EMAIL_VERIFICATION: "true",
      }),
    ).toBe(true);
  });

  it("refuses to enforce in a deployed environment without real email delivery", () => {
    for (const missing of [
      { EMAIL_DELIVERY_DRIVER: "log" },
      { EMAIL_DELIVERY_DRIVER: undefined },
      { EMAIL_RESEND_API_KEY: undefined },
      { EMAIL_RESEND_API_KEY: "replace-with-real-key" },
      { EMAIL_FROM_ADDRESS: "" },
    ]) {
      expect(() =>
        resolveEmailVerificationEnforcement({
          ...deliverable,
          ...missing,
          AUTH_REQUIRE_EMAIL_VERIFICATION: "true",
        }),
      ).toThrow(/AUTH_REQUIRE_EMAIL_VERIFICATION/);
    }
    // Previews are deployed environments too.
    expect(() =>
      resolveEmailVerificationEnforcement({
        VERCEL_ENV: "preview",
        EMAIL_DELIVERY_DRIVER: "log",
        AUTH_REQUIRE_EMAIL_VERIFICATION: "true",
      }),
    ).toThrow();
  });

  it("enforces when delivery is fully configured", () => {
    expect(
      resolveEmailVerificationEnforcement({
        ...deliverable,
        AUTH_REQUIRE_EMAIL_VERIFICATION: "true",
      }),
    ).toBe(true);
  });
});
