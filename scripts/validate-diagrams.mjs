// Validates (and optionally renders) the Mermaid diagrams in
// docs/portfolio/diagrams/*.mmd.
//
// Mermaid is documentation tooling, not an application dependency: its own
// dependency tree carries advisories that would break this repository's
// "0 vulnerabilities" audit gate. Install it outside the project and point this
// script at the local build; nothing is fetched from the network at run time:
//
//   npm install --prefix ../mermaid-tool mermaid@11.4.1
//   MERMAID_DIST=../mermaid-tool/node_modules/mermaid/dist/mermaid.min.js \
//     node scripts/validate-diagrams.mjs [--render]
//
// Every diagram must parse and render. With --render the SVG and PNG are
// written next to the sources.
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

import { chromium } from "@playwright/test";

const dist = process.env.MERMAID_DIST;
if (!dist || !existsSync(dist)) {
  console.error(
    "Set MERMAID_DIST to a local mermaid.min.js (see the header of this script).",
  );
  process.exit(2);
}
const render = process.argv.includes("--render");
const dir = path.join(process.cwd(), "docs", "portfolio", "diagrams");
const channel = process.env.E2E_BROWSER_CHANNEL?.trim();

const browser = await chromium.launch({
  channel: channel === "bundled" ? undefined : channel || "chrome",
  headless: true,
});
const page = await browser.newPage({
  deviceScaleFactor: 2,
  viewport: { width: 1600, height: 1000 },
});
await page.setContent(
  `<!doctype html><html><body style="margin:0;background:#fff"><div id="out"></div></body></html>`,
);
await page.addScriptTag({ path: path.resolve(dist) });
await page.evaluate(() =>
  window.mermaid.initialize({
    startOnLoad: false,
    theme: "neutral",
    securityLevel: "strict",
    maxTextSize: 200000,
    // The generated ER diagram has 32 entities and 56 relationships.
    er: { useMaxWidth: false },
    flowchart: { useMaxWidth: false, htmlLabels: true },
  }),
);

let failures = 0;
for (const file of readdirSync(dir)
  .filter((name) => name.endsWith(".mmd"))
  .sort()) {
  const name = file.replace(/\.mmd$/, "");
  const source = readFileSync(path.join(dir, file), "utf8");
  try {
    const svg = await page.evaluate(
      async ([id, code]) => {
        await window.mermaid.parse(code); // throws on invalid syntax
        const { svg } = await window.mermaid.render(id, code);
        document.getElementById("out").innerHTML = svg;
        return svg;
      },
      [`d-${name}`, source],
    );
    console.log(`valid   ${file}  (${svg.length} bytes of SVG)`);
    if (render) {
      writeFileSync(path.join(dir, `${name}.svg`), svg);
      await page
        .locator("#out svg")
        .screenshot({ path: path.join(dir, `${name}.png`) });
    }
  } catch (error) {
    failures += 1;
    console.error(`INVALID ${file}: ${String(error.message).split("\n")[0]}`);
  }
}

await browser.close();
process.exit(failures === 0 ? 0 : 1);
