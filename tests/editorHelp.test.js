// Run with: npm test. Help in the website editor (track 4, piece 5b): the checklist, the
// tour, block tips and the how-to guides.
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { after, before, test } from "node:test";
import { createElement as h } from "react";
import { code, startVite, words } from "./ssr.js";
import { GUIDES, GUIDES_TITLE, guidesFor } from "../src/site/guides.js";
import { blockTip, pageTip, TIPS } from "../src/site/tips.js";
import {
  ALL_DONE,
  allDone,
  checklistRows,
  COUNTS_LIVE,
  LINK_DOWN,
  panelOpener,
  panelUi,
  countLabel,
  findBlock,
  ITEMS,
  markShared,
  REVIEWS_NOTE,
  SHARED_KEY,
  sharedBefore,
} from "../src/site/editor/checklistItems.js";
import { AGAIN, findTarget, markTourSeen, placeBubble, SKIP, TOUR_KEY, TOUR_STEPS, tourSeen } from "../src/site/editor/tour.js";

const schema = JSON.parse(readFileSync(new URL("../src/site/blockSchema.json", import.meta.url), "utf8"));
const SERVER = new URL("../../server/routes/sites.py", import.meta.url);

let app;
before(async () => {
  app = await startVite();
});
after(async () => {
  await app?.close();
});

// A browser's storage, kept in a Map. broken: every call throws (storage turned off).
function storage(broken = false) {
  const kept = new Map();
  const fail = () => {
    throw new Error("storage is off");
  };
  return {
    kept,
    getItem: broken ? fail : (key) => (kept.has(key) ? kept.get(key) : null),
    setItem: broken ? fail : (key, value) => kept.set(key, String(value)),
  };
}

const EIGHT = ["phone", "photos", "hours", "towns", "description", "published", "reviews"].map((key, index) => ({ key, done: index < 3 }));

// --- Block tips ----------------------------------------------------------------------

test("every block in the page format has a tip", () => {
  const blocks = Object.keys(schema.blocks);
  assert.ok(blocks.length >= 21);
  for (const type of blocks) {
    assert.ok(blockTip(type), `${type} has no tip in src/site/tips.js`);
  }
  // No tip for a block the format does not have.
  assert.deepEqual(Object.keys(TIPS).filter((type) => !blocks.includes(type)), []);
});

test("the tips are as planned, and follow where a block reads from", () => {
  assert.equal(blockTip("Hero"), "Say what you do and where, like Plumber in Omaha. Keep it short.");
  assert.equal(blockTip("Services"), "Pulled from your price book. Change them in Price book, and the site updates.");
  assert.equal(blockTip("Services", { source: "pricebook" }), blockTip("Services"));
  assert.match(blockTip("Services", { source: "custom" }), /Name each service/);
  assert.equal(blockTip("Reviews"), "Only real reviews. Ask the customer first and use their first name and town.");
  assert.equal(blockTip("RequestQuote"), "Visitors fill in a short form. It lands in your Requests.");
  assert.equal(blockTip("BeforeAfter"), "Use photos from the same spot, taken from the same angle.");
  assert.equal(blockTip("Hours"), "Shows Open now or Closed now to visitors in your time zone.");
  assert.match(blockTip("Hours", { source: "custom" }), /Type your hours/);
  assert.match(blockTip("ServiceArea", { source: "custom" }), /Never a customer's address/);
  assert.equal(blockTip("NoSuchBlock"), "");
  for (const tip of Object.values(TIPS).flatMap((tip) => (typeof tip === "string" ? [tip] : Object.values(tip)))) {
    assert.doesNotMatch(tip, /—|24\/7/, tip);
  }
});

test("Page settings suggest a town only when the title has none and the business has towns", () => {
  const towns = ["Omaha", "Bellevue"];
  assert.equal(pageTip({ title: "Ann Co", towns, trade: "Plumbing" }), "Tip: add a town, like Plumbing in Omaha.");
  assert.equal(pageTip({ title: "Ann Co", towns }), "Tip: add a town to your title, like Omaha.");
  // A title with any of the towns, or the business's own town, needs no tip. Case does not matter.
  assert.equal(pageTip({ title: "Plumber in bellevue · Ann Co", towns }), "");
  assert.equal(pageTip({ title: "Ann Co, Papillion", towns, city: "Papillion" }), "");
  // The business's own town is suggested when it has no list of towns.
  assert.equal(pageTip({ title: "Ann Co", towns: [], city: "Lincoln", trade: "Roofing" }), "Tip: add a town, like Roofing in Lincoln.");
  // No towns saved: nothing to suggest, and nothing made up.
  assert.equal(pageTip({ title: "Ann Co", towns: [] }), "");
  assert.equal(pageTip({ title: "Ann Co", towns: ["  "], city: "" }), "");
});

test("the tip is drawn at the top of the side panel through the editor's fields override", async () => {
  const { TipLine } = await app.load("/src/site/editor/BlockTip.jsx");
  const html = await app.render(h(TipLine, { text: blockTip("Hero") }));
  assert.match(html, /role="note"/);
  assert.equal(words(html), blockTip("Hero"));
  assert.equal(await app.render(h(TipLine, { text: "" })), "");
  const page = code("src/pages/WebsitePage.jsx");
  assert.match(page, /fields: FieldsWithTip/);
  assert.match(page, /drawer: \(\{ children \}\) => <div data-tour="blocks">/);
});

// --- The checklist -------------------------------------------------------------------

test("the badge counts only the items shown: 8 with the own web address off, 9 with it on", () => {
  const off = checklistRows(EIGHT, false);
  assert.deepEqual(off.map((row) => row.key), [...EIGHT.map((item) => item.key), "shared"]);
  assert.equal(off.length, 8);
  assert.equal(countLabel(off), "3 of 8");
  const on = checklistRows([...EIGHT, { key: "domain", done: true }], true);
  assert.equal(on.length, 9);
  assert.deepEqual(on.slice(-2).map((row) => row.key), ["domain", "shared"]);
  assert.equal(countLabel(on), "5 of 9");
  // The badge total always equals the rows shown, whatever the server sends.
  const odd = checklistRows([{ key: "phone", done: true }, { key: "something new", done: true }, { key: "shared", done: true }], false);
  assert.deepEqual(odd.map((row) => row.key), ["phone", "shared"]);
  assert.equal(countLabel(odd), `1 of ${odd.length}`);
  assert.equal(checklistRows(null, false).length, 1);
});

test("the items read as planned, each with one button", () => {
  assert.deepEqual(
    Object.values(ITEMS).map((item) => item.label),
    [
      "Add your phone number",
      "Add 3 photos of your work",
      "Add your opening hours",
      "Add the towns you work in",
      "Write a short description for Google",
      "Publish your site",
      "Add real reviews from customers",
      "Connect your own web address",
      "Share your site link",
    ],
  );
  assert.deepEqual(
    Object.fromEntries(Object.entries(ITEMS).map(([key, item]) => [key, item.action])),
    { phone: "site", photos: "photos", hours: "business", towns: "business", description: "page", published: "publish", reviews: "reviews", domain: "domain", shared: "copy" },
  );
  assert.equal(ITEMS.shared.button, "Copy link");
  assert.equal(REVIEWS_NOTE, "Use words your customers really said, with their OK.");
  assert.equal(ALL_DONE, "All set. Your site has what customers look for.");
  assert.equal(allDone(checklistRows(EIGHT.map((item) => ({ ...item, done: true })), true)), true);
  assert.equal(allDone(checklistRows(EIGHT.map((item) => ({ ...item, done: true })), false)), false);
});

test("the server sends the items the editor has words for, in the same order", (t) => {
  // The website-only copy of this repo has no server folder to compare with.
  if (!existsSync(SERVER)) return t.skip("no server folder here");
  const source = readFileSync(SERVER, "utf8");
  const body = source.slice(source.indexOf("def checklist_items"), source.indexOf("def checklist():"));
  const keys = [...body.matchAll(/\("([a-z]+)", /g)].map(([, key]) => key);
  assert.deepEqual(keys, Object.keys(ITEMS).filter((key) => key !== "shared"));
});

test("the shared mark is kept in this browser, and a broken storage is not a problem", () => {
  const kept = storage();
  assert.equal(sharedBefore(kept), false);
  markShared(kept);
  assert.equal(kept.kept.get(SHARED_KEY), "yes");
  assert.equal(sharedBefore(kept), true);
  const broken = storage(true);
  assert.doesNotThrow(() => markShared(broken));
  assert.equal(sharedBefore(broken), false);
  assert.equal(sharedBefore(null), false);
});

test("the Reviews block is found on the page, inside columns too", () => {
  const reviews = { type: "Reviews", props: { id: "Reviews-1", items: [] } };
  const columns = { type: "Columns", props: { id: "Columns-1", first: [{ type: "Text", props: { id: "Text-1" } }], second: [reviews] } };
  assert.equal(findBlock([{ type: "Hero", props: { id: "Hero-1" } }, columns], "Reviews"), reviews);
  assert.equal(findBlock([{ type: "Hero", props: { id: "Hero-1", items: [{ quote: "x" }] } }], "Reviews"), null);
  assert.equal(findBlock(undefined, "Reviews"), null);
});

test("the checklist panel shows each item, its button, and what is done", async () => {
  const { ChecklistBody } = await app.load("/src/site/editor/Checklist.jsx");
  const noop = () => {};
  const rows = checklistRows([...EIGHT, { key: "domain", done: false }], false);
  const html = await app.render(
    h(ChecklistBody, { rows, onAction: noop, onShared: noop, onRetry: noop, siteUrl: "https://capleki.com/site/ann-co", published: false, canPublish: true }),
  );
  const said = words(html);
  for (const row of rows) assert.ok(said.includes(row.label), row.label);
  // The three done items have no button; the rest have their one button.
  assert.ok(!said.includes("Open Site settings Add 3 photos"));
  assert.ok(said.includes("Add your phone number . Done."));
  assert.ok(said.includes("Write a short description for Google . Not done yet. Open Search and sharing"));
  // Photos and reviews count on the live site only, and say so until done.
  assert.ok(said.includes(`Add real reviews from customers . Not done yet. ${REVIEWS_NOTE} ${COUNTS_LIVE}`), said);
  assert.ok(!said.includes(`Add 3 photos of your work . Done. ${COUNTS_LIVE}`), said);
  assert.ok(said.includes("Go to Reviews"));
  assert.ok(said.includes(REVIEWS_NOTE));
  // Business details open in Settings, in another tab, so the editor stays open.
  assert.match(html, /href="\/settings#business-details" target="_blank"/);
  // Not live yet: the link would not work, so Copy link waits.
  assert.ok(said.includes("Publish first, so the link works."));
  assert.match(html, /<button[^>]*disabled=""[^>]*>Copy link<\/button>/);
  assert.ok(!said.includes(ALL_DONE));

  const done = checklistRows(EIGHT.map((item) => ({ ...item, done: true })), true);
  const allSet = words(await app.render(h(ChecklistBody, { rows: done, onAction: noop, onShared: noop, onRetry: noop, siteUrl: "", published: true, canPublish: true })));
  assert.ok(allSet.startsWith(ALL_DONE));

  const failed = words(await app.render(h(ChecklistBody, { rows: null, failed: true, onRetry: noop })));
  assert.equal(failed, "The list could not be loaded. Try again");
});

test("the editor bar has Get ready with its count, How to, and the tour button", () => {
  const bar = code("src/site/editor/EditorBar.jsx");
  assert.match(bar, /onDialog\("checklist"\)/);
  assert.match(bar, /\{CHECKLIST_BUTTON\}/);
  assert.match(bar, /onDialog\("guides"\)/);
  assert.match(bar, /title=\{AGAIN\}/);
  assert.equal(AGAIN, "Show the tour again");
  const dialogs = code("src/site/editor/EditorDialogs.jsx");
  assert.match(dialogs, /dialog === "checklist"/);
  assert.match(dialogs, /dialog === "guides"/);
});

// --- The tour ------------------------------------------------------------------------

test("the tour has the 4 planned steps, each pointing at a part of the editor", () => {
  assert.deepEqual(
    TOUR_STEPS.map((step) => step.text),
    [
      "Drag a block onto your page, or click it to add it at the end.",
      "Click any words or photo to change them right on the page.",
      "Check how your site looks on a phone. Most visitors use one.",
      "Your changes save by themselves. Press Publish when you want visitors to see them.",
    ],
  );
  assert.equal(SKIP, "Skip tour");
  for (const step of TOUR_STEPS) assert.ok(step.targets.length > 0, step.key);
  // The Publish button carries the mark the last step looks for.
  assert.match(code("src/site/editor/HeaderActions.jsx"), /data-tour="publish"/);
});

test("the tour is seen once per browser; with no storage it never nags", () => {
  const kept = storage();
  assert.equal(tourSeen(kept), false);
  markTourSeen(kept);
  assert.equal(kept.kept.get(TOUR_KEY), "seen");
  assert.equal(tourSeen(kept), true);
  assert.equal(tourSeen(storage(true)), true);
  assert.equal(tourSeen(null), true);
  assert.doesNotThrow(() => markTourSeen(storage(true)));
});

test("a target is the first one on the screen; a hidden one is skipped", () => {
  const boxes = {
    '[data-tour="publish"]': { top: 10, left: 900, width: 80, height: 32 },
    hidden: { top: 0, left: 0, width: 0, height: 0 },
  };
  const doc = { querySelector: (selector) => (boxes[selector] ? { getBoundingClientRect: () => boxes[selector] } : null) };
  assert.deepEqual(findTarget(TOUR_STEPS[3], doc), boxes['[data-tour="publish"]']);
  assert.equal(findTarget({ targets: ["hidden", "missing"] }, doc), null);
  assert.equal(findTarget(TOUR_STEPS[0], undefined), null);
});

test("the bubble goes under, over or beside its target, and stays on the screen", () => {
  const view = { width: 1280, height: 800 };
  const bubble = { width: 320, height: 150 };
  // Under a button at the top right, kept inside the right edge.
  assert.deepEqual(placeBubble({ top: 10, left: 1200, width: 80, height: 32 }, bubble, view), { top: 54, left: 952 });
  // Over something near the bottom.
  assert.deepEqual(placeBubble({ top: 700, left: 100, width: 200, height: 40 }, bubble, view), { top: 538, left: 40 });
  // The tall block list on the left: beside it.
  assert.deepEqual(placeBubble({ top: 60, left: 0, width: 250, height: 740 }, bubble, view), { top: 72, left: 262 });
  // The page itself fills the screen: inside it, near its top.
  assert.deepEqual(placeBubble({ top: 60, left: 0, width: 1280, height: 740 }, bubble, view), { top: 72, left: 480 });
  // No target (a phone hides it): in the middle.
  assert.deepEqual(placeBubble(null, bubble, { width: 375, height: 700 }), { top: 275, left: 27.5 });
  // A phone narrower than the bubble: never past the left edge.
  assert.equal(placeBubble({ top: 10, left: 300, width: 60, height: 30 }, bubble, { width: 320, height: 600 }).left, 8);
});

// --- The guides ----------------------------------------------------------------------

test("there are 6 short guides, each with 4 to 6 steps", () => {
  assert.equal(GUIDES_TITLE, "How to");
  assert.deepEqual(
    GUIDES.map((guide) => guide.title),
    [
      "Make your home page in 5 minutes",
      "Add photos from your jobs",
      "Change the look",
      "Get found on Google",
      "Connect your own web address",
      "Get more quote requests",
    ],
  );
  for (const guide of GUIDES) {
    assert.ok(guide.steps.length >= 4 && guide.steps.length <= 6, guide.title);
    for (const step of guide.steps) assert.doesNotMatch(step, /—|24\/7/, step);
  }
});

test("the own web address guide shows only when that is switched on", () => {
  assert.equal(guidesFor({ domain: false }).length, 5);
  assert.ok(!guidesFor({ domain: false }).some((guide) => guide.key === "domain"));
  assert.equal(guidesFor({ domain: true }).length, 6);
  assert.ok(guidesFor().some((guide) => guide.key === "google"));
});

test("the guides drawer lists the guides, and opens one to its steps", async () => {
  const { GuidesBody } = await app.load("/src/site/editor/GuidesDrawer.jsx");
  const list = words(await app.render(h(GuidesBody, { domain: false, open: null, onOpen: () => {} })));
  assert.ok(list.includes("Make your home page in 5 minutes 6 steps"));
  assert.ok(!list.includes("Connect your own web address"));
  const one = words(await app.render(h(GuidesBody, { domain: false, open: "look", onOpen: () => {} })));
  assert.equal(one, `${GUIDES[2].steps.join(" ")} All guides`);
});

test("a site support took down cannot have its link copied", async () => {
  const { ChecklistBody } = await app.load("/src/site/editor/Checklist.jsx");
  const noop = () => {};
  const rows = checklistRows(EIGHT, false);
  const html = await app.render(
    h(ChecklistBody, { rows, onAction: noop, onShared: noop, onRetry: noop, siteUrl: "https://capleki.com/site/ann-co", published: false, takenDown: true, canPublish: false }),
  );
  assert.ok(words(html).includes(LINK_DOWN));
  assert.match(html, /<button[^>]*disabled=""[^>]*>Copy link<\/button>/);
  // The editor gives the list "published" only when the site is live and not taken down.
  assert.match(code("src/site/editor/EditorDialogs.jsx"), /published=\{site\.published && !site\.taken_down\}/);
});

test("the side panel opens on its own on a phone, with the block list closed", () => {
  assert.deepEqual(panelUi(null, false), { itemSelector: null, rightSideBarVisible: true });
  assert.deepEqual(panelUi({ index: 2, zone: "root:default-zone" }, true), {
    itemSelector: { index: 2, zone: "root:default-zone" },
    rightSideBarVisible: true,
    leftSideBarVisible: false,
  });
});

test("Search and sharing waits for the editor on the home page, then opens after it has opened", () => {
  const sent = [];
  const later = [];
  const getPuck = () => ({ dispatch: (action) => sent.push(action) });
  const opener = panelOpener((step) => later.push(step));
  // Nothing asked: a new editor opens as usual.
  assert.equal(opener.ready(getPuck, true), false);
  opener.wait();
  assert.equal(opener.ready(getPuck, true), true);
  // Not at once: the editor hides its panels on a phone as it opens, so this goes just after.
  assert.deepEqual(sent, []);
  later.forEach((step) => step());
  assert.deepEqual(sent, [{ type: "setUi", ui: { itemSelector: null, rightSideBarVisible: true, leftSideBarVisible: false } }]);
  // Only once.
  assert.equal(opener.ready(getPuck, true), false);
  // The page could not be left (its changes did not save): nothing waits any more.
  opener.wait();
  opener.cancel();
  assert.equal(opener.ready(getPuck, false), false);
  // The editor page wires it: waiting before going home, ready when the new editor hands over.
  const editor = code("src/pages/WebsitePage.jsx");
  assert.match(editor, /opener\.wait\(\);\s*if \(!\(await choosePage\(home\.id\)\)\) opener\.cancel\(\);/);
  assert.match(editor, /opener\.ready\(getPuck, narrowEditor\(\)\)/);
});

test("Page settings sends the owner to Search and sharing with a button", async () => {
  const { SEARCH_WORDS_BUTTON, SEARCH_WORDS_HINT } = await app.load("/src/site/editor/PageDialog.jsx");
  assert.equal(SEARCH_WORDS_BUTTON, "Open Search and sharing");
  assert.equal(SEARCH_WORDS_HINT, "How this page shows in Google and in texts is set in Search and sharing.");
  assert.match(code("src/site/editor/PageDialog.jsx"), /onClick=\{onSearch\}>\{SEARCH_WORDS_BUTTON\}/);
  assert.match(code("src/site/editor/EditorDialogs.jsx"), /onSearch=\{onSearch\}/);
});

test("the tour keeps the keyboard on its bubble and gives the cursor back when it ends", () => {
  const tour = code("src/site/editor/Walkthrough.jsx");
  assert.match(tour, /aria-modal="true"/);
  assert.match(tour, /onKeyDown=\{keepTab\}/);
  // Where the cursor was when it opened (the "?" button) gets it back.
  assert.match(tour, /const before = document\.activeElement;/);
  assert.match(tour, /before\.focus\(\);/);
});
