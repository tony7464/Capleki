import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { setImmediate as nextTurn } from "node:timers/promises";
import { createRevisions } from "../src/site/saveConflict.js";
import { createSaveEngine, SAVE_AFTER, TRY_AGAIN_AFTER } from "../src/site/editor/saveEngine.js";

const page = (text) => ({ content: [{ type: "Text", props: { id: "Text-1", text } }], root: { props: {} } });
const textOf = (data) => data.content[0].props.text;

// Lets promises that are already settled run their next steps. Not a timer, so mock.timers leaves it alone.
const settle = async () => {
  for (let round = 0; round < 10; round += 1) await nextTurn();
};

// A save engine with a fake server. Each save waits until the test answers it with
// reply(page) or fail(error). Pages start at revision 1.
function setup({ revisions = createRevisions({ pages: [{ id: 1, revision: 1 }, { id: 2, revision: 1 }] }) } = {}) {
  const sent = [];
  const told = { status: [], problem: [], conflict: [], saved: [] };
  const send = (pageId, data, revision) =>
    new Promise((resolve, reject) => {
      sent.push({ pageId, data, revision, reply: resolve, fail: reject });
    });
  const on = Object.fromEntries(Object.keys(told).map((name) => [name, (value) => told[name].push(value)]));
  const engine = createSaveEngine({ send, revisions, on });
  engine.load(1, page("Start"));
  return { engine, sent, told, last: () => told.status.at(-1) };
}

// Answer a save as the server would: the next revision.
const answer = (save) => save.reply({ id: save.pageId, revision: save.revision + 1 });

test("one save 1.2 s after the last change, not one per keystroke", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const { engine, sent, last } = setup();
  for (const text of ["H", "He", "Hel", "Hell", "Hello"]) {
    assert.equal(engine.change(1, page(text)), true);
    t.mock.timers.tick(500);
  }
  assert.equal(sent.length, 0, "still typing: nothing sent");
  assert.equal(last(), "unsaved");
  t.mock.timers.tick(SAVE_AFTER - 500 - 1);
  await settle();
  assert.equal(sent.length, 0);
  t.mock.timers.tick(1);
  await settle();
  assert.equal(sent.length, 1);
  assert.equal(textOf(sent[0].data), "Hello");
  assert.equal(sent[0].revision, 1);
  assert.equal(sent[0].data.schema_version, 1, "sent in the saved shape");
  assert.equal(last(), "saving");
  answer(sent[0]);
  await settle();
  assert.equal(last(), "saved");
  assert.equal(engine.unsaved(), false);
});

test("the editor tidying the page it was given is not a change", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const { engine, sent, told } = setup();
  assert.equal(engine.change(1, { ...page("Start"), zones: {} }), false);
  t.mock.timers.tick(SAVE_AFTER * 2);
  await settle();
  assert.equal(sent.length, 0);
  assert.deepEqual(told.status, []);
});

test("a change during a send is held and sent next, with the new revision", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const { engine, sent, told, last } = setup();
  engine.change(1, page("One"));
  t.mock.timers.tick(SAVE_AFTER);
  await settle();
  assert.equal(sent.length, 1);
  // Typed while the first save is on its way. Its own wait ends before the first save is answered.
  engine.change(1, page("Two"));
  t.mock.timers.tick(SAVE_AFTER);
  await settle();
  assert.equal(sent.length, 1, "one save at a time");
  answer(sent[0]);
  await settle();
  assert.equal(sent.length, 2);
  assert.equal(textOf(sent[1].data), "Two");
  assert.equal(sent[1].revision, 2, "made from the revision the first save got");
  assert.notEqual(last(), "saved", "not saved while the second is on its way");
  answer(sent[1]);
  await settle();
  assert.equal(last(), "saved");
  assert.deepEqual(told.saved, [1, 1]);
  assert.equal(engine.landed(), 2);
  assert.equal(engine.revisions.page(1), 3);
});

test("a 409 stops saving and reports a conflict", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const { engine, sent, told, last } = setup();
  engine.change(1, page("Mine"));
  const saved = engine.flush();
  await settle();
  sent[0].fail({ status: 409, data: { error: "Changed somewhere else.", page: { id: 1, revision: 7, data: page("Theirs") } } });
  assert.equal(await saved, false, "not everything is saved");
  assert.deepEqual(told.conflict, [true]);
  assert.equal(last(), "error");
  assert.equal(engine.unsaved(), true, "leaving now would lose the edit");
  // More typing on that page is kept, but nothing more is sent, and no retry is set.
  assert.equal(engine.change(1, page("Mine again")), false);
  t.mock.timers.tick(TRY_AGAIN_AFTER * 3);
  await settle();
  assert.equal(sent.length, 1);
  // Reloading drops what was set aside.
  engine.dropHeld();
  assert.deepEqual(told.conflict, [true, false]);
  assert.equal(last(), "saved");
  assert.equal(engine.unsaved(), false);
});

test("a 428 (no revision sent) is a conflict too", async () => {
  const { engine, sent, told } = setup({ revisions: createRevisions(null) });
  engine.change(1, page("Mine"));
  const saved = engine.flush();
  await settle();
  assert.equal(sent[0].revision, undefined);
  sent[0].fail({ status: 428, data: { error: "Say which revision." } });
  assert.equal(await saved, false);
  assert.deepEqual(told.conflict, [true]);
});

test("a save refused as stale that had already landed counts as saved", async () => {
  const { engine, sent, told, last } = setup();
  engine.change(1, page("Same"));
  const saved = engine.flush();
  await settle();
  const sentData = sent[0].data;
  sent[0].fail({ status: 409, data: { error: "Changed somewhere else.", page: { id: 1, revision: 5, data: sentData } } });
  assert.equal(await saved, true);
  assert.deepEqual(told.conflict, []);
  assert.equal(last(), "saved");
  assert.equal(engine.revisions.page(1), 5);
});

test("a network failure retries every 5 s, then succeeds", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const { engine, sent, told, last } = setup();
  engine.change(1, page("Hello"));
  t.mock.timers.tick(SAVE_AFTER);
  await settle();
  sent[0].fail(new Error("Failed to fetch"));
  await settle();
  assert.equal(last(), "retrying", "the bar says it will try again");
  assert.equal(told.problem.at(-1), "Your last changes are not saved. Failed to fetch");
  t.mock.timers.tick(TRY_AGAIN_AFTER - 1);
  await settle();
  assert.equal(sent.length, 1, "waits 5 s");
  t.mock.timers.tick(1);
  await settle();
  assert.equal(sent.length, 2);
  sent[1].fail({ status: 502, message: "Bad gateway" });
  await settle();
  t.mock.timers.tick(TRY_AGAIN_AFTER);
  await settle();
  assert.equal(sent.length, 3);
  assert.equal(textOf(sent[2].data), "Hello");
  answer(sent[2]);
  await settle();
  assert.equal(last(), "saved");
  assert.equal(told.problem.at(-1), null, "the problem goes away");
});

test("a page the server refuses (not a connection problem) waits for the owner instead of retrying", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const { engine, sent, told } = setup();
  engine.change(1, page("Too big"));
  const saved = engine.flush();
  await settle();
  sent[0].fail({ status: 400, data: { errors: { data: ["This page is too big."] } }, message: "Bad request" });
  assert.equal(await saved, false);
  assert.equal(told.problem.at(-1), "Your last changes are not saved. This page is too big.");
  assert.equal(told.status.at(-1), "error", "not \"trying again\": it will not");
  t.mock.timers.tick(TRY_AGAIN_AFTER * 3);
  await settle();
  assert.equal(sent.length, 1);
  assert.equal(engine.unsaved(), true);
});

test("a save that can never land (403 or 404) is let go and said so", async () => {
  const { engine, sent, told, last } = setup();
  engine.change(1, page("Hello"));
  const saved = engine.flush();
  await settle();
  sent[0].fail({ status: 404, message: "Page not found." });
  assert.equal(await saved, true);
  assert.equal(last(), "error");
  assert.equal(told.problem.at(-1), "Your last change was not saved. Page not found.");
  assert.equal(engine.unsaved(), false);
});

test("flush() sends at once and resolves when saved", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const { engine, sent } = setup();
  engine.change(1, page("Now"));
  let done = null;
  engine.flush().then((value) => (done = value));
  await settle();
  assert.equal(sent.length, 1, "sent with no wait");
  assert.equal(done, null, "not resolved before the answer");
  answer(sent[0]);
  await settle();
  assert.equal(done, true);
  // The 1.2 s wait was cancelled: nothing is sent twice.
  t.mock.timers.tick(SAVE_AFTER * 2);
  await settle();
  assert.equal(sent.length, 1);
});

test("nothing pending means flush() resolves at once", async () => {
  const { engine, sent, told } = setup();
  assert.equal(await engine.flush(), true);
  assert.equal(sent.length, 0);
  assert.deepEqual(told.status, [], "the status is left as it was");
});

test("edits to two pages are both saved, one after the other", async () => {
  const { engine, sent, told } = setup();
  engine.change(1, page("Home"));
  engine.change(2, page("About"));
  const saved = engine.flush();
  await settle();
  assert.equal(sent.length, 1);
  answer(sent[0]);
  await settle();
  assert.equal(sent.length, 2);
  assert.deepEqual(sent.map((save) => save.pageId), [1, 2]);
  answer(sent[1]);
  assert.equal(await saved, true);
  assert.deepEqual(told.saved, [1, 2]);
});

test("discard drops a page's edit; restore puts it back to be saved", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const { engine, sent, last } = setup();
  engine.change(1, page("Going"));
  const unsaved = engine.pendingFor(1);
  await engine.discard(1);
  assert.equal(engine.unsaved(), false);
  assert.equal(last(), "saved");
  t.mock.timers.tick(SAVE_AFTER);
  await settle();
  assert.equal(sent.length, 0);
  // The delete did not happen: the edit comes back.
  engine.restore(1, unsaved);
  assert.equal(last(), "unsaved");
  t.mock.timers.tick(SAVE_AFTER);
  await settle();
  assert.equal(sent.length, 1);
  assert.equal(textOf(sent[0].data), "Going");
});

test("after leaving the editor, a save that cannot reach the server is tried about half a minute more", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const { engine, sent, last } = setup();
  engine.enter();
  engine.change(1, page("Bye"));
  engine.leave();
  await settle();
  for (let round = 0; round < 10; round += 1) {
    sent.at(-1).fail(new Error("Failed to fetch"));
    await settle();
    t.mock.timers.tick(TRY_AGAIN_AFTER);
    await settle();
  }
  // The first try, then 5 more 5 s apart.
  assert.equal(sent.length, 6);
  // Out of tries: it no longer says it is trying again.
  assert.equal(last(), "error");
});

test("the editor uses the save engine, not save code of its own", () => {
  const editor = readFileSync(new URL("../src/pages/WebsitePage.jsx", import.meta.url), "utf8");
  assert.match(editor, /useAutosave\(/);
  assert.doesNotMatch(editor, /pending\.current|setTimeout\(flush/);
  const hook = readFileSync(new URL("../src/site/editor/useAutosave.js", import.meta.url), "utf8");
  assert.match(hook, /addEventListener\("beforeunload", warn\)/);
  assert.match(hook, /engine\.leave\(\)/);
});
