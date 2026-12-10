// Run with: npm test (node's built-in test runner; no extra dependencies).
// What is left of the app's old name (Crew Job Tracker, crewjobtrack.com) in the website.
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

const root = new URL("..", import.meta.url).pathname;

function filesUnder(dir) {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? filesUnder(path) : [path];
  });
}

test("the old name is only where it has to stay", () => {
  // apiBase.js points old API links at the new host; the reserved names keep the old name
  // from being taken as a site address; the stored keys are read under their old names too.
  const allowed = new Set(["src/utils/apiBase.js", "src/site/reservedSlugs.json"]);
  for (const path of filesUnder(join(root, "src"))) {
    const name = path.slice(root.length);
    const text = readFileSync(path, "utf8");
    if (!allowed.has(name)) assert.doesNotMatch(text, /crewjobtrack|crew job tracker|crew-job-tracker/i, name);
    // Old storage names appear only as the fallback that is read: never written fresh.
    for (const old of text.match(/["'`]cjt[:.][^"'`]*["'`]/g) || []) {
      assert.match(text, new RegExp(`const OLD_[A-Z_]*KEY = ${old.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")};`), `${name}: ${old}`);
    }
    assert.doesNotMatch(text, /\bcjt-/, name);
  }
});

test("the old link-preview picture address shows the new picture, and no unused picture ships", () => {
  const marketing = join(root, "public/marketing");
  assert.deepEqual(readFileSync(join(marketing, "og.png")), readFileSync(join(marketing, "og-capleki.png")));
  const used = [readFileSync(join(root, "index.html"), "utf8"), ...filesUnder(join(root, "src")).map((path) => readFileSync(path, "utf8"))].join("\n");
  for (const name of readdirSync(marketing)) {
    if (name === "og.png") continue; // kept for links shared before the rename
    assert.ok(used.includes(`/marketing/${name}`), `${name} is not used`);
  }
});
