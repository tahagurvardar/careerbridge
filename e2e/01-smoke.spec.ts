import { expect, test } from "@playwright/test";

import { newSession, shot } from "./support/app";

test("production build serves the landing page with a CSP the browser accepts", async ({
  browser,
}) => {
  const { page, context, consoleErrors } = await newSession(browser);
  const response = await page.goto("/en");

  expect(response?.status()).toBe(200);
  const csp = response?.headers()["content-security-policy"] ?? "";
  expect(csp).toContain("default-src 'self'");
  expect(csp).toContain("frame-ancestors 'none'");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await shot(page, "landing-desktop");

  // The CSP must not break hydration or styling: no CSP console violations.
  expect(
    consoleErrors.filter((entry) =>
      /content security policy|refused to/i.test(entry),
    ),
  ).toEqual([]);
  expect(consoleErrors).toEqual([]);
  await context.close();
});
