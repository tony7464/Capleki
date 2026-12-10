// The website editor (Puck) has light panels only. In the dark theme its area must keep the
// light colour values, or its text inherits the dark theme's pale text and can hardly be read.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const css = readFileSync(new URL("../src/index.css", import.meta.url), "utf8");
const page = readFileSync(new URL("../src/pages/WebsitePage.jsx", import.meta.url), "utf8");

test("the light colour values also apply to .editor-light inside the dark theme", () => {
  const block = css.match(/\.dark \.editor-light,\s*:root\s*\{([^}]*)\}/);
  assert.ok(block, "the first :root block also names .dark .editor-light");
  assert.match(block[1], /color-scheme:\s*light/);
  assert.match(block[1], /--surface:/);
});

test("the editor's area uses editor-light and sets its own text colour", () => {
  assert.match(page, /className="editor-light[^"]*\btext-fg\b/);
});
