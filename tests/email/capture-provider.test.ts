import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";

import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import {
  createCaptureEmailProvider,
  getEmailDeliveryProvider,
} from "@/features/email/server/provider";

const directories: string[] = [];
afterEach(() => {
  vi.unstubAllEnvs();
  for (const directory of directories.splice(0)) {
    rmSync(directory, { recursive: true, force: true });
  }
});

const message = {
  to: "recipient@example.test",
  subject: "Subject",
  text: "Body https://127.0.0.1:3000/en/reset-password?token=abc",
  html: "<p>Body</p>",
  idempotencyKey: "key",
};

function captureDir() {
  const directory = mkdtempSync(path.join(os.tmpdir(), "cb-capture-test-"));
  directories.push(directory);
  return directory;
}

describe("loopback mail-capture driver (local E2E only)", () => {
  it("writes messages to disk instead of delivering them", async () => {
    const dir = captureDir();
    const provider = createCaptureEmailProvider({
      EMAIL_CAPTURE_DIR: dir,
      BETTER_AUTH_URL: "https://127.0.0.1:4443",
    });

    const result = await provider.send(message);

    expect(result.provider).toBe("capture");
    const [file] = readdirSync(dir);
    expect(
      JSON.parse(readFileSync(path.join(dir, file), "utf8")),
    ).toMatchObject({
      to: message.to,
      subject: message.subject,
    });
  });

  it.each([
    ["no capture directory", { BETTER_AUTH_URL: "https://127.0.0.1:4443" }],
    [
      "a public origin",
      {
        EMAIL_CAPTURE_DIR: "x",
        BETTER_AUTH_URL: "https://careers.example.org",
      },
    ],
    ["no origin at all", { EMAIL_CAPTURE_DIR: "x" }],
    [
      "any Vercel environment",
      {
        EMAIL_CAPTURE_DIR: "x",
        BETTER_AUTH_URL: "https://127.0.0.1:4443",
        VERCEL_ENV: "preview",
      },
    ],
  ])("refuses to start with %s", (_label, env) => {
    expect(() => createCaptureEmailProvider(env)).toThrow(
      expect.objectContaining({ code: "CAPTURE_DRIVER_FORBIDDEN" }),
    );
  });

  it("cannot be selected as a production provider on a public origin", () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("EMAIL_DELIVERY_DRIVER", "capture");
    vi.stubEnv("BETTER_AUTH_URL", "https://careers.example.org");
    vi.stubEnv("EMAIL_CAPTURE_DIR", captureDir());

    expect(() => getEmailDeliveryProvider()).toThrow();
  });
});
