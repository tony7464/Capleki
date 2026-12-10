// Run with: npm test (node's built-in test runner; no extra dependencies).
// Saved copies: the last "today" a crew member's phone saw, for when there is no signal.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { createElement as h } from "react";
import { idbStore, memoryStore, openStore } from "../src/utils/outboxStore.js";
import {
  SAVED_AHEAD_JOBS,
  SAVED_DB,
  SAVED_FRESH_MS,
  SAVED_MAX_AGE_MS,
  SAVED_MAX_BYTES,
  SAVED_MAX_ENTRIES,
  SAVED_MAX_ENTRY_BYTES,
  aheadPaths,
  copyFallback,
  createSavedCopies,
  isMoneyField,
  jobPagePaths,
  savedCopyWords,
  savedOwner,
  sessionWithSaved,
  signOutSaved,
  unreachableWords,
  withoutMoney,
} from "../src/utils/savedCopies.js";
import { fakeIndexedDB } from "./idbFakes.js";
import { code, startVite, words } from "./ssr.js";

const HOUR = 60 * 60 * 1000;
const LENA = { id: 7, owner_id: 3, role: "employee", name: "Lena", timezone: "America/Chicago" };
const OMAR = { id: 8, owner_id: 3, role: "employee", name: "Omar", timezone: "America/Chicago" };
const BOSS = { id: 3, owner_id: null, role: "owner", name: "Boss", timezone: "America/Chicago" };

// Saved copies on a pretend phone. clock.time is the time. rows(): what the phone holds.
function phone({ indexedDB = fakeIndexedDB() } = {}) {
  const clock = { time: Date.UTC(2026, 11, 7, 20, 15) }; // 2:15 PM in Chicago
  const saved = createSavedCopies({ store: openStore({ indexedDB, name: SAVED_DB }), now: () => clock.time });
  const rows = () => [...(indexedDB.databases.get(SAVED_DB)?.get("items").rows.values() || [])];
  return { saved, clock, indexedDB, rows };
}

test("who a copy belongs to: the person and the company, and nobody in a support view", () => {
  assert.equal(savedOwner(LENA), "7@3");
  assert.equal(savedOwner(BOSS), "3@own");
  // The same login working in another company is someone else as far as copies go.
  assert.notEqual(savedOwner({ ...LENA, owner_id: 9 }), savedOwner(LENA));
  assert.equal(savedOwner(null), null);
  assert.equal(savedOwner({}), null);
  assert.equal(savedOwner({ ...BOSS, support_view: { until: "2026-12-08" } }), null);
});

test("money never reaches the phone: every price or amount field is taken out before saving", () => {
  for (const name of ["price", "price_cents", "unit_price", "unit_price_cents", "paid", "amount_due", "balance", "hourly_rate_cents", "total_cents", "invoice_id", "tax_rate", "subtotal", "cost", "wage", "rate", "pay_rate", "labor_rate", "fee", "fees", "tip", "discount", "salary", "charge", "pay", "amount_owed", "refund"]) {
    assert.equal(isMoneyField(name), true, name);
  }
  // Ordinary fields with look-alike names stay.
  for (const name of ["total", "done", "service_type", "client_address", "notes", "repeats", "duration_minutes", "priced_by", "items", "paidleave", "separate", "payload", "feet", "prepaid"]) {
    assert.equal(isMoneyField(name), name === "priced_by", name);
  }
  // "total" is a count on a checklist and money on a quote. It is left out when it is
  // written as text, or sits next to a money field; a plain count stays.
  assert.deepEqual(withoutMoney({ done: 1, total: 3 }), { done: 1, total: 3 });
  assert.deepEqual(withoutMoney({ id: 9, number: "Q-12", total: "$1,250.00" }), { id: 9, number: "Q-12" });
  assert.deepEqual(withoutMoney({ id: 9, quote_total: "1250.00", label: "Fence" }), { id: 9, label: "Fence" });
  assert.deepEqual(withoutMoney({ id: 9, subtotal: 1000, tax: 250, total: 1250 }), { id: 9 });
  assert.deepEqual(withoutMoney({ quote: { id: 9, total: "1250.00" }, checklist: { total: 4 } }), { quote: { id: 9 }, checklist: { total: 4 } });
  const answer = {
    id: 5,
    service_type: "Gutter cleaning",
    client_address: "12 Oak St",
    price: "120.00",
    price_cents: 12000,
    paid: false,
    checklist: { done: 1, total: 3 },
    items: [{ id: 1, name: "Sealant", unit_price_cents: 899, quantity: "2 tubes" }, { id: 2, name: "Ladder", kind: "tool" }],
    visit_quote: { id: 9, total_cents: 45000, lines: [{ name: "Labor", amount: "300.00" }] },
  };
  const clean = withoutMoney(answer);
  assert.deepEqual(clean, {
    id: 5,
    service_type: "Gutter cleaning",
    client_address: "12 Oak St",
    checklist: { done: 1, total: 3 },
    items: [{ id: 1, name: "Sealant", quantity: "2 tubes" }, { id: 2, name: "Ladder", kind: "tool" }],
    visit_quote: { id: 9, lines: [{ name: "Labor" }] },
  });
  assert.equal(answer.price, "120.00", "the answer on screen is not touched");
  assert.doesNotMatch(JSON.stringify(clean), /price|cents|amount|paid/);
  for (const plain of [null, 3, "text", true, undefined]) assert.equal(withoutMoney(plain), plain);
});

test("the line that marks a saved copy", () => {
  const at = Date.UTC(2026, 11, 7, 20, 15);
  const zone = { timeZone: "America/Chicago" };
  assert.equal(savedCopyWords(at, { now: at + 20 * 60000, ...zone }), "Saved copy from 2:15 PM. You're offline.");
  // From another day it says which day.
  assert.equal(savedCopyWords(at, { now: at + 20 * HOUR, ...zone }), "Saved copy from Mon 2:15 PM. You're offline.");
  assert.doesNotMatch(savedCopyWords(at, { now: at, ...zone }), /—|\u202f/);
  assert.match(savedCopyWords(at, { now: at }), /^Saved copy from \d{1,2}:\d{2} [AP]M\. You're offline\.$/);
  // The phone has a connection and the server did not answer (a weak signal, a restart):
  // "You're offline" would not be true.
  assert.equal(savedCopyWords(at, { now: at + 20 * 60000, online: true, ...zone }), "Saved copy from 2:15 PM. Can't reach Capleki right now.");
  assert.equal(unreachableWords(false), "You're offline.");
  assert.equal(unreachableWords(true), "Can't reach Capleki right now.");
  assert.doesNotMatch(unreachableWords(true), /—/);
});

test("when the saved copy is used: no answer and server trouble, not a real refusal", () => {
  const status = (code) => Object.assign(new Error("x"), { status: code });
  assert.equal(copyFallback(new TypeError("Failed to fetch")), "copy");
  // A gateway error while the API restarts is a common first answer when signal returns:
  // the copy stays on screen and the page keeps asking.
  for (const code of [408, 429, 500, 502, 503, 504]) assert.equal(copyFallback(status(code)), "copy", String(code));
  for (const code of [403, 404]) assert.equal(copyFallback(status(code)), "drop", String(code));
  for (const code of [400, 401, 409, 422]) assert.equal(copyFallback(status(code)), "error", String(code));
});

test("nothing is written after sign-out, even when the phone was out of room at that moment", async () => {
  // The first write is refused (no room). While room is being made, the person signs out.
  // The second try must not put their page back on the phone.
  const held = new Map();
  let refuse = true;
  let saved = null;
  let signOut = null;
  const store = {
    kind: "idb",
    async put(row) {
      if (refuse && row.id !== "person") {
        refuse = false;
        return false;
      }
      held.set(row.id, row);
      return true;
    },
    async get(id) {
      return held.get(id) || null;
    },
    async all() {
      // The sign-out lands while the list is being read for making room.
      if (!refuse && !signOut) signOut = saved.clear();
      return [...held.values()];
    },
    async remove(id) {
      held.delete(id);
      return true;
    },
  };
  saved = createSavedCopies({ store });
  await saved.remember(LENA);
  assert.equal(await saved.save(savedOwner(LENA), "/api/jobs/7", { id: 7, client_name: "Dana Reyes" }), false);
  await signOut;
  assert.deepEqual([...held.keys()], [], "nothing of hers is on the phone");

  // Signing out while "who is signed in" was still being written down: not remembered.
  const quick = phone();
  const noting = quick.saved.remember(LENA);
  const wiping = quick.saved.clear();
  assert.equal(await noting, false);
  await wiping;
  assert.equal(await quick.saved.person(), null);
  assert.deepEqual(quick.rows(), []);
});

test("a log out that cannot reach the server leaves the person signed in, and their pages are saved again", async () => {
  const { saved, rows } = phone();
  const owner = savedOwner(LENA);
  await saved.remember(LENA);
  await saved.save(owner, "/api/jobs/7", { id: 7 });
  // No signal: the wipe happens first, then the server call fails.
  await assert.rejects(signOutSaved(saved, LENA, async () => {
    throw new TypeError("Failed to fetch");
  }), /Failed to fetch/);
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(await saved.load(owner, "/api/jobs/7"), null, "the copies were wiped, as a log out should");
  // She is still signed in on screen, so what she opens next is kept again.
  assert.equal(await saved.save(owner, "/api/jobs/7", { id: 7 }), true);
  assert.equal((await saved.person())?.id, 7);

  // A log out that works wipes everything and saves nothing after.
  assert.equal(await signOutSaved(saved, LENA, async () => "done"), "done");
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(await saved.save(owner, "/api/jobs/7", { id: 7 }), false);
  assert.deepEqual(rows(), []);
  // The remembered person shown with no signal is never written back as if fresh.
  await assert.rejects(signOutSaved(saved, { ...LENA, saved_copy: true }, async () => {
    throw new TypeError("Failed to fetch");
  }));
  assert.equal(await saved.person(), null);
});

test("a copy is saved for one person and read back by them only", async () => {
  const { saved, rows } = phone();
  await saved.remember(LENA);
  const lena = savedOwner(LENA);
  assert.equal(await saved.load(lena, "/api/jobs?when=upcoming&page=1"), null);
  assert.equal(await saved.save(lena, "/api/jobs?when=upcoming&page=1", { items: [{ id: 5, price: "10.00" }], page: 1 }), true);
  const copy = await saved.load(lena, "/api/jobs?when=upcoming&page=1");
  assert.deepEqual(copy.data, { items: [{ id: 5 }], page: 1 });
  assert.equal(copy.at, Date.UTC(2026, 11, 7, 20, 15));
  assert.equal(await saved.age(lena, "/api/jobs?when=upcoming&page=1"), copy.at);
  // Someone else asking for the same page gets nothing, and nobody gets nothing.
  assert.equal(await saved.load(savedOwner(OMAR), "/api/jobs?when=upcoming&page=1"), null);
  assert.equal(await saved.load(null, "/api/jobs?when=upcoming&page=1"), null);
  // Saving again replaces the copy.
  await saved.save(lena, "/api/jobs?when=upcoming&page=1", { items: [], page: 1 });
  assert.deepEqual((await saved.load(lena, "/api/jobs?when=upcoming&page=1")).data, { items: [], page: 1 });
  assert.equal(rows().filter((row) => row.id !== "person").length, 1);
  // drop forgets one page.
  assert.equal(await saved.drop(lena, "/api/jobs?when=upcoming&page=1"), true);
  assert.equal(await saved.load(lena, "/api/jobs?when=upcoming&page=1"), null);
  // It is a database of its own, not the outbox's.
  assert.equal(SAVED_DB, "capleki-saved");
});

test("only the person the server last named may save: nobody, a support view and a late answer are refused", async () => {
  const { saved, rows } = phone();
  const lena = savedOwner(LENA);
  // Before anyone is known to be signed in.
  assert.equal(await saved.save(lena, "/api/jobs/5", { id: 5 }), false);
  await saved.remember(LENA);
  assert.equal(await saved.save(lena, "/api/jobs/5", { id: 5 }), true);
  assert.equal(await saved.save(savedOwner(OMAR), "/api/jobs/5", { id: 5 }), false);
  assert.equal(await saved.save(null, "/api/jobs/5", { id: 5 }), false);
  assert.equal(await saved.save(lena, "/api/jobs/5", null), false);
  // A support view is remembered as nobody.
  await saved.remember({ ...BOSS, support_view: { until: "x" } });
  assert.equal(await saved.save(lena, "/api/jobs/6", { id: 6 }), false);
  // Sign-out, then an answer that was still on its way arrives: it is not kept.
  await saved.remember(LENA);
  await saved.clear();
  assert.equal(await saved.save(lena, "/api/jobs/7", { id: 7 }), false);
  assert.deepEqual(rows(), []);
});

test("sign-out clears everything, and another person signing in clears whoever was there before", async () => {
  const { saved, rows } = phone();
  const lena = savedOwner(LENA);
  const omar = savedOwner(OMAR);
  await saved.remember(LENA);
  await saved.save(lena, "/api/jobs?when=upcoming&page=1", { items: [{ id: 5 }] });
  await saved.save(lena, "/api/jobs/5", { id: 5, client_address: "12 Oak St" });
  assert.equal(rows().length, 3, "two pages and who they belong to");

  // Omar signs in on the same phone without Lena signing out first (her session ran out).
  await saved.remember(OMAR);
  assert.deepEqual(rows().map((row) => row.id), ["person"]);
  assert.equal(rows()[0].owner, omar);
  assert.equal(await saved.load(lena, "/api/jobs/5"), null);
  assert.equal(await saved.save(lena, "/api/jobs/5", { id: 5 }), false, "and nothing more is kept for her");
  await saved.save(omar, "/api/jobs/9", { id: 9 });

  // The same login in another company is another person too.
  await saved.remember({ ...OMAR, owner_id: 12 });
  assert.equal(await saved.load(omar, "/api/jobs/9"), null);

  // Sign-out: nothing at all is left, the person included.
  await saved.remember(OMAR);
  await saved.save(omar, "/api/jobs/9", { id: 9 });
  assert.equal(await saved.clear(), true);
  assert.deepEqual(rows(), []);
  assert.equal(await saved.person(), null);
  assert.equal(await saved.load(omar, "/api/jobs/9"), null);
});

test("a copy older than two days is not shown and is thrown away", async () => {
  assert.equal(SAVED_MAX_AGE_MS, 48 * HOUR);
  const { saved, clock, rows } = phone();
  const lena = savedOwner(LENA);
  await saved.remember(LENA);
  await saved.save(lena, "/api/jobs/5", { id: 5 });
  clock.time += 47 * HOUR;
  assert.deepEqual((await saved.load(lena, "/api/jobs/5")).data, { id: 5 });
  await saved.save(lena, "/api/jobs/6", { id: 6 });
  clock.time += 2 * HOUR;
  assert.equal(await saved.load(lena, "/api/jobs/5"), null, "49 hours old");
  assert.deepEqual((await saved.load(lena, "/api/jobs/6")).data, { id: 6 }, "2 hours old");
  assert.deepEqual(rows().map((row) => row.path).filter(Boolean), ["/api/jobs/6"], "the old one is gone from the phone");
  // Old copies also go when the person is next seen, without being asked for.
  await saved.save(lena, "/api/jobs/7", { id: 7 });
  clock.time += 49 * HOUR;
  await saved.remember(LENA);
  assert.deepEqual(rows().map((row) => row.id), ["person"]);
  // A copy stamped in the future (the phone's clock was changed) is not trusted either.
  await saved.save(lena, "/api/jobs/8", { id: 8 });
  clock.time -= 3 * HOUR;
  assert.equal(await saved.load(lena, "/api/jobs/8"), null);
});

test("capped: so many copies, so many bytes, and no single huge one; the oldest go first", async () => {
  assert.equal(SAVED_MAX_ENTRIES, 80);
  assert.equal(SAVED_MAX_ENTRY_BYTES, 200 * 1024);
  assert.equal(SAVED_MAX_BYTES, 2 * 1024 * 1024);
  const { saved, clock, rows } = phone();
  const lena = savedOwner(LENA);
  await saved.remember(LENA);
  const pages = () => rows().filter((row) => row.id !== "person");

  // By count.
  for (let job = 1; job <= SAVED_MAX_ENTRIES + 5; job += 1) {
    clock.time += 1000;
    assert.equal(await saved.save(lena, `/api/jobs/${job}`, { id: job }), true);
  }
  assert.equal(pages().length, SAVED_MAX_ENTRIES);
  assert.equal(await saved.load(lena, "/api/jobs/5"), null, "the oldest five went");
  assert.deepEqual((await saved.load(lena, "/api/jobs/6")).data, { id: 6 });
  assert.deepEqual((await saved.load(lena, `/api/jobs/${SAVED_MAX_ENTRIES + 5}`)).data, { id: SAVED_MAX_ENTRIES + 5 });

  // One page too big to keep is refused, and an older copy of that page goes with it.
  const huge = { notes: "x".repeat(SAVED_MAX_ENTRY_BYTES) };
  assert.equal(await saved.save(lena, "/api/jobs/6", huge), false);
  assert.equal(await saved.load(lena, "/api/jobs/6"), null);

  // By weight: big pages push the oldest out until the total fits.
  const big = { notes: "y".repeat(SAVED_MAX_ENTRY_BYTES - 100) };
  for (let job = 200; job < 215; job += 1) {
    clock.time += 1000;
    assert.equal(await saved.save(lena, `/api/jobs/${job}`, big), true);
  }
  const total = pages().reduce((sum, row) => sum + row.bytes, 0);
  assert.ok(total <= SAVED_MAX_BYTES, `${total} bytes kept`);
  assert.ok(pages().length < SAVED_MAX_ENTRIES);
  assert.notEqual(await saved.load(lena, "/api/jobs/214"), null, "the newest is always kept");
});

test("a phone that is out of room, or has no storage at all, never throws: there is just no copy", async () => {
  const { saved, indexedDB, rows } = phone();
  const lena = savedOwner(LENA);
  await saved.remember(LENA);
  await saved.save(lena, "/api/jobs/5", { id: 5 });
  indexedDB.log.failWrites = true;
  assert.equal(await saved.save(lena, "/api/jobs/6", { id: 6 }), false);
  assert.equal(await saved.load(lena, "/api/jobs/6"), null);
  assert.deepEqual((await saved.load(lena, "/api/jobs/5")).data, { id: 5 }, "what was there still reads");
  assert.equal(await saved.clear(), false, "and says so when it could not clear");
  indexedDB.log.failWrites = false;
  assert.equal(await saved.clear(), true);
  assert.deepEqual(rows(), []);

  // No IndexedDB (some private windows): copies last only while the app is open.
  const inMemory = createSavedCopies({ store: openStore({ indexedDB: null }) });
  await inMemory.remember(LENA);
  assert.equal(await inMemory.save(lena, "/api/jobs/5", { id: 5 }), true);
  assert.deepEqual((await inMemory.load(lena, "/api/jobs/5")).data, { id: 5 });

  // A store that breaks in every way, and one that never arrives.
  const broken = {
    all: async () => {
      throw new Error("no");
    },
    get: async () => {
      throw new Error("no");
    },
    put: async () => {
      throw new Error("no");
    },
    remove: async () => {
      throw new Error("no");
    },
  };
  for (const store of [broken, Promise.reject(new Error("never")), null]) {
    const dead = createSavedCopies({ store });
    assert.equal(await dead.remember(LENA), false);
    assert.equal(await dead.save(lena, "/api/jobs/5", { id: 5 }), false);
    assert.equal(await dead.load(lena, "/api/jobs/5"), null);
    assert.equal(await dead.person(), null);
    assert.equal(await dead.keepAhead(lena, ["/api/jobs/5"], async () => ({ id: 5 })), 0);
    await dead.clear();
  }
  // Something that cannot be turned into JSON is refused, not thrown.
  const loop = {};
  loop.self = loop;
  const { saved: other } = phone();
  await other.remember(LENA);
  assert.equal(await other.save(lena, "/api/jobs/5", { big: 10n }), false);
});

test("the person the phone remembers: crew only, without money, and not for longer than two days", async () => {
  const { saved, clock } = phone();
  assert.equal(await saved.person(), null);
  await saved.remember({ ...LENA, hourly_rate_cents: 2500 });
  assert.deepEqual(await saved.person(), LENA);
  clock.time += 47 * HOUR;
  assert.deepEqual(await saved.person(), LENA);
  clock.time += 2 * HOUR;
  assert.equal(await saved.person(), null, "after two days with no word from the server they must sign in");
  // An owner's pages are not kept, so an owner is not let in with no signal.
  await saved.remember(BOSS);
  assert.equal(await saved.person(), null);
});

test("the session check with no signal lets a remembered crew member in, marked as a saved copy", async () => {
  const { saved, rows } = phone();
  const lena = savedOwner(LENA);
  // Signed in with signal: remembered, and returned as the server said it.
  const online = { user: LENA, offline: false };
  assert.equal(await sessionWithSaved(online, saved), online);
  await saved.save(lena, "/api/jobs/5", { id: 5 });
  // No signal: the remembered person, marked.
  assert.deepEqual(await sessionWithSaved({ user: null, offline: true }, saved), { user: { ...LENA, saved_copy: true }, offline: true });
  assert.equal((await saved.load(lena, "/api/jobs/5")).data.id, 5, "and their copies are still there");
  // The server says nobody is signed in: everything goes, and nobody is let in after that.
  const out = { user: null, offline: false };
  assert.equal(await sessionWithSaved(out, saved), out);
  await new Promise((resolve) => setTimeout(resolve, 5));
  assert.deepEqual(rows(), []);
  const offline = { user: null, offline: true };
  assert.equal(await sessionWithSaved(offline, saved), offline, "nobody remembered: the plain offline page");
  // An owner with no signal keeps the plain offline page.
  await saved.remember(BOSS);
  assert.equal(await sessionWithSaved(offline, saved), offline);
});

test("survives a reload: a new app on the same phone finds the person and their copies", async () => {
  const indexedDB = fakeIndexedDB();
  const first = phone({ indexedDB });
  await first.saved.remember(LENA);
  await first.saved.save(savedOwner(LENA), "/api/jobs/5", { id: 5, notes: "Gate code 4411" });
  const again = phone({ indexedDB });
  assert.deepEqual(await again.saved.person(), LENA);
  assert.deepEqual((await again.saved.load(savedOwner(LENA), "/api/jobs/5")).data, { id: 5, notes: "Gate code 4411" });
  // The store is the outbox's own kind of store, under another name.
  const store = idbStore({ indexedDB, name: SAVED_DB });
  assert.equal((await store.get(`${savedOwner(LENA)}|/api/jobs/5`)).path, "/api/jobs/5");
  assert.equal(await store.get("nothing"), null);
  const memory = memoryStore();
  await memory.put({ id: "a", value: 1 });
  assert.deepEqual(await memory.get("a"), { id: "a", value: 1 });
  assert.equal(await memory.get("b"), null);
});

test("today's jobs are fetched ahead: their pages only, a few at most, and not the cancelled ones", () => {
  assert.deepEqual(jobPagePaths(5), ["/api/jobs/5", "/api/jobs/5/checklist", "/api/jobs/5/materials", "/api/jobs/5/photos"]);
  const jobs = [
    { id: 1, date: "2026-12-07", status: "scheduled" },
    { id: 2, date: "2026-12-07", status: "cancelled" },
    { id: 3, date: "2026-12-08", status: "scheduled" },
    { id: 4, date: "2026-12-07", status: "completed" },
  ];
  assert.deepEqual(aheadPaths(jobs, "2026-12-07"), [...jobPagePaths(1), ...jobPagePaths(4)]);
  assert.deepEqual(aheadPaths(jobs, "2026-12-09"), []);
  assert.deepEqual(aheadPaths(null, "2026-12-07"), []);
  const many = Array.from({ length: 30 }, (_unused, index) => ({ id: index + 1, date: "2026-12-07", status: "scheduled" }));
  assert.equal(aheadPaths(many, "2026-12-07").length, SAVED_AHEAD_JOBS * 4);
  assert.equal(SAVED_AHEAD_JOBS, 10);
});

test("fetching ahead asks only for what is stale, one at a time, and stops when there is no signal", async () => {
  assert.equal(SAVED_FRESH_MS, 15 * 60 * 1000);
  const { saved, clock } = phone();
  const lena = savedOwner(LENA);
  await saved.remember(LENA);
  const asked = [];
  let inFlight = 0;
  let most = 0;
  const load = async (path) => {
    asked.push(path);
    inFlight += 1;
    most = Math.max(most, inFlight);
    await Promise.resolve();
    inFlight -= 1;
    return { path, price: "9.00" };
  };
  assert.equal(await saved.keepAhead(lena, jobPagePaths(5), load), 4);
  assert.deepEqual(asked, jobPagePaths(5));
  assert.equal(most, 1, "one request at a time");
  assert.deepEqual((await saved.load(lena, "/api/jobs/5/checklist")).data, { path: "/api/jobs/5/checklist" }, "saved without money");
  // Again a minute later: all fresh, nothing asked.
  clock.time += 60000;
  assert.equal(await saved.keepAhead(lena, jobPagePaths(5), load), 0);
  assert.equal(asked.length, 4);
  // After a quarter of an hour they are fetched again.
  clock.time += SAVED_FRESH_MS;
  assert.equal(await saved.keepAhead(lena, jobPagePaths(5), load), 4);

  // No signal half way: it stops there, and keeps what it has.
  const seen = [];
  const flaky = async (path) => {
    seen.push(path);
    if (seen.length === 2) throw new TypeError("Failed to fetch");
    return { path };
  };
  assert.equal(await saved.keepAhead(lena, jobPagePaths(6), flaky), 1);
  assert.deepEqual(seen, ["/api/jobs/6", "/api/jobs/6/checklist"]);
  // A page the server says is gone is skipped and its old copy dropped; the rest carry on.
  await saved.keepAhead(lena, ["/api/jobs/7/materials"], async (path) => ({ path }));
  clock.time += SAVED_FRESH_MS;
  const gone = async (path) => {
    if (path.endsWith("/materials")) throw Object.assign(new Error("Not found"), { status: 404 });
    return { path };
  };
  assert.equal(await saved.keepAhead(lena, jobPagePaths(7), gone), 3);
  assert.equal(await saved.load(lena, "/api/jobs/7/materials"), null);
  // Two lists asking at once do not double the requests, and nobody signed in fetches nothing.
  const slow = [];
  const both = await Promise.all([
    saved.keepAhead(lena, jobPagePaths(8), async (path) => (slow.push(path), { path })),
    saved.keepAhead(lena, jobPagePaths(8), async (path) => (slow.push(path), { path })),
  ]);
  assert.deepEqual(both, [4, 0]);
  assert.equal(slow.length, 4);
  assert.equal(await saved.keepAhead(null, jobPagePaths(9), load), 0);
});

test("the pages save from page code, the service worker keeps no API answer, and sign-out clears", () => {
  const worker = code("public/sw.js");
  assert.doesNotMatch(worker, /capleki-saved|savedCopies|indexedDB/i);
  // The worker still answers only app pages and /assets/ files; sw.test.js checks that an
  // /api call passes through it untouched.
  assert.match(worker, /if \(url\.pathname\.startsWith\("\/assets\/"\)\) event\.respondWith\(loadAsset\(event\)\);\s*\}\);/);
  assert.equal(worker.match(/event\.respondWith\(/g).length, 2);
  const copies = code("src/utils/savedCopies.js");
  assert.doesNotMatch(copies, /caches\.|setInterval|localStorage|sessionStorage/);

  const hooks = code("src/hooks.js");
  assert.match(hooks, /createSavedCopies\(\{ store: openStore\(\{ name: SAVED_DB \}\) \}\)/);
  assert.match(hooks, /export function useSavedAsync\(path, reloadKey = 0\)/);
  // No answer and server trouble fall back to the copy and keep asking; "gone" and "not
  // allowed" forget it (see copyFallback).
  assert.match(hooks, /const fallback = copyFallback\(error\);\s*if \(fallback === "copy"\) \{\s*const copy = await getSavedCopies\(\)\.load\(owner, path\);/);
  assert.match(hooks, /else if \(fallback === "drop"\) \{\s*getSavedCopies\(\)\.drop\(owner, path\);/);
  assert.match(hooks, /const waiting = savedAt !== null \|\| \(error !== null && copyFallback\(error\) === "copy"\);/);
  // While a copy shows it asks again by itself, through the app's poller (visible pages only).
  assert.match(hooks, /usePolling\(\(\) => setAgain\(\(count\) => count \+ 1\), RECONNECT_EVERY_MS, \{ enabled: waiting, leading: false \}\)/);
  assert.doesNotMatch(hooks, /setInterval/);

  // The crew's pages read through it, and mark a copy as one.
  const list = code("src/pages/MyJobsPage.jsx");
  assert.match(list, /useSavedAsync\(`\/api\/jobs\?when=\$\{when\}&page=\$\{page\}`\)/);
  assert.match(list, /<SavedCopyNote at=\{savedAt\} \/>/);
  assert.equal(list.match(/<SavedCopyNote /g).length, 1, "the note shows once for the page, not once per list");
  // The page last shown stays while the next loads, and an empty page steps back.
  assert.match(list, /const result = emptyPage \? shown : data \|\| shown;/);
  assert.match(list, /if \(emptyPage\) setPage\(page - 1\);/);
  assert.match(list, /getSavedCopies\(\)\.keepAhead\(owner, aheadPaths\(fresh\.items, today\), api\)/);
  const page = code("src/pages/MyJobDetail.jsx");
  assert.match(page, /useSavedAsync\(`\/api\/jobs\/\$\{id\}`\)/);
  assert.match(page, /if \(savedAt !== null\) return <SavedJobPage job=\{job\} savedAt=\{savedAt\} back=\{back\} \/>;/);
  for (const path of ["src/components/ChecklistCard.jsx", "src/components/MaterialsCard.jsx"]) {
    const card = code(path);
    assert.match(card, /const frozen = savedAt !== null;/, path);
    assert.match(card, /disabled=\{(frozen \|\| busyId === item\.id|busy \|\| frozen)\}/, path);
  }

  // Signing out, the server ending the session, and a session check that says "nobody"
  // all wipe the copies; with no signal the remembered crew member is let in.
  const auth = code("src/context/AuthContext.jsx");
  const logout = auth.slice(auth.indexOf("async function logout()"), auth.indexOf("return (", auth.indexOf("async function logout()")));
  // signOutSaved wipes first, then does the part that needs the server (tested above).
  assert.match(logout, /await signOutSaved\(getSavedCopies\(\), user, \(\) =>\s*signOutDevice\(\{/);
  assert.match(auth, /setOnUnauthorized\(\(\) => \{\s*(\/\/[^\n]*\n\s*)*getSavedCopies\(\)\.clear\(\);\s*setUser\(null\);\s*(\/\/[^\n]*\n\s*)*setOffline\(false\);/);
  assert.match(auth, /\.then\(\(found\) => sessionWithSaved\(found, getSavedCopies\(\)\)\)/);
  assert.match(auth, /if \(user && !user\.saved_copy\) getSavedCopies\(\)\.remember\(user\);/);
});

let site;

before(async () => {
  site = await startVite();
});

after(async () => {
  await site?.close();
});

test("the saved-copy line and the offline job page as drawn", async () => {
  const auth = { user: LENA, loading: false };
  const { default: SavedCopyNote } = await site.load("/src/components/SavedCopyNote.jsx");
  const at = Date.now() - 60000;
  const line = await site.render(h(SavedCopyNote, { at }), { auth });
  // Drawn with a connection (as the test page has): the words do not claim "offline".
  assert.match(words(line), /^Saved copy from \d{1,2}:\d{2} [AP]M\. Can't reach Capleki right now\.$/);
  assert.match(line, /role="status"/);
  assert.equal(await site.render(h(SavedCopyNote, { at: null }), { auth }), "");
  const more = await site.render(h(SavedCopyNote, { at }, "Steps can be ticked when you have signal."), { auth });
  assert.match(words(more), /Can't reach Capleki right now\. Steps can be ticked when you have signal\.$/);

  const { default: SavedJobPage } = await site.load("/src/components/SavedJobPage.jsx");
  const job = {
    id: 5,
    service_type: "Gutter cleaning",
    status: "scheduled",
    date: "2026-12-07",
    time: "14:00",
    duration_minutes: 90,
    client_name: "Dana Reyes",
    client_address: "12 Oak St",
    client_phone: "555-0100",
    notes: "Gate code 4411",
    assignees: [],
  };
  const html = await site.render(h(SavedJobPage, { job, savedAt: at, back: { to: "/my-jobs", label: "My jobs" } }), { auth });
  const text = words(html);
  assert.match(text, /Saved copy from \d{1,2}:\d{2} [AP]M\. Can't reach Capleki right now\. You can still add photos\. Clocking in, the job chat and marking the job done need signal\./);
  for (const shown of ["Gutter cleaning", "Dana Reyes", "12 Oak St", "Call 555-0100", "Gate code 4411", "Directions"]) {
    assert.ok(text.includes(shown), shown);
  }
  // What cannot work with no signal is not offered.
  assert.doesNotMatch(text, /Clock in|On my way|Mark completed|Job chat|\$/);

  const { default: LoadError } = await site.load("/src/components/LoadError.jsx");
  assert.equal(
    words(await site.render(h(LoadError, { error: new TypeError("Failed to fetch") }), { auth })),
    "Can't reach Capleki right now. This was not saved on this phone. It loads when you have signal.",
  );
  // Server trouble reads the same (the card keeps asking); a real refusal shows as it is.
  assert.equal(
    words(await site.render(h(LoadError, { error: Object.assign(new Error("Bad gateway"), { status: 502 }) }), { auth })),
    "Can't reach Capleki right now. This was not saved on this phone. It loads when you have signal.",
  );
  assert.equal(words(await site.render(h(LoadError, { error: Object.assign(new Error("Nope"), { status: 400 }) }), { auth })), "Nope");
});
