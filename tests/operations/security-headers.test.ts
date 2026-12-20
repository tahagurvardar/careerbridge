import { describe, expect, it } from "vitest";

import {
  getContentSecurityPolicy,
  getSecurityHeaders,
} from "@/lib/security-headers";

describe("production security headers", () => {
  it("sets conservative global browser protections", () => {
    const headers = Object.fromEntries(
      getSecurityHeaders({}).map(({ key, value }) => [key, value]),
    );
    expect(headers).toMatchObject({
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "strict-origin-when-cross-origin",
      "X-Frame-Options": "DENY",
    });
    expect(headers["Permissions-Policy"]).toContain("camera=()");
    expect(headers).not.toHaveProperty("Strict-Transport-Security");
    expect(headers["Cross-Origin-Opener-Policy"]).toBe("same-origin");
  });

  it("ships a Content Security Policy that blocks plugins, framing and third parties", () => {
    const csp = getContentSecurityPolicy({});
    for (const directive of [
      "default-src 'self'",
      "object-src 'none'",
      "base-uri 'self'",
      "form-action 'self'",
      "frame-ancestors 'none'",
      "connect-src 'self'",
    ]) {
      expect(csp).toContain(directive);
    }
    // No wildcard or third-party origin is ever allowed.
    expect(csp.split(/[;\s]+/)).not.toContain("*");
    expect(csp).not.toContain("://");
    // eval and websocket sources are development-only.
    expect(csp).not.toContain("unsafe-eval");
    expect(csp).not.toContain("ws:");
    const development = getContentSecurityPolicy({ NODE_ENV: "development" });
    expect(development).toContain("'unsafe-eval'");
    expect(getContentSecurityPolicy({ VERCEL_ENV: "production" })).toContain(
      "upgrade-insecure-requests",
    );
  });

  it("adds HSTS only to a Vercel production deployment", () => {
    const headers = Object.fromEntries(
      getSecurityHeaders({ VERCEL_ENV: "production" }).map(({ key, value }) => [
        key,
        value,
      ]),
    );
    expect(headers["Strict-Transport-Security"]).toContain("max-age=63072000");
  });
});

describe("Permissions-Policy", () => {
  it("only names features current browsers recognize", () => {
    const policy = getSecurityHeaders({}).find(
      ({ key }) => key === "Permissions-Policy",
    )!.value;
    // Chrome logs "Unrecognized feature" for every page when a retired feature
    // such as browsing-topics is listed.
    expect(policy).not.toContain("browsing-topics");
    for (const feature of [
      "camera",
      "microphone",
      "geolocation",
      "payment",
      "usb",
    ]) {
      expect(policy).toContain(`${feature}=()`);
    }
  });
});
