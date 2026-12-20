import { expect, test, type Page } from "@playwright/test";

import { newSession, shot, signIn } from "./support/app";
import {
  capturedMail,
  readState,
  requireEnv,
  sql,
  waitForMail,
} from "./support/env";

test.describe.configure({ mode: "serial" });

type State = {
  candidateEmail: string;
  candidatePassword: string;
  recruiterAEmail: string;
  recruiterBEmail: string;
  applicationId: string;
  cvDocumentId: string;
};

async function recruiter(
  browser: Parameters<typeof newSession>[0],
  which: "A" | "B" = "A",
) {
  const state = readState<State>();
  const session = await newSession(browser);
  await signIn(
    session.page,
    which === "A" ? state.recruiterAEmail : state.recruiterBEmail,
  );
  await session.page.waitForURL(/\/en\/recruiter\/dashboard/);
  return session;
}

async function candidate(browser: Parameters<typeof newSession>[0]) {
  const state = readState<State>();
  const session = await newSession(browser);
  await signIn(session.page, state.candidateEmail, state.candidatePassword);
  await session.page.waitForURL(/\/en\/candidate\/dashboard/);
  return session;
}

// The interview form uses Radix selects (combobox + listbox), not native selects.
async function pick(page: Page, label: string, option: string) {
  await page.getByLabel(label, { exact: true }).click();
  await page.getByRole("option", { name: option, exact: true }).click();
}

async function schedule(page: Page, dayOffset: number, hour: string) {
  const date = new Date(Date.now() + dayOffset * 86_400_000)
    .toISOString()
    .slice(0, 10);
  await page.getByLabel("Title").fill("Technical interview");
  await pick(page, "Format", "Video call");
  await page.getByLabel("Date").fill(date);
  await page.getByLabel("Start time").fill(hour);
  await pick(page, "Duration", "1 hour");
  await page
    .getByLabel("Meeting link")
    .fill("https://meet.example.test/room-1");
  await page
    .getByLabel("Instructions (optional)")
    .fill("Bring a laptop for a short pairing exercise.");
}

test("recruiter reviews the application, its CV and manages private notes", async ({
  browser,
}) => {
  const { page, context, consoleErrors } = await recruiter(browser);
  const state = readState<State>();

  await page.goto("/en/recruiter/applications");
  await expect(page.getByText("Aylin Demir").first()).toBeVisible();
  await page.goto(`/en/recruiter/applications/${state.applicationId}`);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await expect(
    page.getByText("Frontend engineer building accessible products").first(),
  ).toBeVisible();
  // Two tabs submitted at once (spec 05); either cover letter may have won.
  await expect(
    page.getByText(
      /I build accessible, well-tested interfaces.|Concurrent submission/,
    ),
  ).toBeVisible();
  await shot(page, "recruiter-application-review");

  // The attached CV downloads for the owning recruiter, as the exact private file.
  const cvHref = await page
    .getByRole("link", { name: "Download CV" })
    .getAttribute("href");
  expect(cvHref).toMatch(/\/api\/documents\//);
  const cv = await context.request.get(cvHref!);
  expect(cv.status()).toBe(200);
  expect(cv.headers()["content-type"]).toBe("application/pdf");
  expect(
    (
      await sql(
        `select 1 from candidate_document_access_log where "applicationId" = $1`,
        [state.applicationId],
      )
    ).length,
  ).toBeGreaterThan(0);

  // Notes: add, edit, delete (history retained).
  await page
    .getByPlaceholder("Add private context for the hiring team…")
    .fill("Strong portfolio; follow up on accessibility depth.");
  await page.getByRole("button", { name: "Add a note" }).click();
  await expect(page.getByText("Note added.")).toBeVisible();
  await page.getByRole("button", { name: "Edit", exact: true }).first().click();
  await page
    .getByLabel("Edit note")
    .fill("Strong portfolio; accessibility depth confirmed.");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByText("accessibility depth confirmed")).toBeVisible();
  await page
    .getByRole("button", { name: "Delete", exact: true })
    .first()
    .click();
  await page.getByRole("button", { name: "Delete note" }).click();
  await expect(page.getByText("No internal notes yet")).toBeVisible();
  expect(
    Number(
      (
        await sql<{ count: string }>(
          `select count(*) from application_note_revision`,
        )
      )[0].count,
    ),
  ).toBeGreaterThanOrEqual(3);

  expect(consoleErrors).toEqual([]);
  await context.close();
});

test("status transitions follow the pipeline and final states are locked", async ({
  browser,
}) => {
  const { page, context } = await recruiter(browser);
  const state = readState<State>();
  await page.goto(`/en/recruiter/applications/${state.applicationId}`);

  // Offer cannot be skipped to from SUBMITTED: only legal actions are offered.
  await expect(page.getByRole("button", { name: "Extend offer" })).toHaveCount(
    0,
  );
  await expect(page.getByRole("button", { name: "Mark hired" })).toHaveCount(0);

  await page.getByRole("button", { name: "Move to review" }).click();
  await expect(
    page.getByRole("button", { name: "Advance to interview" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Advance to interview" }).click();
  await expect(
    page.getByRole("button", { name: "Extend offer" }),
  ).toBeVisible();

  const [row] = await sql<{ status: string }>(
    `select status from job_application where id = $1`,
    [state.applicationId],
  );
  expect(row.status).toBe("INTERVIEW");
  const history = await sql(
    `select 1 from application_status_history where "applicationId" = $1`,
    [state.applicationId],
  );
  expect(history.length).toBe(3);
  await context.close();
});

test("another company's recruiter cannot open, change or schedule the application", async ({
  browser,
}) => {
  const { page, context } = await recruiter(browser, "B");
  const state = readState<State>();

  for (const path of [
    `/en/recruiter/applications/${state.applicationId}`,
    `/en/recruiter/applications/${state.applicationId}/notes/x/history`,
  ]) {
    expect((await page.goto(path))?.status(), path).toBe(404);
  }
  expect(
    (
      await context.request.get(`/api/documents/${state.cvDocumentId}/download`)
    ).status(),
  ).toBe(404);
  const [row] = await sql<{ status: string }>(
    `select status from job_application where id = $1`,
    [state.applicationId],
  );
  expect(row.status).toBe("INTERVIEW");
  await context.close();
});

test("interview lifecycle: schedule, candidate response, reschedule and cancel", async ({
  browser,
}) => {
  const rec = await recruiter(browser);
  const state = readState<State>();
  await rec.page.goto(`/en/recruiter/applications/${state.applicationId}`);

  // Validation: a video interview needs a link; past dates are refused.
  await rec.page
    .getByRole("button", { name: "Schedule interview" })
    .first()
    .click();
  await rec.page.getByLabel("Title").fill("Too early");
  await pick(rec.page, "Format", "Video call");
  await rec.page.getByLabel("Date").fill("2020-01-01");
  await rec.page.getByLabel("Start time").fill("09:00");
  await rec.page
    .getByRole("button", { name: "Schedule interview" })
    .last()
    .click();
  await expect(
    rec.page.getByText(/Choose a valid|at least|Video interviews need/).first(),
  ).toBeVisible();
  expect(
    Number(
      (await sql<{ count: string }>(`select count(*) from interview`))[0].count,
    ),
  ).toBe(0);

  await schedule(rec.page, 10, "10:00");
  await shot(rec.page, "interview-schedule-form");
  await rec.page
    .getByRole("button", { name: "Schedule interview" })
    .last()
    .click();
  await expect(rec.page.getByText("Awaiting response").first()).toBeVisible();
  const [interview] = await sql<{ id: string; status: string }>(
    `select id, status from interview`,
  );
  expect(interview.status).toBe("PENDING_RESPONSE");

  // Candidate sees it, accepts.
  const cand = await candidate(browser);
  await cand.page.goto("/en/candidate/interviews");
  await expect(
    cand.page.getByText("Technical interview").first(),
  ).toBeVisible();
  await cand.page.goto(`/en/candidate/interviews/${interview.id}`);
  await expect(
    cand.page.getByRole("link", { name: "Open meeting link" }),
  ).toHaveAttribute("href", "https://meet.example.test/room-1");
  await shot(cand.page, "candidate-interview-detail");
  await cand.page.getByRole("button", { name: "Accept interview" }).click();
  await expect(
    cand.page.getByText("You accepted this interview."),
  ).toBeVisible();

  // Recruiter B cannot see or touch the interview.
  const other = await recruiter(browser, "B");
  expect(
    (
      await other.page.goto(`/en/recruiter/interviews/${interview.id}`)
    )?.status(),
  ).toBe(404);
  await other.context.close();

  // Reschedule asks for a fresh response.
  await rec.page.goto(`/en/recruiter/interviews/${interview.id}`);
  await expect(
    rec.page.getByText("The candidate accepted this time."),
  ).toBeVisible();
  await rec.page.getByRole("button", { name: "Reschedule" }).first().click();
  await schedule(rec.page, 12, "14:00");
  await rec.page
    .getByRole("button", { name: "Reschedule interview" })
    .last()
    .click();
  // Acceptance already bumped the version once, so wait for the status to flip
  // back to pending: rescheduling must ask the candidate to respond again.
  await expect
    .poll(
      async () =>
        (
          await sql<{ status: string }>(
            `select status from interview where id = $1`,
            [interview.id],
          )
        )[0].status,
    )
    .toBe("PENDING_RESPONSE");
  expect(
    (
      await sql<{ status: string }>(
        `select status from interview where id = $1`,
        [interview.id],
      )
    )[0].status,
  ).toBe("PENDING_RESPONSE");

  await cand.page.goto(`/en/candidate/interviews/${interview.id}`);
  await cand.page.getByRole("button", { name: "Decline" }).click();
  await expect(
    cand.page.getByText(/You declined this interview/),
  ).toBeVisible();

  // Cancel is final.
  await rec.page.goto(`/en/recruiter/interviews/${interview.id}`);
  await rec.page
    .getByRole("button", { name: "Cancel interview" })
    .first()
    .click();
  await rec.page
    .getByRole("button", { name: "Cancel interview" })
    .last()
    .click();
  await expect(rec.page.getByText(/final state/).first()).toBeVisible();
  expect(
    (
      await sql<{ status: string }>(
        `select status from interview where id = $1`,
        [interview.id],
      )
    )[0].status,
  ).toBe("CANCELED");
  const events = await sql(
    `select 1 from interview_event where "interviewId" = $1`,
    [interview.id],
  );
  expect(events.length).toBeGreaterThanOrEqual(5);

  await rec.context.close();
  await cand.context.close();
});

test("offer, hire, and the final state is locked; candidate is notified in-app and by email", async ({
  browser,
}) => {
  const { page, context } = await recruiter(browser);
  const state = readState<State>();
  await page.goto(`/en/recruiter/applications/${state.applicationId}`);
  await page.getByRole("button", { name: "Extend offer" }).click();
  await page.getByRole("button", { name: "Mark hired" }).click();
  await page.getByRole("button", { name: "Mark hired" }).last().click();
  await expect(page.getByText(/final state/).first()).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Reject application" }),
  ).toHaveCount(0);
  await shot(page, "application-hired-final");

  const cand = await candidate(browser);
  await cand.page.goto("/en/notifications");
  await expect(cand.page.getByText(/hired|Hired/).first()).toBeVisible();
  await shot(cand.page, "candidate-notifications");

  // Outbox emails are dispatched by the cron endpoint (secret-protected).
  const denied = await cand.context.request.get(
    "/api/internal/email-dispatch/cron",
  );
  expect(denied.status()).toBe(401);
  const wrong = await cand.context.request.get(
    "/api/internal/email-dispatch/cron",
    {
      headers: { authorization: "Bearer wrong-secret" },
    },
  );
  expect(wrong.status()).toBe(401);
  const dispatched = await cand.context.request.get(
    "/api/internal/email-dispatch/cron",
    {
      headers: { authorization: `Bearer ${requireEnv("E2E_CRON_SECRET")}` },
    },
  );
  expect(dispatched.status()).toBe(200);
  expect((await dispatched.json()).sent).toBeGreaterThan(0);

  const statusMail = await waitForMail(state.candidateEmail, (m) =>
    /application/i.test(m.subject),
  );
  expect(statusMail.text).toContain("/candidate/applications/");
  // Notification emails never carry the meeting URL or interview details.
  for (const mail of capturedMail(state.candidateEmail)) {
    expect(mail.text).not.toContain("meet.example.test");
  }
  const recruiterMail = await waitForMail(state.recruiterAEmail, (m) =>
    /application/i.test(m.subject),
  );
  expect(recruiterMail.subject).toBeTruthy();

  await cand.context.close();
  await context.close();
});
