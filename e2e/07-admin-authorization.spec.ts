import { expect, test, type Page } from "@playwright/test";

import { newSession, register, shot, signIn, uniqueEmail } from "./support/app";
import { readState, sessionCount, sql, userByEmail } from "./support/env";

test.describe.configure({ mode: "serial" });

type State = {
  candidateEmail: string;
  candidatePassword: string;
  recruiterAEmail: string;
  recruiterBEmail: string;
  companyAId: string;
  companyASlug: string;
  frontendSlug: string;
  frontendJobId: string;
  applicationId: string;
};

const adminEmail = uniqueEmail("admin");

/** Moderation dialogs use a reason select that may be native or Radix. */
async function chooseReason(page: Page) {
  // The reason is a native select outside the dialog; the action button stays
  // disabled until one is chosen.
  await page.getByLabel("Moderation reason").selectOption({ index: 1 });
}

test("role boundaries: every dashboard is closed to the wrong role and to guests", async ({
  browser,
}) => {
  const state = readState<State>();
  const guest = await newSession(browser);
  for (const path of [
    "/en/admin",
    "/en/admin/users",
    "/en/recruiter/dashboard",
    "/en/recruiter/jobs/new",
    "/en/candidate/dashboard",
    "/en/notifications",
    "/en/settings/notifications",
  ]) {
    await guest.page.goto(path);
    await expect(guest.page, path).toHaveURL(/\/en\/login/);
  }
  // Callback targets are same-origin paths only.
  await guest.page.goto(
    "/en/login?callbackPath=https://evil.example.test/steal",
  );
  await signIn(guest.page, state.candidateEmail, state.candidatePassword);
  await guest.page.waitForURL(/\/en\/candidate\/dashboard/);
  await guest.context.close();

  const candidate = await newSession(browser);
  await signIn(candidate.page, state.candidateEmail, state.candidatePassword);
  await candidate.page.waitForURL(/\/en\/candidate\/dashboard/);
  for (const path of [
    "/en/admin",
    "/en/admin/users",
    "/en/recruiter/dashboard",
    "/en/recruiter/jobs/new",
  ]) {
    await candidate.page.goto(path);
    await expect(candidate.page, path).toHaveURL(/\/en\/candidate\/dashboard/);
  }
  await candidate.context.close();

  const recruiter = await newSession(browser);
  await signIn(recruiter.page, state.recruiterAEmail);
  await recruiter.page.waitForURL(/\/en\/recruiter\/dashboard/);
  for (const path of [
    "/en/admin",
    "/en/candidate/dashboard",
    "/en/candidate/documents",
    "/en/candidate/applications",
  ]) {
    await recruiter.page.goto(path);
    await expect(recruiter.page, path).toHaveURL(/\/en\/recruiter\/dashboard/);
  }
  await recruiter.context.close();
});

test("a public user cannot grant themselves the Admin role", async ({
  browser,
}) => {
  const { page, context } = await newSession(browser);
  const email = uniqueEmail("escalation");
  await register(page, {
    role: "CANDIDATE",
    name: "Escalation Attempt",
    email,
  });

  // The auth API is not mounted for profile/role updates, sign-up or admin routes.
  for (const [method, path] of [
    ["POST", "/api/auth/update-user"],
    ["POST", "/api/auth/sign-up/email"],
    ["POST", "/api/auth/admin/set-role"],
    ["GET", "/api/auth/list-sessions"],
  ] as const) {
    const response =
      method === "POST"
        ? await context.request.post(path, { data: { role: "ADMIN" } })
        : await context.request.get(path);
    expect(response.status(), path).toBe(404);
  }
  await page.goto("/en/admin");
  await expect(page).toHaveURL(/\/en\/candidate\/dashboard/);
  expect((await userByEmail(email)).role).toBe("CANDIDATE");
  await context.close();
});

test("admin signs in, reviews the platform and moderates users, companies and jobs", async ({
  browser,
}) => {
  const state = readState<State>();
  // The platform has no public admin registration: the fixture account is
  // registered through the UI and promoted directly in the disposable database
  // (the documented bootstrap script does the same against its own database).
  const seed = await newSession(browser);
  await register(seed.page, {
    role: "CANDIDATE",
    name: "Platform Admin",
    email: adminEmail,
  });
  await seed.context.close();
  await sql(`update "user" set role = 'ADMIN' where email = $1`, [adminEmail]);

  const { page, context, consoleErrors } = await newSession(browser);
  await signIn(page, adminEmail);
  await page.waitForURL(/\/en\/admin$/);
  await expect(
    page.getByRole("heading", { name: "Trust and moderation" }),
  ).toBeVisible();
  await shot(page, "admin-dashboard");

  for (const path of [
    "/en/admin/users",
    "/en/admin/companies",
    "/en/admin/jobs",
    "/en/admin/audit",
    "/en/admin/analytics",
  ]) {
    const response = await page.goto(path);
    expect(response?.status(), path).toBe(200);
  }

  // Admins cannot use recruiter or candidate functionality.
  await page.goto("/en/recruiter/dashboard");
  await expect(page).toHaveURL(/\/en\/admin/);
  await page.goto(`/en/jobs/${state.frontendSlug}`);
  await expect(page.getByText(/Admin accounts cannot apply/)).toBeVisible();

  // Suspend recruiter B: sessions are revoked, sign-in is refused, then restored.
  const recruiterB = await newSession(browser);
  await signIn(recruiterB.page, state.recruiterBEmail);
  await recruiterB.page.waitForURL(/\/en\/recruiter\/dashboard/);
  const userB = await userByEmail(state.recruiterBEmail);

  await page.goto(`/en/admin/users/${userB.id}`);
  await chooseReason(page);
  await page.getByRole("button", { name: "Suspend user" }).click();
  await page.getByRole("button", { name: /Confirm/ }).click();
  await expect(page.getByText("The user account was suspended")).toBeVisible();
  expect((await userByEmail(state.recruiterBEmail)).accountStatus).toBe(
    "SUSPENDED",
  );
  expect(await sessionCount(state.recruiterBEmail)).toBe(0);
  await recruiterB.page.goto("/en/recruiter/dashboard");
  await expect(recruiterB.page).toHaveURL(/\/en\/login/);
  await signIn(recruiterB.page, state.recruiterBEmail);
  await expect(
    recruiterB.page
      .locator('[role="alert"]:not(#__next-route-announcer__)')
      .first(),
  ).toBeVisible();
  await expect(recruiterB.page).toHaveURL(/\/en\/login/);

  await page.goto(`/en/admin/users/${userB.id}`);
  await chooseReason(page);
  await page.getByRole("button", { name: "Restore user" }).click();
  await page.getByRole("button", { name: /Confirm/ }).click();
  await expect(page.getByText(/restored/i).first()).toBeVisible();
  await signIn(recruiterB.page, state.recruiterBEmail);
  await recruiterB.page.waitForURL(/\/en\/recruiter\/dashboard/);
  await recruiterB.context.close();

  // Hide company A: its public page and jobs disappear; restore brings them back.
  const guest = await newSession(browser);
  expect(
    (await guest.page.goto(`/en/companies/${state.companyASlug}`))?.status(),
  ).toBe(200);
  await page.goto(`/en/admin/companies/${state.companyAId}`);
  await chooseReason(page);
  await page.getByRole("button", { name: "Hide company" }).click();
  await page.getByRole("button", { name: /Confirm/ }).click();
  await expect(page.getByText("The company was hidden")).toBeVisible();
  expect(
    (await guest.page.goto(`/en/companies/${state.companyASlug}`))?.status(),
  ).toBe(404);
  expect(
    (await guest.page.goto(`/en/jobs/${state.frontendSlug}`))?.status(),
  ).toBe(404);
  await page.goto(`/en/admin/companies/${state.companyAId}`);
  await chooseReason(page);
  await page.getByRole("button", { name: "Restore company" }).click();
  await page.getByRole("button", { name: /Confirm/ }).click();
  await expect(page.getByText(/visibility was restored/)).toBeVisible();
  expect(
    (await guest.page.goto(`/en/jobs/${state.frontendSlug}`))?.status(),
  ).toBe(200);

  // Hide a single job; new applications are blocked while it is hidden.
  await page.goto(`/en/admin/jobs/${state.frontendJobId}`);
  await chooseReason(page);
  await page.getByRole("button", { name: "Hide job" }).click();
  await page.getByRole("button", { name: /Confirm/ }).click();
  await expect(page.getByText("The job was hidden")).toBeVisible();
  expect(
    (await guest.page.goto(`/en/jobs/${state.frontendSlug}`))?.status(),
  ).toBe(404);
  await page.goto(`/en/admin/jobs/${state.frontendJobId}`);
  await chooseReason(page);
  await page.getByRole("button", { name: "Restore job" }).click();
  await page.getByRole("button", { name: /Confirm/ }).click();
  await expect(page.getByText(/visibility was restored/)).toBeVisible();
  await guest.context.close();

  // Every action left an immutable audit event.
  await page.goto("/en/admin/audit");
  const audit = await sql<{ action: string }>(
    `select action from admin_audit_event order by "createdAt"`,
  );
  expect(audit.map((row) => row.action)).toEqual([
    "USER_SUSPENDED",
    "USER_RESTORED",
    "COMPANY_HIDDEN",
    "COMPANY_RESTORED",
    "JOB_HIDDEN",
    "JOB_RESTORED",
  ]);
  await shot(page, "admin-audit-log");

  // An admin cannot be moderated, including by themself.
  const admin = await userByEmail(adminEmail);
  await page.goto(`/en/admin/users/${admin.id}`);
  await expect(
    page.getByRole("button", { name: /Suspend user|Restore user/ }),
  ).toHaveCount(0);

  expect(consoleErrors.filter((entry) => !/status of 404/.test(entry))).toEqual(
    [],
  );
  await context.close();
});

test("cross-account resource access is rejected in the browser", async ({
  browser,
}) => {
  const state = readState<State>();
  const stranger = await newSession(browser);
  await register(stranger.page, {
    role: "CANDIDATE",
    name: "Stranger Candidate",
    email: uniqueEmail("stranger-candidate"),
  });
  // Another candidate's application and interview pages are indistinguishable from missing.
  expect(
    (
      await stranger.page.goto(
        `/en/candidate/applications/${state.applicationId}`,
      )
    )?.status(),
  ).toBe(404);
  const [interview] = await sql<{ id: string }>(
    `select id from interview limit 1`,
  );
  if (interview) {
    expect(
      (
        await stranger.page.goto(`/en/candidate/interviews/${interview.id}`)
      )?.status(),
    ).toBe(404);
  }
  // Recruiter-only routes are not reachable by a candidate.
  await stranger.page.goto(`/en/recruiter/applications/${state.applicationId}`);
  await expect(stranger.page).toHaveURL(/\/en\/candidate\/dashboard/);
  await stranger.context.close();
});
