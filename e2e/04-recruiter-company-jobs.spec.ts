import { expect, test, type Page } from "@playwright/test";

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

const alerts = '[role="alert"]:not(#__next-route-announcer__)';

async function createCompany(
  page: Page,
  input: { name: string; industry: string; headquarters: string },
) {
  await page.goto("/en/recruiter/companies/new");
  await page.getByLabel("Company name").fill(input.name);
  await page.getByLabel("Tagline").fill("Tools for thoughtful product teams");
  await page
    .getByLabel("Description")
    .fill(`${input.name} builds dependable software for hiring teams.`);
  await page.getByLabel("Industry").fill(input.industry);
  await page.getByLabel("Headquarters").fill(input.headquarters);
  await page.getByLabel("Website URL").fill("https://company.example.test");
  await page.getByLabel("Company size").selectOption({ index: 2 });
  await page.getByLabel("Founded year").fill("2018");
  await page.getByRole("button", { name: "Create company" }).click();
  await page.waitForURL(/\/en\/recruiter\/companies\/(?!new)[^/?]+([?].*)?$/);
  return page.url().match(/companies\/([^/?]+)/)![1];
}

async function createJob(
  page: Page,
  input: {
    companyId: string;
    title: string;
    location: string;
    employment: string;
    workplace: string;
    level: string;
    skill: string;
  },
) {
  await page.goto("/en/recruiter/jobs/new");
  await page
    .getByLabel("Company", { exact: true })
    .selectOption(input.companyId);
  await page.getByLabel("Job title").fill(input.title);
  await page
    .getByLabel("Summary")
    .fill(`${input.title} for a growing product team.`);
  await page
    .getByLabel("Description", { exact: true })
    .fill("Own delivery of customer-facing features.");
  await page.getByLabel("Responsibilities").fill("Ship features\nReview code");
  await page
    .getByLabel("Requirements")
    .fill("3+ years experience\nClear communication");
  await page.getByLabel("Location", { exact: true }).fill(input.location);
  await page
    .getByLabel("Employment type")
    .selectOption({ label: input.employment });
  await page
    .getByLabel("Workplace type")
    .selectOption({ label: input.workplace });
  await page
    .getByLabel("Experience level")
    .selectOption({ label: input.level });
  await page.getByRole("button", { name: "Create draft job" }).click();
  await page.waitForURL(/\/en\/recruiter\/jobs\/(?!new)[^/?]+([?].*)?$/);
  const jobId = page.url().match(/jobs\/([^/?]+)/)![1];

  await page.locator("#job-skill-name").fill(input.skill);
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await expect(
    page.getByText(input.skill, { exact: true }).first(),
  ).toBeVisible();
  return jobId;
}

test("recruiter registers, completes a profile and creates a private company", async ({
  browser,
}) => {
  const { page, context, consoleErrors } = await newSession(browser);
  const email = uniqueEmail("recruiter-a");
  await register(page, { role: "RECRUITER", name: "Mert Yilmaz", email });
  await expect(page).toHaveURL(/\/en\/recruiter\/dashboard/);

  await page.goto("/en/recruiter/profile/edit");
  await page.getByLabel("Job title").fill("Talent acquisition lead");
  await page
    .getByLabel("Professional bio")
    .fill("Hiring for product and engineering teams.");
  await page.getByRole("button", { name: "Save profile" }).click();
  await expect(page.locator(alerts)).toHaveCount(0);

  const companyId = await createCompany(page, {
    name: "Northstar Labs",
    industry: "Product & technology",
    headquarters: "Baku, Azerbaijan",
  });
  const [company] = await sql<{ isPublished: boolean; slug: string }>(
    `select "isPublished", slug from company where id = $1`,
    [companyId],
  );
  expect(company.isPublished).toBe(false);

  // Private until explicitly published: guests get 404.
  const guest = await newSession(browser);
  expect(
    (await guest.page.goto(`/en/companies/${company.slug}`))?.status(),
  ).toBe(404);

  await page.goto(`/en/recruiter/companies/${companyId}`);
  await page.getByRole("button", { name: "Publish profile" }).click();
  await expect(
    page.getByRole("button", { name: "Unpublish profile" }),
  ).toBeVisible();
  expect(
    (await guest.page.goto(`/en/companies/${company.slug}`))?.status(),
  ).toBe(200);
  await expect(
    guest.page.getByRole("heading", { name: "Northstar Labs" }),
  ).toBeVisible();
  // No published jobs yet: an honest empty state, not a placeholder promise.
  await expect(guest.page.getByText("No open jobs right now")).toBeVisible();
  await shot(guest.page, "company-public-profile");
  await guest.context.close();

  // Editing keeps the public slug stable.
  await page.goto(`/en/recruiter/companies/${companyId}/edit`);
  await page.getByLabel("Tagline").fill("Hiring software, done well");
  await page.getByRole("button", { name: "Save company" }).click();
  const [after] = await sql<{ slug: string }>(
    `select slug from company where id = $1`,
    [companyId],
  );
  expect(after.slug).toBe(company.slug);

  writeState({
    recruiterAEmail: email,
    companyAId: companyId,
    companyASlug: company.slug,
  });
  await shot(page, "recruiter-company-workspace");
  expect(consoleErrors).toEqual([]);
  await context.close();
});

test("recruiter creates, validates, edits, publishes and closes jobs", async ({
  browser,
}) => {
  const { page, context, consoleErrors } = await newSession(browser);
  const state = readState<{ recruiterAEmail: string; companyAId: string }>();
  await signIn(page, state.recruiterAEmail);
  await page.waitForURL(/\/en\/recruiter\/dashboard/);

  // Publishing a draft without required content is refused with guidance.
  await page.goto("/en/recruiter/jobs/new");
  await page
    .getByLabel("Company", { exact: true })
    .selectOption(state.companyAId);
  await page.getByLabel("Job title").fill("Incomplete Draft");
  await page.getByRole("button", { name: "Create draft job" }).click();
  await page.waitForURL(/\/en\/recruiter\/jobs\/(?!new)[^/?]+([?].*)?$/);
  await expect(
    page.getByRole("button", { name: "Publish job" }),
  ).toBeDisabled();

  const frontend = await createJob(page, {
    companyId: state.companyAId,
    title: "Senior Frontend Engineer",
    location: "Baku, Azerbaijan",
    employment: "Full-time",
    workplace: "Hybrid",
    level: "Senior",
    skill: "React",
  });
  const backend = await createJob(page, {
    companyId: state.companyAId,
    title: "Backend Platform Engineer",
    location: "Remote",
    employment: "Contract",
    workplace: "Remote",
    level: "Mid level",
    skill: "PostgreSQL",
  });
  const designer = await createJob(page, {
    companyId: state.companyAId,
    title: "Product Designer",
    location: "Istanbul, Turkey",
    employment: "Part-time",
    workplace: "On-site",
    level: "Junior",
    skill: "Figma",
  });

  for (const jobId of [frontend, backend, designer]) {
    await page.goto(`/en/recruiter/jobs/${jobId}`);
    await page.getByRole("button", { name: "Publish job" }).click();
    await expect(page.getByText("Live in public job discovery.")).toBeVisible();
  }
  await shot(page, "recruiter-job-workspace");

  // Edit a published job; it stays complete and public.
  await page.goto(`/en/recruiter/jobs/${designer}/edit`);
  await page
    .getByLabel("Summary")
    .fill("Product Designer for a growing design system team.");
  await page.getByRole("button", { name: "Save job" }).click();
  await expect(page.locator(alerts)).toHaveCount(0);

  // A published job cannot have its required content cleared.
  await page.goto(`/en/recruiter/jobs/${designer}/edit`);
  await page.getByLabel("Summary").fill("");
  await page.getByRole("button", { name: "Save job" }).click();
  await expect(page.getByText(/Resolve these before publishing/)).toBeVisible();

  // Close the designer job: it disappears from public discovery immediately.
  const [{ slug: designerSlug }] = await sql<{ slug: string }>(
    `select slug from job where id = $1`,
    [designer],
  );
  const guest = await newSession(browser);
  expect((await guest.page.goto(`/en/jobs/${designerSlug}`))?.status()).toBe(
    200,
  );
  await page.goto(`/en/recruiter/jobs/${designer}`);
  await page.getByRole("button", { name: "Close job" }).click();
  await page.getByRole("button", { name: "Close job" }).last().click();
  await expect(page.getByText("Live in public job discovery.")).toHaveCount(0);
  expect((await guest.page.goto(`/en/jobs/${designerSlug}`))?.status()).toBe(
    404,
  );
  // The public company profile lists its open jobs only (closed ones are gone).
  const profile = await newSession(browser);
  const { companyASlug } = readState<{ companyASlug: string }>();
  await profile.page.goto(`/en/companies/${companyASlug}`);
  await expect(
    profile.page.getByText("Senior Frontend Engineer").first(),
  ).toBeVisible();
  await expect(
    profile.page.getByText("Backend Platform Engineer").first(),
  ).toBeVisible();
  await expect(profile.page.getByText("Product Designer")).toHaveCount(0);
  await expect(profile.page.getByText("Job listings coming next")).toHaveCount(
    0,
  );
  await profile.context.close();
  await guest.context.close();

  const slugs = await sql<{ id: string; slug: string }>(
    `select id, slug from job where id = any($1)`,
    [[frontend, backend, designer]],
  );
  writeState({
    frontendJobId: frontend,
    backendJobId: backend,
    designerJobId: designer,
    frontendSlug: slugs.find((job) => job.id === frontend)!.slug,
    backendSlug: slugs.find((job) => job.id === backend)!.slug,
    designerSlug,
  });
  await expectNoServerError(page);
  expect(consoleErrors).toEqual([]);
  await context.close();
});

test("a second recruiter's company is isolated from the first", async ({
  browser,
}) => {
  const { page, context } = await newSession(browser);
  const state = readState<{ companyAId: string; frontendJobId: string }>();
  const email = uniqueEmail("recruiter-b");
  await register(page, { role: "RECRUITER", name: "Selin Aksoy", email });
  const companyBId = await createCompany(page, {
    name: "Harbor Works",
    industry: "Logistics software",
    headquarters: "Istanbul, Turkey",
  });

  // Recruiter B sees none of company A in lists and cannot open its workspace or jobs.
  await page.goto("/en/recruiter/companies");
  await expect(page.getByText("Northstar Labs")).toHaveCount(0);
  await page.goto("/en/recruiter/jobs");
  await expect(page.getByText("Senior Frontend Engineer")).toHaveCount(0);

  for (const path of [
    `/en/recruiter/companies/${state.companyAId}`,
    `/en/recruiter/companies/${state.companyAId}/edit`,
    `/en/recruiter/companies/${state.companyAId}/team`,
    `/en/recruiter/jobs/${state.frontendJobId}`,
    `/en/recruiter/jobs/${state.frontendJobId}/edit`,
    `/en/recruiter/jobs/${state.frontendJobId}/applications`,
  ]) {
    const response = await page.goto(path);
    expect(response?.status(), path).toBe(404);
  }

  writeState({ recruiterBEmail: email, companyBId });
  await context.close();
});
