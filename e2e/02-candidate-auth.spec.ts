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
import {
  capturedMail,
  sessionCount,
  userByEmail,
  firstLink,
  waitForMail,
  writeState,
} from "./support/env";

test.describe.configure({ mode: "serial" });

const email = uniqueEmail("candidate");
const NEW_PASSWORD = "Another-Synthetic-Passphrase-77!";

test("candidate registers, lands on the dashboard and is stored with the Candidate role", async ({
  browser,
}) => {
  const { page, context, consoleErrors } = await newSession(browser);
  await register(page, { role: "CANDIDATE", name: "Aylin Demir", email });

  await expect(page).toHaveURL(/\/en\/candidate\/dashboard/);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await shot(page, "candidate-dashboard-empty");

  const user = await userByEmail(email);
  expect(user.role).toBe("CANDIDATE");
  expect(user.emailVerified).toBe(false);
  writeState({ candidateEmail: email, candidateId: user.id });

  expect(consoleErrors).toEqual([]);
  await context.close();
});

test("registration rejects weak, mismatched and duplicate input without leaking internals", async ({
  browser,
}) => {
  const { page, context } = await newSession(browser);
  await page.goto("/en/register");
  await page.locator("#fullName").fill("A");
  await page.locator("#email").fill("not-an-email");
  await page.locator("#password").fill("short");
  await page.locator("#confirmPassword").fill("different");
  await page.getByRole("button", { name: /create account/i }).click();
  await expect(page.locator("#email-error")).toBeVisible();
  await expect(page.locator("#password-error")).toBeVisible();
  await expect(page).toHaveURL(/\/en\/register/);

  // Duplicate address: refused with a generic message, not a stack trace.
  await page.locator("#fullName").fill("Aylin Demir");
  await page.locator("#email").fill(email);
  await page.locator("#password").fill(PASSWORD);
  await page.locator("#confirmPassword").fill(PASSWORD);
  await page.locator("#termsAccepted").check();
  await page.getByRole("button", { name: /create account/i }).click();
  await expect(
    page.locator('[role="alert"]:not(#__next-route-announcer__)').first(),
  ).toBeVisible();
  await expectNoServerError(page);
  await expect(page).toHaveURL(/\/en\/register/);
  await context.close();
});

test("verification email link verifies the account; replay is harmless", async ({
  browser,
}) => {
  const mail = await waitForMail(email, (m) => /verify/i.test(m.subject));
  const link = firstLink(mail);
  expect(link).toContain("/api/auth/verify-email?token=");

  const { page, context } = await newSession(browser);
  await page.goto(link);
  await expect(page).toHaveURL(/\/en\/email-verified$/);
  await expect(page.getByRole("status")).toContainText(/verified/i);
  expect((await userByEmail(email)).emailVerified).toBe(true);
  await shot(page, "email-verified");

  await page.goto(link);
  await expect(page).toHaveURL(/\/en\/email-verified$/);
  await context.close();
});

test("an invalid verification link explains the failure and resends a new one", async ({
  browser,
}) => {
  const { page, context } = await newSession(browser);
  const unverified = uniqueEmail("unverified");
  await register(page, {
    role: "CANDIDATE",
    name: "Ece Kaya",
    email: unverified,
  });
  const first = await waitForMail(unverified, (m) => /verify/i.test(m.subject));

  await page.goto(
    `${firstLink(first).replace(/token=[^&]+/, "token=tampered")}`,
  );
  await expect(page).toHaveURL(/email-verified\?error=/);
  await expect(
    page.locator('[role="alert"]:not(#__next-route-announcer__)'),
  ).toBeVisible();

  await page.locator("#resend-email").fill(unverified);
  await page.getByRole("button", { name: /send a new link/i }).click();
  await expect(page.getByRole("status")).toBeVisible();
  const second = await waitForMail(
    unverified,
    (m) => /verify/i.test(m.subject),
    1,
  );
  await page.goto(firstLink(second));
  await expect(page.getByRole("status")).toContainText(/verified/i);
  expect((await userByEmail(unverified)).emailVerified).toBe(true);
  await shot(page, "resend-verification");
  await context.close();
});

test("sign-out ends the session and protected pages redirect to sign-in", async ({
  browser,
}) => {
  const { page, context } = await newSession(browser);
  const sessionsBefore = await sessionCount(email);
  await signIn(page, email);
  await page.waitForURL(/\/en\/candidate\/dashboard/);
  expect(await sessionCount(email)).toBe(sessionsBefore + 1);

  await page
    .getByRole("button", { name: /sign out/i })
    .first()
    .click();
  await page.waitForURL(/\/en\/?$/);
  expect(await sessionCount(email)).toBe(sessionsBefore);

  await page.goto("/en/candidate/dashboard");
  await expect(page).toHaveURL(/\/en\/login/);
  await context.close();
});

test("wrong password shows one generic error and rate limiting engages", async ({
  browser,
}) => {
  const { page, context } = await newSession(browser);
  await signIn(page, email, "wrong-password-value");
  await expect(
    page.locator('[role="alert"]:not(#__next-route-announcer__)'),
  ).toContainText(/incorrect/i);
  await expect(page).toHaveURL(/\/en\/login/);

  // Unknown address looks identical to a wrong password.
  await signIn(page, uniqueEmail("nobody"), "wrong-password-value");
  await expect(
    page.locator('[role="alert"]:not(#__next-route-announcer__)'),
  ).toContainText(/incorrect/i);

  // Sign-in is limited to 10 attempts per minute per client IP.
  let limited = false;
  for (let attempt = 0; attempt < 12 && !limited; attempt += 1) {
    await signIn(page, email, "wrong-password-value");
    const alert = page.locator('[role="alert"]:not(#__next-route-announcer__)');
    await alert.first().waitFor();
    limited = /too many attempts/i.test(
      (await alert.first().textContent()) ?? "",
    );
  }
  expect(limited).toBe(true);
  await context.close();
});

test("password recovery: reset link works once, ends sessions and replay fails", async ({
  browser,
}) => {
  const existing = await newSession(browser);
  await signIn(existing.page, email);
  await existing.page.waitForURL(/\/en\/candidate\/dashboard/);

  const { page, context } = await newSession(browser);
  await page.goto("/en/login");
  await page.getByRole("link", { name: /forgot your password/i }).click();
  await expect(page).toHaveURL(/\/en\/forgot-password/);
  await page.locator("#email").fill(email);
  await page.getByRole("button", { name: /send reset link/i }).click();
  await expect(page.getByRole("status")).toContainText(/if an account exists/i);

  // Unknown address: identical message, and nothing is mailed.
  const stranger = uniqueEmail("stranger");
  await page.locator("#email").fill(stranger);
  await page.getByRole("button", { name: /send reset link/i }).click();
  await expect(page.getByRole("status")).toContainText(/if an account exists/i);

  const mail = await waitForMail(email, (m) => /reset/i.test(m.subject));
  expect(capturedMail(stranger)).toHaveLength(0);
  const link = firstLink(mail);
  expect(link).toContain("/en/reset-password?token=");

  await page.goto(link);
  await expect(page.locator("#password")).toBeVisible();
  await page.locator("#password").fill(NEW_PASSWORD);
  await page.locator("#confirmPassword").fill("mismatch-password-value");
  await page.getByRole("button", { name: /change password/i }).click();
  await expect(page.locator("#reset-confirm-error")).toBeVisible();
  await shot(page, "password-reset-form");

  await page.locator("#confirmPassword").fill(NEW_PASSWORD);
  await page.getByRole("button", { name: /change password/i }).click();
  await page.waitForURL(/\/en\/login\?reset=1/);
  await expect(page.getByRole("status")).toContainText(/password was changed/i);

  // Old password dead, new password works, previous session revoked.
  await signIn(page, email, PASSWORD);
  await expect(
    page.locator('[role="alert"]:not(#__next-route-announcer__)'),
  ).toContainText(/incorrect/i);
  await existing.page.goto("/en/candidate/dashboard");
  await expect(existing.page).toHaveURL(/\/en\/login/);
  await signIn(page, email, NEW_PASSWORD);
  await page.waitForURL(/\/en\/candidate\/dashboard/);

  // Replay of the consumed link is refused and changes nothing.
  const replay = await newSession(browser);
  await replay.page.goto(link);
  await replay.page.locator("#password").fill("Attacker-Chosen-Passphrase-1!");
  await replay.page
    .locator("#confirmPassword")
    .fill("Attacker-Chosen-Passphrase-1!");
  await replay.page.getByRole("button", { name: /change password/i }).click();
  await expect(
    replay.page
      .locator('[role="alert"]:not(#__next-route-announcer__)')
      .first(),
  ).toContainText(/invalid, expired, or already used/i);

  // A malformed token never reaches the form.
  await replay.page.goto("/en/reset-password?token=../../x");
  await expect(replay.page.getByText(/not valid/i)).toBeVisible();

  writeState({ candidatePassword: NEW_PASSWORD });
  await replay.context.close();
  await existing.context.close();
  await context.close();
});
