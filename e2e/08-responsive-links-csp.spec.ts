import { expect, test, type Page } from "@playwright/test";

import { newSession, shot, signIn, uniqueEmail } from "./support/app";
import { readState, sql } from "./support/env";

test.describe.configure({ mode: "serial" });

type State = {
  candidateEmail: string;
  candidatePassword: string;
  recruiterAEmail: string;
  companyASlug: string;
  frontendSlug: string;
};

/** Records CSP violations the browser reports, for every page the session opens. */
async function watchCsp(page: Page) {
  await page.addInitScript(() => {
    (window as unknown as { __csp: string[] }).__csp = [];
    document.addEventListener("securitypolicyviolation", (event) => {
      (window as unknown as { __csp: string[] }).__csp.push(
        `${event.violatedDirective} ${event.blockedURI}`,
      );
    });
  });
}

async function cspViolations(page: Page) {
  return page.evaluate(
    () => (window as unknown as { __csp?: string[] }).__csp ?? [],
  );
}

async function expectNoHorizontalOverflow(page: Page, label: string) {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  );
  expect(overflow, `${label} overflows horizontally`).toBeLessThanOrEqual(1);
}

test("public pages: no broken internal links, no console errors, no CSP violations", async ({
  browser,
}) => {
  const state = readState<State>();
  const { page, context, consoleErrors } = await newSession(browser);
  await watchCsp(page);

  const pages = [
    "/en",
    "/en/jobs",
    `/en/jobs/${state.frontendSlug}`,
    "/en/companies",
    `/en/companies/${state.companyASlug}`,
    "/en/login",
    "/en/register",
    "/en/forgot-password",
    "/en/reset-password",
    "/en/email-verified",
  ];
  const links = new Set<string>();
  for (const path of pages) {
    const response = await page.goto(path);
    expect(response?.status(), path).toBe(200);
    expect(await cspViolations(page), `CSP violations on ${path}`).toEqual([]);
    for (const href of await page
      .locator("a[href]")
      .evaluateAll((anchors) =>
        anchors.map((a) => a.getAttribute("href") ?? ""),
      )) {
      if (href.startsWith("/") && !href.startsWith("//"))
        links.add(href.split("#")[0]);
    }
  }

  const broken: string[] = [];
  for (const href of links) {
    const response = await context.request.get(href, { maxRedirects: 5 });
    // Protected pages redirect guests to sign-in (a 200 login page after redirect).
    if (response.status() >= 400)
      broken.push(`${href} -> ${response.status()}`);
  }
  expect(broken, "broken internal links").toEqual([]);
  expect(links.size).toBeGreaterThan(10);

  // Unknown routes render the branded 404, not a crash.
  const missing = await page.goto("/en/this-page-does-not-exist");
  expect(missing?.status()).toBe(404);
  await expect(page.getByRole("heading").first()).toBeVisible();
  await shot(page, "not-found");

  expect(consoleErrors.filter((entry) => !/status of 404/.test(entry))).toEqual(
    [],
  );
  await context.close();
});

test("locale switching localizes the UI and keeps the route", async ({
  browser,
}) => {
  const { page, context } = await newSession(browser);
  const headings = new Map<string, string>();
  for (const locale of ["en", "tr", "az", "ru"]) {
    await page.goto(`/${locale}/login`);
    await expect(page.locator("html")).toHaveAttribute("lang", /./);
    headings.set(
      locale,
      (await page.getByRole("heading", { level: 1 }).textContent()) ?? "",
    );
    await expect(page.locator("#email")).toBeVisible();
  }
  expect(new Set(headings.values()).size).toBe(4);

  // Locale-neutral URLs redirect to a locale-prefixed page.
  const neutral = await page.goto("/login");
  expect(neutral?.url()).toMatch(/\/(en|tr|az|ru)\/login$/);
  await shot(page, "login-localized");
  await context.close();
});

test("mobile layout: no horizontal overflow and the navigation works", async ({
  browser,
}) => {
  const state = readState<State>();
  const { page, context, consoleErrors } = await newSession(browser, {
    viewport: { width: 390, height: 844 },
  });
  await watchCsp(page);

  for (const path of [
    "/en",
    "/en/jobs",
    `/en/jobs/${state.frontendSlug}`,
    "/en/companies",
    "/en/login",
    "/en/register",
  ]) {
    await page.goto(path);
    await expectNoHorizontalOverflow(page, path);
    expect(await cspViolations(page)).toEqual([]);
  }
  await page.goto("/en/jobs");
  await shot(page, "jobs-mobile");

  await page.goto("/en");
  await page.getByRole("button", { name: /menu/i }).first().click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  await shot(page, "mobile-navigation");
  await dialog.getByRole("link", { name: /jobs/i }).first().click();
  await expect(page).toHaveURL(/\/en\/jobs/);

  // Authenticated mobile experience.
  await signIn(page, state.candidateEmail, state.candidatePassword);
  await page.waitForURL(/\/en\/candidate\/dashboard/);
  await expectNoHorizontalOverflow(page, "candidate dashboard");
  await shot(page, "candidate-dashboard-mobile");
  for (const path of [
    "/en/candidate/profile",
    "/en/candidate/applications",
    "/en/candidate/saved-jobs",
    "/en/candidate/documents",
  ]) {
    await page.goto(path);
    await expectNoHorizontalOverflow(page, path);
  }

  expect(consoleErrors.filter((entry) => !/status of 404/.test(entry))).toEqual(
    [],
  );
  await context.close();
});

test("every role's primary navigation loads without errors", async ({
  browser,
}) => {
  const state = readState<State>();
  const accounts = [
    {
      label: "candidate",
      email: state.candidateEmail,
      password: state.candidatePassword,
      home: /candidate\/dashboard/,
    },
    {
      label: "recruiter",
      email: state.recruiterAEmail,
      password: undefined,
      home: /recruiter\/dashboard/,
    },
  ];
  const [admin] = await sql<{ email: string }>(
    `select email from "user" where role = 'ADMIN' limit 1`,
  );
  if (admin)
    accounts.push({
      label: "admin",
      email: admin.email,
      password: undefined,
      home: /\/en\/admin/,
    });

  for (const account of accounts) {
    const { page, context, consoleErrors } = await newSession(browser);
    await watchCsp(page);
    await signIn(page, account.email, account.password);
    await page.waitForURL(account.home);

    const hrefs = await page
      .locator('nav[aria-label] a[href^="/"]')
      .evaluateAll((anchors) => [
        ...new Set(anchors.map((a) => a.getAttribute("href") ?? "")),
      ]);
    expect(hrefs.length, `${account.label} nav links`).toBeGreaterThan(2);
    for (const href of hrefs) {
      const response = await page.goto(href);
      expect(response?.status(), `${account.label} ${href}`).toBe(200);
      await expect(page.getByRole("heading").first()).toBeVisible();
      expect(await cspViolations(page), `CSP on ${href}`).toEqual([]);
    }
    expect(
      consoleErrors.filter((entry) => !/status of 404/.test(entry)),
      account.label,
    ).toEqual([]);
    await context.close();
  }
  expect(uniqueEmail("x")).toContain("@e2e.example.test");
});
