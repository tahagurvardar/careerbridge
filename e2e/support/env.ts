import fs from "node:fs";
import path from "node:path";

import { Pool } from "pg";

export function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value)
    throw new Error(`${name} is not set; run through npm run test:e2e.`);
  return value;
}

let pool: Pool | undefined;

/** Direct access to the disposable database, for synthetic fixtures and assertions only. */
export async function sql<T = Record<string, unknown>>(
  text: string,
  params: unknown[] = [],
): Promise<T[]> {
  const url = requireEnv("E2E_DATABASE_URL");
  if (
    !url.startsWith("postgresql://careerbridge_test:") ||
    !url.includes("@127.0.0.1:")
  ) {
    throw new Error("Refusing to use a non-disposable database.");
  }
  pool ??= new Pool({ connectionString: url, max: 2 });
  return (await pool.query(text, params)).rows as T[];
}

export async function userByEmail(email: string) {
  const [user] = await sql<{
    id: string;
    role: string;
    emailVerified: boolean;
    accountStatus: string;
  }>(
    `select id, role, "emailVerified", "accountStatus" from "user" where email = $1`,
    [email],
  );
  if (!user) throw new Error(`No user ${email}`);
  return user;
}

export async function sessionCount(email: string) {
  const [row] = await sql<{ count: string }>(
    `select count(*) from session s join "user" u on u.id = s."userId" where u.email = $1`,
    [email],
  );
  return Number(row.count);
}

type CapturedMail = {
  to: string;
  subject: string;
  text: string;
  html: string;
  capturedAt: string;
};

/** Messages the application "sent" through the loopback capture driver. */
export function capturedMail(to?: string): CapturedMail[] {
  const dir = requireEnv("E2E_MAIL_DIR");
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir)
    .filter((file) => file.endsWith(".json"))
    .sort()
    .map(
      (file) =>
        JSON.parse(
          fs.readFileSync(path.join(dir, file), "utf8"),
        ) as CapturedMail,
    )
    .filter((mail) => !to || mail.to === to);
}

export async function waitForMail(
  to: string,
  matcher: (mail: CapturedMail) => boolean = () => true,
  after = 0,
): Promise<CapturedMail> {
  for (let attempt = 0; attempt < 60; attempt += 1) {
    const found = capturedMail(to).filter(matcher)[after];
    if (found) return found;
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error(`No captured email for ${to}.`);
}

export function firstLink(mail: CapturedMail): string {
  const link = mail.text.match(/https?:\/\/\S+/)?.[0];
  if (!link) throw new Error("Captured email has no link.");
  return link;
}

const statePath = () => path.join(requireEnv("E2E_WORK_DIR"), "state.json");

/** Small cross-spec store for ids and credentials of synthetic fixtures. */
export function readState<T extends Record<string, unknown>>(): T {
  return fs.existsSync(statePath())
    ? (JSON.parse(fs.readFileSync(statePath(), "utf8")) as T)
    : ({} as T);
}

export function writeState(patch: Record<string, unknown>) {
  fs.writeFileSync(
    statePath(),
    JSON.stringify({ ...readState(), ...patch }, null, 2),
  );
}
