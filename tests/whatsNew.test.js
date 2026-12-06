// Run with: npm test (node's built-in test runner; no extra dependencies).
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { createElement as h } from "react";
import { createPoller } from "../src/utils/polling.js";
import {
  WHATS_NEW_EMPTY,
  WHATS_NEW_MS,
  WHATS_NEW_PATH,
  accessChanged,
  askWhatsNew,
  createOnce,
  createWhatsNewStore,
  whatsNewFrom,
  whatsNewIdentity,
} from "../src/utils/whatsNew.js";
import { fakeBrowser } from "./pollingFakes.js";
import { code, startVite, words } from "./ssr.js";

// Let every queued promise step run.
async function settle() {
  for (let turn = 0; turn < 10; turn += 1) await Promise.resolve();
}

function answer(unread, entry = null) {
  return { requests: { unread }, clock: { entry } };
}

// A store on a pretend page. Each request waits in `asks` until the test answers it with
// asks[i].resolve(...) or asks[i].reject(...).
function setup(options = {}) {
  const browser = fakeBrowser(options);
  const asks = [];
  const load = () => new Promise((resolve, reject) => asks.push({ resolve, reject }));
  const store = createWhatsNewStore({
    load,
    makePoller: (given) => createPoller({ ...given, ...browser.poller }),
  });
  const seen = [];
  const listen = () => store.subscribe(() => seen.push(store.getSnapshot()));
  return { browser, asks, store, seen, listen };
}

test("who the numbers belong to: the person's row in this company, or a support view of it", () => {
  assert.equal(whatsNewIdentity(null), null);
  assert.equal(whatsNewIdentity(undefined), null);
  assert.equal(whatsNewIdentity({ id: 7 }), "7");
  assert.notEqual(whatsNewIdentity({ id: 7 }), whatsNewIdentity({ id: 8 }));
  assert.equal(whatsNewIdentity({ id: 7, support_view: { until: "2026-12-07" } }), "7:support");
});

test("an answer always has every part; a broken one reads as nothing new", () => {
  assert.deepEqual(whatsNewFrom(answer(3)), answer(3));
  assert.deepEqual(whatsNewFrom({ requests: { unread: 2 } }), answer(2));
  assert.deepEqual(whatsNewFrom({ ...answer(1), chat: { unread: 4 } }).chat, { unread: 4 });
  for (const broken of [null, undefined, "", "<html>", 5]) assert.deepEqual(whatsNewFrom(broken), WHATS_NEW_EMPTY);
  assert.deepEqual(whatsNewFrom({ requests: null, clock: null }), WHATS_NEW_EMPTY);
  assert.deepEqual(whatsNewFrom({ requests: 4, clock: "x" }), WHATS_NEW_EMPTY);
  assert.equal(WHATS_NEW_MS, 60000);
});

test("nothing is asked until someone is signed in and someone is reading", async () => {
  const { browser, asks, store, listen } = setup();
  assert.deepEqual(store.getSnapshot(), { who: null, data: WHATS_NEW_EMPTY });
  // Signed in, nobody reading.
  store.setIdentity("1");
  await settle();
  assert.equal(asks.length, 0);
  assert.equal(browser.timers.running(), 0);
  // Reading, nobody signed in.
  store.setIdentity(null);
  const stop = listen();
  await settle();
  assert.equal(asks.length, 0);
  assert.equal(browser.timers.running(), 0);
  // Both: one request at once and one timer, every minute.
  store.setIdentity("1");
  await settle();
  assert.equal(asks.length, 1);
  assert.deepEqual(browser.timers.waits(), [60000]);
  // The last reader leaves: the timer and the listeners go.
  stop();
  assert.equal(browser.timers.running(), 0);
  assert.equal(browser.doc.count() + browser.win.count(), 0);
});

test("many readers share one request and one timer", async () => {
  const { browser, asks, store, seen, listen } = setup();
  store.setIdentity("1");
  const stops = [listen(), listen(), listen()];
  // Each also asks for a refresh as it mounts, on the same page.
  store.touch("/dashboard");
  store.touch("/dashboard");
  store.refresh();
  await settle();
  assert.equal(asks.length, 1);
  assert.equal(browser.timers.running(), 1);
  asks[0].resolve(answer(2, { id: 9, job_id: 4 }));
  await settle();
  assert.deepEqual(store.getSnapshot(), { who: "1", data: answer(2, { id: 9, job_id: 4 }) });
  assert.equal(seen.length, 3);
  // One reader leaving keeps the poll going for the rest.
  stops[0]();
  assert.equal(browser.timers.running(), 1);
  browser.timers.tick();
  await settle();
  assert.equal(asks.length, 2);
});

test("the same answer again tells no one: readers are not redrawn every minute", async () => {
  const { browser, asks, store, seen, listen } = setup();
  store.setIdentity("1");
  listen();
  await settle();
  asks[0].resolve(answer(2));
  await settle();
  const first = store.getSnapshot();
  browser.timers.tick();
  await settle();
  asks[1].resolve(answer(2));
  await settle();
  assert.equal(store.getSnapshot(), first);
  assert.equal(seen.length, 1);
});

test("touch asks again only when the page changes", async () => {
  const { asks, store, listen } = setup();
  store.setIdentity("1");
  listen();
  store.touch("/dashboard");
  await settle();
  assert.equal(asks.length, 1);
  store.touch("/dashboard");
  await settle();
  assert.equal(asks.length, 1);
  store.touch("/clients");
  await settle();
  assert.equal(asks.length, 2);
});

test("nothing is asked while the page is hidden; it asks at once when shown or back online", async () => {
  const { browser, asks, store, listen } = setup({ hidden: true });
  store.setIdentity("1");
  listen();
  store.refresh();
  store.touch("/jobs");
  await settle();
  assert.equal(asks.length, 0);
  assert.equal(browser.timers.running(), 0);
  browser.show();
  await settle();
  assert.equal(asks.length, 1);
  assert.equal(browser.timers.running(), 1);
  browser.hide();
  assert.equal(browser.timers.running(), 0);
  browser.show();
  browser.win.fire("online");
  await settle();
  assert.equal(asks.length, 2);
  assert.equal(browser.timers.running(), 1);
});

test("a failed request keeps the last values and the poll carries on", async () => {
  const { browser, asks, store, listen } = setup();
  store.setIdentity("1");
  listen();
  await settle();
  asks[0].resolve(answer(4, { id: 1 }));
  await settle();
  store.refresh();
  await settle();
  const offline = new TypeError("Failed to fetch");
  asks[1].reject(offline);
  await settle();
  assert.deepEqual(store.getSnapshot().data, answer(4, { id: 1 }));
  store.refresh();
  await settle();
  asks[2].reject(Object.assign(new Error("Unauthorized"), { status: 401 }));
  await settle();
  assert.deepEqual(store.getSnapshot().data, answer(4, { id: 1 }));
  browser.timers.tick();
  await settle();
  asks[3].resolve(answer(5));
  await settle();
  assert.deepEqual(store.getSnapshot().data, answer(5));
});

test("a load that throws outright is swallowed too", async () => {
  const browser = fakeBrowser();
  const store = createWhatsNewStore({
    load: () => {
      throw new Error("boom");
    },
    makePoller: (given) => createPoller({ ...given, ...browser.poller }),
  });
  store.setIdentity("1");
  store.subscribe(() => {});
  await settle();
  assert.deepEqual(store.getSnapshot(), { who: "1", data: WHATS_NEW_EMPTY });
});

test("a late answer never replaces a newer one", async () => {
  const { asks, store, listen } = setup();
  store.setIdentity("1");
  listen();
  await settle();
  store.refresh();
  await settle();
  assert.equal(asks.length, 2);
  asks[1].resolve(answer(1));
  await settle();
  asks[0].resolve(answer(9));
  await settle();
  assert.deepEqual(store.getSnapshot().data, answer(1));
});

test("a value set by hand shows at once and is not undone by an older answer", async () => {
  const { asks, store, seen, listen } = setup();
  store.setIdentity("1");
  listen();
  await settle();
  asks[0].resolve(answer(0, { id: 3, job_id: 8 }));
  await settle();
  // A check is on its way when the person clocks out.
  store.refresh();
  await settle();
  store.set("clock", { entry: null });
  assert.deepEqual(store.getSnapshot().data, answer(0));
  asks[1].resolve(answer(0, { id: 3, job_id: 8 }));
  await settle();
  assert.deepEqual(store.getSnapshot().data, answer(0));
  // The refresh after it is newer, and counts.
  store.refresh();
  await settle();
  asks[2].resolve(answer(2));
  await settle();
  assert.deepEqual(store.getSnapshot().data, answer(2));
  assert.equal(seen.length, 3);
});

test("logging out clears the values, stops the poll and drops the answer on its way", async () => {
  const { browser, asks, store, listen } = setup();
  store.setIdentity("1");
  listen();
  await settle();
  asks[0].resolve(answer(6, { id: 2 }));
  await settle();
  store.refresh();
  await settle();
  store.setIdentity(null);
  assert.deepEqual(store.getSnapshot(), { who: null, data: WHATS_NEW_EMPTY });
  assert.equal(browser.timers.running(), 0);
  asks[1].resolve(answer(7, { id: 2 }));
  await settle();
  assert.deepEqual(store.getSnapshot(), { who: null, data: WHATS_NEW_EMPTY });
  // Nothing can be set for nobody.
  store.set("clock", { entry: { id: 2 } });
  assert.deepEqual(store.getSnapshot(), { who: null, data: WHATS_NEW_EMPTY });
});

test("changing company clears the values and asks for the new company's at once", async () => {
  const { browser, asks, store, listen } = setup();
  store.setIdentity("1");
  listen();
  await settle();
  asks[0].resolve(answer(6, { id: 2 }));
  await settle();
  store.refresh();
  await settle();
  store.setIdentity("2");
  assert.deepEqual(store.getSnapshot(), { who: "2", data: WHATS_NEW_EMPTY });
  await settle();
  assert.equal(asks.length, 3);
  assert.equal(browser.timers.running(), 1);
  // The old company's late answer is not shown in the new one.
  asks[1].resolve(answer(7, { id: 2 }));
  await settle();
  assert.deepEqual(store.getSnapshot().data, WHATS_NEW_EMPTY);
  asks[2].resolve(answer(1));
  await settle();
  assert.deepEqual(store.getSnapshot(), { who: "2", data: answer(1) });
  // Saying the same person again changes nothing and asks nothing.
  store.setIdentity("2");
  await settle();
  assert.equal(asks.length, 3);
});

// --- The poll is still the once-a-minute session check ------------------------------------

// A pretend api(): each call takes the next of `replies` (an answer, or an Error to throw).
function fakeApi(replies) {
  const calls = [];
  const ask = async (path, options) => {
    calls.push({ path, options });
    const reply = replies.shift();
    if (reply instanceof Error) throw reply;
    return reply;
  };
  return { ask, calls };
}

function refused(status) {
  return Object.assign(new Error(`HTTP ${status}`), { status });
}

test("the ask is skipAuth, and a good answer is one request", async () => {
  const { ask, calls } = fakeApi([answer(2)]);
  assert.deepEqual(await askWhatsNew(ask), answer(2));
  assert.deepEqual(calls, [{ path: WHATS_NEW_PATH, options: { skipAuth: true } }]);
  assert.equal(WHATS_NEW_PATH, "/api/whats_new");
});

test("not signed in or not allowed is asked once more the ordinary way, so the app's sign-out and session re-read run", async () => {
  for (const status of [401, 403]) {
    // The server says it twice: the second ask has no skipAuth, so api() tells the app.
    const twice = fakeApi([refused(status), refused(status)]);
    await assert.rejects(askWhatsNew(twice.ask), { status });
    assert.equal(twice.calls.length, 2);
    assert.deepEqual(twice.calls[0].options, { skipAuth: true });
    assert.equal(twice.calls[1].path, WHATS_NEW_PATH);
    assert.equal(twice.calls[1].options, undefined);
    // A one-off: the second answer is used and nobody is signed out.
    const once = fakeApi([refused(status), answer(1)]);
    assert.deepEqual(await askWhatsNew(once.ask), answer(1));
    assert.equal(once.calls.length, 2);
  }
});

test("a dropped connection or a server error is never asked again: a flaky answer signs no one out", async () => {
  for (const flaky of [new TypeError("Failed to fetch"), refused(500), refused(502), refused(429)]) {
    const { ask, calls } = fakeApi([flaky, answer(1)]);
    await assert.rejects(askWhatsNew(ask));
    assert.equal(calls.length, 1);
    assert.deepEqual(calls[0].options, { skipAuth: true });
  }
});

test("the store keeps its values when the ask is refused, while the app is told", async () => {
  const browser = fakeBrowser();
  const { ask, calls } = fakeApi([answer(4), refused(401), refused(401)]);
  const store = createWhatsNewStore({
    load: () => askWhatsNew(ask),
    makePoller: (given) => createPoller({ ...given, ...browser.poller }),
  });
  store.setIdentity("1");
  store.subscribe(() => {});
  await settle();
  browser.timers.tick();
  await settle();
  assert.equal(calls.length, 3);
  assert.equal(calls[2].options, undefined);
  assert.deepEqual(store.getSnapshot().data, answer(4));
});

test("access changed: the server's answer against the user the app holds", () => {
  const owner = { id: 1, role: "owner", can_manage_clients: false, can_quote: false };
  const manager = { id: 2, role: "employee", can_manage_clients: true, can_quote: true };
  const crew = { id: 3, role: "employee", can_manage_clients: false, can_quote: false };
  const all = { clients: true, quotes: true };
  const none = { clients: false, quotes: false };
  assert.equal(accessChanged(owner, { access: all }), false);
  assert.equal(accessChanged(manager, { access: all }), false);
  assert.equal(accessChanged(crew, { access: none }), false);
  // The owner took a manager's client access away, or gave it to a plain employee.
  assert.equal(accessChanged(manager, { access: none }), true);
  assert.equal(accessChanged(manager, { access: { clients: false, quotes: true } }), true);
  assert.equal(accessChanged(crew, { access: all }), true);
  // Quoting alone changed.
  assert.equal(accessChanged(crew, { access: { clients: false, quotes: true } }), true);
  assert.equal(accessChanged(manager, { access: { clients: true, quotes: false } }), true);
  // Nothing to compare: before the first answer, an older server, nobody signed in.
  assert.equal(accessChanged(manager, WHATS_NEW_EMPTY), false);
  assert.equal(accessChanged(manager, { access: null }), false);
  assert.equal(accessChanged(manager, { access: "yes" }), false);
  assert.equal(accessChanged(manager, null), false);
  assert.equal(accessChanged(null, { access: none }), false);
  // The store passes access through with the badges.
  assert.deepEqual(whatsNewFrom({ ...answer(1), access: none }).access, none);
});

test("once: one run for each new thing, however many notice it, and again after it has gone", () => {
  const act = createOnce();
  let runs = 0;
  const run = () => (runs += 1);
  act("2 lost", run);
  act("2 lost", run);
  assert.equal(runs, 1);
  act("2 back", run);
  assert.equal(runs, 2);
  // It cleared up, then the same thing happened again later.
  act(null, run);
  assert.equal(runs, 2);
  act("2 back", run);
  assert.equal(runs, 3);
  // Two of these do not share what they remember.
  createOnce()("2 back", run);
  assert.equal(runs, 4);
});

test("hooks.js asks through askWhatsNew and re-reads the session when access changed", () => {
  const hooks = code("src/hooks.js");
  assert.match(hooks, /load: \(\) => askWhatsNew\(api\)/);
  assert.match(hooks, /accessChanged\(user, snapshot\.data\)/);
  assert.match(hooks, /recheckOnce\(/);
  // Nothing in hooks.js asks /api/whats_new by another road.
  assert.doesNotMatch(hooks, /whats_new"/);
});

// --- The hooks and the clock bar, drawn with the app's own store ---------------------------

let site;
before(async () => {
  site = await startVite();
});
after(async () => {
  await site?.close();
});

const OWNER = { id: 1, role: "owner", can_manage_clients: false };
const ENTRY = { id: 5, job_id: 12, job_label: "Pat Client: Windows", clock_in_at: "2026-12-06T15:00:00+00:00", clock_out_at: null, open: true };

test("the clock bar and the badge read the shared store, only for the person it belongs to", async () => {
  const hooks = await site.load("/src/hooks.js");
  const { default: ClockBanner } = await site.load("/src/components/time/ClockBanner.jsx");
  function Badge({ enabled }) {
    return h("p", null, `unread:${hooks.useUnreadRequests(enabled, "/dashboard")}`);
  }
  const page = h("div", null, h(ClockBanner), h(Badge, { enabled: true }));
  const auth = { user: OWNER, loading: false };

  // Before any answer: no bar, no count.
  assert.equal(words(await site.render(page, { auth })), "unread:0");

  hooks.whatsNewStore.setIdentity("1");
  hooks.whatsNewStore.set("clock", { entry: ENTRY });
  hooks.whatsNewStore.set("requests", { unread: 3 });
  // A change of access in the answer draws the same; the session is re-read after, in an effect.
  hooks.whatsNewStore.set("access", { clients: false, quotes: false });
  const shown = words(await site.render(page, { auth }));
  assert.match(shown, /On the clock/);
  assert.match(shown, /Pat Client: Windows/);
  assert.match(shown, /Clock out/);
  assert.match(shown, /unread:3/);

  // Not on that job's own page.
  assert.equal(words(await site.render(page, { auth, path: "/jobs/12" })), "unread:3");
  // Switched off (no client access): 0, whatever the store holds.
  assert.equal(words(await site.render(h(Badge, { enabled: false }), { auth })), "unread:0");
  // Someone else's values are never shown: another company's row, or nobody.
  assert.equal(words(await site.render(page, { auth: { user: { ...OWNER, id: 2 }, loading: false } })), "unread:0");
  assert.equal(words(await site.render(page, { auth: { user: null, loading: false } })), "unread:0");
  hooks.whatsNewStore.setIdentity(null);
  assert.equal(words(await site.render(page, { auth })), "unread:0");
});
