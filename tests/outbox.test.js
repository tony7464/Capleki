// Run with: npm test (node's built-in test runner; no extra dependencies).
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { createElement as h } from "react";
import {
  OUTBOX_BACKOFF_MS,
  OUTBOX_EMPTY,
  OUTBOX_MAX_ITEMS,
  OUTBOX_SEND_TIMEOUT_MS,
  createOutbox,
  createOutboxOwner,
  failureMessage,
  newClientKey,
  retryDelay,
  sendFailure,
} from "../src/utils/outbox.js";
import { OUTBOX_DB, browserIndexedDB, idbStore, memoryStore, openStore } from "../src/utils/outboxStore.js";
import { fakeBrowser } from "./pollingFakes.js";
import { code, startVite, words } from "./ssr.js";

// Let every queued promise step run.
async function settle() {
  for (let turn = 0; turn < 40; turn += 1) await Promise.resolve();
}

// An error as api() in src/api.js throws it. No status: the connection dropped.
function failure(status, extra = {}) {
  const error = new Error(extra.message || (status ? `HTTP ${status}` : "Failed to fetch"));
  if (status) error.status = status;
  return Object.assign(error, extra);
}

// A store that writes down the order of what happens to it.
function loggingStore(log, inner = memoryStore()) {
  return {
    inner,
    all: () => inner.all(),
    async put(item) {
      log.push(`put ${item.id} ${item.state}`);
      return inner.put(item);
    },
    async remove(id) {
      log.push(`remove ${id}`);
      return inner.remove(id);
    },
  };
}

let keys = 0;

// An outbox on a pretend page. Each send waits in `sends` until the test answers it with
// sends[i].resolve(...) or sends[i].reject(...). clock.time is the time; wait(ms) moves it
// on and runs the timers. A send has no time limit here unless the test gives one
// (sendTimeoutMs), so the timers a test sees are the ones for the next try.
function setup({ hidden = false, store = memoryStore(), owner = "7", online = true, start = true, ...options } = {}) {
  const browser = fakeBrowser({ hidden });
  const clock = { time: 1_000_000 };
  const net = { online };
  const sends = [];
  const log = [];
  const sender = (item) =>
    new Promise((resolve, reject) => {
      log.push(`send ${item.id}`);
      sends.push({ item, resolve, reject });
    });
  const senders = { chat: sender, note: sender };
  const box = createOutbox({
    store,
    senders,
    now: () => clock.time,
    win: browser.win,
    doc: browser.doc,
    setTimer: browser.poller.setTimer,
    clearTimer: browser.poller.clearTimer,
    isOnline: () => net.online,
    makeKey: () => `key-${(keys += 1)}`,
    sendTimeoutMs: 0,
    ...options,
  });
  const sent = [];
  box.onSent((item, result) => sent.push({ item, result }));
  const seen = [];
  box.subscribe(() => seen.push(box.getSnapshot()));
  function wait(ms) {
    clock.time += ms;
    browser.timers.tick();
  }
  function goOnline() {
    net.online = true;
    browser.win.fire("online");
  }
  if (start) box.start(owner);
  return { browser, clock, net, sends, senders, log, box, sent, seen, store, wait, goOnline };
}

async function ready(options) {
  const made = setup(options);
  await settle();
  return made;
}

function states(box) {
  return box.getSnapshot().map((item) => `${item.payload.body}:${item.state}`);
}

test("a client key is a UUID, at most 64 characters, and never the same twice", () => {
  const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
  const made = new Set();
  // The browser's own crypto, then one without randomUUID (a page not on https), then none.
  const withoutUuid = { getRandomValues: (bytes) => globalThis.crypto.getRandomValues(bytes) };
  const throwing = {
    randomUUID() {
      throw new Error("not allowed here");
    },
    getRandomValues() {
      throw new Error("nor this");
    },
  };
  for (const crypto of [undefined, withoutUuid, throwing, null, {}]) {
    for (let count = 0; count < 200; count += 1) {
      const key = crypto === undefined ? newClientKey() : newClientKey({ crypto });
      assert.match(key, uuid);
      assert.ok(key.length <= 64);
      made.add(key);
    }
  }
  assert.equal(made.size, 1000);
  assert.equal(newClientKey({ crypto: { randomUUID: () => "x".repeat(100) } }).length, 64);
});

test("what a failed send means, how long to wait, and what to say", () => {
  assert.equal(sendFailure(failure()), "retry");
  assert.equal(sendFailure(new TypeError("Failed to fetch")), "retry");
  assert.equal(sendFailure(undefined), "retry");
  for (const status of [408, 429, 500, 502, 503, 599]) assert.equal(sendFailure(failure(status)), "retry", status);
  assert.equal(sendFailure(failure(401)), "sign-in");
  for (const status of [400, 403, 404, 409, 413, 415, 422]) assert.equal(sendFailure(failure(status)), "failed", status);

  assert.deepEqual([...OUTBOX_BACKOFF_MS], [2000, 5000, 15000, 60000]);
  assert.deepEqual(
    [1, 2, 3, 4, 5, 50].map((tries) => retryDelay(tries, failure())),
    [2000, 5000, 15000, 60000, 60000, 60000],
  );
  assert.equal(retryDelay(1, failure(429, { retryAfter: 30 })), 30000);
  assert.equal(retryDelay(4, failure(429, { retryAfter: 7 })), 7000);
  assert.equal(retryDelay(1, failure(429, { retryAfter: 999999 })), 3600000);
  for (const bad of [0, -5, "soon", null]) assert.equal(retryDelay(2, failure(429, { retryAfter: bad })), 5000);

  const refused = failure(400, { message: "body: Too long.", data: { errors: { body: ["Too long."] } } });
  assert.equal(failureMessage(refused), "Too long.");
  assert.equal(failureMessage(failure(404, { message: "Not found", data: { error: "This chat is gone." } })), "This chat is gone.");
  assert.equal(failureMessage(failure(403, { message: "You can't do that.", data: { errors: { auth: ["Forbidden"] } } })), "You can't do that.");
  assert.equal(failureMessage(failure(400, { message: "Something went wrong", data: {} })), "Something went wrong");
  assert.equal(failureMessage(null), "This could not be sent.");
});

test("an item is saved before it is sent, and shows at once", async () => {
  const log = [];
  const store = loggingStore(log);
  const { box, sends, seen } = await ready({ store });
  const adding = box.add("chat", { body: "On my way" }, { scope: "chat:42" });
  // Shown right away, before the store has answered and before any send.
  assert.equal(box.getSnapshot().length, 1);
  assert.equal(seen.length, 1);
  assert.equal(sends.length, 0);
  const { item, error } = await adding;
  assert.equal(error, null);
  assert.deepEqual(
    { ...item, id: "x" },
    {
      id: "x",
      kind: "chat",
      scope: "chat:42",
      owner: "7",
      payload: { body: "On my way" },
      state: "waiting",
      tries: 0,
      createdAt: 1_000_000,
      seq: 1_000_000,
      error: null,
      saved: true,
    },
  );
  await settle();
  assert.equal(sends.length, 1);
  // The sender is given the item, so it can send the id as the client key.
  assert.equal(sends[0].item.id, item.id);
  assert.deepEqual(sends[0].item.payload, { body: "On my way" });
  assert.deepEqual(box.getSnapshot()[0].state, "sending");
  // In the store it is "waiting": an app that dies mid-send finds it again.
  assert.deepEqual(log, [`put ${item.id} waiting`]);
  assert.deepEqual((await store.inner.all()).map((saved) => saved.state), ["waiting"]);
});

test("the store has the item before the sender is called", async () => {
  const events = [];
  const inner = memoryStore();
  const store = {
    all: () => inner.all(),
    async put(item) {
      await settle();
      events.push("saved");
      return inner.put(item);
    },
    remove: (id) => inner.remove(id),
  };
  const { box, sends, senders } = await ready({ store });
  senders.chat = (item) => {
    events.push("send");
    return new Promise((resolve) => sends.push({ item, resolve }));
  };
  box.add("chat", { body: "a" }, { scope: "chat:1" });
  // Other things that flush while the save is still on its way must not send it early.
  box.flush();
  box.flush();
  await Promise.resolve();
  assert.deepEqual(events, []);
  await settle();
  await settle();
  assert.deepEqual(events, ["saved", "send"]);
});

test("one send per item, however many flushes happen in the same moment", async () => {
  const { box, sends, browser, goOnline } = await ready();
  await box.add("chat", { body: "a" }, { scope: "chat:1" });
  box.flush();
  box.flush();
  goOnline();
  browser.hide();
  browser.show();
  await Promise.all([box.flush(), box.flush(), box.flush()]);
  await settle();
  assert.equal(sends.length, 1);
  assert.equal(box.retry(sends[0].item.id), false);
  assert.equal(box.discard(sends[0].item.id), false);
  assert.equal(sends.length, 1);
});

test("a sent item leaves the store and the list, and listeners hear of it once", async () => {
  const { box, sends, sent, store, seen, browser } = await ready();
  const { item } = await box.add("chat", { body: "a" }, { scope: "chat:1" });
  await settle();
  const before = seen.length;
  sends[0].resolve({ id: 99, body: "a" });
  await settle();
  assert.equal(sent.length, 1);
  assert.deepEqual(sent[0].result, { id: 99, body: "a" });
  assert.equal(sent[0].item.id, item.id);
  assert.equal(sent[0].item.state, "sent");
  assert.deepEqual(box.getSnapshot(), []);
  assert.equal(box.getSnapshot(), OUTBOX_EMPTY);
  assert.equal(seen.length, before + 1);
  assert.deepEqual(await store.all(), []);
  assert.equal(browser.timers.running(), 0);
  assert.deepEqual(box.counts(), { waiting: 0, sending: 0, failed: 0, total: 0 });
  // Nothing more happens later.
  browser.hide();
  browser.show();
  await settle();
  assert.equal(sends.length, 1);
  assert.equal(sent.length, 1);
});

test("a sent listener that throws does not stop the queue or send anything twice", async () => {
  const { box, sends, sent } = await ready();
  box.onSent(() => {
    throw new Error("a screen broke");
  });
  await box.add("chat", { body: "a" }, { scope: "chat:1" });
  await box.add("chat", { body: "b" }, { scope: "chat:1" });
  await settle();
  sends[0].resolve("ok");
  await settle();
  assert.equal(sends.length, 2);
  assert.equal(sends[1].item.payload.body, "b");
  assert.equal(sent.length, 1);
  const stop = box.onSent(() => assert.fail("stopped listeners hear nothing"));
  stop();
  sends[1].resolve("ok");
  await settle();
  assert.equal(sent.length, 2);
});

test("no connection: it is tried again after 2s, 5s, 15s, 60s, then every 60s", async () => {
  const { box, sends, browser, wait, store } = await ready();
  const { item } = await box.add("chat", { body: "a" }, { scope: "chat:1" });
  await settle();
  const waits = [];
  for (let attempt = 0; attempt < 6; attempt += 1) {
    assert.equal(sends.length, attempt + 1);
    assert.equal(browser.timers.running(), 0, "no timer while a send is on its way");
    sends[attempt].reject(failure());
    await settle();
    assert.equal(box.getSnapshot()[0].state, "waiting");
    assert.equal(box.getSnapshot()[0].tries, attempt + 1);
    assert.equal(box.getSnapshot()[0].error, null);
    assert.equal(browser.timers.running(), 1);
    waits.push(browser.timers.waits()[0]);
    // A timer that fires early sends nothing.
    wait(waits[attempt] - 1);
    await settle();
    assert.equal(sends.length, attempt + 1);
    assert.deepEqual(browser.timers.waits(), [1]);
    wait(1);
    await settle();
  }
  assert.deepEqual(waits, [2000, 5000, 15000, 60000, 60000, 60000]);
  // Every try sent the same id, so the server can tell it is the same message.
  assert.deepEqual([...new Set(sends.map((send) => send.item.id))], [item.id]);
  assert.equal((await store.all()).length, 1);
  sends[6].resolve("ok");
  await settle();
  assert.deepEqual(await store.all(), []);
  assert.equal(browser.timers.running(), 0);
});

test("after a restart a new outbox on the same store sends it again with the same id", async () => {
  const store = memoryStore();
  const first = await ready({ store });
  const { item } = await first.box.add("chat", { body: "a" }, { scope: "chat:1" });
  await first.box.add("chat", { body: "b" }, { scope: "chat:1" });
  await settle();
  first.sends[0].reject(failure());
  await settle();
  // The retry is on its way when the app dies: nobody ever answers it.
  first.wait(2000);
  await settle();
  assert.equal(first.sends.length, 2);
  assert.equal(first.box.getSnapshot()[0].state, "sending");

  const second = await ready({ store });
  assert.deepEqual(states(second.box), ["a:sending", "b:waiting"]);
  assert.equal(second.sends.length, 1);
  assert.equal(second.sends[0].item.id, item.id);
  assert.deepEqual(second.sends[0].item.payload, { body: "a" });
  assert.equal(second.sends[0].item.createdAt, item.createdAt);
  second.sends[0].resolve("ok");
  await settle();
  second.sends[1].resolve("ok");
  await settle();
  assert.deepEqual(second.sent.map((one) => one.item.payload.body), ["a", "b"]);
  assert.deepEqual(await store.all(), []);
});

test("a send that lands after stop is still taken out of the store, quietly", async () => {
  const store = memoryStore();
  const { box, sends, sent, browser } = await ready({ store });
  await box.add("chat", { body: "a" }, { scope: "chat:1" });
  await settle();
  box.stop();
  assert.deepEqual(box.getSnapshot(), []);
  assert.equal(browser.doc.count() + browser.win.count(), 0);
  assert.equal((await store.all()).length, 1);
  sends[0].resolve("ok");
  await settle();
  assert.deepEqual(await store.all(), []);
  assert.equal(sent.length, 0);
});

test("429 waits as long as the server says", async () => {
  const { box, sends, browser, wait } = await ready();
  await box.add("chat", { body: "a" }, { scope: "chat:1" });
  await settle();
  sends[0].reject(failure(429, { retryAfter: 30 }));
  await settle();
  assert.deepEqual(browser.timers.waits(), [30000]);
  assert.equal(box.getSnapshot()[0].state, "waiting");
  // The connection coming back does not cut a wait the server asked for.
  browser.win.fire("online");
  await settle();
  assert.equal(sends.length, 1);
  assert.deepEqual(browser.timers.waits(), [30000]);
  wait(30000);
  await settle();
  assert.equal(sends.length, 2);
  // Without a time from the server, the usual waits apply.
  sends[1].reject(failure(429));
  await settle();
  assert.deepEqual(browser.timers.waits(), [5000]);
});

test("a server error is tried again, and so is a timeout", async () => {
  const { box, sends, browser, wait, sent } = await ready();
  await box.add("chat", { body: "a" }, { scope: "chat:1" });
  await settle();
  sends[0].reject(failure(500));
  await settle();
  assert.deepEqual(states(box), ["a:waiting"]);
  assert.deepEqual(browser.timers.waits(), [2000]);
  wait(2000);
  await settle();
  sends[1].reject(failure(503));
  await settle();
  assert.deepEqual(browser.timers.waits(), [5000]);
  wait(5000);
  await settle();
  sends[2].reject(failure(408));
  await settle();
  assert.deepEqual(browser.timers.waits(), [15000]);
  wait(15000);
  await settle();
  sends[3].resolve("ok");
  await settle();
  assert.equal(sent.length, 1);
  assert.equal(sent[0].item.tries, 3);
});

test("a sender that throws instead of rejecting is treated the same", async () => {
  const { box, senders, browser } = await ready();
  senders.chat = () => {
    throw failure();
  };
  await box.add("chat", { body: "a" }, { scope: "chat:1" });
  await settle();
  assert.deepEqual(states(box), ["a:waiting"]);
  assert.deepEqual(browser.timers.waits(), [2000]);
});

test("401 stops everything quietly; resume carries on and nothing is dropped", async () => {
  const { box, sends, browser, wait, sent, store, goOnline } = await ready();
  await box.add("chat", { body: "a" }, { scope: "chat:1" });
  await box.add("chat", { body: "b" }, { scope: "chat:1" });
  await box.add("chat", { body: "c" }, { scope: "chat:2" });
  await box.add("note", { body: "d" }, { scope: "job:5" });
  await settle();
  assert.deepEqual(states(box), ["a:sending", "b:waiting", "c:sending", "d:sending"]);
  sends[0].reject(failure(401));
  await settle();
  assert.equal(box.isPaused(), true);
  assert.deepEqual(states(box), ["a:waiting", "b:waiting", "c:sending", "d:sending"]);
  assert.equal(box.getSnapshot()[0].tries, 0);
  assert.equal(box.getSnapshot()[0].error, null);
  // Sends already on their way finish as they will, but nothing new starts.
  sends[1].resolve("ok");
  sends[2].reject(failure());
  await settle();
  assert.deepEqual(states(box), ["a:waiting", "b:waiting", "d:waiting"]);
  assert.equal(browser.timers.running(), 0);
  goOnline();
  browser.hide();
  browser.show();
  box.flush();
  wait(600000);
  await box.add("chat", { body: "e" }, { scope: "chat:9" });
  await settle();
  assert.equal(sends.length, 3);
  assert.equal(browser.timers.running(), 0);
  assert.equal((await store.all()).length, 4);

  box.resume();
  await settle();
  assert.equal(box.isPaused(), false);
  assert.deepEqual(states(box), ["a:sending", "b:waiting", "d:sending", "e:sending"]);
  for (const send of sends.slice(3)) send.resolve("ok");
  await settle();
  sends[6].resolve("ok");
  await settle();
  assert.deepEqual(sent.map((one) => one.item.payload.body).sort(), ["a", "b", "c", "d", "e"]);
  assert.deepEqual(await store.all(), []);
});

test("signing in again after a 401 starts the queue again", async () => {
  const store = memoryStore();
  const { box, sends } = await ready({ store });
  await box.add("chat", { body: "a" }, { scope: "chat:1" });
  await settle();
  sends[0].reject(failure(401));
  await settle();
  box.stop();
  box.start("7");
  await settle();
  assert.equal(box.isPaused(), false);
  assert.equal(sends.length, 2);
  assert.equal(sends[1].item.id, sends[0].item.id);
});

test("400 marks it failed with the server's words; retry sends it again, discard drops it", async () => {
  const log = [];
  const store = loggingStore(log);
  const { box, sends, browser, sent } = await ready({ store });
  const { item } = await box.add("chat", { body: "a" }, { scope: "chat:1" });
  const second = (await box.add("chat", { body: "b" }, { scope: "chat:1" })).item;
  await settle();
  sends[0].reject(failure(400, { message: "body: Too long.", data: { errors: { body: ["Too long."] } } }));
  await settle();
  assert.deepEqual(states(box), ["a:failed", "b:waiting"]);
  assert.equal(box.getSnapshot()[0].error, "Too long.");
  assert.equal(box.getSnapshot()[0].tries, 1);
  assert.deepEqual(box.counts("chat:1"), { waiting: 1, sending: 0, failed: 1, total: 2 });
  // It stays, with no timer, and the one behind it waits its turn.
  assert.equal(browser.timers.running(), 0);
  assert.equal(sends.length, 1);
  assert.ok(log.includes(`put ${item.id} failed`));
  assert.equal((await store.inner.all()).find((saved) => saved.id === item.id).error, "Too long.");

  // Still failed after a restart: the server refused it, so it is not sent again unasked.
  const restarted = await ready({ store: store.inner });
  assert.deepEqual(states(restarted.box), ["a:failed", "b:waiting"]);
  assert.equal(restarted.sends.length, 0);
  restarted.box.stop();

  assert.equal(box.retry(item.id), true);
  await settle();
  assert.deepEqual(states(box), ["a:sending", "b:waiting"]);
  assert.equal(box.getSnapshot()[0].error, null);
  assert.equal(sends[1].item.id, item.id);
  sends[1].reject(failure(422, { data: { error: "This chat was closed." } }));
  await settle();
  assert.equal(box.getSnapshot()[0].error, "This chat was closed.");

  assert.equal(box.discard(item.id), true);
  await settle();
  assert.deepEqual(states(box), ["b:sending"]);
  assert.equal(sends[2].item.id, second.id);
  assert.deepEqual((await store.inner.all()).map((saved) => saved.id), [second.id]);
  assert.equal(sent.length, 0);
  assert.equal(box.retry("no-such-id"), false);
  assert.equal(box.discard("no-such-id"), false);
});

test("retry on a waiting item sends it now instead of after its wait", async () => {
  const { box, sends, browser } = await ready();
  const { item } = await box.add("chat", { body: "a" }, { scope: "chat:1" });
  await settle();
  sends[0].reject(failure(500));
  await settle();
  assert.deepEqual(browser.timers.waits(), [2000]);
  assert.equal(box.retry(item.id), true);
  await settle();
  assert.equal(sends.length, 2);
  assert.equal(browser.timers.running(), 0);
});

test("one scope goes in order, one at a time; other scopes are not held back", async () => {
  const { box, sends, sent, wait } = await ready();
  await box.add("chat", { body: "a1" }, { scope: "chat:1" });
  await box.add("chat", { body: "a2" }, { scope: "chat:1" });
  await box.add("chat", { body: "b1" }, { scope: "chat:2" });
  await box.add("chat", { body: "a3" }, { scope: "chat:1" });
  await box.add("chat", { body: "b2" }, { scope: "chat:2" });
  await settle();
  // The first of each scope, side by side.
  assert.deepEqual(sends.map((send) => send.item.payload.body), ["a1", "b1"]);
  // chat:1 has no signal for a while; chat:2 carries on meanwhile.
  sends[0].reject(failure());
  sends[1].resolve("ok");
  await settle();
  assert.deepEqual(sends.map((send) => send.item.payload.body), ["a1", "b1", "b2"]);
  sends[2].resolve("ok");
  await settle();
  assert.deepEqual(states(box), ["a1:waiting", "a2:waiting", "a3:waiting"]);
  assert.equal(sends.length, 3);
  wait(2000);
  await settle();
  assert.equal(sends[3].item.payload.body, "a1");
  sends[3].resolve("ok");
  await settle();
  assert.equal(sends[4].item.payload.body, "a2");
  assert.equal(sends.length, 5);
  sends[4].resolve("ok");
  await settle();
  sends[5].resolve("ok");
  await settle();
  assert.deepEqual(sent.map((one) => one.item.payload.body), ["b1", "b2", "a1", "a2", "a3"]);
  assert.deepEqual(box.counts("chat:1"), { waiting: 0, sending: 0, failed: 0, total: 0 });
});

test("items added in the same millisecond keep their order across a restart", async () => {
  // A store that hands items back in the wrong order, as IndexedDB may (it sorts by id).
  const inner = memoryStore();
  const store = { ...inner, all: async () => (await inner.all()).reverse() };
  const first = await ready({ store, senders: {} });
  for (const body of ["one", "two", "three"]) await first.box.add("later", { body }, { scope: "chat:1" });
  assert.equal(new Set(first.box.getSnapshot().map((item) => item.createdAt)).size, 1);
  const second = await ready({ store });
  assert.deepEqual(states(second.box), ["one:waiting", "two:waiting", "three:waiting"]);
});

test("a kind with no sender yet waits, with no timer, until one is registered", async () => {
  const { box, sends, senders, browser } = await ready();
  await box.add("photo", { body: "p" }, { scope: "job:5" });
  await settle();
  assert.deepEqual(states(box), ["p:waiting"]);
  assert.equal(sends.length, 0);
  assert.equal(browser.timers.running(), 0);
  senders.photo = senders.chat;
  box.flush();
  await settle();
  assert.equal(sends.length, 1);
});

test("hidden: no timer runs; it flushes when the page shows and when the connection is back", async () => {
  const { box, sends, browser, wait, net, goOnline } = await ready();
  await box.add("chat", { body: "a" }, { scope: "chat:1" });
  await settle();
  sends[0].reject(failure());
  await settle();
  assert.equal(browser.timers.running(), 1);
  browser.hide();
  assert.equal(browser.timers.running(), 0);
  wait(120000);
  await settle();
  assert.equal(sends.length, 1);
  assert.equal(browser.timers.running(), 0);
  // Back on screen: sent at once, as its wait is long over.
  browser.show();
  await settle();
  assert.equal(sends.length, 2);

  // Still no signal, and the page goes away again while the retry waits.
  sends[1].reject(failure());
  await settle();
  browser.hide();
  browser.show();
  await settle();
  // The wait is not over, so showing the page only brings the timer back.
  assert.equal(sends.length, 2);
  assert.deepEqual(browser.timers.waits(), [5000]);
  // The connection coming back sends it now.
  goOnline();
  await settle();
  assert.equal(sends.length, 3);
  assert.equal(browser.timers.running(), 0);

  // The browser says there is no connection: nothing is tried and no timer runs.
  sends[2].reject(failure());
  await settle();
  net.online = false;
  box.flush();
  assert.equal(browser.timers.running(), 0);
  wait(120000);
  await box.add("chat", { body: "b" }, { scope: "chat:2" });
  await settle();
  assert.equal(sends.length, 3);
  assert.equal(browser.timers.running(), 0);
  goOnline();
  await settle();
  assert.deepEqual(sends.slice(3).map((send) => send.item.payload.body), ["a", "b"]);
});

test("started while hidden, with nothing waiting, or before start: no timers at all", async () => {
  const idle = await ready();
  assert.equal(idle.browser.timers.made, 0);
  assert.equal(idle.browser.doc.count(), 1);
  assert.equal(idle.browser.win.count(), 1);

  const hidden = await ready({ hidden: true });
  await hidden.box.add("chat", { body: "a" }, { scope: "chat:1" });
  await settle();
  // Adding sends right away even on a hidden page (there is signal); only waiting needs a timer.
  hidden.sends[0].reject(failure());
  await settle();
  assert.equal(hidden.browser.timers.made, 0);

  const idleBefore = setup({ start: false });
  assert.equal(idleBefore.browser.doc.count() + idleBefore.browser.win.count(), 0);
  const refused = await idleBefore.box.add("chat", { body: "a" }, { scope: "chat:1" });
  assert.equal(refused.item, null);
  assert.equal(typeof refused.error, "string");
  assert.deepEqual(await idleBefore.store.all(), []);
  idleBefore.box.flush();
  idleBefore.box.resume();
  idleBefore.box.stop();
  assert.equal(idleBefore.browser.timers.made, 0);
});

test("start twice keeps one set of listeners; stop removes them and the timer", async () => {
  const { box, sends, browser } = await ready();
  box.start("7");
  box.start(7);
  await settle();
  assert.equal(browser.doc.count(), 1);
  assert.equal(browser.win.count(), 1);
  await box.add("chat", { body: "a" }, { scope: "chat:1" });
  await settle();
  sends[0].reject(failure());
  await settle();
  assert.equal(browser.timers.running(), 1);
  box.stop();
  assert.equal(browser.timers.running(), 0);
  assert.equal(browser.doc.count() + browser.win.count(), 0);
  browser.show();
  browser.win.fire("online");
  await settle();
  assert.equal(sends.length, 1);
});

test("another person's items on the same phone are left alone", async () => {
  const store = memoryStore();
  const ana = await ready({ store, owner: "7", senders: {} });
  await ana.box.add("chat", { body: "from ana" }, { scope: "chat:1" });
  await settle();
  ana.box.stop();
  const anaSaved = await store.all();
  assert.equal(anaSaved.length, 1);
  assert.equal(anaSaved[0].owner, "7");

  // Ben signs in on the same phone and the same outbox.
  const ben = await ready({ store, owner: "8" });
  assert.deepEqual(ben.box.getSnapshot(), []);
  await ben.box.add("chat", { body: "from ben" }, { scope: "chat:1" });
  await settle();
  // Ana's older message in the same chat neither goes out nor holds Ben's back.
  assert.deepEqual(ben.sends.map((send) => send.item.payload.body), ["from ben"]);
  assert.deepEqual(states(ben.box), ["from ben:sending"]);
  assert.equal(ben.box.discard(anaSaved[0].id), false);
  assert.equal(ben.box.retry(anaSaved[0].id), false);
  ben.sends[0].resolve("ok");
  await settle();
  assert.deepEqual(await store.all(), anaSaved);

  // Switching person on one outbox: Ben's list goes, Ana's comes back and is sent as Ana.
  await ben.box.add("chat", { body: "ben again" }, { scope: "chat:1" });
  await settle();
  ben.box.start("7");
  assert.deepEqual(ben.box.getSnapshot(), []);
  await settle();
  assert.deepEqual(states(ben.box), ["from ana:sending"]);
  assert.equal(ben.sends[2].item.owner, "7");
  assert.equal((await store.all()).length, 2);
});

test("an answer from before a change of person does nothing to the new person's list", async () => {
  const store = memoryStore();
  const { box, sends, sent } = await ready({ store, owner: "7" });
  await box.add("chat", { body: "a" }, { scope: "chat:1" });
  await settle();
  box.start("8");
  await settle();
  await box.add("chat", { body: "b" }, { scope: "chat:1" });
  await settle();
  sends[0].reject(failure(401));
  await settle();
  assert.equal(box.isPaused(), false);
  assert.deepEqual(states(box), ["b:sending"]);
  assert.equal(sent.length, 0);
});

test("more than the cap is refused with words to show, not an error thrown", async () => {
  assert.equal(OUTBOX_MAX_ITEMS, 200);
  const { box, sends, store } = await ready({ maxItems: 3 });
  for (const body of ["a", "b", "c"]) await box.add("chat", { body }, { scope: "chat:1" });
  await settle();
  const refused = await box.add("chat", { body: "d" }, { scope: "chat:1" });
  assert.equal(refused.item, null);
  assert.match(refused.error, /waiting to send/);
  assert.equal(box.getSnapshot().length, 3);
  assert.equal((await store.all()).length, 3);
  // Room again once one has gone.
  sends[0].resolve("ok");
  await settle();
  const allowed = await box.add("chat", { body: "d" }, { scope: "chat:1" });
  assert.equal(allowed.error, null);
  assert.equal(box.getSnapshot().length, 3);
});

test("the snapshot is the same array until something changes", async () => {
  const { box, sends, seen, browser } = await ready();
  assert.equal(box.getSnapshot(), OUTBOX_EMPTY);
  assert.equal(seen.length, 0);
  await box.add("chat", { body: "a" }, { scope: "chat:1" });
  await settle();
  const sending = box.getSnapshot();
  assert.equal(box.getSnapshot(), sending);
  assert.ok(Object.isFrozen(sending));
  assert.ok(Object.isFrozen(sending[0]));
  const told = seen.length;
  // Things that change nothing leave it alone and tell nobody.
  box.flush();
  browser.hide();
  browser.show();
  browser.win.fire("online");
  box.counts();
  box.retry("no-such-id");
  await settle();
  assert.equal(box.getSnapshot(), sending);
  assert.equal(seen.length, told);
  sends[0].reject(failure());
  await settle();
  const waiting = box.getSnapshot();
  assert.notEqual(waiting, sending);
  assert.notEqual(waiting[0], sending[0]);
  assert.equal(sending[0].state, "sending", "an old snapshot is never changed in place");
  assert.equal(seen.length, told + 1);
  const stop = box.subscribe(() => assert.fail("unsubscribed listeners hear nothing"));
  stop();
  box.stop();
  assert.equal(box.getSnapshot(), OUTBOX_EMPTY);
});

test("a store that breaks never throws into the screen: items still send from memory", async () => {
  const store = {
    all: async () => {
      throw new Error("disk gone");
    },
    put: async () => {
      throw new Error("disk full");
    },
    remove: async () => {
      throw new Error("disk gone");
    },
  };
  const { box, sends, sent } = await ready({ store });
  const { item, error } = await box.add("chat", { body: "a" }, { scope: "chat:1" });
  assert.equal(error, null);
  await settle();
  assert.equal(sends[0].item.id, item.id);
  sends[0].resolve("ok");
  await settle();
  assert.equal(sent.length, 1);
  assert.deepEqual(box.getSnapshot(), []);
});

test("the store may be a promise of a store, and items added while it loads keep their place", async () => {
  const inner = memoryStore();
  await inner.put({ id: "old", kind: "chat", scope: "chat:1", owner: "7", payload: { body: "old" }, state: "waiting", tries: 2, createdAt: 5, seq: 5, error: null });
  let open;
  const store = new Promise((resolve) => (open = resolve));
  const { box, sends } = setup({ store });
  const adding = box.add("chat", { body: "new" }, { scope: "chat:1" });
  await settle();
  // Not sent ahead of what was saved earlier, which is not loaded yet.
  assert.equal(sends.length, 0);
  assert.deepEqual(states(box), ["new:waiting"]);
  open(inner);
  await adding;
  await settle();
  assert.deepEqual(states(box), ["old:sending", "new:waiting"]);
  assert.equal(sends.length, 1);
  assert.equal(sends[0].item.id, "old");
});

// A small IndexedDB: open with an upgrade the first time, one table keyed by keyPath, put,
// getAll and delete inside transactions that finish a moment later. Every database lives in
// `databases`, so a second open finds what the first one saved.
// - hangOpen: open never answers. log.hang = true: reads and writes never answer.
// - drop(): the browser closes every open connection under the app, as phones do to a page
//   left in the background. With { tell: true } it also says so (onclose).
function fakeIndexedDB({ failOpen = false, throwOnOpen = false, hangOpen = false } = {}) {
  const databases = new Map();
  const log = { opens: 0, upgrades: 0, failWrites: false, hang: false };
  const connections = [];
  const later = (run) => queueMicrotask(run);

  function connection(tables) {
    return {
      closed: false,
      objectStoreNames: { contains: (name) => tables.has(name) },
      createObjectStore(name, { keyPath }) {
        tables.set(name, { keyPath, rows: new Map() });
      },
      close() {
        this.closed = true;
      },
      transaction(name, mode) {
        if (this.closed) throw new Error("InvalidStateError: the connection is closed");
        if (!tables.has(name)) throw new Error(`No table ${name}`);
        const table = tables.get(name);
        const transaction = { mode, error: null };
        function request(work) {
          const made = { result: undefined, error: null };
          later(() => {
            if (log.hang) return;
            if (mode === "readwrite" && log.failWrites) {
              transaction.error = new Error("QuotaExceededError");
              transaction.onabort?.();
              return;
            }
            made.result = work();
            made.onsuccess?.();
            later(() => transaction.oncomplete?.());
          });
          return made;
        }
        transaction.objectStore = () => ({
          put(row) {
            if (mode !== "readwrite") throw new Error("read only");
            // As the browser does: what is saved is a copy, and something that cannot be
            // copied is refused on the spot.
            const copy = structuredClone(row);
            return request(() => {
              table.rows.set(copy[table.keyPath], copy);
              return copy[table.keyPath];
            });
          },
          delete(key) {
            if (mode !== "readwrite") throw new Error("read only");
            return request(() => void table.rows.delete(key));
          },
          getAll() {
            // In key order, as the browser does.
            return request(() =>
              [...table.rows.keys()].sort().map((key) => structuredClone(table.rows.get(key))),
            );
          },
        });
        return transaction;
      },
    };
  }

  return {
    databases,
    log,
    drop({ tell = false } = {}) {
      for (const open of connections.splice(0)) {
        open.closed = true;
        if (tell) open.onclose?.();
      }
    },
    open(name, version) {
      if (throwOnOpen) throw new Error("SecurityError");
      const request = { result: undefined, error: null };
      later(() => {
        if (hangOpen) return;
        if (failOpen) {
          request.error = new Error("InvalidStateError");
          request.onerror?.();
          return;
        }
        log.opens += 1;
        log.version = version;
        const isNew = !databases.has(name);
        if (isNew) databases.set(name, new Map());
        request.result = connection(databases.get(name));
        connections.push(request.result);
        if (isNew) {
          log.upgrades += 1;
          request.onupgradeneeded?.();
        }
        request.onsuccess?.();
      });
      return request;
    },
  };
}

test("the IndexedDB store: opens once, makes its table, saves, lists and removes", async () => {
  const indexedDB = fakeIndexedDB();
  const store = idbStore({ indexedDB });
  assert.equal(indexedDB.log.opens, 0, "nothing is opened until it is used");
  assert.equal(await store.open(), true);
  assert.deepEqual([...indexedDB.databases.keys()], [OUTBOX_DB]);
  assert.equal(OUTBOX_DB, "capleki-outbox");
  assert.equal(indexedDB.databases.get(OUTBOX_DB).get("items").keyPath, "id");
  assert.deepEqual(await store.all(), []);

  const photo = new Blob(["jpeg bytes"], { type: "image/jpeg" });
  assert.equal(await store.put({ id: "b", owner: "7", payload: { body: "second" } }), true);
  assert.equal(await store.put({ id: "a", owner: "7", payload: { body: "first", photo } }), true);
  assert.equal(await store.put({ id: "b", owner: "7", payload: { body: "second, changed" } }), true);
  const all = await store.all();
  assert.deepEqual(all.map((item) => item.id), ["a", "b"]);
  assert.equal(all[1].payload.body, "second, changed");
  // A photo comes back as a photo.
  assert.ok(all[0].payload.photo instanceof Blob);
  assert.equal(await all[0].payload.photo.text(), "jpeg bytes");

  assert.equal(await store.remove("a"), true);
  assert.equal(await store.remove("never-there"), true);
  assert.deepEqual((await store.all()).map((item) => item.id), ["b"]);
  assert.equal(indexedDB.log.opens, 1);
  assert.equal(indexedDB.log.upgrades, 1);
  assert.equal(indexedDB.log.version, 1);

  // A second store on the same database (a reload) finds it, with no second upgrade.
  const again = idbStore({ indexedDB });
  assert.deepEqual((await again.all()).map((item) => item.id), ["b"]);
  assert.equal(indexedDB.log.upgrades, 1);
  // Another name is another database.
  assert.deepEqual(await idbStore({ indexedDB, name: "other" }).all(), []);
});

test("the IndexedDB store never throws: a failure answers false or nothing", async () => {
  const indexedDB = fakeIndexedDB();
  const store = idbStore({ indexedDB });
  await store.put({ id: "a" });
  indexedDB.log.failWrites = true;
  assert.equal(await store.put({ id: "b" }), false);
  assert.equal(await store.remove("a"), false);
  assert.deepEqual((await store.all()).map((item) => item.id), ["a"]);
  // Something that cannot be saved at all (a function) is a false, not a throw.
  indexedDB.log.failWrites = false;
  assert.equal(await store.put({ id: "c", run() {} }), false);

  for (const broken of [fakeIndexedDB({ failOpen: true }), fakeIndexedDB({ throwOnOpen: true }), null]) {
    const dead = idbStore({ indexedDB: broken });
    assert.equal(await dead.open(), false);
    assert.deepEqual(await dead.all(), []);
    assert.equal(await dead.put({ id: "a" }), false);
    assert.equal(await dead.remove("a"), false);
  }

  // A database that would not open the first time is tried again on the next call.
  const flaky = fakeIndexedDB({ failOpen: true });
  const patient = idbStore({ indexedDB: flaky });
  assert.equal(await patient.open(), false);
  const working = fakeIndexedDB();
  flaky.open = working.open;
  assert.equal(await patient.put({ id: "a" }), true);
});

test("openStore picks IndexedDB, and falls back to memory when it will not open", async () => {
  const indexedDB = fakeIndexedDB();
  const store = await openStore({ indexedDB });
  assert.equal(store.kind, "indexeddb");
  await store.put({ id: "a" });
  assert.equal(indexedDB.databases.get(OUTBOX_DB).get("items").rows.size, 1);

  for (const broken of [fakeIndexedDB({ failOpen: true }), fakeIndexedDB({ throwOnOpen: true }), null, undefined]) {
    const fallback = await openStore({ indexedDB: broken });
    assert.equal(fallback.kind, "memory");
    assert.equal(await fallback.put({ id: "a", payload: 1 }), true);
    assert.deepEqual(await fallback.all(), [{ id: "a", payload: 1 }]);
    assert.equal(await fallback.remove("a"), true);
    assert.deepEqual(await fallback.all(), []);
  }

  // Where even asking for indexedDB throws (some private windows), there is none.
  const locked = Object.defineProperty({}, "indexedDB", {
    get() {
      throw new Error("SecurityError");
    },
  });
  assert.equal(browserIndexedDB(locked), null);
  assert.equal(browserIndexedDB({}), null);
  assert.equal(browserIndexedDB({ indexedDB }), indexedDB);
});

test("an outbox on the IndexedDB store survives a restart, photo and all", async () => {
  const indexedDB = fakeIndexedDB();
  const first = await ready({ store: openStore({ indexedDB }) });
  const photo = new Blob(["jpeg bytes"], { type: "image/jpeg" });
  const { item } = await first.box.add("note", { body: "with photo", photo }, { scope: "job:5" });
  await settle();
  assert.equal(first.sends.length, 1);

  const second = await ready({ store: openStore({ indexedDB }) });
  await settle();
  assert.equal(second.sends.length, 1);
  assert.equal(second.sends[0].item.id, item.id);
  assert.equal(await second.sends[0].item.payload.photo.text(), "jpeg bytes");
  second.sends[0].resolve("ok");
  await settle();
  await settle();
  assert.equal(indexedDB.databases.get(OUTBOX_DB).get("items").rows.size, 0);
});

test("nothing is sent while someone else is signed in than the person it was started for", async () => {
  let signedIn = "7";
  const { box, sends, browser, net, goOnline } = await ready({ online: false, currentOwner: () => signedIn });
  await box.add("chat", { body: "from ana" }, { scope: "chat:1" });
  await settle();
  // Ana signed out and Ben signed in, and nobody told the outbox. Then signal comes back.
  signedIn = "8";
  goOnline();
  browser.hide();
  browser.show();
  box.flush();
  await settle();
  assert.equal(sends.length, 0);
  assert.equal(browser.timers.running(), 0);
  assert.deepEqual(states(box), ["from ana:waiting"]);
  // A check that breaks counts as "not the right person".
  signedIn = "7";
  const broken = await ready({
    currentOwner: () => {
      throw new Error("no idea");
    },
  });
  await broken.box.add("chat", { body: "a" }, { scope: "chat:1" });
  await settle();
  assert.equal(broken.sends.length, 0);
  // Ana is back: it goes out as hers.
  assert.equal(net.online, true);
  box.flush();
  await settle();
  assert.equal(sends.length, 1);
  assert.equal(sends[0].item.owner, "7");
});

test("the outbox changes hands on sign-out and sign-in, also with no outbox screen open", async () => {
  const store = loggingStore([]);
  const made = setup({ store, start: false, online: false, currentOwner: () => owner.current() });
  const { box, sends, browser, goOnline } = made;
  const calls = [];
  const owner = createOutboxOwner({
    start(who) {
      calls.push(`start ${who}`);
      box.start(who);
    },
    stop() {
      calls.push("stop");
      box.stop();
    },
  });
  // What the always-mounted part of the app knows about who is signed in.
  let shell = "7";
  const onShell = owner.follow(() => shell);
  assert.equal(owner.current(), null);
  onShell();
  assert.deepEqual(calls, [], "no change, nothing to do");

  // Ana opens a chat with no signal and types.
  owner.set("7");
  owner.set("7");
  await settle();
  assert.deepEqual(calls, ["start 7"]);
  await box.add("chat", { body: "from ana" }, { scope: "chat:1" });
  await settle();
  // She leaves the chat (no outbox screen is mounted any more) and signs out.
  shell = null;
  onShell();
  onShell();
  assert.deepEqual(calls, ["start 7", "stop"]);
  assert.equal(owner.current(), null);
  assert.equal(browser.doc.count() + browser.win.count(), 0);
  // Ben signs in on the same phone without a reload and never opens a chat. Signal returns.
  shell = "8";
  onShell();
  await settle();
  assert.deepEqual(calls, ["start 7", "stop", "start 8"]);
  goOnline();
  await settle();
  assert.equal(sends.length, 0, "Ana's message is not sent under Ben's login");
  assert.deepEqual(box.getSnapshot(), []);
  assert.equal((await store.inner.all())[0].owner, "7");
  await box.add("chat", { body: "from ben" }, { scope: "chat:1" });
  await settle();
  assert.deepEqual(sends.map((send) => `${send.item.owner}:${send.item.payload.body}`), ["8:from ben"]);
  // undefined counts as nobody.
  owner.set(undefined);
  assert.equal(owner.current(), null);
});

test("a send that never answers is given up on after a minute and tried again", async () => {
  assert.equal(OUTBOX_SEND_TIMEOUT_MS, 60000);
  const { box, sends, sent, browser, wait } = await ready({ sendTimeoutMs: OUTBOX_SEND_TIMEOUT_MS });
  const { item } = await box.add("chat", { body: "a" }, { scope: "chat:1" });
  await box.add("chat", { body: "b" }, { scope: "chat:1" });
  await settle();
  assert.equal(sends.length, 1);
  assert.deepEqual(browser.timers.waits(), [60000]);
  wait(59999);
  await settle();
  assert.deepEqual(states(box), ["a:sending", "b:waiting"]);
  assert.equal(box.retry(item.id), false);
  wait(1);
  await settle();
  // Back to waiting, like any send with no answer, and no longer stuck.
  assert.deepEqual(states(box), ["a:waiting", "b:waiting"]);
  assert.equal(box.getSnapshot()[0].tries, 1);
  assert.deepEqual(browser.timers.waits(), [2000]);
  assert.equal(sends.length, 1);
  wait(2000);
  await settle();
  assert.equal(sends.length, 2);
  assert.equal(sends[1].item.id, item.id);
  // The first request answers after all: it was sent. Told once, and the next one goes.
  sends[0].resolve({ id: 99 });
  await settle();
  assert.equal(sent.length, 1);
  assert.equal(sent[0].item.id, item.id);
  assert.deepEqual(states(box), ["b:sending"]);
  assert.equal(sends[2].item.payload.body, "b");
  // The second try's answer, whatever it is, changes nothing now.
  sends[1].reject(failure(401));
  await settle();
  assert.equal(box.isPaused(), false);
  assert.equal(sent.length, 1);
  assert.deepEqual(states(box), ["b:sending"]);
});

test("a send given up on can be discarded, and a late failure from it is ignored", async () => {
  const { box, sends, sent, wait, store } = await ready({ sendTimeoutMs: 30000 });
  const { item } = await box.add("chat", { body: "a" }, { scope: "chat:1" });
  await box.add("chat", { body: "b" }, { scope: "chat:1" });
  await settle();
  assert.equal(box.discard(item.id), false);
  wait(30000);
  await settle();
  sends[0].reject(failure(400));
  await settle();
  assert.deepEqual(states(box), ["a:waiting", "b:waiting"]);
  assert.equal(box.discard(item.id), true);
  await settle();
  assert.deepEqual(states(box), ["b:sending"]);
  sends[1].resolve("ok");
  await settle();
  assert.equal(sent.length, 1);
  assert.deepEqual(await store.all(), []);
});

test("hidden: no timer waits for an answer; an overdue send is given up on when the page shows", async () => {
  const { box, sends, browser, clock } = await ready({ sendTimeoutMs: 60000 });
  await box.add("chat", { body: "a" }, { scope: "chat:1" });
  await settle();
  assert.equal(browser.timers.running(), 1);
  browser.hide();
  assert.equal(browser.timers.running(), 0);
  clock.time += 60000;
  browser.show();
  await settle();
  assert.deepEqual(states(box), ["a:waiting"]);
  assert.deepEqual(browser.timers.waits(), [2000]);
  assert.equal(sends.length, 1);
});

test("stop then start for the same person never sends an item that is still on its way", async () => {
  const store = loggingStore([]);
  const { box, sends, sent } = await ready({ store });
  const { item } = await box.add("chat", { body: "a" }, { scope: "chat:1" });
  await box.add("chat", { body: "b" }, { scope: "chat:1" });
  await settle();
  assert.equal(sends.length, 1);
  box.stop();
  box.start("7");
  await settle();
  box.flush();
  await settle();
  assert.equal(sends.length, 1, "the first request is still open");
  assert.deepEqual(states(box), ["a:waiting", "b:waiting"]);
  // The old request says it was sent: the item leaves the new list, told once.
  sends[0].resolve({ id: 99 });
  await settle();
  assert.equal(sent.length, 1);
  assert.equal(sent[0].item.id, item.id);
  assert.deepEqual(states(box), ["b:sending"]);
  assert.deepEqual((await store.inner.all()).map((saved) => saved.payload.body), ["b"]);

  // The old request fails instead, even with "not signed in" from the old session: the
  // item is simply sent again, and the new session is not stopped by it.
  box.stop();
  box.start("7");
  await settle();
  assert.equal(sends.length, 2);
  sends[1].reject(failure(401));
  await settle();
  assert.equal(box.isPaused(), false);
  assert.equal(sends.length, 3);
  assert.equal(sends[2].item.id, sends[1].item.id);
});

test("an old request that never answers holds its item back only for the time limit", async () => {
  const { box, sends, wait } = await ready({ sendTimeoutMs: 60000 });
  await box.add("chat", { body: "a" }, { scope: "chat:1" });
  await settle();
  box.stop();
  box.start("7");
  await settle();
  assert.equal(sends.length, 1);
  wait(60000);
  await settle();
  assert.equal(sends.length, 2);
  assert.equal(sends[1].item.id, sends[0].item.id);
});

test("an item says whether the phone kept it, and the outbox whether it keeps things at all", async () => {
  // A store that works.
  const kept = await ready({ store: loggingStore([]) });
  const first = await kept.box.add("chat", { body: "a" }, { scope: "chat:1" });
  assert.equal(first.item.saved, true);
  assert.equal(kept.box.getSnapshot()[0].saved, true);
  assert.equal(kept.box.isDurable(), true);

  // Memory only (a private window): shown and sent, but not kept.
  const memory = await ready();
  const second = await memory.box.add("chat", { body: "a" }, { scope: "chat:1" });
  assert.equal(second.error, null);
  assert.equal(second.item.saved, false);
  assert.equal(memory.box.isDurable(), false);

  // A disk that is full, or a database the browser closed.
  let works = false;
  const inner = memoryStore();
  const store = { kind: "indexeddb", all: () => inner.all(), put: async (item) => works && inner.put(item), remove: (id) => inner.remove(id) };
  const { box, sends, seen } = await ready({ store });
  const third = await box.add("chat", { body: "a" }, { scope: "chat:1" });
  assert.equal(third.error, null);
  assert.equal(third.item.saved, false);
  assert.equal(box.getSnapshot()[0].saved, false);
  assert.equal(box.isDurable(), false);
  await settle();
  assert.equal(sends.length, 1, "it is still sent");
  // The store works again: the next failed try also saves it, and readers are told.
  works = true;
  const told = seen.length;
  sends[0].reject(failure());
  await settle();
  assert.equal(box.getSnapshot()[0].saved, true);
  assert.equal(box.isDurable(), true);
  assert.ok(seen.length > told);
  assert.equal((await inner.all()).length, 1);
  // Saved items come back from the store marked as saved.
  const again = await ready({ store });
  assert.equal(again.box.getSnapshot()[0].saved, true);
});

test("two tabs: what one tab discards the other does not send", async () => {
  const store = loggingStore([]);
  const tabA = await ready({ store, online: false });
  const { item } = await tabA.box.add("chat", { body: "x" }, { scope: "chat:1" });
  const tabB = await ready({ store, online: false });
  assert.deepEqual(states(tabB.box), ["x:waiting"]);
  assert.equal(tabA.box.discard(item.id), true);
  await settle();
  tabB.goOnline();
  await settle();
  assert.equal(tabB.sends.length, 0);
  assert.deepEqual(tabB.box.getSnapshot(), []);
  assert.equal(tabB.sent.length, 0);
});

test("two tabs: an item added in one keeps its place in line in the other", async () => {
  const store = loggingStore([]);
  const tabB = await ready({ store });
  const tabA = await ready({ store });
  await tabA.box.add("chat", { body: "first" }, { scope: "chat:1" });
  await settle();
  tabA.sends[0].reject(failure());
  await settle();
  // Tab A is waiting to try "first" again. Tab B, which never heard of it, gets "second".
  tabB.clock.time += 500;
  await tabB.box.add("chat", { body: "second" }, { scope: "chat:1" });
  await settle();
  assert.deepEqual(states(tabB.box), ["first:sending", "second:waiting"]);
  assert.deepEqual(tabB.sends.map((send) => send.item.payload.body), ["first"]);
  tabB.sends[0].resolve("ok");
  await settle();
  assert.deepEqual(tabB.sends.map((send) => send.item.payload.body), ["first", "second"]);
  // Tab A's wait is over: "first" is gone from the store, so it is not sent again. What
  // it finds instead is "second", which both tabs may now send: the client key makes that
  // one message on the server.
  tabA.wait(2000);
  await settle();
  assert.deepEqual(tabA.sends.map((send) => send.item.payload.body), ["first", "second"]);
  assert.deepEqual(states(tabA.box), ["second:sending"]);
  assert.equal(tabA.sends[1].item.id, tabB.sends[1].item.id);
  tabB.sends[1].resolve("ok");
  tabA.sends[1].resolve("ok");
  await settle();
  assert.deepEqual(tabA.box.getSnapshot(), []);
  assert.deepEqual(tabB.box.getSnapshot(), []);
  assert.deepEqual(await store.inner.all(), []);

  // Showing a tab is enough to catch up with what the other one sent meanwhile.
  tabA.net.online = false;
  await tabA.box.add("chat", { body: "third" }, { scope: "chat:1" });
  tabB.browser.hide();
  tabB.browser.show();
  await settle();
  tabB.sends[2].resolve("ok");
  await settle();
  tabA.browser.hide();
  tabA.browser.show();
  tabA.goOnline();
  await settle();
  assert.deepEqual(tabA.box.getSnapshot(), []);
  assert.equal(tabA.sends.length, 2);
});

test("two tabs: retry in a tab that is behind does not bring a discarded item back", async () => {
  const log = [];
  const store = loggingStore(log);
  const tabA = await ready({ store });
  const { item } = await tabA.box.add("chat", { body: "x" }, { scope: "chat:1" });
  await settle();
  tabA.sends[0].reject(failure(400));
  await settle();
  const tabB = await ready({ store });
  assert.deepEqual(states(tabB.box), ["x:failed"]);
  tabA.box.discard(item.id);
  await settle();
  log.length = 0;
  assert.equal(tabB.box.retry(item.id), true);
  await settle();
  assert.equal(tabB.sends.length, 0);
  assert.deepEqual(tabB.box.getSnapshot(), []);
  assert.deepEqual(log, []);
  assert.deepEqual(await store.inner.all(), []);

  // Where it was not discarded, retry does put the saved copy right before sending.
  const { item: kept } = await tabA.box.add("chat", { body: "y" }, { scope: "chat:2" });
  await settle();
  tabA.sends[1].reject(failure(400));
  await settle();
  log.length = 0;
  tabA.box.retry(kept.id);
  await settle();
  assert.deepEqual(log, [`put ${kept.id} waiting`]);
  assert.equal(tabA.sends.length, 3);
});

test("reading the store again never drops what is unsaved, mid-send, or just sent here", async () => {
  // A store that cannot be read says nothing about what is in it.
  let readable = true;
  const inner = memoryStore();
  const store = {
    all: () => inner.all(),
    read: async () => (readable ? inner.all() : null),
    put: (item) => inner.put(item),
    remove: (id) => inner.remove(id),
  };
  const { box, sends, sent, browser, goOnline } = await ready({ store });
  await box.add("chat", { body: "a" }, { scope: "chat:1" });
  await box.add("chat", { body: "b" }, { scope: "chat:1" });
  await settle();
  readable = false;
  browser.hide();
  browser.show();
  goOnline();
  await settle();
  assert.deepEqual(states(box), ["a:sending", "b:waiting"]);
  readable = true;
  // Sent here: taken out of the store, and a fresh read does not bring it back.
  sends[0].resolve("ok");
  browser.hide();
  browser.show();
  await settle();
  assert.deepEqual(states(box), ["b:sending"]);
  assert.equal(sent.length, 1);
  assert.equal(sends.length, 2);

  // Memory only: nothing is ever "missing from the store".
  const memory = await ready({ online: false });
  await memory.box.add("chat", { body: "a" }, { scope: "chat:1" });
  memory.goOnline();
  await settle();
  assert.equal(memory.sends.length, 1);
});

test("the IndexedDB store opens again after the browser closes the connection", async () => {
  const indexedDB = fakeIndexedDB();
  const store = idbStore({ indexedDB });
  assert.equal(await store.put({ id: "a" }), true);
  // Closed without a word: found out on the next call, which is tried on a fresh connection.
  indexedDB.drop();
  assert.equal(await store.put({ id: "b" }), true);
  assert.equal(indexedDB.log.opens, 2);
  assert.equal(await store.remove("a"), true);
  // Closed with a word (onclose): the next call opens a new one straight away.
  indexedDB.drop({ tell: true });
  assert.deepEqual((await store.read()).map((item) => item.id), ["b"]);
  assert.equal(indexedDB.log.opens, 3);
  indexedDB.drop();
  assert.deepEqual((await store.all()).map((item) => item.id), ["b"]);
  assert.equal(indexedDB.log.opens, 4);

  // So an outbox on it keeps saving what is typed after the phone was locked for a while.
  const { box } = await ready({ store });
  indexedDB.drop();
  const { item } = await box.add("chat", { body: "typed later" }, { scope: "chat:1" });
  assert.equal(item.saved, true);
  assert.equal(indexedDB.databases.get(OUTBOX_DB).get("items").rows.has(item.id), true);
});

test("the IndexedDB store tells an empty store from one it cannot read", async () => {
  const indexedDB = fakeIndexedDB();
  const store = idbStore({ indexedDB });
  assert.deepEqual(await store.read(), []);
  const dead = idbStore({ indexedDB: fakeIndexedDB({ failOpen: true }) });
  assert.equal(await dead.read(), null);
  assert.deepEqual(await dead.all(), []);
  assert.deepEqual(await memoryStore().read(), []);
});

test("a database that never answers is not waited for: memory is used, and calls give up", async () => {
  const browser = fakeBrowser();
  const timers = { setTimer: browser.poller.setTimer, clearTimer: browser.poller.clearTimer };
  const opening = openStore({ indexedDB: fakeIndexedDB({ hangOpen: true }), waitMs: 3000, ...timers });
  await settle();
  assert.deepEqual(browser.timers.waits(), [3000]);
  browser.timers.tick();
  assert.equal((await opening).kind, "memory");

  // One that opens answers in time, and its timer is cleared.
  const indexedDB = fakeIndexedDB();
  const store = await openStore({ indexedDB, ...timers });
  assert.equal(store.kind, "indexeddb");
  assert.equal(await store.put({ id: "a" }), true);
  assert.equal(browser.timers.running(), 1, "only the timer of the open that hung is left");

  // A write that hangs answers false, and the next call uses a fresh connection.
  indexedDB.log.hang = true;
  const writing = store.put({ id: "b" });
  await settle();
  browser.timers.tick();
  assert.equal(await writing, false);
  const reading = store.read();
  await settle();
  browser.timers.tick();
  assert.equal(await reading, null);
  indexedDB.log.hang = false;
  assert.equal(await store.put({ id: "b" }), true);
  assert.equal(indexedDB.log.opens, 3);
});

test("an outbox whose store never arrives carries on in memory", async () => {
  const { box, sends, browser } = setup({ store: new Promise(() => {}), storeWaitMs: 5000 });
  const adding = box.add("chat", { body: "a" }, { scope: "chat:1" });
  await settle();
  assert.equal(sends.length, 0);
  assert.deepEqual(browser.timers.waits(), [5000]);
  browser.timers.tick();
  const { item, error } = await adding;
  await settle();
  assert.equal(error, null);
  assert.equal(item.saved, false);
  assert.equal(box.isDurable(), false);
  assert.equal(sends.length, 1);
  // A store that fails to open is the same, at once.
  const failed = setup({ store: Promise.reject(new Error("no disk")) });
  await failed.box.add("chat", { body: "a" }, { scope: "chat:1" });
  await settle();
  assert.equal(failed.sends.length, 1);
  assert.equal(failed.browser.timers.running(), 0);
});

test("the outbox files set no repeating timers and touch no browser objects when loaded", () => {
  for (const path of ["src/utils/outbox.js", "src/utils/outboxStore.js"]) {
    const source = code(path);
    assert.doesNotMatch(source, /setInterval/, path);
    assert.doesNotMatch(source, /localStorage|sessionStorage/, path);
  }
  // The timers it does set are one-shot, and passed in.
  assert.match(code("src/utils/outbox.js"), /setTimer = setTimeout/);
  const hooks = code("src/hooks.js");
  assert.doesNotMatch(hooks, /setInterval/);
  assert.match(hooks, /export function useOutboxItems\(scope\)/);
  assert.match(hooks, /export function registerSender\(kind, send\)/);
  // The shared outbox follows who is signed in without any outbox screen open, and asks
  // before every send.
  assert.match(hooks, /whatsNewStore\.subscribe\(outboxOwner\.follow\(/);
  assert.match(hooks, /currentOwner: outboxOwner\.current/);
});

let site;

before(async () => {
  site = await startVite();
});

after(async () => {
  await site?.close();
});

test("useOutboxItems draws as empty on the server and opens nothing there", async () => {
  const hooks = await site.load("/src/hooks.js");
  function Waiting() {
    const items = hooks.useOutboxItems("chat:42");
    return h("p", null, `${items.length} waiting`);
  }
  const html = await site.render(h(Waiting), { auth: { user: { id: 7 }, loading: false } });
  assert.equal(words(html), "0 waiting");
  // A sender can be registered before the outbox exists, and taken away again.
  const send = async () => "ok";
  const remove = hooks.registerSender("chat", send);
  assert.equal(typeof remove, "function");
  remove();
  assert.equal(typeof hooks.getOutbox, "function");
  assert.equal(typeof hooks.useOutboxOwner, "function");
});
