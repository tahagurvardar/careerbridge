import { describe, expect, it, vi } from "vitest";

import { resolveClientIpConfiguration } from "@/lib/env/server";

vi.mock("server-only", () => ({}));

describe("client IP configuration for rate limiting", () => {
  it("defaults to x-forwarded-for with no trusted proxies", () => {
    expect(resolveClientIpConfiguration({})).toEqual({
      ipAddressHeaders: ["x-forwarded-for"],
      trustedProxies: [],
    });
  });

  it("accepts platform headers and specific proxy ranges", () => {
    expect(
      resolveClientIpConfiguration({
        AUTH_CLIENT_IP_HEADERS: " X-Platform-Client-IP , x-real-ip ",
        AUTH_TRUSTED_PROXY_CIDRS: "10.0.0.0/8, 203.0.113.7, 2001:db8::/32",
      }),
    ).toEqual({
      ipAddressHeaders: ["x-platform-client-ip", "x-real-ip"],
      trustedProxies: ["10.0.0.0/8", "203.0.113.7", "2001:db8::/32"],
    });
  });

  it.each([
    ["header with spaces", { AUTH_CLIENT_IP_HEADERS: "x forwarded" }],
    ["header with a colon", { AUTH_CLIENT_IP_HEADERS: "x-a:b" }],
    ["not an address", { AUTH_TRUSTED_PROXY_CIDRS: "proxy.example.test" }],
    ["bad prefix", { AUTH_TRUSTED_PROXY_CIDRS: "10.0.0.0/33" }],
    ["non-numeric prefix", { AUTH_TRUSTED_PROXY_CIDRS: "10.0.0.0/x" }],
    ["two slashes", { AUTH_TRUSTED_PROXY_CIDRS: "10.0.0.0/8/8" }],
    // Trusting everyone would let a client forge the whole chain.
    ["trust-everything IPv4", { AUTH_TRUSTED_PROXY_CIDRS: "0.0.0.0/0" }],
    ["trust-everything /1", { AUTH_TRUSTED_PROXY_CIDRS: "0.0.0.0/1" }],
    ["trust-everything IPv6", { AUTH_TRUSTED_PROXY_CIDRS: "::/0" }],
  ])("rejects %s at startup", (_label, env) => {
    expect(() => resolveClientIpConfiguration(env)).toThrow(
      /AUTH_CLIENT_IP_HEADERS|AUTH_TRUSTED_PROXY_CIDRS/,
    );
  });
});
