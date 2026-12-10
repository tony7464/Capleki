// Run with: npm test. The editor's preview sizes (Phone, Tablet, Computer) and the pill that
// says whether what the owner sees is live.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { after, before, test } from "node:test";
import { createElement as h } from "react";
import { startVite, words } from "./ssr.js";
import { EDITOR_WORDS, editorUi, PHONE_BELOW, rememberViewport, startViewport, VIEWPORT_KEY, VIEWPORTS } from "../src/site/editor/viewports.js";

const code = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

// A stand-in for the browser's storage.
function memoryStorage(start = {}) {
  const kept = { ...start };
  return { kept, getItem: (key) => (key in kept ? kept[key] : null), setItem: (key, value) => (kept[key] = String(value)) };
}
const brokenStorage = {
  getItem() {
    throw new Error("SecurityError");
  },
  setItem() {
    throw new Error("QuotaExceededError");
  },
};

let app;
let LiveState;
let EditorBar;

before(async () => {
  app = await startVite();
  ({ default: LiveState } = await app.load("/src/site/editor/LiveState.jsx"));
  ({ default: EditorBar } = await app.load("/src/site/editor/EditorBar.jsx"));
});

after(async () => {
  await app?.close();
});

// ---- Preview sizes ----

test("the three sizes are Phone 375, Tablet 768 and Computer 1280", () => {
  assert.deepEqual(
    VIEWPORTS.map(({ label, width }) => [label, width]),
    [["Phone", 375], ["Tablet", 768], ["Computer", 1280]],
  );
  assert.equal(VIEWPORT_KEY, "capleki.site.viewport");
  assert.equal(PHONE_BELOW, 1100);
});

test("with nothing kept, a narrow window opens on Phone and a wide one on Computer", () => {
  assert.equal(startViewport(memoryStorage(), 390), 375);
  assert.equal(startViewport(memoryStorage(), 1099), 375);
  assert.equal(startViewport(memoryStorage(), 1100), 1280);
  assert.equal(startViewport(memoryStorage(), 1600), 1280);
});

test("the size picked last time wins over the window", () => {
  assert.equal(startViewport(memoryStorage({ [VIEWPORT_KEY]: "768" }), 1600), 768);
  assert.equal(startViewport(memoryStorage({ [VIEWPORT_KEY]: "1280" }), 390), 1280);
});

test("a kept size that is not one of ours is ignored, and storage that fails is no problem", () => {
  assert.equal(startViewport(memoryStorage({ [VIEWPORT_KEY]: "360" }), 1600), 1280);
  assert.equal(startViewport(memoryStorage({ [VIEWPORT_KEY]: "phone" }), 390), 375);
  assert.equal(startViewport(brokenStorage, 390), 375);
  assert.equal(startViewport(null, 1600), 1280);
  assert.doesNotThrow(() => rememberViewport(768, brokenStorage));
  assert.doesNotThrow(() => rememberViewport(768, null));
});

test("picking a size keeps it for next time; an unknown size is not kept", () => {
  const storage = memoryStorage();
  rememberViewport(768, storage);
  assert.equal(storage.kept[VIEWPORT_KEY], "768");
  assert.equal(startViewport(storage, 1600), 768);
  rememberViewport("100%", storage);
  rememberViewport(360, storage);
  assert.equal(storage.kept[VIEWPORT_KEY], "768");
});

test("the editor is given the whole viewports part, so it opens on the size asked for", () => {
  assert.deepEqual(editorUi(375), { viewports: { current: { width: 375, height: "auto" }, controlsVisible: true, options: [] } });
});

test("the editor page passes the sizes, the opening size and our words to the editor", () => {
  const editor = code("src/pages/WebsitePage.jsx");
  assert.match(editor, /viewports=\{VIEWPORTS\}/);
  assert.match(editor, /ui=\{ui\}/);
  assert.match(editor, /dictionary=\{EDITOR_WORDS\}/);
  // A site the guided start just built opens on Phone; any other on the size picked last.
  assert.match(editor, /useState\(\(\) => \(fresh \? VIEWPORTS\[0\]\.width : startViewport\(\)\)\)/);
  assert.match(editor, /rememberViewport\(width\)/);
  // The top bar tells the page when the owner picks another size.
  assert.match(code("src/site/editor/HeaderActions.jsx"), /state\.appState\.ui\.viewports\.current\.width/);
});

test("Undo and Redo are the editor's own buttons, relabelled, with no hotkeys of ours", () => {
  assert.equal(EDITOR_WORDS["header-undo"], "Undo");
  assert.equal(EDITOR_WORDS["header-redo"], "Redo");
  for (const path of ["src/pages/WebsitePage.jsx", "src/site/editor/HeaderActions.jsx", "src/site/editor/EditorBar.jsx"]) {
    assert.doesNotMatch(code(path), /history\.(back|forward)\(|type: "undo"|type: "redo"/, path);
  }
});

test("the phone notice says editing works on a phone", () => {
  const editor = code("src/pages/WebsitePage.jsx");
  assert.match(editor, /Editing works on a phone\. A bigger screen is easier for long pages\./);
  assert.doesNotMatch(editor, /made for a bigger screen/);
});

// ---- The live pill ----

const pill = (site, status = "saved") => app.render(h(LiveState, { site, status }));
const NEVER = { published: false, has_changes: true, can_relaunch: false, taken_down: false };
const CHANGED = { published: true, has_changes: true, can_relaunch: false, taken_down: false };
const LIVE = { published: true, has_changes: false, can_relaunch: false, taken_down: false };

// What a screen reader gets: the hidden text, once. And the tip shown on hover.
const readOut = (html) => words(html.match(/<span class="sr-only">(.*?)<\/span>/)[1]);
const tipOf = (html) => html.match(/title="([^"]*)"/)[1];

test("never published: Not live yet, in grey", async () => {
  const html = await pill(NEVER);
  assert.equal(readOut(html), "Not live yet. Visitors see your site after you press Publish.");
  assert.match(html, /bg-neutral-soft/);
});

test("published with changes waiting: Changes not live yet, in amber, and says why", async () => {
  const html = await pill(CHANGED);
  assert.match(readOut(html), /^Changes not live yet\./);
  assert.match(html, /bg-warning-soft/);
  assert.equal(tipOf(html), "Your changes are saved. Visitors see them after you press Publish.");
});

test("published with nothing waiting: Live, in green", async () => {
  const html = await pill(LIVE);
  assert.equal(readOut(html), "Live. Visitors see what you see here.");
  assert.match(html, /bg-success-soft/);
  assert.equal(tipOf(html), "Visitors see what you see here.");
});

test("an edit on its way to being saved is a change too, and the pill does not call it saved", async () => {
  for (const status of ["unsaved", "saving", "retrying"]) {
    const html = await pill(LIVE, status);
    assert.match(readOut(html), /^Changes not live yet\./, status);
    assert.equal(tipOf(html), "Visitors see your changes after you press Publish.", status);
  }
});

test("a save that failed for good promises nothing about Publish", async () => {
  // A 403 or 404 lets the edit go, and a conflict sets it aside: Publish cannot send either.
  for (const site of [LIVE, CHANGED]) {
    const html = await pill(site, "error");
    assert.match(html, /bg-warning-soft/);
    assert.equal(tipOf(html), "Some changes are not saved. See the message above.");
    assert.equal(readOut(html), "Changes not live yet. Some changes are not saved. See the message above.");
    assert.doesNotMatch(html, /after you press Publish/);
  }
});

test("the pill's words and tip are read out once, not twice", async () => {
  const html = await pill(LIVE);
  // The pill drawn for the eye carries the hover tip and is hidden from screen readers; the
  // words and tip are read from the hidden text alone.
  assert.match(html, /<span title="Visitors see what you see here\." aria-hidden="true"/);
  assert.equal(html.match(/title=/g).length, 1);
  assert.equal(html.match(/sr-only/g).length, 1);
});

test("a site that was taken down says Not live, not Not live yet", async () => {
  for (const site of [{ ...NEVER, can_relaunch: true }, { ...NEVER, taken_down: true }]) {
    const html = await pill(site);
    assert.equal(readOut(html), "Not live. Visitors cannot see your site right now.");
  }
});

// ---- The bar over the editor ----

const SITE = { ...NEVER, url: "https://example.test", slug: "acme", pages: [{ id: 1, title: "Home", in_menu: true }], deleted_pages: [], max_pages: 10 };
const bar = (site, extra = {}) =>
  app.render(h(EditorBar, { site, page: site.pages[0], status: "saved", libraryReady: true, onDialog() {}, onPage() {}, onLeave() {}, ...extra }));

test("the bar over the editor uses the pill's words, and no others", async () => {
  const never = await bar(SITE);
  assert.match(words(never), /Not live yet\. Visitors see your site after you press Publish\./);
  const down = await bar({ ...SITE, taken_down: true });
  assert.match(words(down), /Not live\. Visitors cannot see your site right now\./);
  for (const html of [never, down]) assert.doesNotMatch(words(html), /Not published yet|Site is down/);
});

test("the bar's pill shows wide only while the editor is not open, and always on a phone", async () => {
  // Open, the editor's own top bar shows the pill from 638 px up, so this one hides there.
  assert.match(await bar(SITE, { liveInHeader: true }), /class="inline-flex min-\[638px\]:hidden"/);
  // Loading or failed to load: this is the only place it shows.
  assert.doesNotMatch(await bar(SITE), /min-\[638px\]:hidden/);
  // A published site keeps its address beside the pill, which follows the save status.
  const html = await bar({ ...SITE, published: true, has_changes: false }, { status: "retrying", liveInHeader: true });
  assert.match(html, /href="https:\/\/example\.test"/);
  assert.match(words(html), /Changes not live yet\. Visitors see your changes after you press Publish\./);
});

test("the top bar's buttons may take two lines below 1024 px, not run off the edge", () => {
  const actions = code("src/site/editor/HeaderActions.jsx");
  assert.match(actions, /<div className="flex items-center justify-end gap-x-4 gap-y-2 max-lg:flex-wrap">/);
  const page = code("src/pages/WebsitePage.jsx");
  assert.match(page, /<EditorBar site=\{site\} page=\{page\} status=\{status\} liveInHeader=\{ready\}/);
});

test("the pill sits in the top bar with the save status, and a save that will be tried again says so", () => {
  const bar = code("src/site/editor/HeaderActions.jsx");
  assert.match(bar, /<LiveState site=\{site\} status=\{status\} \/>/);
  assert.match(bar, /retrying: "Not saved yet\. Trying again…"/);
  assert.match(bar, /saving: "Saving…"/);
  assert.match(bar, /saved: "All changes saved"/);
});
