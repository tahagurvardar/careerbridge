import path from "node:path";

import {
  expect,
  type Browser,
  type BrowserContext,
  type Page,
} from "@playwright/test";

export const PASSWORD = "Synthetic-Passphrase-2026!";
export const SCREENSHOT_DIR = path.join(process.cwd(), "docs", "assets", "e2e");

// Random per-process base so repeated runs never share a rate-limit bucket.
const ipBase = Math.floor(Math.random() * 250) + 1;
let ipCounter = 0;

export type Session = {
  context: BrowserContext;
  page: Page;
  consoleErrors: string[];
};

/**
 * A fresh browser context with its own pinned client IP (the auth rate limiter
 * keys on it) that records console errors and failed same-origin requests.
 */
export async function newSession(
  browser: Browser,
  options: { viewport?: { width: number; height: number } } = {},
): Promise<Session> {
  ipCounter += 1;
  const context = await browser.newContext({
    // Explicit so the same helper works in plain scripts (scripts/perf-measure.ts).
    baseURL: process.env.E2E_BASE_URL,
    ignoreHTTPSErrors: true,
    ...(options.viewport ? { viewport: options.viewport } : {}),
    extraHTTPHeaders: {
      "x-forwarded-for": `198.51.${ipBase}.${(ipCounter % 250) + 1}`,
    },
  });
  const page = await context.newPage();
  const consoleErrors: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error" || message.type() === "warning")
      consoleErrors.push(message.text());
  });
  page.on("pageerror", (error) =>
    consoleErrors.push(`pageerror: ${error.message}`),
  );
  return { context, page, consoleErrors };
}

export function uniqueEmail(label: string) {
  return `${label}-${Date.now().toString(36)}@e2e.example.test`;
}

export async function register(
  page: Page,
  input: { role: "CANDIDATE" | "RECRUITER"; name: string; email: string },
) {
  await page.goto("/en/register");
  // Users pick an account type by clicking its card (the radio is visually hidden).
  await page.locator(`label[for="role-${input.role.toLowerCase()}"]`).click();
  await expect(page.locator(`#role-${input.role.toLowerCase()}`)).toBeChecked();
  await page.locator("#fullName").fill(input.name);
  await page.locator("#email").fill(input.email);
  await page.locator("#password").fill(PASSWORD);
  await page.locator("#confirmPassword").fill(PASSWORD);
  await page.locator("#termsAccepted").check();
  await page.getByRole("button", { name: /create account/i }).click();
  await page.waitForURL(/\/en\/(candidate|recruiter)\/dashboard/);
}

export async function signIn(page: Page, email: string, password = PASSWORD) {
  await page.goto("/en/login");
  await page.locator("#email").fill(email);
  await page.locator("#password").fill(password);
  await page.getByRole("button", { name: /^sign in$/i }).click();
}

export async function expectNoServerError(page: Page) {
  await expect(page.locator("body")).not.toContainText(
    /application error|internal server error/i,
  );
}

export async function shot(page: Page, name: string, fullPage = false) {
  await page.screenshot({
    path: path.join(SCREENSHOT_DIR, `${name}.png`),
    fullPage,
  });
}
