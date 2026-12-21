import { expect, test, type Page } from "@playwright/test";

import { newSession, signIn, uniqueEmail } from "./support/app";
import { readState, sql, userByEmail, writeState } from "./support/env";

test.describe.configure({ mode: "serial" });

type State = {
  recruiterAEmail: string;
  recruiterBEmail: string;
  companyAId: string;
};

const PUBLIC_JOBS = 60;
const OWNED_DRAFTS = 40;
const COMPANIES = 50;

/** Titles of the cards/rows currently on screen, for page-to-page comparison. */
async function titlesOnPage(page: Page, pattern: RegExp) {
  const texts = await page.getByText(pattern).allTextContents();
  return [...new Set(texts.map((text) => text.trim()))];
}

test("seed synthetic volume for pagination", async () => {
  const state = readState<State>();
  await sql(
    `insert into company(id, name, slug, "isPublished", "updatedAt")
     values ('pg-co', 'Pagination Works', 'pagination-works', true, now())`,
  );
  await sql(
    `insert into job(id, "companyId", title, slug, location, status, "publishedAt", "createdAt", "updatedAt")
     select 'pg-job-'||g, 'pg-co', 'Pagination Role '||lpad(g::text, 3, '0'),
            'pagination-role-'||g, case when g % 2 = 0 then 'Baku' else 'Remote' end,
            'PUBLISHED'::"JobStatus", now() - (g||' minutes')::interval,
            now() - (g||' minutes')::interval, now()
       from generate_series(1, ${PUBLIC_JOBS}) g`,
  );
  await sql(
    `insert into company(id, name, slug, "isPublished", "updatedAt")
     select 'dir-co-'||g, 'Directory Company '||lpad(g::text, 2, '0'), 'directory-company-'||g, true, now()
       from generate_series(1, ${COMPANIES}) g`,
  );
  // Draft jobs for recruiter A, so recruiter A's own list spans several pages.
  await sql(
    `insert into job(id, "companyId", title, slug, status, "createdAt", "updatedAt")
     select 'own-draft-'||g, $1, 'Owned Draft '||lpad(g::text, 2, '0'), 'owned-draft-'||g,
            'DRAFT'::"JobStatus", now() - (g||' minutes')::interval, now()
       from generate_series(1, ${OWNED_DRAFTS}) g`,
    [state.companyAId],
  );
  const [row] = await sql<{ count: string }>(
    `select count(*) from job where id like 'pg-job-%'`,
  );
  expect(Number(row.count)).toBe(PUBLIC_JOBS);
});

test("public job search pages through every result and survives hostile page values", async ({
  browser,
}) => {
  const { page, context, consoleErrors } = await newSession(browser);
  await page.goto("/en/jobs");
  await expect(
    page.getByRole("navigation", { name: "Pagination" }),
  ).toBeVisible();
  const pageOf = page.getByText(/^Page \d+ of \d+$/);
  await expect(pageOf).toHaveText(/^Page 1 of (\d+)$/);
  const pageCount = Number((await pageOf.textContent())!.match(/of (\d+)/)![1]);
  expect(pageCount).toBeGreaterThanOrEqual(3);
  await expect(page.getByText(/\d+ published jobs/)).toBeVisible();
  // First page: Previous is disabled.
  await expect(page.getByRole("button", { name: "Previous" })).toBeDisabled();

  const seen = new Set<string>();
  for (let current = 1; current <= pageCount; current += 1) {
    await expect(pageOf).toHaveText(`Page ${current} of ${pageCount}`);
    for (const title of await titlesOnPage(
      page,
      /Pagination Role \d{3}|Senior Frontend|Backend Platform/,
    )) {
      expect(seen.has(title), `${title} repeated on page ${current}`).toBe(
        false,
      );
      seen.add(title);
    }
    if (current < pageCount) {
      await page.getByRole("link", { name: "Next" }).click();
      await expect(page).toHaveURL(new RegExp(`page=${current + 1}`));
    }
  }
  // Last page: Next is disabled and every seeded job was reached exactly once.
  await expect(page.getByRole("button", { name: "Next" })).toBeDisabled();
  expect(seen.size).toBeGreaterThanOrEqual(PUBLIC_JOBS);

  // Deep links work and Previous walks back.
  await page.goto("/en/jobs?page=2");
  await expect(pageOf).toHaveText(`Page 2 of ${pageCount}`);
  await page.getByRole("link", { name: "Previous" }).click();
  await expect(pageOf).toHaveText(`Page 1 of ${pageCount}`);

  // Filters are preserved across pages.
  await page.goto("/en/jobs?q=Pagination+Role&location=Baku");
  const filtered = await titlesOnPage(page, /Pagination Role \d{3}/);
  expect(filtered.length).toBeGreaterThan(0);
  if (await page.getByRole("link", { name: "Next" }).count()) {
    await page.getByRole("link", { name: "Next" }).click();
    await expect(page).toHaveURL(/q=Pagination\+Role|q=Pagination%20Role/);
    await expect(page).toHaveURL(/location=Baku/);
  }

  // Hostile page values never error: they fall back to page 1 or the last page.
  for (const value of [
    "0",
    "-3",
    "abc",
    "1e9",
    "99999999999",
    "2.5",
    "%00",
    "NaN",
  ]) {
    const response = await page.goto(`/en/jobs?page=${value}`);
    expect(response?.status(), `page=${value}`).toBe(200);
    await expect(page.getByText(/^Page \d+ of \d+$/)).toBeVisible();
  }
  await page.goto("/en/jobs?page=9999");
  await expect(pageOf).toHaveText(`Page ${pageCount} of ${pageCount}`);
  expect(
    (
      await titlesOnPage(
        page,
        /Pagination Role \d{3}|Senior Frontend|Backend Platform/,
      )
    ).length,
  ).toBeGreaterThan(0);

  expect(consoleErrors).toEqual([]);
  await context.close();
});

test("company directory is paginated", async ({ browser }) => {
  const { page, context } = await newSession(browser);
  await page.goto("/en/companies");
  const pageOf = page.getByText(/^Page \d+ of \d+$/);
  await expect(pageOf).toHaveText(/^Page 1 of [2-9]$/);
  const first = await titlesOnPage(page, /Directory Company \d{2}/);
  await page.getByRole("link", { name: "Next" }).click();
  await expect(page).toHaveURL(/page=2/);
  const second = await titlesOnPage(page, /Directory Company \d{2}/);
  expect(second.length).toBeGreaterThan(0);
  expect(first.filter((name) => second.includes(name))).toEqual([]);
  await context.close();
});

test("a recruiter's job list is paginated and never crosses companies", async ({
  browser,
}) => {
  const state = readState<State>();
  const a = await newSession(browser);
  await signIn(a.page, state.recruiterAEmail);
  await a.page.waitForURL(/\/en\/recruiter\/dashboard/);

  await a.page.goto("/en/recruiter/jobs");
  const pageOf = a.page.getByText(/^Page \d+ of \d+$/);
  await expect(pageOf).toHaveText(/^Page 1 of 2$/);
  const firstPage = await titlesOnPage(
    a.page,
    /Owned Draft \d{2}|Senior Frontend|Backend Platform|Product Designer|Incomplete Draft/,
  );
  await a.page.getByRole("link", { name: "Next" }).click();
  await expect(a.page).toHaveURL(/page=2/);
  const secondPage = await titlesOnPage(
    a.page,
    /Owned Draft \d{2}|Senior Frontend|Backend Platform|Product Designer|Incomplete Draft/,
  );
  expect(secondPage.length).toBeGreaterThan(0);
  expect(firstPage.filter((title) => secondPage.includes(title))).toEqual([]);

  // Status filter keeps working across pages; records beyond page 1 stay reachable.
  await a.page.goto("/en/recruiter/jobs?status=DRAFT&page=2");
  await expect(a.page.getByText(/Owned Draft \d{2}/).first()).toBeVisible();

  // Another company's recruiter sees none of it on any page.
  const b = await newSession(browser);
  await signIn(b.page, state.recruiterBEmail);
  await b.page.waitForURL(/\/en\/recruiter\/dashboard/);
  for (const path of [
    "/en/recruiter/jobs",
    "/en/recruiter/jobs?page=2",
    "/en/recruiter/jobs?page=9999",
  ]) {
    await b.page.goto(path);
    await expect(
      b.page.getByText(/Owned Draft|Senior Frontend|Backend Platform/),
    ).toHaveCount(0);
  }
  await a.context.close();
  await b.context.close();
});

test("an account without a verified email cannot see or claim company invitations", async ({
  browser,
}) => {
  const state = readState<State>();
  const owner = await newSession(browser);
  await signIn(owner.page, state.recruiterAEmail);
  await owner.page.waitForURL(/\/en\/recruiter\/dashboard/);
  const invitee = await newSession(browser);
  await signIn(invitee.page, state.recruiterBEmail);
  await invitee.page.waitForURL(/\/en\/recruiter\/dashboard/);

  // The invitee has not verified their address: they cannot be invited.
  expect((await userByEmail(state.recruiterBEmail)).emailVerified).toBe(false);
  await owner.page.goto(`/en/recruiter/companies/${state.companyAId}/team`);
  await owner.page.getByLabel("Recruiter email").fill(state.recruiterBEmail);
  await owner.page.getByRole("button", { name: "Send invitation" }).click();
  await expect(
    owner.page.getByText(/existing Recruiter account with a verified email/),
  ).toBeVisible();
  expect(
    Number(
      (
        await sql<{ count: string }>(`select count(*) from company_invitation`)
      )[0].count,
    ),
  ).toBe(0);

  // An invitation that exists anyway (created before the rule) stays hidden.
  const [companyBUser] = await sql<{ id: string }>(
    `select id from "user" where email = $1`,
    [state.recruiterBEmail],
  );
  const [ownerUser] = await sql<{ id: string }>(
    `select id from "user" where email = $1`,
    [state.recruiterAEmail],
  );
  await sql(
    `insert into company_invitation(id, "companyId", "inviteeUserId", "invitedByUserId", status, "activeKey", "expiresAt", "updatedAt")
     values ('legacy-invite', $1, $2, $3, 'PENDING'::"CompanyInvitationStatus", $1||':'||$2, now() + interval '7 days', now())`,
    [state.companyAId, companyBUser.id, ownerUser.id],
  );
  await invitee.page.goto("/en/recruiter/invitations");
  await expect(
    invitee.page.getByText("Verify your email to see invitations"),
  ).toBeVisible();
  await expect(invitee.page.getByText("Northstar Labs")).toHaveCount(0);
  await expect(
    invitee.page.getByRole("button", { name: "Accept" }),
  ).toHaveCount(0);
  await expect(invitee.page.getByLabel("Email address")).toBeVisible();

  // After proving the address, the same account sees the invitation and joins.
  await sql(`update "user" set "emailVerified" = true where id = $1`, [
    companyBUser.id,
  ]);
  await invitee.page.reload();
  await expect(
    invitee.page.getByText("Verify your email to see invitations"),
  ).toHaveCount(0);
  await expect(invitee.page.getByText("Northstar Labs").first()).toBeVisible();
  await invitee.page.getByRole("button", { name: "Accept" }).first().click();
  await invitee.page.getByRole("button", { name: "Accept" }).last().click();
  await expect
    .poll(async () =>
      Number(
        (
          await sql<{ count: string }>(
            `select count(*) from company_membership where "userId" = $1 and "companyId" = $2 and role = 'MEMBER'`,
            [companyBUser.id, state.companyAId],
          )
        )[0].count,
      ),
    )
    .toBe(1);

  // Leave the shared journey as we found it for the specs that follow.
  await sql(
    `delete from company_membership where "userId" = $1 and "companyId" = $2`,
    [companyBUser.id, state.companyAId],
  );
  writeState({ invitationChecked: true, uniqueMarker: uniqueEmail("x") });
  await owner.context.close();
  await invitee.context.close();
});
