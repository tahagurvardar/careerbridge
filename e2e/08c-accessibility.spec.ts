import fs from "node:fs";
import path from "node:path";

import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

import { newSession, signIn } from "./support/app";
import { readState, sql } from "./support/env";

// Automated accessibility checks (axe-core, WCAG 2.0/2.1 A and AA rules) over
// the real production build for every role. Automated checks find a subset of
// problems (roughly a third, by common estimates): they do not replace manual
// keyboard and screen-reader review.

test.describe.configure({ mode: "serial" });

type State = {
  candidateEmail: string;
  candidatePassword: string;
  recruiterAEmail: string;
  companyAId: string;
  companyASlug: string;
  frontendSlug: string;
  frontendJobId: string;
  applicationId: string;
};

const TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"];
const results: {
  role: string;
  url: string;
  theme: string;
  violations: {
    id: string;
    impact: string | null | undefined;
    nodes: number;
  }[];
}[] = [];

async function scan(page: Page, role: string, url: string, theme = "light") {
  await page.goto(url);
  await expect(page.getByRole("heading").first()).toBeVisible();
  const axe = await new AxeBuilder({ page }).withTags(TAGS).analyze();
  results.push({
    role,
    url,
    theme,
    violations: axe.violations.map((violation) => ({
      id: violation.id,
      impact: violation.impact,
      nodes: violation.nodes.length,
    })),
  });
  const blocking = axe.violations.filter((violation) =>
    ["serious", "critical"].includes(violation.impact ?? ""),
  );
  // Soft: one run reports every offending page instead of stopping at the first.
  expect
    .soft(
      blocking.map((violation) => ({
        rule: violation.id,
        impact: violation.impact,
        help: violation.help,
        targets: violation.nodes
          .slice(0, 3)
          .map((node) => node.target.join(" ")),
      })),
      `${role} ${url} (${theme})`,
    )
    .toEqual([]);
}

test("public pages have no serious or critical accessibility violations", async ({
  browser,
}) => {
  const state = readState<State>();
  const { page, context } = await newSession(browser);
  for (const url of [
    "/en",
    "/en/jobs",
    "/en/jobs?page=2",
    `/en/jobs/${state.frontendSlug}`,
    "/en/companies",
    `/en/companies/${state.companyASlug}`,
    "/en/login",
    "/en/register",
    "/en/forgot-password",
    "/en/reset-password",
    "/en/email-verified?error=INVALID_TOKEN",
    "/en/this-page-does-not-exist",
    "/tr/jobs",
    "/ru/login",
  ]) {
    await scan(page, "guest", url);
  }

  // Dark theme has its own palette: check the main entry points there too.
  await page.addInitScript(() => localStorage.setItem("theme", "dark"));
  for (const url of ["/en", "/en/jobs", "/en/login"]) {
    await scan(page, "guest", url, "dark");
  }
  await context.close();
});

test("candidate pages have no serious or critical accessibility violations", async ({
  browser,
}) => {
  const state = readState<State>();
  const { page, context } = await newSession(browser);
  await signIn(page, state.candidateEmail, state.candidatePassword);
  await page.waitForURL(/\/en\/candidate\/dashboard/);
  const [interview] = await sql<{ id: string }>(
    `select id from interview limit 1`,
  );
  for (const url of [
    "/en/candidate/dashboard",
    "/en/candidate/profile",
    "/en/candidate/profile/edit",
    "/en/candidate/profile/education/new",
    "/en/candidate/documents",
    "/en/candidate/applications",
    `/en/candidate/applications/${state.applicationId}`,
    "/en/candidate/saved-jobs",
    "/en/candidate/interviews",
    `/en/candidate/interviews/${interview.id}`,
    "/en/candidate/analytics",
    "/en/notifications",
    "/en/settings/notifications",
    `/en/jobs/${state.frontendSlug}/apply`,
  ]) {
    await scan(page, "candidate", url);
  }
  await context.close();
});

test("recruiter pages have no serious or critical accessibility violations", async ({
  browser,
}) => {
  const state = readState<State>();
  const { page, context } = await newSession(browser);
  await signIn(page, state.recruiterAEmail);
  await page.waitForURL(/\/en\/recruiter\/dashboard/);
  const [interview] = await sql<{ id: string }>(
    `select id from interview limit 1`,
  );
  for (const url of [
    "/en/recruiter/dashboard",
    "/en/recruiter/profile",
    "/en/recruiter/companies",
    `/en/recruiter/companies/${state.companyAId}`,
    `/en/recruiter/companies/${state.companyAId}/edit`,
    `/en/recruiter/companies/${state.companyAId}/team`,
    "/en/recruiter/jobs",
    "/en/recruiter/jobs?page=2",
    "/en/recruiter/jobs/new",
    `/en/recruiter/jobs/${state.frontendJobId}`,
    `/en/recruiter/jobs/${state.frontendJobId}/edit`,
    `/en/recruiter/jobs/${state.frontendJobId}/applications`,
    "/en/recruiter/applications",
    `/en/recruiter/applications/${state.applicationId}`,
    "/en/recruiter/interviews",
    `/en/recruiter/interviews/${interview.id}`,
    "/en/recruiter/invitations",
    "/en/recruiter/analytics",
  ]) {
    await scan(page, "recruiter", url);
  }
  await context.close();
});

test("admin pages have no serious or critical accessibility violations", async ({
  browser,
}) => {
  const [admin] = await sql<{ email: string }>(
    `select email from "user" where role = 'ADMIN' order by "createdAt" limit 1`,
  );
  const { page, context } = await newSession(browser);
  await signIn(page, admin.email);
  await page.waitForURL(/\/en\/admin/);
  const state = readState<State>();
  const [recruiter] = await sql<{ id: string }>(
    `select id from "user" where email = $1`,
    [state.recruiterAEmail],
  );
  for (const url of [
    `/en/admin/users/${recruiter.id}`,
    `/en/admin/companies/${state.companyAId}`,
    `/en/admin/jobs/${state.frontendJobId}`,
    "/en/admin",
    "/en/admin/users",
    "/en/admin/companies",
    "/en/admin/jobs",
    "/en/admin/audit",
    "/en/admin/analytics",
  ]) {
    await scan(page, "admin", url);
  }
  await context.close();
});

test("record the accessibility scan", async () => {
  const root = process.env.E2E_SCREENSHOT_ROOT ?? process.cwd();
  const dir = path.join(root, "docs", "audits", "data");
  fs.mkdirSync(dir, { recursive: true });
  const summary = {
    tool: "axe-core via @axe-core/playwright",
    standard: TAGS,
    pagesScanned: results.length,
    pagesWithAnyViolation: results.filter(
      (entry) => entry.violations.length > 0,
    ).length,
    results,
  };
  fs.writeFileSync(
    path.join(dir, "phase-6-accessibility.json"),
    `${JSON.stringify(summary, null, 2)}\n`,
  );
  expect(results.length).toBeGreaterThan(40);
});
