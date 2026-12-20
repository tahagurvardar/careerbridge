import { expect, test } from "@playwright/test";

import {
  PASSWORD,
  expectNoServerError,
  newSession,
  register,
  shot,
  signIn,
  uniqueEmail,
} from "./support/app";
import { readState, sql, writeState } from "./support/env";

test.describe.configure({ mode: "serial" });

// A minimal but structurally valid single-page PDF (the application validates
// the %PDF- signature, MIME type, extension and size).
function pdf(label: string) {
  return Buffer.from(
    `%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 200]>>endobj\n% ${label}\ntrailer<</Root 1 0 R>>\n%%EOF\n`,
  );
}

async function candidateSession(browser: Parameters<typeof newSession>[0]) {
  const state = readState<{
    candidateEmail: string;
    candidatePassword: string;
  }>();
  const session = await newSession(browser);
  await signIn(session.page, state.candidateEmail, state.candidatePassword);
  await session.page.waitForURL(/\/en\/candidate\/dashboard/);
  return session;
}

test("candidate completes professional profile, skills, education and experience", async ({
  browser,
}) => {
  const { page, context, consoleErrors } = await candidateSession(browser);

  await page.goto("/en/candidate/profile/edit");
  await page
    .getByLabel("Professional headline")
    .fill("Frontend engineer building accessible products");
  await page.getByLabel("Location").fill("Baku, Azerbaijan");
  await page
    .getByLabel("Professional bio")
    .fill("Six years shipping React and TypeScript products.");
  await page.getByLabel("Website").fill("https://aylin.example.test");
  await page.getByRole("button", { name: "Save profile" }).click();
  await expect(page).toHaveURL(/\/en\/candidate\/profile([?].*)?$/);
  await expect(
    page.getByText("Frontend engineer building accessible products"),
  ).toBeVisible();

  // Invalid URL is rejected with a field error, not a crash.
  await page.goto("/en/candidate/profile/edit");
  await page.getByLabel("Website").fill("javascript:alert(1)");
  await page.getByRole("button", { name: "Save profile" }).click();
  await expect(
    page.locator('[role="alert"]:not(#__next-route-announcer__)').first(),
  ).toBeVisible();
  await expect(page).toHaveURL(/\/profile\/edit/);

  await page.goto("/en/candidate/profile");
  for (const skill of ["TypeScript", "React", "PostgreSQL"]) {
    await page.locator("#skill-name").fill(skill);
    await page.getByRole("button", { name: "Add", exact: true }).click();
    await expect(page.getByText(skill, { exact: true }).first()).toBeVisible();
  }
  // Duplicate (case-insensitive) is not added twice.
  await page.locator("#skill-name").fill("typescript");
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await page.waitForTimeout(800);
  await expect(page.getByText(/^typescript$/i)).toHaveCount(1);

  await page.goto("/en/candidate/profile/education/new");
  await page.getByLabel("School").fill("Baku State University");
  await page.getByLabel("Degree").fill("Bachelor of Science");
  await page.getByLabel("Field of study").fill("Computer Science");
  await page.getByLabel("Start year").fill("2014");
  await page.getByLabel("End year").fill("2018");
  await page.getByRole("button", { name: "Add education" }).click();
  await expect(page).toHaveURL(/\/en\/candidate\/profile([?].*)?$/);
  await expect(page.getByText("Baku State University").first()).toBeVisible();

  await page.goto("/en/candidate/profile/experience/new");
  await page.getByLabel("Job title").fill("Senior Frontend Engineer");
  await page.getByLabel("Company").fill("Demo Studio");
  await page.getByLabel("Start date").fill("2019-03-01");
  await page.getByLabel("I currently work here").check();
  await page.getByRole("button", { name: "Add experience" }).click();
  await expect(page).toHaveURL(/\/en\/candidate\/profile([?].*)?$/);
  await expect(
    page.getByText("Senior Frontend Engineer").first(),
  ).toBeVisible();
  await shot(page, "candidate-profile-complete", true);

  await page.goto("/en/candidate/dashboard");
  await expectNoServerError(page);
  await shot(page, "candidate-dashboard-profile");
  expect(consoleErrors).toEqual([]);
  await context.close();
});

test("CV upload validates files, stores privately, and only the owner can download it", async ({
  browser,
}) => {
  const { page, context } = await candidateSession(browser);
  await page.goto("/en/candidate/documents");

  // Wrong type and fake PDF are refused; nothing is stored.
  await page.locator("#resume-file").setInputFiles({
    name: "resume.pdf",
    mimeType: "application/pdf",
    buffer: Buffer.from("not really a pdf at all"),
  });
  await page.getByRole("button", { name: "Upload CV" }).click();
  await expect(
    page.locator('[role="alert"]:not(#__next-route-announcer__)').first(),
  ).toBeVisible();
  expect(
    Number(
      (
        await sql<{ count: string }>(`select count(*) from candidate_document`)
      )[0].count,
    ),
  ).toBe(0);

  await page.locator("#resume-file").setInputFiles({
    name: "resume.exe.pdf.txt",
    mimeType: "text/plain",
    buffer: pdf("bad-extension"),
  });
  // Rejected client-side: the input is cleared and upload stays disabled.
  await expect(page.getByRole("button", { name: "Upload CV" })).toBeDisabled();
  await expect(
    page.locator('[role="alert"]:not(#__next-route-announcer__)').first(),
  ).toBeVisible();

  const original = pdf("synthetic-cv-v1");
  await page.locator("#resume-file").setInputFiles({
    name: "Aylin-Demir-CV.pdf",
    mimeType: "application/pdf",
    buffer: original,
  });
  await page.getByRole("button", { name: "Upload CV" }).click();
  await expect(page.getByRole("status")).toContainText("Your CV was uploaded");
  await shot(page, "candidate-cv-uploaded");

  const [document] = await sql<{ id: string; storageKey: string }>(
    `select id, "storageKey" from candidate_document order by "createdAt" desc limit 1`,
  );
  expect(document.storageKey).not.toContain("Aylin");
  writeState({ cvDocumentId: document.id });

  // Owner downloads exact bytes with private, non-cacheable, non-executable headers.
  const download = await context.request.get(
    `/api/documents/${document.id}/download`,
  );
  expect(download.status()).toBe(200);
  expect(Buffer.from(await download.body()).equals(original)).toBe(true);
  expect(download.headers()["cache-control"]).toContain("no-store");
  expect(download.headers()["content-type"]).toBe("application/pdf");
  expect(download.headers()["content-disposition"]).toContain("attachment");

  // Unauthenticated and other-user requests get the same uniform 404.
  const stranger = await newSession(browser);
  expect(
    (
      await stranger.context.request.get(
        `/api/documents/${document.id}/download`,
      )
    ).status(),
  ).toBe(404);
  await register(stranger.page, {
    role: "CANDIDATE",
    name: "Other Candidate",
    email: uniqueEmail("other-candidate"),
  });
  expect(
    (
      await stranger.context.request.get(
        `/api/documents/${document.id}/download`,
      )
    ).status(),
  ).toBe(404);
  expect(
    (
      await stranger.context.request.get(
        `/api/documents/not-a-real-id/download`,
      )
    ).status(),
  ).toBe(404);
  await stranger.context.close();

  // Replace keeps exactly one current CV; the old file stays as a previous version.
  await page.reload();
  await page.locator("#resume-file").setInputFiles({
    name: "Aylin-Demir-CV-v2.pdf",
    mimeType: "application/pdf",
    buffer: pdf("synthetic-cv-v2"),
  });
  await page.getByRole("button", { name: "Replace CV" }).click();
  await expect(page.getByRole("status")).toContainText("Your CV was uploaded");
  await expect(page.getByText("Previous versions")).toBeVisible();
  expect(
    Number(
      (await sql<{ count: string }>(`select count(*) from candidate_resume`))[0]
        .count,
    ),
  ).toBe(1);
  expect(
    Number(
      (
        await sql<{ count: string }>(`select count(*) from candidate_document`)
      )[0].count,
    ),
  ).toBe(2);

  await context.close();
});

test("a guest cannot reach candidate pages or documents", async ({
  browser,
}) => {
  const { page, context } = await newSession(browser);
  for (const path of [
    "/en/candidate/profile",
    "/en/candidate/documents",
    "/en/candidate/applications",
  ]) {
    await page.goto(path);
    await expect(page).toHaveURL(/\/en\/login/);
  }
  expect(PASSWORD.length).toBeGreaterThan(12);
  await context.close();
});
