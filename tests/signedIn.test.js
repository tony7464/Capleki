// Run with: npm test (node's built-in test runner; no extra dependencies).
import assert from "node:assert/strict";
import { test } from "node:test";
import { rememberSignedIn, wasSignedIn } from "../src/context/signedIn.js";

function fakeStorage(start = {}) {
  const kept = new Map(Object.entries(start));
  return { kept, getItem: (key) => (kept.has(key) ? kept.get(key) : null), setItem: (key, value) => kept.set(key, String(value)), removeItem: (key) => kept.delete(key) };
}

test("a sign-in is remembered under the app's name and forgotten on sign-out", () => {
  const storage = fakeStorage();
  assert.equal(wasSignedIn(storage), false);
  rememberSignedIn(true, storage);
  assert.deepEqual([...storage.kept], [["capleki:signedIn", "1"]]);
  assert.equal(wasSignedIn(storage), true);
  rememberSignedIn(false, storage);
  assert.equal(wasSignedIn(storage), false);
  assert.equal(storage.kept.size, 0);
});

test("a device signed in before the rename still counts, and is moved to the new name", () => {
  const storage = fakeStorage({ "cjt:signedIn": "1" });
  assert.equal(wasSignedIn(storage), true);
  rememberSignedIn(true, storage);
  assert.deepEqual([...storage.kept], [["capleki:signedIn", "1"]]);
  const leaving = fakeStorage({ "cjt:signedIn": "1" });
  rememberSignedIn(false, leaving);
  assert.equal(wasSignedIn(leaving), false);
});

test("storage that is off reads as a new visitor and never throws", () => {
  const blocked = { getItem: () => { throw new Error("off"); }, setItem: () => { throw new Error("off"); }, removeItem: () => {} };
  assert.equal(wasSignedIn(blocked), false);
  rememberSignedIn(true, blocked);
  assert.equal(wasSignedIn(undefined), false);
});
