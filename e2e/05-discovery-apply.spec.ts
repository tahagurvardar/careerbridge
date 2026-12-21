import { expect, test } from "@playwright/test";

import {
  expectNoServerError,
  newSession,
  register,
  shot,
  signIn,
  uniqueEmail,
} from "./support/app";
import { readState, sql, writeState } from "./support/env";

test.describe.configure({ mode: "serial" });

type State = {
  candidateEmail: string;
  candidatePassword: string;
  frontendSlug: string;
  backendSlug: string;
  designerSlug: string;
  frontendJobId: string;
  backendJobId: string;
};

test("guests search and filter published jobs; closed jobs are not listed", async ({
  browser,
}) => {
  const { page, context, consoleErrors } = await newSession(browser);
  const state = readState<State>();
  await page.goto("/en/jobs");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await expect(
    page.getByText("Senior Frontend Engineer").first(),
  ).toBeVisible();
  await expect(
    page.getByText("Backend Platform Engineer").first(),
  ).toBeVisible();
  // The designer job was closed in the recruiter spec: never listed.
  await expect(page.getByText("Product Designer")).toHaveCount(0);
  await shot(page, "job-search-all");

  // Keyword search matches title, and skills.
  await page.getByLabel("Role, company, or skill").fill("PostgreSQL");
  await page.getByRole("button", { name: "Search jobs" }).last().click();
  await expect(page).toHaveURL(/q=PostgreSQL/);
  await expect(
    page.getByText("Backend Platform Engineer").first(),
  ).toBeVisible();
  await expect(page.getByText("Senior Frontend Engineer")).toHaveCount(0);

  // Location and select filters combine and are reflected in the URL.
  await page.goto("/en/jobs");
  await page.getByLabel("Location", { exact: true }).fill("Baku");
  await page.getByLabel("Workplace").selectOption({ label: "Hybrid" });
  await page.getByRole("button", { name: "Search jobs" }).last().click();
  await expect(page).toHaveURL(/location=Baku/);
  await expect(
    page.getByText("Senior Frontend Engineer").first(),
  ).toBeVisible();
  await expect(page.getByText("Backend Platform Engineer")).toHaveCount(0);

  await page.goto("/en/jobs");
  await page.getByLabel("Employment type").selectOption({ label: "Contract" });
  await page.getByRole("button", { name: "Search jobs" }).last().click();
  await expect(
    page.getByText("Backend Platform Engineer").first(),
  ).toBeVisible();
  await expect(page.getByText("Senior Frontend Engineer")).toHaveCount(0);

  // No match shows the empty state and a way back.
  await page.goto("/en/jobs?q=zzzz-no-such-role");
  await expect(page.getByText("No published jobs match")).toBeVisible();
  await page
    .getByRole("link", { name: "Clear search filters" })
    .first()
    .click();
  await expect(
    page.getByText("Senior Frontend Engineer").first(),
  ).toBeVisible();

  // Hostile input is treated as plain text.
  await page.goto(
    "/en/jobs?q=%3Cscript%3Ealert(1)%3C%2Fscript%3E&location=%27%3B+DROP+TABLE+job%3B--",
  );
  await expectNoServerError(page);
  await expect(page.getByText("No published jobs match")).toBeVisible();

  // Job detail is public; applying requires a candidate sign-in.
  await page.goto(`/en/jobs/${state.frontendSlug}`);
  await expect(
    page.getByRole("heading", { name: "Senior Frontend Engineer" }),
  ).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Sign in to apply" }),
  ).toBeVisible();
  await shot(page, "job-detail-guest");
  expect((await page.goto(`/en/jobs/${state.designerSlug}`))?.status()).toBe(
    404,
  );
  expect(
    (await page.goto(`/en/jobs/${state.frontendSlug}/apply`))?.url(),
  ).toContain("/en/login");

  expect(consoleErrors.filter((entry) => !/status of 404/.test(entry))).toEqual(
    [],
  );
  await context.close();
});

test("candidate saves and unsaves jobs", async ({ browser }) => {
  const { page, context } = await newSession(browser);
  const state = readState<State>();
  await signIn(page, state.candidateEmail, state.candidatePassword);
  await page.waitForURL(/\/en\/candidate\/dashboard/);

  await page.goto(`/en/jobs/${state.backendSlug}`);
  await page.getByRole("button", { name: "Save job" }).click();
  await expect(
    page.getByRole("button", { name: /remove from saved/i }),
  ).toBeVisible();

  await page.goto("/en/candidate/saved-jobs");
  await expect(
    page.getByText("Backend Platform Engineer").first(),
  ).toBeVisible();
  await shot(page, "candidate-saved-jobs");

  await page.goto(`/en/jobs/${state.backendSlug}`);
  await page.getByRole("button", { name: /remove from saved/i }).click();
  await expect(page.getByRole("button", { name: "Save job" })).toBeVisible();
  await page.goto("/en/candidate/saved-jobs");
  await expect(page.getByText("No saved jobs yet")).toBeVisible();
  await context.close();
});

test("an incomplete profile cannot apply; a recruiter cannot apply", async ({
  browser,
}) => {
  const state = readState<State>();
  const fresh = await newSession(browser);
  await register(fresh.page, {
    role: "CANDIDATE",
    name: "Newcomer Candidate",
    email: uniqueEmail("incomplete"),
  });
  await fresh.page.goto(`/en/jobs/${state.frontendSlug}/apply`);
  await expect(
    fresh.page.getByText("Complete your profile first"),
  ).toBeVisible();
  await expect(
    fresh.page.getByRole("button", { name: "Submit application" }),
  ).toHaveCount(0);
  await fresh.context.close();

  const recruiter = await newSession(browser);
  await register(recruiter.page, {
    role: "RECRUITER",
    name: "Recruiter Applying",
    email: uniqueEmail("recruiter-apply"),
  });
  await recruiter.page.goto(`/en/jobs/${state.frontendSlug}`);
  await expect(
    recruiter.page.getByText(/Recruiters manage jobs and cannot apply/),
  ).toBeVisible();
  await recruiter.page.goto(`/en/jobs/${state.frontendSlug}/apply`);
  await expect(recruiter.page).not.toHaveURL(/\/apply$/);
  await recruiter.context.close();
});

test("candidate applies with a CV; duplicate and concurrent submissions create one application", async ({
  browser,
}) => {
  const { page, context, consoleErrors } = await newSession(browser);
  const state = readState<State>();
  await signIn(page, state.candidateEmail, state.candidatePassword);
  await page.waitForURL(/\/en\/candidate\/dashboard/);

  await page.goto(`/en/jobs/${state.frontendSlug}`);
  await page.getByRole("link", { name: "Apply now" }).click();
  await expect(page).toHaveURL(/\/apply$/);
  await expect(
    page.getByText(/will be attached to this application/),
  ).toBeVisible();
  await page
    .getByLabel("Cover letter")
    .fill("I build accessible, well-tested interfaces.\n\nThank you.");
  await shot(page, "application-form");

  // A second tab opens the same form and submits first.
  const second = await context.newPage();
  await second.goto(`/en/jobs/${state.frontendSlug}/apply`);
  await second.getByLabel("Cover letter").fill("Concurrent submission");

  await Promise.all([
    page.getByRole("button", { name: "Submit application" }).click(),
    second.getByRole("button", { name: "Submit application" }).click(),
  ]);
  await page.waitForTimeout(2500);

  const rows = await sql<{ id: string; resumeDocumentId: string | null }>(
    `select a.id, a."resumeDocumentId" from job_application a
       join "user" u on u.id = a."candidateId"
      where u.email = $1 and a."jobId" = $2`,
    [state.candidateEmail, state.frontendJobId],
  );
  expect(rows).toHaveLength(1);
  expect(rows[0].resumeDocumentId).not.toBeNull();
  writeState({ applicationId: rows[0].id });

  // Applying again shows the existing application instead of a form.
  await page.goto(`/en/jobs/${state.frontendSlug}`);
  await expect(
    page.getByText("You have already applied to this job."),
  ).toBeVisible();
  await page.goto(`/en/jobs/${state.frontendSlug}/apply`);
  await expect(
    page.getByRole("button", { name: "Submit application" }),
  ).toHaveCount(0);

  await page.goto("/en/candidate/applications");
  await expect(
    page.getByText("Senior Frontend Engineer").first(),
  ).toBeVisible();
  await page.goto(`/en/candidate/applications/${rows[0].id}`);
  await expect(page.getByText("Application submitted")).toBeVisible();
  await shot(page, "candidate-application-detail");

  // A second application (other job) can be withdrawn, and withdrawal is final.
  await page.goto(`/en/jobs/${state.backendSlug}/apply`);
  await page.getByLabel("Cover letter").fill("Backend application");
  await page.getByRole("button", { name: "Submit application" }).click();
  await page.waitForURL(/\/en\/candidate\/applications\/[^/?]+/);
  await page.getByRole("button", { name: "Withdraw application" }).click();
  await page.getByRole("button", { name: "Withdraw", exact: true }).click();
  await expect(page.getByText("Withdrawn").first()).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Withdraw application" }),
  ).toHaveCount(0);

  expect(consoleErrors).toEqual([]);
  await context.close();
});
