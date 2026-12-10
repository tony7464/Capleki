import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { minutesOf, sentence } from "../src/utils/format.js";
import { partsIn } from "../src/utils/time.js";
import { toWallInput } from "../src/utils/timeEntries.js";

// R-166 (one copy of each small helper) and R-167 (no dead code).

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const SRC = join(ROOT, "src");

function sourceFiles(dir = SRC) {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sourceFiles(path);
    return /\.(js|jsx)$/.test(name) ? [path] : [];
  });
}

const FILES = sourceFiles().map((path) => [relative(ROOT, path), readFileSync(path, "utf8")]);

test("every icon is used somewhere, and the unused ones are gone", () => {
  const icons = FILES.find(([path]) => path === join("src", "components", "ui", "Icons.jsx"))[1];
  const names = [...icons.matchAll(/^export function (\w+Icon)\(/gm)].map((match) => match[1]);
  assert.ok(names.length > 20);
  assert.ok(!names.includes("MenuIcon"));
  assert.ok(!names.includes("LockIcon"));
  for (const name of names) {
    const used = FILES.some(([path, text]) => !path.endsWith("Icons.jsx") && new RegExp(`\\b${name}\\b`).test(text));
    assert.ok(used, `${name} is not used`);
  }
});

test("dead helpers are gone", () => {
  assert.equal(existsSync(join(SRC, "utils", "clientLabels.js")), false);
  for (const [path, text] of FILES) {
    assert.doesNotMatch(text, /PLATFORM_FEE_PERCENT|clientLabels/, path);
  }
});

test("each small helper is written once", () => {
  const definitions = (pattern) => FILES.filter(([, text]) => pattern.test(text)).map(([path]) => path);
  assert.deepEqual(definitions(/function useMediaQuery\(/), [join("src", "components", "ui", "useMotion.js")]);
  assert.deepEqual(definitions(/function minutesOf\(/), [join("src", "utils", "format.js")]);
  assert.deepEqual(definitions(/function partsIn\(/), [join("src", "utils", "time.js")]);
  assert.deepEqual(definitions(/function sentence\(text\)/), [join("src", "utils", "format.js")]);
  assert.deepEqual(definitions(/function Banner\(/), [join("src", "components", "PublicPage.jsx")]);
  // hooks.js passes the one useMediaQuery on, so its pages keep their import.
  assert.match(readFileSync(join(SRC, "hooks.js"), "utf8"), /export \{ useMediaQuery \} from "\.\/components\/ui\/useMotion";/);
});

test("the shared helpers still give the same answers", () => {
  assert.equal(minutesOf("13:30"), 810);
  assert.equal(minutesOf("00:05"), 5);
  const parts = partsIn("America/Chicago", new Date("2026-11-02T15:04:05Z"));
  assert.deepEqual([parts.year, parts.month, parts.day, parts.hour, parts.minute, parts.second], ["2026", "11", "02", "09", "04", "05"]);
  // An unknown zone falls back to the business default instead of throwing.
  assert.equal(partsIn("Not/AZone", new Date("2026-11-02T15:04:05Z")).hour, "09");
  assert.equal(toWallInput("2026-11-02T15:04:05Z", "America/Chicago"), "2026-11-02T09:04");
  assert.equal(sentence("Thanks"), "Thanks.");
  assert.equal(sentence("Acme Co."), "Acme Co.");
});
