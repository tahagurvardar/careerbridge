import fs from "node:fs";
import path from "node:path";

import { expect, test, type Page } from "@playwright/test";

import { newSession, signIn } from "./support/app";
import { readState, sql } from "./support/env";

// Captures the portfolio gallery (docs/portfolio/screenshots) from the real
// production build after the earlier specs have created their synthetic
// journey: 1440x900, English, light theme, no mocks. Every image is a
// screenshot of an actual page; nothing is composited or edited.

test.describe.configure({ mode: "serial" });

const OUT = path.join(
  process.env.E2E_SCREENSHOT_ROOT ?? process.cwd(),
  "docs",
  "portfolio",
  "screenshots",
);
const VIEWPORT = { width: 1440, height: 900 };

type State = {
  candidateEmail: string;
  candidatePassword: string;
  recruiterAEmail: string;
  companyASlug: string;
  frontendSlug: string;
  frontendJobId: string;
  applicationId: string;
};

const captured: { file: string; caption: string; role: string }[] = [];

async function light(page: Page) {
  await page.addInitScript(() => localStorage.setItem("theme", "light"));
  await page.emulateMedia({ reducedMotion: "reduce", colorScheme: "light" });
}

async function capture(
  page: Page,
  file: string,
  caption: string,
  role: string,
  options: { fullPage?: boolean; scrollTo?: string } = {},
) {
  await expect(page.getByRole("heading").first()).toBeVisible();
  if (options.scrollTo) {
    await page.getByText(options.scrollTo).first().scrollIntoViewIfNeeded();
  }
  await page.waitForTimeout(250);
  fs.mkdirSync(OUT, { recursive: true });
  await page.screenshot({
    path: path.join(OUT, file),
    fullPage: options.fullPage ?? false,
  });
  captured.push({ file, caption, role });
}

test("guest screens", async ({ browser }) => {
  const state = readState<State>();
  const { page, context } = await newSession(browser, { viewport: VIEWPORT });
  await light(page);

  await page.goto("/en");
  await capture(page, "01-landing.png", "Localized landing page", "Guest");

  await page.goto("/en/jobs");
  await capture(
    page,
    "02-job-search.png",
    "Job discovery with search and filters over published jobs",
    "Guest",
    { fullPage: true },
  );

  await page.goto(`/en/jobs/${state.frontendSlug}`);
  await capture(
    page,
    "03-job-detail.png",
    "Public job detail with company, requirements and skills",
    "Guest",
  );

  await page.goto(`/en/companies/${state.companyASlug}`);
  await capture(
    page,
    "04-company-profile.png",
    "Published company profile with its open jobs",
    "Guest",
    { fullPage: true },
  );

  await page.goto("/en/login");
  await capture(
    page,
    "05-sign-in.png",
    "Sign in with account recovery link",
    "Guest",
  );
  await context.close();
});

test("candidate screens", async ({ browser }) => {
  const state = readState<State>();
  const { page, context } = await newSession(browser, { viewport: VIEWPORT });
  await light(page);
  await signIn(page, state.candidateEmail, state.candidatePassword);
  await page.waitForURL(/\/en\/candidate\/dashboard/);
  await capture(
    page,
    "10-candidate-dashboard.png",
    "Candidate dashboard",
    "Candidate",
  );

  await page.goto("/en/candidate/profile");
  await capture(
    page,
    "11-candidate-profile.png",
    "Candidate profile with skills, education, experience and CV",
    "Candidate",
    { fullPage: true },
  );

  await page.goto("/en/candidate/documents");
  await capture(
    page,
    "12-candidate-cv.png",
    "Private CV management",
    "Candidate",
  );

  await page.goto(`/en/candidate/applications/${state.applicationId}`);
  await capture(
    page,
    "13-candidate-application.png",
    "Application detail with status history",
    "Candidate",
    { fullPage: true },
  );

  const [interview] = await sql<{ id: string }>(
    `select id from interview limit 1`,
  );
  await page.goto(`/en/candidate/interviews/${interview.id}`);
  await capture(
    page,
    "14-candidate-interview.png",
    "Interview detail with the event history",
    "Candidate",
    { fullPage: true },
  );

  await page.goto("/en/notifications");
  await capture(
    page,
    "15-candidate-notifications.png",
    "Notification center",
    "Candidate",
  );
  await context.close();
});

test("recruiter screens", async ({ browser }) => {
  const state = readState<State>();
  const { page, context } = await newSession(browser, { viewport: VIEWPORT });
  await light(page);
  await signIn(page, state.recruiterAEmail);
  await page.waitForURL(/\/en\/recruiter\/dashboard/);
  await capture(
    page,
    "20-recruiter-dashboard.png",
    "Recruiter dashboard",
    "Recruiter",
  );

  await page.goto("/en/recruiter/companies");
  await page
    .getByRole("link", { name: /open workspace/i })
    .first()
    .click();
  await capture(
    page,
    "21-recruiter-company.png",
    "Private company workspace with publication control and team",
    "Recruiter",
    { fullPage: true },
  );

  await page.goto(`/en/recruiter/jobs/${state.frontendJobId}`);
  await capture(
    page,
    "22-recruiter-job.png",
    "Job workspace with lifecycle controls and applicants",
    "Recruiter",
    { fullPage: true },
  );

  await page.goto(`/en/recruiter/applications/${state.applicationId}`);
  await capture(
    page,
    "23-recruiter-application.png",
    "Application review with CV, private notes and status history",
    "Recruiter",
    { fullPage: true },
  );

  await page.goto("/en/recruiter/analytics");
  await capture(
    page,
    "24-recruiter-analytics.png",
    "Recruiter analytics",
    "Recruiter",
  );
  await context.close();
});

test("admin and mobile screens", async ({ browser }) => {
  const [admin] = await sql<{ email: string }>(
    `select email from "user" where role = 'ADMIN' order by "createdAt" limit 1`,
  );
  const state = readState<State>();
  const adminSession = await newSession(browser, { viewport: VIEWPORT });
  await light(adminSession.page);
  await signIn(adminSession.page, admin.email);
  await adminSession.page.waitForURL(/\/en\/admin/);
  await capture(
    adminSession.page,
    "30-admin-dashboard.png",
    "Admin trust and moderation overview",
    "Admin",
  );

  await adminSession.page.goto("/en/admin/users");
  await capture(
    adminSession.page,
    "31-admin-users.png",
    "Admin user list",
    "Admin",
  );
  await adminSession.page.goto("/en/admin/audit");
  await capture(
    adminSession.page,
    "32-admin-audit.png",
    "Immutable moderation audit log",
    "Admin",
  );
  await adminSession.context.close();

  const mobile = await newSession(browser, {
    viewport: { width: 390, height: 844 },
  });
  await light(mobile.page);
  await mobile.page.goto("/en/jobs");
  await capture(
    mobile.page,
    "40-mobile-job-search.png",
    "Responsive job search (390 px)",
    "Guest",
    { fullPage: true },
  );
  await mobile.page.goto(`/en/jobs/${state.frontendSlug}`);
  await capture(
    mobile.page,
    "41-mobile-job-detail.png",
    "Responsive job detail (390 px)",
    "Guest",
  );
  await mobile.context.close();

  const manifest = captured
    .map((item) => `- \`${item.file}\` (${item.role}): ${item.caption}`)
    .join("\n");
  fs.writeFileSync(
    path.join(OUT, "README.md"),
    `# Portfolio screenshots\n\nCaptured by \`e2e/09-portfolio-screenshots.spec.ts\` from the production build running in the isolated E2E environment (disposable PostgreSQL, synthetic users \`@e2e.example.test\`, no real email, no production data). Desktop 1440×900 and mobile 390×844, English, light theme. They show local rendering of synthetic journeys, not production usage.\n\n${manifest}\n`,
  );
  expect(captured.length).toBeGreaterThanOrEqual(18);
});
