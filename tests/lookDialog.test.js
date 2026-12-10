// Run with: npm test. The website's ready-made looks and the Look dialog (piece 2b).
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { after, before, test } from "node:test";
import { createElement as h } from "react";
import { code, startVite, words } from "./ssr.js";
import { DEFAULT_COLOR, FONTS, themeVars, withDefaults } from "../src/site/siteUtils.js";
import { applyPreset, hardOnButtons, keepColorChange, LOOK_CHOICES, LOOK_FIELDS, LOOK_KEYS, lookOf, ownColor, PRESETS } from "../src/site/styles.js";

let app;
let LookPicker;

before(async () => {
  app = await startVite();
  ({ LookPicker } = await app.load("/src/site/editor/LookDialog.jsx"));
});

after(async () => {
  await app?.close();
});

const noop = () => {};
function drawPicker(props = {}) {
  const look = lookOf(withDefaults({}));
  return app.render(
    h(LookPicker, { look, keepColor: false, name: "Ann Co", button: "Request a quote", error: null, onPick: noop, onSet: noop, onKeepColor: noop, ...props }),
  );
}

// The values the server allows for a setting (server/site_content.py), such as FONTS.
function serverChoices(name) {
  const source = readFileSync(new URL("../../server/site_content.py", import.meta.url), "utf8");
  const found = source.match(new RegExp(`^${name} = \\(([^)]*)\\)`, "m"));
  assert.ok(found, name);
  return [...found[1].matchAll(/"([^"]+)"/g)].map(([, value]) => value);
}

test("the five looks are as planned, and each only sets the look's own settings", () => {
  assert.deepEqual(
    PRESETS.map(({ id, label, settings }) => [id, label, settings.color, settings.mode, settings.font, settings.shape, settings.spacing, settings.header]),
    [
      ["plain", "Plain", DEFAULT_COLOR, "light", "modern", "rounded", "roomy", "left"],
      ["bold", "Bold", "#ea580c", "dark", "strong", "square", "snug", "left"],
      ["classic", "Classic", "#15803d", "light", "classic", "soft", "roomy", "center"],
      ["friendly", "Friendly", "#0d9488", "light", "friendly", "rounded", "roomy", "left"],
      ["sharp", "Sharp", "#facc15", "dark", "clean", "square", "snug", "left"],
    ],
  );
  for (const preset of PRESETS) {
    for (const key of Object.keys(preset.settings)) assert.ok(LOOK_KEYS.includes(key), `${preset.id}: ${key}`);
  }
});

test("every look and every fine-tune choice is one the server accepts", (t) => {
  // The website-only copy of this repo has no server folder to compare with.
  if (!existsSync(new URL("../../server/site_content.py", import.meta.url))) return t.skip("no server folder here");
  assert.deepEqual(PRESETS.map((preset) => preset.id), serverChoices("STYLES"));
  const server = { font: "FONTS", shape: "SHAPES", spacing: "SPACINGS", header: "HEADERS" };
  for (const [key, name] of Object.entries(server)) {
    assert.deepEqual(LOOK_CHOICES[key].map(([value]) => value), serverChoices(name), key);
    for (const preset of PRESETS) assert.ok(serverChoices(name).includes(preset.settings[key]), `${preset.id}: ${key}`);
  }
  assert.deepEqual(LOOK_CHOICES.font, FONTS);
  assert.deepEqual(LOOK_CHOICES.mode.map(([value]) => value), ["light", "dark"]);
  for (const preset of PRESETS) assert.match(preset.settings.color, /^#[0-9a-f]{6}$/);
});

test("picking a look writes its values in and notes its name; everything else stays", () => {
  const site = withDefaults({ name: "Ann Co", phone: "402 555 0101", color: "#7c3aed", footer_text: "Since you asked." });
  const bold = applyPreset(site, "bold");
  assert.deepEqual(lookOf(bold), { style: "bold", color: "#ea580c", font: "strong", mode: "dark", shape: "square", spacing: "snug", header: "left" });
  for (const key of ["name", "phone", "footer_text", "cta", "cta_label", "show_prices", "logo"]) assert.equal(bold[key], site[key], key);
  // "Keep my color": the look's shapes and letters, the site's own color.
  const kept = applyPreset(site, "classic", { keepColor: true });
  assert.equal(kept.color, "#7c3aed");
  assert.deepEqual([kept.font, kept.shape, kept.header, kept.style], ["classic", "soft", "center", "classic"]);
  // A look that is not one of ours changes nothing.
  assert.equal(applyPreset(site, "neon"), site);
  assert.equal(applyPreset(site, "constructor"), site);
  // Picking Plain gives exactly the look every site had first.
  assert.deepEqual(themeVars(applyPreset(withDefaults({ color: "#7c3aed", mode: "dark" }), "plain")), themeVars({}));
});

test("Keep my color starts ticked only for a color the owner chose", () => {
  assert.equal(ownColor(DEFAULT_COLOR), false);
  assert.equal(ownColor("#EA580C"), false);
  assert.equal(ownColor("#facc15"), false);
  assert.equal(ownColor("#7c3aed"), true);
  assert.equal(ownColor(""), false);
  assert.equal(ownColor(undefined), false);
});

test("the note about a hard-to-read color shows only for a color that fails on buttons", () => {
  assert.equal(hardOnButtons("#808080"), true);
  assert.equal(hardOnButtons("#d9480f"), true);
  for (const preset of PRESETS) assert.equal(hardOnButtons(preset.settings.color), false, preset.id);
  assert.equal(hardOnButtons("not a color"), false);
});

test("the Look dialog shows the five looks as samples, Keep my color, and the fine-tune choices", async () => {
  const html = await drawPicker();
  const text = words(html);
  assert.match(text, /^Pick a look\. Your words and photos stay the same\. Only colors, letters and shapes change\./);
  for (const label of ["Plain", "Bold", "Classic", "Friendly", "Sharp"]) assert.match(text, new RegExp(`${label}`));
  // Five cards, each a button showing its own sample: the name, a heading and the button's words.
  const cards = html.match(/<button[^>]*aria-pressed="(true|false)"[^>]*>/g);
  assert.equal(cards.length, 5);
  assert.equal(text.match(/Ann Co Our work Request a quote/g).length, 5);
  // Nothing is picked on a site that never picked a look.
  assert.ok(cards.every((card) => card.includes('aria-pressed="false"')));
  assert.match(text, /Keep my color/);
  for (const label of ["Fine-tune", "Color", "Letters", "Background", "Corners", "Space", "Header"]) assert.match(text, new RegExp(label));
  for (const choice of ["Modern", "Classic", "Friendly", "Strong", "Clean", "Light", "Dark", "Round", "Soft", "Square", "Snug", "Roomy", "Name on the left", "Name in the middle"]) {
    assert.match(text, new RegExp(choice), choice);
  }
  // Each sample is in its look's own colors.
  assert.match(html, /--site-color:#ea580c/);
  assert.match(html, /--site-color:#facc15/);
  assert.doesNotMatch(text, /hard to read/);
});

test("the picked look is marked, samples keep the owner's color when asked, and a hard color gets a note", async () => {
  const look = lookOf(applyPreset(withDefaults({ color: "#7c3aed" }), "sharp", { keepColor: true }));
  const html = await drawPicker({ look, keepColor: true });
  const cards = html.match(/<button[^>]*aria-pressed="(true|false)"[^>]*>/g);
  assert.deepEqual(cards.map((card) => card.includes('aria-pressed="true"')), [false, false, false, false, true]);
  // Every sample is in the owner's color, not the looks' own.
  assert.equal((html.match(/--site-color:#7c3aed/g) || []).length, 5);
  assert.doesNotMatch(html, /--site-color:#ea580c/);
  assert.match(html, /<input type="checkbox"[^>]*checked/);

  const hard = await drawPicker({ look: { ...lookOf(withDefaults({})), color: "#808080" } });
  assert.match(words(hard), /This color is hard to read on buttons\. We darkened it for words\./);
  // A refused setting says why, under its own choice.
  const refused = await drawPicker({ error: { data: { errors: { shape: ["Pick round, soft or square corners."] } } } });
  assert.match(words(refused), /Corners Round Soft Square Pick round, soft or square corners\./);
});

test("the editor has a Look button, the page behind the dialog shows the look being tried, and Cancel puts it back", () => {
  const actions = code("src/site/editor/HeaderActions.jsx");
  assert.match(actions, /<Button variant="secondary" size="sm" onClick=\{openLook\} disabled=\{lookOnly\}>Look<\/Button>/);
  const editor = code("src/pages/WebsitePage.jsx");
  assert.match(editor, /settings: \{ \.\.\.withDefaults\(site\.settings, businessName\), \.\.\.lookPreview \}/);
  assert.match(editor, /\[site, extras, businessName, library, lookPreview, businessKey\]/);
  assert.match(editor, /onLookPreview=\{setLookPreview\}/);
  const dialog = code("src/site/editor/LookDialog.jsx");
  assert.match(dialog, /onPreview\(changed \? look : null\);/);
  // Closed any way at all (Cancel, Escape, the X, or after saving), the page shows the site's own look again.
  assert.match(dialog, /useEffect\(\(\) => \(\) => onPreview\(null\), \[onPreview\]\);/);
  assert.match(dialog, /<Button variant="ghost" onClick=\{close\} disabled=\{busy\}>Cancel<\/Button>/);
  assert.match(dialog, /"Use this look"/);
  assert.match(dialog, /<Modal title="Look" onClose=\{close\} size="lg" dirty=\{changed && !busy\} seeThrough focusField=\{false\}>/);
  // Saved whole, with the revision it was made from, and nothing sent when nothing changed.
  assert.match(dialog, /if \(!changed\) return onClose\(\);/);
  assert.match(dialog, /settings: \{ \.\.\.all, \.\.\.look \}/);
  assert.match(dialog, /headers: ifMatch\(site\.revision\)/);
  assert.match(code("src/site/editor/EditorDialogs.jsx"), /dialog === "look" && !lookOnly && \(/);
});

test("Site settings no longer has the color, letters and background; it points to Look", () => {
  const settings = code("src/site/editor/SiteSettingsDialog.jsx");
  assert.doesNotMatch(settings, /Your color|label="Lettering"|label="Background"|type="color"/);
  assert.match(settings, /Change colors and letters in Look\./);
  // It does not throw away what was typed there on the way.
  assert.match(settings, /const openLook = \(\) => \(unsaved \? setLeaveFirst\("look"\) : onLook\(\)\);/);
  assert.match(settings, /Save or cancel the changes here first\./);
  assert.match(code("src/site/editor/EditorDialogs.jsx"), /onLook=\{lookOnly \? undefined : \(\) => onDialog\("look"\)\}/);
  // The settings it saves still carry the look as it is: they are saved whole.
  assert.match(settings, /const start = withDefaults\(site\.settings, businessName\);/);
});

// ---- Piece 2 close-out: review fixes ----

test("ticking Keep my color brings the owner's color back at once, and unticking brings the look's", () => {
  // A site on the first blue: the box starts unticked. Bold turns it orange.
  const blue = lookOf(withDefaults({}));
  const bold = applyPreset(blue, "bold");
  assert.equal(bold.color, "#ea580c");
  const ticked = keepColorChange(bold, true, DEFAULT_COLOR);
  assert.equal(ticked.color, DEFAULT_COLOR);
  assert.deepEqual([ticked.style, ticked.font, ticked.shape], ["bold", "strong", "square"]);
  assert.equal(keepColorChange(ticked, false, DEFAULT_COLOR).color, "#ea580c");

  // A site in its own purple: the box starts ticked, so Bold keeps the purple.
  const purple = lookOf(withDefaults({ color: "#7c3aed" }));
  const kept = applyPreset(purple, "bold", { keepColor: true, mine: "#7c3aed" });
  assert.equal(kept.color, "#7c3aed");
  const unticked = keepColorChange(kept, false, "#7c3aed");
  assert.equal(unticked.color, "#ea580c");
  assert.equal(keepColorChange(unticked, true, "#7c3aed").color, "#7c3aed");
  // The owner's color wins over the one a look brought, when picking with the box ticked.
  assert.equal(applyPreset(unticked, "classic", { keepColor: true, mine: "#7c3aed" }).color, "#7c3aed");
  // With no look picked, unticking has no other color to go to; ticking is the color already there.
  assert.equal(keepColorChange(purple, false, "#7c3aed"), purple);
  assert.equal(keepColorChange(purple, true, "#7c3aed"), purple);
  assert.equal(keepColorChange({ ...purple, style: "constructor" }, false, "#7c3aed").color, "#7c3aed");

  const dialog = code("src/site/editor/LookDialog.jsx");
  assert.match(dialog, /setLook\(\(current\) => keepColorChange\(current, on, mine\)\);/);
  assert.match(dialog, /onKeepColor=\{keep\}/);
  assert.match(dialog, /applyPreset\(current, id, \{ keepColor, mine \}\)/);
  // A color picked by hand becomes the owner's own.
  assert.match(dialog, /if \(key === "color"\) \{\s*setMine\(value\);\s*setKeepColor\(true\);/);
});

test("the samples show the owner's own color while Keep my color is ticked", async () => {
  const look = applyPreset(lookOf(withDefaults({})), "bold");
  const html = await drawPicker({ look, keepColor: true, mine: "#7c3aed" });
  assert.equal((html.match(/--site-color:#7c3aed/g) || []).length, 5);
});

test("while the look is being saved it cannot be changed or cancelled", async () => {
  assert.match(await drawPicker({ disabled: true }), /^<fieldset disabled=""/);
  assert.doesNotMatch(await drawPicker(), /<fieldset disabled/);
  const dialog = code("src/site/editor/LookDialog.jsx");
  assert.match(dialog, /const close = \(\) => \{\s*if \(!busy\) onClose\(\);\s*\};/);
  assert.match(dialog, /disabled=\{busy\}\s*onPick=\{pick\}/);
  // Saving closes the dialog itself, once the save is in.
  assert.match(dialog, /\.site\);\s*onClose\(\);/);
});

test("a refused setting with no field of its own still shows a message", () => {
  // Only the settings with a field of their own: color and the fine-tune choices, never style.
  assert.deepEqual(LOOK_FIELDS, ["color", ...Object.keys(LOOK_CHOICES)]);
  assert.ok(!LOOK_FIELDS.includes("style"));
  const dialog = code("src/site/editor/LookDialog.jsx");
  assert.match(dialog, /const shownInPicker = LOOK_FIELDS\.some\(\(key\) => fieldError\(error, key\)\);/);
  assert.match(dialog, /error && !shownInPicker && <ErrorMessage error=\{error\} \/>/);
});

test("from 1024 px up the Look dialog is a narrow panel at the right, so the page behind stays in view", async () => {
  const modal = code("src/components/ui/Modal.jsx");
  // After the size, so it wins over sm:max-w-2xl from lg up. Other dialogs are unchanged.
  assert.match(modal, /SIZES\[size\],\s*seeThrough && "lg:mr-4 lg:max-w-sm",/);
  const html = await drawPicker();
  assert.match(html, /grid grid-cols-2 gap-3 sm:grid-cols-5 lg:grid-cols-3/);
  assert.match(html, /grid gap-3 sm:grid-cols-3 lg:grid-cols-2/);
});

test("keyboard focus starts on the looks, not on Keep my color", async () => {
  const html = await drawPicker();
  assert.equal((html.match(/data-look-card=""/g) || []).length, 5);
  const dialog = code("src/site/editor/LookDialog.jsx");
  assert.match(dialog, /querySelectorAll\("\[data-look-card\]"\)/);
  assert.match(dialog, /card\.getAttribute\("aria-pressed"\) === "true"\) \|\| cards\[0\]\)\?\.focus\(\)/);
  assert.match(dialog, /\(pointer: coarse\)/);
});

test("Site settings: the Look link is gone in the look-only view, and its warning is read out and goes away", () => {
  const settings = code("src/site/editor/SiteSettingsDialog.jsx");
  assert.match(settings, /\{onLook && \(/);
  assert.match(settings, /<span role="status" className="ml-2 text-warning">\{leaveFirst === "look" && unsaved \? LEAVE_FIRST : ""\}<\/span>/);
  assert.match(settings, /const LEAVE_FIRST = "Save or cancel the changes here first\.";/);
  const dialogs = code("src/site/editor/EditorDialogs.jsx");
  assert.match(dialogs, /requestForm=\{requestForm\}/);
});

test("the phone bar says when it would have nothing to show", () => {
  const settings = code("src/site/editor/SiteSettingsDialog.jsx");
  assert.match(settings, /values\.call_bar && !requestForm && !\(values\.show_phone && String\(values\.phone \|\| ""\)\.trim\(\)\) && \(/);
  assert.match(settings, /Show a phone number in the header or turn on your request form, or the bar has nothing to show\./);
  // Not known yet counts as on, so the note never shows by mistake.
  assert.match(code("src/pages/WebsitePage.jsx"), /requestForm=\{!extras \|\| Boolean\(extras\.failed\) \|\| Boolean\(extras\.request_url\)\}/);
});
