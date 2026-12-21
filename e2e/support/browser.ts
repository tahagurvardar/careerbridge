/**
 * Which browser the suite drives. Locally it uses the installed Google Chrome
 * (no download). In CI set E2E_BROWSER_CHANNEL=bundled to use the Chromium that
 * `npx playwright install chromium` provides, or any other Playwright channel.
 */
export function browserChannel(): string | undefined {
  const configured = process.env.E2E_BROWSER_CHANNEL?.trim();
  if (configured === "bundled") return undefined;
  return configured || "chrome";
}
