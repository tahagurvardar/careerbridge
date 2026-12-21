// Generates the database relationship diagram (Mermaid erDiagram) from
// prisma/schema.prisma so the diagram cannot drift from the real foreign keys.
import { readFileSync, writeFileSync } from "node:fs";

const schema = readFileSync(
  new URL("../prisma/schema.prisma", import.meta.url),
  "utf8",
);
const models = new Map();
for (const match of schema.matchAll(/^model (\w+) \{([\s\S]*?)^\}/gm)) {
  models.set(match[1], match[2]);
}

const edges = [];
for (const [name, body] of models) {
  for (const line of body.split("\n")) {
    const relation = line.match(
      /^\s*(\w+)\s+(\w+)(\?)?\s+@relation\([^)]*fields:\s*\[([^\]]+)\]/,
    );
    if (!relation) continue;
    const [, , target, optional] = relation;
    if (!models.has(target)) continue;
    const label = relation[1];
    edges.push(
      `  ${target} ${optional ? "|o" : "||"}--o{ ${name} : "${label}"`,
    );
  }
}

const unique = [...new Set(edges)].sort();
const entities = [...models.keys()]
  .sort()
  .map((name) => `  ${name} {\n    string id\n  }`)
  .join("\n");
writeFileSync(
  new URL("../docs/portfolio/diagrams/database.mmd", import.meta.url),
  `erDiagram\n${unique.join("\n")}\n${entities}\n`,
);
console.log(`${models.size} models, ${unique.length} relationships`);
