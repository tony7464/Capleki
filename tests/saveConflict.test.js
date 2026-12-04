import assert from "node:assert/strict";
import { test } from "node:test";
import { alreadySaved, createRevisions, ifMatch, isConflict, snapshot } from "../src/site/saveConflict.js";

const page = (text) => ({ content: [{ type: "Text", props: { id: "Text-1", text } }], root: { props: {} } });

test("a save names the revision it was made from", () => {
  assert.deepEqual(ifMatch(0), { "If-Match": "0" });
  assert.deepEqual(ifMatch(12), { "If-Match": "12" });
  // Not known: nothing is sent, and the server refuses the save rather than guess.
  for (const unknown of [undefined, null, "3", -1, 1.5, NaN]) assert.deepEqual(ifMatch(unknown), {}, String(unknown));
});

test("a newer copy on the server, or no revision sent, is a conflict", () => {
  assert.equal(isConflict({ status: 409, data: { error: "Changed somewhere else.", page: { id: 1, revision: 4 } } }), true);
  assert.equal(isConflict({ status: 409, data: { error: "Changed somewhere else.", site: { revision: 2 } } }), true);
  assert.equal(isConflict({ status: 428, data: { error: "Say which revision." } }), true);
  assert.equal(isConflict({ status: 428 }), true);
});

test("other refusals are not conflicts", () => {
  // An address someone else has is also a 409, with the field it is about.
  assert.equal(isConflict({ status: 409, data: { errors: { slug: ["That address is taken. Try another."] } } }), false);
  assert.equal(isConflict({ status: 409, data: {} }), false);
  assert.equal(isConflict({ status: 409 }), false);
  assert.equal(isConflict({ status: 400, data: { errors: { data: ["Too big."] }, page: {} } }), false);
  assert.equal(isConflict({ status: 500, data: { error: "Something went wrong" } }), false);
  // The server could not be reached at all.
  assert.equal(isConflict(new Error("Failed to fetch")), false);
  assert.equal(isConflict(null), false);
});

test("only what is saved counts when two copies of a page are compared", () => {
  assert.equal(snapshot(page("Hi")), snapshot({ ...page("Hi"), zones: {}, extra: 1 }));
  assert.notEqual(snapshot(page("Hi")), snapshot(page("Hello")));
  assert.equal(snapshot(null), snapshot({ content: [], root: { props: {} } }));
});

test("a save that had already landed is not a conflict", () => {
  const refused = (data, revision = 3) => ({ status: 409, data: { error: "Changed somewhere else.", page: { id: 1, revision, data } } });
  assert.equal(alreadySaved(refused(page("Mine")), page("Mine")), true);
  // Someone else's words: a real conflict.
  assert.equal(alreadySaved(refused(page("Theirs")), page("Mine")), false);
  // Nothing to compare with, or not that kind of refusal.
  assert.equal(alreadySaved({ status: 409, data: { error: "x", page: { id: 1, revision: 3 } } }, page("Mine")), false);
  assert.equal(alreadySaved(refused(page("Mine"), null), page("Mine")), false);
  assert.equal(alreadySaved({ status: 428, data: { error: "x" } }, page("Mine")), false);
  assert.equal(alreadySaved({ status: 500, data: { page: { id: 1, revision: 3, data: page("Mine") } } }, page("Mine")), false);
  assert.equal(alreadySaved(new Error("Failed to fetch"), page("Mine")), false);
});

test("each page's newest revision is remembered", () => {
  const revisions = createRevisions({ revision: 5, pages: [{ id: 1, revision: 0 }, { id: 2, revision: 3 }] });
  assert.equal(revisions.page(1), 0);
  assert.equal(revisions.page(2), 3);
  assert.equal(revisions.page(9), undefined);

  revisions.learnPage({ id: 1, revision: 1 });
  revisions.learnPage({ id: 9, revision: 0 });
  assert.equal(revisions.page(1), 1);
  assert.equal(revisions.page(9), 0);
  assert.deepEqual(ifMatch(revisions.page(1)), { "If-Match": "1" });
});

test("a late answer never takes a revision back", () => {
  const revisions = createRevisions({ pages: [{ id: 1, revision: 2 }] });
  revisions.learnPage({ id: 1, revision: 4 });
  // The list of pages asked for before that save, arriving after it.
  revisions.learn({ pages: [{ id: 1, revision: 3 }, { id: 2, revision: 7 }] });
  assert.equal(revisions.page(1), 4);
  assert.equal(revisions.page(2), 7);
  // Answers with nothing usable change nothing.
  revisions.learnPage(null);
  revisions.learnPage({ id: 1 });
  revisions.learnPage({ id: 1, revision: "9" });
  revisions.learn(null);
  assert.equal(revisions.page(1), 4);
  assert.equal(createRevisions(undefined).page(1), undefined);
});
