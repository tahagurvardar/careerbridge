export type SecurityHeader = { key: string; value: string };

/**
 * Content Security Policy. Next.js App Router emits inline bootstrap scripts,
 * so `script-src` must keep `'unsafe-inline'` unless every page is rendered
 * dynamically with a per-request nonce. Even so, this policy removes the
 * dangerous remainder: no plugins, no framing, no base-tag or form-action
 * hijack, and no cross-origin script, connect, image, or font sources (the app
 * loads nothing from a third party; fonts are self-hosted by next/font).
 */
export function getContentSecurityPolicy(
  env: Record<string, string | undefined>,
): string {
  const development = env.NODE_ENV === "development";
  const directives = [
    "default-src 'self'",
    `script-src 'self' 'unsafe-inline'${development ? " 'unsafe-eval'" : ""}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self' data:",
    `connect-src 'self'${development ? " ws: wss:" : ""}`,
    "manifest-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ];
  if (env.VERCEL_ENV === "production") {
    directives.push("upgrade-insecure-requests");
  }
  return directives.join("; ");
}

export function getSecurityHeaders(
  env: Record<string, string | undefined>,
): SecurityHeader[] {
  const headers: SecurityHeader[] = [
    { key: "X-Content-Type-Options", value: "nosniff" },
    { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
    {
      key: "Permissions-Policy",
      value:
        "camera=(), microphone=(), geolocation=(), browsing-topics=(), payment=(), usb=()",
    },
    { key: "X-Frame-Options", value: "DENY" },
    { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
    { key: "Content-Security-Policy", value: getContentSecurityPolicy(env) },
  ];

  if (env.VERCEL_ENV === "production") {
    headers.push({
      key: "Strict-Transport-Security",
      value: "max-age=63072000; includeSubDomains",
    });
  }

  return headers;
}
