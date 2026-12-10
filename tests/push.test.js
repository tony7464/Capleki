// Run with: npm test. Push notifications on this device (src/utils/push.js), against a fake
// browser: what the device can do, the server's key, turning on and off, keeping the
// server up to date, signing out, the count on the app's icon, opening from a notification,
// quiet hours, and muted conversations in the totals.
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { test } from "node:test";
import { chatCounts, mutedChange, muteWords, totalUnread } from "../src/utils/chat.js";
import {
  HOME_SCREEN_STEPS,
  PUSH_MESSAGES,
  appPathFrom,
  askPermission,
  bytesToKey,
  canRetryTurnOn,
  canSwitchDevice,
  clearNotifications,
  companyStep,
  createPushStore,
  deviceState,
  deviceWords,
  dropDevice,
  findRegistration,
  forgetPushMemory,
  isOtherCompany,
  isApplePhone,
  isStandalone,
  keyToBytes,
  pushSupport,
  readPushMemory,
  sameKey,
  samePerson,
  setIconCount,
  shouldOffer,
  signOutDevice,
  stateOf,
  subscriptionBody,
  syncDevice,
  testWords,
  turnOffDevice,
  turnOnDevice,
  turnOnWords,
  writePushMemory,
} from "../src/utils/push.js";
import {
  QUIET_HOURS_MEANING,
  checkQuietHours,
  clockWords,
  quietHoursChanged,
  quietHoursDraft,
  quietHoursWords,
} from "../src/utils/quietHours.js";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

// A made-up server key: 65 bytes starting with 4, as a real one does (87 characters, "B...").
const KEY_BYTES = Uint8Array.from({ length: 65 }, (_, index) => (index === 0 ? 4 : (index * 7) % 256));
const KEY = bytesToKey(KEY_BYTES);
const OTHER_KEY = bytesToKey(Uint8Array.from({ length: 65 }, (_, index) => (index === 0 ? 4 : (index * 11) % 256)));

const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Mobile/15E148 Safari/604.1";
const ANDROID = "Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36";
const MAC = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Safari/605.1.15";

const ME = { id: 7, companies: [{ id: 7, current: true, usable: true }, { id: 12, current: false, usable: true }, { id: 15, current: false, usable: false }] };

// Storage that keeps what it is given.
function fakeStorage(start = {}) {
  const kept = new Map(Object.entries(start));
  return { kept, getItem: (key) => (kept.has(key) ? kept.get(key) : null), setItem: (key, value) => kept.set(key, String(value)), removeItem: (key) => kept.delete(key) };
}

// A subscription as a browser hands it over. log gets "unsubscribe <endpoint>".
function fakeSubscription(endpoint, key, log) {
  const subscription = {
    endpoint,
    options: { applicationServerKey: key ? keyToBytes(key).buffer : null },
    toJSON: () => ({ endpoint, expirationTime: null, keys: { p256dh: "p256", auth: "auth" }, extra: "ignored" }),
    unsubscribe: async () => {
      log.push(`unsubscribe ${endpoint}`);
      if (subscription.holder) subscription.holder.current = null;
      return true;
    },
  };
  return subscription;
}

// A browser. permission: what the browser says now; answer: what the person picks when
// asked. subscription: an endpoint the browser already holds (made with `key`).
// worker false: no service worker registered (a development build).
function fakeBrowser({ permission = "default", answer = "granted", subscription = null, key = KEY, worker = true, agent = ANDROID, standalone = false, push = true } = {}) {
  const log = [];
  const holder = { current: null };
  const hold = (made) => {
    made.holder = holder;
    holder.current = made;
    return made;
  };
  if (subscription) hold(fakeSubscription(subscription, key, log));
  let made = 0;
  const posted = [];
  const registration = {
    active: { postMessage: (message) => posted.push(message) },
    pushManager: {
      getSubscription: async () => holder.current,
      subscribe: async (options) => {
        log.push("subscribe");
        assert.equal(options.userVisibleOnly, true);
        made += 1;
        return hold(fakeSubscription(`https://fcm.googleapis.com/fcm/send/new-${made}`, bytesToKey(options.applicationServerKey), log));
      },
    },
  };
  const nav = { userAgent: agent, platform: "Linux armv8l", maxTouchPoints: 5 };
  if (worker !== null) {
    nav.serviceWorker = { getRegistration: async () => (worker ? registration : undefined), ready: Promise.resolve(registration) };
  }
  const win = { matchMedia: () => ({ matches: standalone }) };
  if (push) {
    win.PushManager = function PushManager() {};
    win.Notification = {
      permission,
      requestPermission: () => {
        log.push("ask permission");
        win.Notification.permission = answer === "default" ? win.Notification.permission : answer;
        return Promise.resolve(answer);
      },
    };
  }
  return { nav, win, storage: fakeStorage(), log, holder, posted };
}

// The server. answers: { "METHOD /path": value or function(body) }; an Error value is thrown.
function fakeServer(answers = {}) {
  const calls = [];
  async function ask(path, { method = "GET", body } = {}) {
    calls.push({ method, path, body });
    const answer = answers[`${method} ${path}`];
    const value = typeof answer === "function" ? answer(body) : answer;
    if (value instanceof Error) throw value;
    return value ?? null;
  }
  return { ask, calls, sent: (method, path) => calls.filter((call) => call.method === method && call.path === path) };
}

function refusal(status, data = {}) {
  return Object.assign(new Error("refused"), { status, data });
}

const ENABLED = { enabled: true, public_key: KEY, devices: 0, preferences: { messages: true }, quiet_hours: { enabled: false, start: null, end: null, timezone: "America/Chicago" } };
const NO_KEYS = { enabled: false, public_key: null, devices: 0, preferences: { messages: true }, quiet_hours: { enabled: false, start: null, end: null, timezone: "America/Chicago" } };

const settle = async () => {
  for (let turn = 0; turn < 30; turn += 1) await Promise.resolve();
};

// ---- What this device can do -------------------------------------------------

test("an iPhone or iPad is told apart from a Mac and an Android phone", () => {
  assert.equal(isApplePhone({ userAgent: IPHONE, platform: "iPhone", maxTouchPoints: 5 }), true);
  assert.equal(isApplePhone({ userAgent: IPHONE.replace("iPhone;", "iPad;"), platform: "iPad" }), true);
  // An iPad says it is a Mac, but has a touch screen.
  assert.equal(isApplePhone({ userAgent: MAC, platform: "MacIntel", maxTouchPoints: 5 }), true);
  assert.equal(isApplePhone({ userAgent: MAC, platform: "MacIntel", maxTouchPoints: 0 }), false);
  assert.equal(isApplePhone({ userAgent: ANDROID, platform: "Linux armv8l", maxTouchPoints: 5 }), false);
  assert.equal(isApplePhone(null), false);
});

test("opened from the home screen: the iPhone's own flag, or the display mode", () => {
  assert.equal(isStandalone({ nav: { standalone: true }, win: {} }), true);
  assert.equal(isStandalone({ nav: {}, win: { matchMedia: (query) => ({ matches: query === "(display-mode: standalone)" }) } }), true);
  assert.equal(isStandalone({ nav: { standalone: false }, win: { matchMedia: () => ({ matches: false }) } }), false);
  assert.equal(isStandalone({ nav: {}, win: {} }), false);
  assert.equal(
    isStandalone({
      nav: {},
      win: {
        matchMedia: () => {
          throw new Error("no");
        },
      },
    }),
    false,
  );
});

test("what the device supports, in one word", () => {
  assert.equal(pushSupport(fakeBrowser()), "default");
  assert.equal(pushSupport(fakeBrowser({ permission: "granted" })), "granted");
  assert.equal(pushSupport(fakeBrowser({ permission: "denied" })), "denied");
  // No service worker, or no push in the browser.
  assert.equal(pushSupport(fakeBrowser({ worker: null })), "unsupported");
  assert.equal(pushSupport(fakeBrowser({ push: false })), "unsupported");
  assert.equal(pushSupport({}), "unsupported");
  // An iPhone in a Safari tab has no push at all; it is told to use the home screen.
  assert.equal(pushSupport(fakeBrowser({ agent: IPHONE, push: false })), "needs_home_screen");
  assert.equal(pushSupport(fakeBrowser({ agent: IPHONE, permission: "granted" })), "needs_home_screen");
  // The same iPhone, opened from its icon.
  assert.equal(pushSupport(fakeBrowser({ agent: IPHONE, standalone: true })), "default");
  assert.equal(pushSupport(fakeBrowser({ agent: IPHONE, standalone: true, permission: "granted" })), "granted");
  // A very old iPhone, on the home screen, still without push.
  assert.equal(pushSupport(fakeBrowser({ agent: IPHONE, standalone: true, push: false })), "unsupported");
});

test("the state of this device, and its plain words", () => {
  const state = (support, subscribed = false, enabled = true) => deviceState({ support, enabled, subscribed });
  assert.equal(state("granted", true), "on");
  assert.equal(state("granted", false), "off");
  assert.equal(state("default"), "off");
  // Subscribed without permission cannot be: it is off.
  assert.equal(state("default", true), "off");
  assert.equal(state("denied", true), "blocked");
  assert.equal(state("unsupported"), "unsupported");
  assert.equal(state("needs_home_screen"), "needs_home_screen");
  // With no keys on the server nothing is available, whatever the device can do.
  for (const support of ["granted", "default", "denied", "unsupported", "needs_home_screen"]) assert.equal(state(support, true, false), "unavailable");

  assert.equal(deviceWords("unavailable").title, "Not available yet");
  assert.equal(deviceWords("on").title, "On");
  assert.equal(deviceWords("off").title, "Off");
  assert.match(deviceWords("blocked").detail, /site settings/);
  assert.match(deviceWords("needs_home_screen").title, /Home Screen/);
  for (const name of ["unavailable", "unsupported", "needs_home_screen", "blocked", "on", "off"]) {
    const { title, detail } = deviceWords(name);
    assert.ok(title && detail, name);
    assert.doesNotMatch(title + detail, /[—–]/, name);
    assert.equal(canSwitchDevice(name), name === "on" || name === "off", name);
  }
  assert.equal(HOME_SCREEN_STEPS.length, 3);
  assert.match(HOME_SCREEN_STEPS[0], /Share/);
  assert.match(HOME_SCREEN_STEPS[1], /Add to Home Screen/);
  assert.match(HOME_SCREEN_STEPS[2], /Open Capleki from its new icon/);
});

// ---- The server's key --------------------------------------------------------

test("the server's key becomes the bytes the browser wants, and back", () => {
  assert.equal(KEY.length, 87);
  assert.equal(KEY[0], "B");
  const bytes = keyToBytes(KEY);
  assert.ok(bytes instanceof Uint8Array);
  assert.equal(bytes.length, 65);
  assert.deepEqual([...bytes], [...KEY_BYTES]);
  assert.equal(bytesToKey(bytes), KEY);
  assert.equal(bytesToKey(bytes.buffer), KEY);
  // The url-safe letters, and no padding either way.
  assert.deepEqual([...keyToBytes("-_-_")], [251, 255, 191]);
  assert.equal(bytesToKey(Uint8Array.from([251, 255, 191])), "-_-_");
  assert.equal(bytesToKey(Uint8Array.from([1])), "AQ");
  assert.deepEqual([...keyToBytes("AQ")], [1]);
  for (const bad of ["", null, undefined, 42, "not a key!", "ab+/", "ab=="]) assert.throws(() => keyToBytes(bad), /Not a notification key/, String(bad));
});

test("a subscription made with another key is noticed", () => {
  const log = [];
  assert.equal(sameKey(fakeSubscription("https://a", KEY, log), KEY), true);
  assert.equal(sameKey(fakeSubscription("https://a", OTHER_KEY, log), KEY), false);
  // A browser that does not say which key it used: nothing to compare.
  assert.equal(sameKey(fakeSubscription("https://a", null, log), KEY), true);
  assert.equal(sameKey({ endpoint: "https://a" }, KEY), true);
});

test("the server is sent exactly the three parts it accepts", () => {
  const body = subscriptionBody(fakeSubscription("https://fcm.googleapis.com/fcm/send/abc", KEY, []));
  assert.deepEqual(body, { endpoint: "https://fcm.googleapis.com/fcm/send/abc", keys: { p256dh: "p256", auth: "auth" }, expirationTime: null });
  assert.deepEqual(subscriptionBody({ endpoint: "https://x", keys: { p256dh: "a", auth: "b" }, expirationTime: 5 }), { endpoint: "https://x", keys: { p256dh: "a", auth: "b" }, expirationTime: 5 });
});

// ---- Turning on and off ------------------------------------------------------

test("asking for permission works with a promise, a callback, and a browser that throws", async () => {
  assert.equal(await askPermission({ Notification: { requestPermission: () => Promise.resolve("granted") } }), "granted");
  assert.equal(await askPermission({ Notification: { requestPermission: (done) => done("denied") } }), "denied");
  assert.equal(await askPermission({ Notification: { requestPermission: () => Promise.reject(new Error("no")) } }), "default");
  assert.equal(await askPermission({ Notification: { requestPermission: () => Promise.resolve("something else") } }), "default");
  assert.equal(
    await askPermission({
      Notification: {
        requestPermission: () => {
          throw new Error("no");
        },
      },
    }),
    "default",
  );
});

test("turning on asks the person first, subscribes with the server's key, and tells the server", async () => {
  const browser = fakeBrowser();
  const server = fakeServer({ "POST /api/push/subscriptions": { id: 5, devices: 1 } });
  const result = await turnOnDevice({ ...browser, ask: server.ask, publicKey: KEY });
  assert.deepEqual(result, { ok: true, endpoint: "https://fcm.googleapis.com/fcm/send/new-1" });
  // The question comes before anything else.
  assert.deepEqual(browser.log, ["ask permission", "subscribe"]);
  assert.equal(sameKey(browser.holder.current, KEY), true);
  assert.deepEqual(server.calls, [
    { method: "POST", path: "/api/push/subscriptions", body: { endpoint: "https://fcm.googleapis.com/fcm/send/new-1", keys: { p256dh: "p256", auth: "auth" }, expirationTime: null } },
  ]);
});

test("saying no, or closing the question, turns nothing on and asks the server nothing", async () => {
  for (const [answer, reason] of [["denied", "blocked"], ["default", "dismissed"]]) {
    const browser = fakeBrowser({ answer });
    const server = fakeServer();
    const result = await turnOnDevice({ ...browser, ask: server.ask, publicKey: KEY });
    assert.deepEqual(result, { ok: false, reason });
    assert.deepEqual(browser.log, ["ask permission"]);
    assert.equal(server.calls.length, 0);
    assert.ok(turnOnWords(result));
  }
});

test("turning on with no keys on the server, or no service worker, fails in plain words", async () => {
  const noKeys = fakeBrowser();
  assert.deepEqual(await turnOnDevice({ ...noKeys, ask: fakeServer().ask, publicKey: null }), { ok: false, reason: "unavailable" });
  // Not even the question is asked.
  assert.deepEqual(noKeys.log, []);
  assert.equal(turnOnWords({ ok: false, reason: "unavailable" }), "Notifications are not available yet.");

  const noWorker = fakeBrowser({ worker: false });
  const result = await turnOnDevice({ ...noWorker, ask: fakeServer().ask, publicKey: KEY });
  assert.deepEqual(result, { ok: false, reason: "not_ready" });
  assert.match(turnOnWords(result), /Reload the page/);
  assert.equal(turnOnWords({ ok: true }), "");
});

test("a device made with an older key is made again; one with the right key is kept", async () => {
  const old = fakeBrowser({ permission: "granted", subscription: "https://fcm.googleapis.com/fcm/send/old", key: OTHER_KEY });
  const server = fakeServer();
  const result = await turnOnDevice({ ...old, ask: server.ask, publicKey: KEY });
  assert.equal(result.endpoint, "https://fcm.googleapis.com/fcm/send/new-1");
  assert.deepEqual(old.log, ["ask permission", "unsubscribe https://fcm.googleapis.com/fcm/send/old", "subscribe"]);

  const kept = fakeBrowser({ permission: "granted", subscription: "https://fcm.googleapis.com/fcm/send/kept" });
  const again = await turnOnDevice({ ...kept, ask: fakeServer().ask, publicKey: KEY });
  assert.equal(again.endpoint, "https://fcm.googleapis.com/fcm/send/kept");
  assert.deepEqual(kept.log, ["ask permission"]);
});

test("a device the server does not take is turned off again in the browser", async () => {
  const cases = [
    [refusal(409, { code: "push_unavailable", errors: { push: ["Notifications are not available yet."] } }), "unavailable", "Notifications are not available yet."],
    [refusal(400, { errors: { endpoint: ["That is not a notification address from a browser we know."] } }), "failed", "That is not a notification address from a browser we know."],
    [new TypeError("Failed to fetch"), "failed", "No connection. Check your signal and try again."],
  ];
  for (const [error, reason, words] of cases) {
    const browser = fakeBrowser();
    const server = fakeServer({ "POST /api/push/subscriptions": error });
    const result = await turnOnDevice({ ...browser, ask: server.ask, publicKey: KEY });
    assert.equal(result.ok, false);
    assert.equal(result.reason, reason);
    assert.equal(turnOnWords(result), words);
    assert.equal(browser.holder.current, null);
    assert.deepEqual(browser.log, ["ask permission", "subscribe", "unsubscribe https://fcm.googleapis.com/fcm/send/new-1"]);
  }
});

test("a browser that will not make the device's address is not called a connection problem", async () => {
  // Before the fix this said "No connection. Check your signal and try again."
  for (const name of ["AbortError", "NotAllowedError"]) {
    const browser = fakeBrowser();
    const registration = await browser.nav.serviceWorker.getRegistration();
    registration.pushManager.subscribe = async () => {
      throw Object.assign(new Error("Registration failed - push service error"), { name });
    };
    const server = fakeServer();
    const result = await turnOnDevice({ ...browser, ask: server.ask, publicKey: KEY });
    assert.equal(result.ok, false);
    assert.equal(result.reason, "browser");
    assert.equal(turnOnWords(result), "This browser could not turn notifications on. Try again, or try another browser.");
    assert.equal(server.calls.length, 0);
  }
  // A server call that got no answer still is one.
  assert.equal(turnOnWords({ ok: false, reason: "failed", error: new TypeError("Failed to fetch") }), "No connection. Check your signal and try again.");
});

test("trying again can help after anything but a block or missing keys", () => {
  for (const reason of ["dismissed", "failed", "not_ready", "browser"]) assert.equal(canRetryTurnOn({ ok: false, reason }), true, reason);
  for (const reason of ["blocked", "unavailable"]) assert.equal(canRetryTurnOn({ ok: false, reason }), false, reason);
  assert.equal(canRetryTurnOn({ ok: true }), false);
  assert.equal(canRetryTurnOn(null), false);
  assert.equal(canRetryTurnOn(undefined), false);
});

test("turning off tells the server the address, then the browser forgets it, even with no signal", async () => {
  const browser = fakeBrowser({ permission: "granted", subscription: "https://fcm.googleapis.com/fcm/send/abc" });
  const server = fakeServer();
  assert.deepEqual(await turnOffDevice({ nav: browser.nav, ask: server.ask }), { ok: true });
  assert.deepEqual(server.calls, [{ method: "DELETE", path: "/api/push/subscriptions", body: { endpoint: "https://fcm.googleapis.com/fcm/send/abc" } }]);
  assert.deepEqual(browser.log, ["unsubscribe https://fcm.googleapis.com/fcm/send/abc"]);

  const offline = fakeBrowser({ permission: "granted", subscription: "https://fcm.googleapis.com/fcm/send/abc" });
  await turnOffDevice({ nav: offline.nav, ask: fakeServer({ "DELETE /api/push/subscriptions": new TypeError("Failed to fetch") }).ask });
  assert.equal(offline.holder.current, null);

  // Nothing on: nothing asked.
  const nothing = fakeServer();
  await turnOffDevice({ nav: fakeBrowser().nav, ask: nothing.ask });
  assert.equal(nothing.calls.length, 0);
});

// ---- Keeping the server up to date -------------------------------------------

test("at app start a device that is on is sent to the server again, without asking the person anything", async () => {
  const browser = fakeBrowser({ permission: "granted", subscription: "https://fcm.googleapis.com/fcm/send/abc" });
  const server = fakeServer();
  const found = await syncDevice({ ...browser, ask: server.ask, publicKey: KEY, user: ME, owner: 7 });
  assert.deepEqual(found, { subscribed: true, endpoint: "https://fcm.googleapis.com/fcm/send/abc", owner: 7 });
  assert.equal(server.sent("POST", "/api/push/subscriptions").length, 1);
  assert.deepEqual(browser.log, []);
  // The same person working in another of their companies is still the same person.
  const elsewhere = await syncDevice({ ...browser, ask: server.ask, publicKey: KEY, user: { ...ME, id: 12 }, owner: 7 });
  assert.equal(elsewhere.subscribed, true);
  // A device nobody is remembered for (storage was cleared) is taken as this person's.
  const unknown = await syncDevice({ ...browser, ask: server.ask, publicKey: KEY, user: ME, owner: null });
  assert.deepEqual(unknown, { subscribed: true, endpoint: "https://fcm.googleapis.com/fcm/send/abc", owner: 7 });
});

test("without permission already given, app start does nothing at all", async () => {
  for (const permission of ["default", "denied"]) {
    const browser = fakeBrowser({ permission, subscription: "https://fcm.googleapis.com/fcm/send/abc" });
    const server = fakeServer();
    const found = await syncDevice({ ...browser, ask: server.ask, publicKey: KEY, user: ME, owner: 7 });
    assert.deepEqual(found, { subscribed: false, endpoint: null, owner: 7 });
    assert.deepEqual(browser.log, []);
    assert.equal(server.calls.length, 0);
  }
  // Nor with no keys, no service worker, or on an iPhone in a browser tab.
  const granted = { permission: "granted", subscription: "https://fcm.googleapis.com/fcm/send/abc" };
  for (const [options, publicKey] of [[granted, null], [{ ...granted, worker: false }, KEY], [{ ...granted, agent: IPHONE }, KEY]]) {
    const browser = fakeBrowser(options);
    const server = fakeServer();
    assert.equal((await syncDevice({ ...browser, ask: server.ask, publicKey, user: ME, owner: 7 })).subscribed, false);
    assert.deepEqual(browser.log, []);
    assert.equal(server.calls.length, 0);
  }
});

test("a device someone else turned on is turned off for the next person, never handed over", async () => {
  const browser = fakeBrowser({ permission: "granted", subscription: "https://fcm.googleapis.com/fcm/send/theirs" });
  const server = fakeServer();
  const found = await syncDevice({ ...browser, ask: server.ask, publicKey: KEY, user: ME, owner: 99 });
  assert.deepEqual(found, { subscribed: false, endpoint: null, owner: null });
  assert.deepEqual(browser.log, ["unsubscribe https://fcm.googleapis.com/fcm/send/theirs"]);
  assert.equal(server.calls.length, 0);
});

test("when the server's key changed the device is made again with the new one", async () => {
  const browser = fakeBrowser({ permission: "granted", subscription: "https://fcm.googleapis.com/fcm/send/old", key: OTHER_KEY });
  const server = fakeServer();
  const found = await syncDevice({ ...browser, ask: server.ask, publicKey: KEY, user: ME, owner: 7 });
  assert.deepEqual(found, { subscribed: true, endpoint: "https://fcm.googleapis.com/fcm/send/new-1", owner: 7 });
  assert.deepEqual(browser.log, ["unsubscribe https://fcm.googleapis.com/fcm/send/old", "subscribe"]);
  assert.equal(server.sent("POST", "/api/push/subscriptions")[0].body.endpoint, "https://fcm.googleapis.com/fcm/send/new-1");
  assert.equal(sameKey(browser.holder.current, KEY), true);
});

test("a device this person turned on whose address the browser dropped is made again; one turned off stays off", async () => {
  const dropped = fakeBrowser({ permission: "granted" });
  const server = fakeServer();
  const found = await syncDevice({ ...dropped, ask: server.ask, publicKey: KEY, user: ME, owner: 7 });
  assert.equal(found.subscribed, true);
  assert.deepEqual(dropped.log, ["subscribe"]);

  const off = fakeBrowser({ permission: "granted" });
  const quiet = fakeServer();
  assert.deepEqual(await syncDevice({ ...off, ask: quiet.ask, publicKey: KEY, user: ME, owner: null }), { subscribed: false, endpoint: null, owner: null });
  assert.deepEqual(off.log, []);
  assert.equal(quiet.calls.length, 0);
});

test("the server refusing a device turns it off here; no signal leaves it on for next time", async () => {
  const refused = fakeBrowser({ permission: "granted", subscription: "https://fcm.googleapis.com/fcm/send/abc" });
  const no = fakeServer({ "POST /api/push/subscriptions": refusal(400, { errors: { endpoint: ["no"] } }) });
  assert.deepEqual(await syncDevice({ ...refused, ask: no.ask, publicKey: KEY, user: ME, owner: 7 }), { subscribed: false, endpoint: null, owner: null });
  assert.equal(refused.holder.current, null);

  for (const error of [new TypeError("Failed to fetch"), refusal(500), refusal(429), refusal(401)]) {
    const browser = fakeBrowser({ permission: "granted", subscription: "https://fcm.googleapis.com/fcm/send/abc" });
    const found = await syncDevice({ ...browser, ask: fakeServer({ "POST /api/push/subscriptions": error }).ask, publicKey: KEY, user: ME, owner: 7 });
    assert.equal(found.subscribed, true, String(error.status));
    assert.deepEqual(browser.log, []);
  }
});

// ---- Signing out --------------------------------------------------------------

test("signing out passes this device's address to logout, then turns the device off", async () => {
  const browser = fakeBrowser({ permission: "granted", subscription: "https://fcm.googleapis.com/fcm/send/abc" });
  const order = browser.log;
  await signOutDevice({
    nav: browser.nav,
    logout: async (endpoint) => {
      order.push(`logout ${endpoint}`);
    },
  });
  assert.deepEqual(order, ["logout https://fcm.googleapis.com/fcm/send/abc", "unsubscribe https://fcm.googleapis.com/fcm/send/abc"]);
  assert.equal(browser.holder.current, null);
});

test("a logout that fails leaves the device as it was; with no device logout still runs", async () => {
  const browser = fakeBrowser({ permission: "granted", subscription: "https://fcm.googleapis.com/fcm/send/abc" });
  await assert.rejects(
    signOutDevice({
      nav: browser.nav,
      logout: async () => {
        throw new TypeError("Failed to fetch");
      },
    }),
  );
  assert.deepEqual(browser.log, []);
  assert.ok(browser.holder.current);

  const seen = [];
  for (const nav of [fakeBrowser().nav, fakeBrowser({ worker: null }).nav, {}, null]) await signOutDevice({ nav, logout: async (endpoint) => seen.push(endpoint) });
  assert.deepEqual(seen, [null, null, null, null]);
});

test("the app's own logout sends push_endpoint, clears the icon count and forgets this device's memory", () => {
  const source = read("src/context/AuthContext.jsx");
  assert.match(source, /signOutDevice\(\{/);
  assert.match(source, /api\("\/api\/logout", \{ method: "DELETE", body: endpoint \? \{ push_endpoint: endpoint \} : undefined \}\)/);
  assert.match(source, /setIconCount\(0, nav\)/);
  assert.match(source, /forgetPushMemory\(storage\)/);
  // It hands over a timer, so a stuck service worker cannot hold the logout up, and it
  // takes this app's notifications off the screen without waiting for that.
  assert.match(source, /const \{ nav, storage, wait \} = pushBrowser\(\);/);
  assert.match(source, /signOutDevice\(\{\s+nav,\s+wait,/);
  assert.match(source, /^\s+clearNotifications\(\{ nav, wait \}\);$/m);
  assert.match(read("src/utils/pushBrowser.js"), /const wait = \(ms\) => new Promise\(\(resolve\) => window\.setTimeout\(resolve, ms\)\);/);
});

// A browser whose service worker is registered but never becomes active (its install
// failed or is stuck): `ready` never answers.
function stuckBrowser() {
  const browser = fakeBrowser({ permission: "granted" });
  browser.nav.serviceWorker = { getRegistration: async () => ({ active: null, pushManager: {} }), ready: new Promise(() => {}) };
  return browser;
}

// A timer for the tests: wait(ms) resolves when ring() is called. asked gets each ms.
function fakeTimer() {
  const asked = [];
  const waiting = [];
  const wait = (ms) => new Promise((resolve) => (asked.push(ms), waiting.push(resolve)));
  return { wait, asked, ring: () => waiting.splice(0).forEach((resolve) => resolve()) };
}

test("a service worker that never starts is given a few seconds, never forever", async () => {
  const { nav } = stuckBrowser();
  // With no timer at all it is not waited for.
  assert.equal(await findRegistration(nav), null);
  const timer = fakeTimer();
  let found = "waiting";
  findRegistration(nav, timer.wait).then((value) => (found = value));
  await settle();
  assert.equal(found, "waiting");
  assert.deepEqual(timer.asked, [3000]);
  timer.ring();
  await settle();
  assert.equal(found, null);
  // One that does start in time is used.
  const slow = fakeBrowser();
  const registration = { active: {}, pushManager: {} };
  slow.nav.serviceWorker = { getRegistration: async () => ({ active: null }), ready: Promise.resolve(registration) };
  assert.equal(await findRegistration(slow.nav, fakeTimer().wait), registration);
});

test("signing out is never held up by a service worker that is stuck starting", async () => {
  // Before the fix: logout was never called, so the Sign out button did nothing.
  const seen = [];
  await signOutDevice({ nav: stuckBrowser().nav, logout: async (endpoint) => seen.push(endpoint) });
  assert.deepEqual(seen, [null]);

  const timer = fakeTimer();
  let done = false;
  signOutDevice({ nav: stuckBrowser().nav, wait: timer.wait, logout: async (endpoint) => seen.push(endpoint) }).then(() => (done = true));
  await settle();
  assert.equal(done, false);
  timer.ring();
  await settle();
  assert.equal(done, true);
  assert.deepEqual(seen, [null, null]);

  // Even a browser that never answers about its address at all.
  const silent = fakeBrowser({ permission: "granted", subscription: "https://fcm.googleapis.com/fcm/send/abc" });
  let answerLate;
  const held = silent.holder.current;
  silent.nav.serviceWorker.getRegistration = async () => ({ active: {}, pushManager: { getSubscription: () => new Promise((resolve) => (answerLate = resolve)) } });
  const clock = fakeTimer();
  const out = signOutDevice({ nav: silent.nav, wait: clock.wait, logout: async (endpoint) => seen.push(endpoint) });
  await settle();
  clock.ring();
  await out;
  assert.deepEqual(seen, [null, null, null]);
  // When the browser answers late, the device is still turned off in it.
  answerLate(held);
  await settle();
  assert.deepEqual(silent.log, ["unsubscribe https://fcm.googleapis.com/fcm/send/abc"]);
});

test("turning on does not hang on a stuck service worker either: it says not ready, and is not left busy", async () => {
  const browser = stuckBrowser();
  const timer = fakeTimer();
  browser.wait = timer.wait;
  const { store } = makeStore(browser, { "GET /api/push": ENABLED });
  store.setIdentity("7", ME);
  await settle();
  timer.ring();
  await settle();
  const turning = store.turnOn();
  await settle();
  assert.equal(store.getSnapshot().busy, true);
  timer.ring();
  const result = await turning;
  assert.deepEqual(result, { ok: false, reason: "not_ready" });
  assert.equal(store.getSnapshot().busy, false);
  assert.match(store.getSnapshot().error, /Reload the page/);
});

test("signing out takes this app's notifications off the screen, quietly", async () => {
  const closed = [];
  const note = (name) => ({ close: () => closed.push(name) });
  const browser = fakeBrowser({ permission: "granted" });
  const stubborn = {
    close: () => {
      throw new Error("already gone");
    },
  };
  browser.nav.serviceWorker.getRegistration = async () => ({ active: {}, getNotifications: async () => [note("chat-7"), stubborn, note("chat-9")] });
  assert.equal(await clearNotifications({ nav: browser.nav }), 3);
  assert.deepEqual(closed, ["chat-7", "chat-9"]);
  // A browser without it, no service worker, a stuck one, one that refuses: never a problem.
  assert.equal(await clearNotifications({ nav: fakeBrowser().nav }), 0);
  assert.equal(await clearNotifications({ nav: fakeBrowser({ worker: false }).nav }), 0);
  assert.equal(await clearNotifications({ nav: fakeBrowser({ worker: null }).nav }), 0);
  assert.equal(await clearNotifications({ nav: stuckBrowser().nav }), 0);
  assert.equal(await clearNotifications({ nav: null }), 0);
  const refusing = fakeBrowser();
  refusing.nav.serviceWorker.getRegistration = async () => ({ active: {}, getNotifications: () => Promise.reject(new Error("no")) });
  assert.equal(await clearNotifications({ nav: refusing.nav }), 0);
});

// ---- The count on the app's icon ---------------------------------------------

test("the icon count is set, cleared at zero, and skipped where the device has none", async () => {
  const calls = [];
  const nav = { setAppBadge: async (count) => calls.push(["set", count]), clearAppBadge: async () => calls.push(["clear"]) };
  assert.equal(setIconCount(4, nav), true);
  assert.equal(setIconCount(0, nav), true);
  assert.equal(setIconCount(-3, nav), true);
  assert.equal(setIconCount(2.9, nav), true);
  assert.equal(setIconCount("x", nav), true);
  assert.deepEqual(calls, [["set", 4], ["clear"], ["clear"], ["set", 2], ["clear"]]);
  // No such thing on this device.
  assert.equal(setIconCount(4, {}), false);
  assert.equal(setIconCount(4, null), false);
  // A device that refuses is never a problem.
  assert.equal(setIconCount(4, { setAppBadge: () => Promise.reject(new Error("no")) }), true);
  assert.equal(
    setIconCount(4, {
      setAppBadge: () => {
        throw new Error("no");
      },
    }),
    false,
  );
  await settle();
});

test("the app keeps the icon count on the unread chat total, and clears it when nobody is signed in", () => {
  const source = read("src/chat/pushStore.js");
  assert.match(source, /const unread = useChatUnread\(\);/);
  assert.match(source, /setIconCount\(who === null \? 0 : unread, window\.navigator\);/);
  assert.match(read("src/chat/ChatShell.jsx"), /usePushShell\(\);/);
});

test("a push for another of the person's companies does not leave that company's count on the icon", () => {
  // The worker sets the icon from the push; the open page puts its own company's count back.
  assert.equal(isOtherCompany(12, 7), true);
  assert.equal(isOtherCompany(7, 7), false);
  // Nothing to compare: the test push, an unreadable push, nobody signed in.
  assert.equal(isOtherCompany(null, 7), false);
  assert.equal(isOtherCompany(undefined, 7), false);
  assert.equal(isOtherCompany(12, null), false);
  assert.match(
    read("src/chat/pushStore.js"),
    /if \(isOtherCompany\(data\.company_id, latest\.current\.company\)\) setIconCount\(latest\.current\.unread, window\.navigator\);/,
  );
});

// ---- Remembered on this device -----------------------------------------------

test("this device remembers who turned notifications on and that the offer was closed", () => {
  const storage = fakeStorage();
  assert.deepEqual(readPushMemory(storage), { owner: null, dismissed: false });
  assert.deepEqual(writePushMemory(storage, { owner: 7 }), { owner: 7, dismissed: false });
  assert.deepEqual(writePushMemory(storage, { dismissed: true }), { owner: 7, dismissed: true });
  assert.deepEqual(readPushMemory(storage), { owner: 7, dismissed: true });
  forgetPushMemory(storage);
  assert.deepEqual(readPushMemory(storage), { owner: null, dismissed: false });
  assert.equal(storage.kept.size, 0);
  // Rubbish, or no storage at all, reads as nothing remembered and never throws.
  // Under the new name and under the old one (polish pass 5).
  for (const key of ["capleki:push", "cjt:push"]) {
    assert.deepEqual(readPushMemory(fakeStorage({ [key]: "{oops" })), { owner: null, dismissed: false }, key);
    assert.deepEqual(readPushMemory(fakeStorage({ [key]: '{"owner":"7","dismissed":"yes"}' })), { owner: null, dismissed: false }, key);
  }
  assert.deepEqual(readPushMemory(null), { owner: null, dismissed: false });
  assert.deepEqual(writePushMemory(null, { dismissed: true }), { owner: null, dismissed: true });
  forgetPushMemory(null);
});

test("the same person in any of their companies; nobody else", () => {
  assert.equal(samePerson(ME, 7), true);
  assert.equal(samePerson(ME, 12), true);
  assert.equal(samePerson(ME, 99), false);
  assert.equal(samePerson(ME, null), false);
  assert.equal(samePerson(null, 7), false);
});

test("the offer shows only to someone who has not decided on this device", () => {
  assert.equal(shouldOffer({ state: "off", support: "default", dismissed: false }), true);
  assert.equal(shouldOffer({ state: "needs_home_screen", support: "needs_home_screen", dismissed: false }), true);
  // Closed once: never again.
  assert.equal(shouldOffer({ state: "off", support: "default", dismissed: true }), false);
  assert.equal(shouldOffer({ state: "needs_home_screen", support: "needs_home_screen", dismissed: true }), false);
  // Already allowed by the browser and off here with no decision remembered (signed out
  // and back in): offered again, once. Turned off on purpose is remembered as dismissed.
  assert.equal(shouldOffer({ state: "off", support: "granted", dismissed: false }), true);
  assert.equal(shouldOffer({ state: "off", support: "granted", dismissed: true }), false);
  for (const state of ["on", "blocked", "unsupported", "unavailable"]) assert.equal(shouldOffer({ state, support: "default", dismissed: false }), false, state);
});

// ---- Opening from a notification ---------------------------------------------

test("a notification's address is only ever a page of the app on this same address", () => {
  const origin = "https://capleki.example";
  assert.equal(appPathFrom("/chat/7?company=3", origin), "/chat/7?company=3");
  assert.equal(appPathFrom("/chat", origin), "/chat");
  assert.equal(appPathFrom("https://capleki.example/chat/7#x", origin), "/chat/7");
  assert.equal(appPathFrom("/my-jobs/4", origin), "/my-jobs/4");
  const bad = [
    "https://evil.example/chat/7",
    "//evil.example/chat/7",
    "/\\evil.example/chat",
    "http://capleki.example/chat/7",
    "javascript:alert(1)",
    "data:text/html,hi",
    "/site/ann-co",
    "/quote/abc",
    "/",
    "/chat/../site/ann-co",
    "/api/logout",
    "",
    null,
    undefined,
    7,
    { url: "/chat" },
  ];
  for (const url of bad) assert.equal(appPathFrom(url, origin), null, String(url));
});

test("a notification for another of the person's companies switches first; anything else just tidies the address", () => {
  assert.deepEqual(companyStep(ME, ""), { action: "none" });
  assert.deepEqual(companyStep(ME, "?x=1"), { action: "none" });
  assert.deepEqual(companyStep(ME, "?company=12"), { action: "switch", id: 12 });
  assert.deepEqual(companyStep(ME, "?company=12&x=1"), { action: "switch", id: 12 });
  // The company already open.
  assert.deepEqual(companyStep(ME, "?company=7"), { action: "strip", search: "" });
  assert.deepEqual(companyStep(ME, "?company=7&x=1"), { action: "strip", search: "?x=1" });
  // Not one of theirs, one they cannot use, or not a number.
  for (const search of ["?company=99", "?company=15", "?company=abc", "?company=", "?company=-12", "?company=12.5"]) {
    assert.deepEqual(companyStep(ME, search), { action: "strip", search: "" }, search);
  }
  assert.deepEqual(companyStep(null, "?company=12"), { action: "strip", search: "" });
});

test("the chat page switches company the app's own way, and the app goes where the worker says only if it is the app", () => {
  const page = read("src/chat/ChatPage.jsx");
  assert.match(page, /const step = companyStep\(user, location\.search\);/);
  assert.match(page, /switchCompany\(companyId, pathname\)/);
  const auth = read("src/context/AuthContext.jsx");
  assert.match(auth, /async function switchCompany\(id, to\)/);
  assert.match(auth, /if \(to\) window\.location\.replace\(to\);/);
  const store = read("src/chat/pushStore.js");
  assert.match(store, /const path = appPathFrom\(data\.url, window\.location\.origin\);\s+if \(path\) navigate\(path\);/);
  // A push nudges the unread numbers and the lists at once.
  assert.match(store, /data\.type === PUSH_MESSAGES\.arrived\) \{\s+refreshWhatsNew\(\);\s+chatList\.refresh\(\);\s+jobChats\.refresh\(\);/);
});

test("the worker and the pages use the same words for their messages", () => {
  const worker = read("public/sw.js");
  const block = worker.slice(worker.indexOf("const PUSH_MESSAGES = {"), worker.indexOf("};", worker.indexOf("const PUSH_MESSAGES = {")));
  const found = Object.fromEntries([...block.matchAll(/^\s*(\w+): "([^"]+)",$/gm)].map(([, name, value]) => [name, value]));
  assert.deepEqual(found, { ...PUSH_MESSAGES });
});

test("permission is only ever asked from a tap: one place in the code, never while loading", async () => {
  const files = ["src/utils", "src/chat", "src/pages", "src/components", "src/context", "src"].flatMap((folder) =>
    readdirSync(new URL(`../${folder}/`, import.meta.url))
      .filter((name) => /\.jsx?$/.test(name))
      .map((name) => `${folder}/${name}`),
  );
  const asking = files.filter((path) => /requestPermission/.test(read(path)));
  assert.deepEqual(asking, ["src/utils/push.js"]);
  assert.doesNotMatch(read("public/sw.js"), /requestPermission/);
  // The store's turnOn is only wired to buttons and the switch.
  const callers = files.filter((path) => /pushStore\.turnOn\(\)/.test(read(path)));
  assert.deepEqual(callers.sort(), ["src/chat/PushOffer.jsx", "src/pages/AccountNotifications.jsx"]);
  assert.doesNotMatch(read("src/chat/pushStore.js"), /turnOn/);
});

// ---- "Send me a test" --------------------------------------------------------

test("what a test did, in plain words", () => {
  const device = (extra) => ({ id: 1, this_device: false, accepted: false, removed: false, status: null, ...extra });
  assert.deepEqual(testWords({ sent: 1, devices: [device({ this_device: true, accepted: true, status: 201 })] }), {
    tone: "success",
    words: "Sent. It should show on this device in a moment.",
  });
  assert.equal(
    testWords({ sent: 3, devices: [device({ this_device: true, accepted: true }), device({ accepted: true }), device({ accepted: true })] }).words,
    "Sent. It should show on this device in a moment. Also sent to 2 other devices.",
  );
  assert.match(testWords({ sent: 0, devices: [device({ this_device: true, removed: true, status: 410 })] }).words, /no longer signed up/);
  assert.equal(testWords({ sent: 0, devices: [device({ this_device: true })] }).tone, "warning");
  assert.match(testWords({ sent: 0, devices: [device({ this_device: true })] }).words, /could not be reached/);
  assert.deepEqual(testWords({ sent: 1, devices: [device({ accepted: true })] }), { tone: "info", words: "Sent to 1 other device. This device is not turned on." });
  for (const answer of [null, {}, { devices: [] }, { devices: [device({})] }]) assert.equal(testWords(answer).tone, "warning");
});

// ---- The store ----------------------------------------------------------------

function makeStore(browser, answers) {
  const server = fakeServer(answers);
  const store = createPushStore({ ask: server.ask, env: () => browser, apiBase: () => "https://api.capleki.example" });
  return { store, server };
}

test("with no keys on the server everything is as before: nothing asked of the browser, nothing fails", async () => {
  const browser = fakeBrowser({ permission: "granted", subscription: "https://fcm.googleapis.com/fcm/send/abc" });
  const { store, server } = makeStore(browser, { "GET /api/push": NO_KEYS });
  store.setIdentity("7", ME);
  await settle();
  const snapshot = store.getSnapshot();
  assert.equal(snapshot.loaded, true);
  assert.equal(stateOf(snapshot), "unavailable");
  assert.equal(snapshot.subscribed, false);
  assert.deepEqual(server.calls.map((call) => `${call.method} ${call.path}`), ["GET /api/push"]);
  assert.deepEqual(browser.log, []);
  assert.equal(shouldOffer({ state: stateOf(snapshot), support: snapshot.support, dismissed: snapshot.dismissed }), false);
  // Tapping anyway changes nothing and says why.
  const result = await store.turnOn();
  assert.deepEqual(result, { ok: false, reason: "unavailable" });
  assert.equal(store.getSnapshot().error, "Notifications are not available yet.");
  assert.deepEqual(browser.log, []);
});

test("signing in loads the person's notifications and brings the device up to date, asking them nothing", async () => {
  const browser = fakeBrowser({ permission: "granted", subscription: "https://fcm.googleapis.com/fcm/send/abc" });
  const { store, server } = makeStore(browser, { "GET /api/push": { ...ENABLED, devices: 1 } });
  let told = 0;
  store.subscribe(() => (told += 1));
  store.setIdentity("7", ME);
  await settle();
  const snapshot = store.getSnapshot();
  assert.equal(stateOf(snapshot), "on");
  assert.equal(snapshot.endpoint, "https://fcm.googleapis.com/fcm/send/abc");
  assert.deepEqual(server.calls.map((call) => `${call.method} ${call.path}`), ["GET /api/push", "POST /api/push/subscriptions"]);
  assert.deepEqual(browser.log, []);
  assert.ok(told > 0);
  assert.deepEqual(readPushMemory(browser.storage), { owner: 7, dismissed: false });
  // The worker is told where the API is, for the day the browser replaces the address.
  assert.deepEqual(browser.posted, [{ type: "capleki:push-config", api: "https://api.capleki.example" }]);
  // The same person again: nothing more is asked.
  store.setIdentity("7", ME);
  await settle();
  assert.equal(server.calls.length, 2);
});

test("someone who has not decided is asked nothing at sign-in; a tap turns the device on", async () => {
  const browser = fakeBrowser();
  const { store, server } = makeStore(browser, { "GET /api/push": ENABLED, "POST /api/push/subscriptions": { id: 5, devices: 1 } });
  store.setIdentity("7", ME);
  await settle();
  let snapshot = store.getSnapshot();
  assert.equal(stateOf(snapshot), "off");
  assert.equal(shouldOffer({ state: "off", support: snapshot.support, dismissed: snapshot.dismissed }), true);
  assert.deepEqual(browser.log, []);
  assert.equal(server.calls.length, 1);

  const result = await store.turnOn();
  assert.equal(result.ok, true);
  snapshot = store.getSnapshot();
  assert.equal(stateOf(snapshot), "on");
  assert.equal(snapshot.busy, false);
  assert.equal(snapshot.dismissed, true);
  assert.deepEqual(browser.log, ["ask permission", "subscribe"]);
  assert.deepEqual(readPushMemory(browser.storage), { owner: 7, dismissed: true });

  await store.turnOff();
  snapshot = store.getSnapshot();
  assert.equal(stateOf(snapshot), "off");
  assert.deepEqual(readPushMemory(browser.storage), { owner: null, dismissed: true });
  assert.equal(server.sent("DELETE", "/api/push/subscriptions").length, 1);
  // Turned off on purpose: no offer again, and the next app start leaves it off.
  assert.equal(shouldOffer({ state: "off", support: snapshot.support, dismissed: snapshot.dismissed }), false);
});

test("blocking in the browser shows as blocked, with words, and the offer does not come back", async () => {
  const browser = fakeBrowser({ answer: "denied" });
  const { store } = makeStore(browser, { "GET /api/push": ENABLED });
  store.setIdentity("7", ME);
  await settle();
  await store.turnOn();
  const snapshot = store.getSnapshot();
  assert.equal(stateOf(snapshot), "blocked");
  assert.match(snapshot.error, /blocked/);
  assert.equal(snapshot.dismissed, true);
});

test("the account switch, the test button, closing the offer, and signing out", async () => {
  const browser = fakeBrowser({ permission: "granted", subscription: "https://fcm.googleapis.com/fcm/send/abc" });
  const { store, server } = makeStore(browser, {
    "GET /api/push": ENABLED,
    "PATCH /api/push/preferences": (body) => ({ ...ENABLED, preferences: { messages: body.messages } }),
    "POST /api/push/test": { sent: 1, devices: [{ id: 5, this_device: true, accepted: true, removed: false, status: 201 }] },
  });
  store.setIdentity("7", ME);
  await settle();
  await store.setMessages(false);
  assert.equal(store.getSnapshot().server.preferences.messages, false);
  assert.deepEqual(server.sent("PATCH", "/api/push/preferences")[0].body, { messages: false });

  assert.deepEqual(await store.test(), { tone: "success", words: "Sent. It should show on this device in a moment." });
  assert.deepEqual(server.sent("POST", "/api/push/test")[0].body, { endpoint: "https://fcm.googleapis.com/fcm/send/abc" });

  store.dismiss();
  assert.equal(store.getSnapshot().dismissed, true);
  assert.equal(readPushMemory(browser.storage).dismissed, true);

  store.setIdentity(null);
  assert.equal(store.getSnapshot().who, null);
  assert.equal(store.getSnapshot().server, null);
  assert.equal(await store.test(), null);
});

test("a test the server refuses says so in the server's words; a failed load can be tried again", async () => {
  const browser = fakeBrowser();
  let loads = 0;
  const { store } = makeStore(browser, {
    "GET /api/push": () => ((loads += 1) === 1 ? new TypeError("Failed to fetch") : ENABLED),
    "POST /api/push/test": refusal(409, { code: "no_devices", errors: { push: ["Turn on notifications on this device first."] } }),
  });
  store.setIdentity("7", ME);
  await settle();
  assert.equal(store.getSnapshot().loaded, true);
  assert.equal(store.getSnapshot().server, null);
  assert.ok(store.getSnapshot().loadError);
  await store.reload();
  assert.equal(store.getSnapshot().server.enabled, true);
  assert.equal(store.getSnapshot().loadError, null);
  assert.deepEqual(await store.test(), { tone: "danger", words: "Turn on notifications on this device first." });
  assert.equal(store.getSnapshot().busy, false);
});

test("a test that finds this device gone signs it up again and says so", async () => {
  const browser = fakeBrowser({ permission: "granted", subscription: "https://fcm.googleapis.com/fcm/send/abc" });
  const { store, server } = makeStore(browser, {
    "GET /api/push": ENABLED,
    "POST /api/push/test": () => {
      // The push service has dropped the address, and so has the browser.
      browser.holder.current = null;
      return { sent: 0, devices: [{ id: 5, this_device: true, accepted: false, removed: true, status: 410 }] };
    },
  });
  store.setIdentity("7", ME);
  await settle();
  assert.deepEqual(await store.test(), { tone: "info", words: "This device had dropped off and is signed up again. Send another test." });
  assert.deepEqual(browser.log, ["subscribe"]);
  assert.equal(store.getSnapshot().endpoint, "https://fcm.googleapis.com/fcm/send/new-1");
  assert.equal(server.sent("POST", "/api/push/subscriptions").length, 2);
});

const GONE = { sent: 0, devices: [{ id: 5, this_device: true, accepted: false, removed: true, status: 410 }] };

test("a test that finds this device gone while the browser still hands out the dead address gets a new one", async () => {
  // Before the fix the dead address was sent to the server again, every time, for ever.
  const dead = "https://fcm.googleapis.com/fcm/send/dead";
  const browser = fakeBrowser({ permission: "granted", subscription: dead });
  const { store, server } = makeStore(browser, {
    "GET /api/push": ENABLED,
    "POST /api/push/test": (body) => (body.endpoint === dead ? GONE : { sent: 1, devices: [{ id: 6, this_device: true, accepted: true, removed: false, status: 201 }] }),
  });
  store.setIdentity("7", ME);
  await settle();
  assert.deepEqual(await store.test(), { tone: "info", words: "This device had dropped off and is signed up again. Send another test." });
  assert.deepEqual(browser.log, [`unsubscribe ${dead}`, "subscribe"]);
  assert.equal(store.getSnapshot().endpoint, "https://fcm.googleapis.com/fcm/send/new-1");
  assert.equal(stateOf(store.getSnapshot()), "on");
  assert.deepEqual(server.sent("POST", "/api/push/subscriptions").at(-1).body.endpoint, "https://fcm.googleapis.com/fcm/send/new-1");
  // The next test goes to the new address and arrives: no loop.
  assert.deepEqual(await store.test(), { tone: "success", words: "Sent. It should show on this device in a moment." });
  assert.deepEqual(server.sent("POST", "/api/push/test").map((call) => call.body.endpoint), [dead, "https://fcm.googleapis.com/fcm/send/new-1"]);
  assert.deepEqual(browser.log, [`unsubscribe ${dead}`, "subscribe"]);
});

test("a dead address the browser will not let go of turns the device off, with words that say what to do", async () => {
  const dead = "https://fcm.googleapis.com/fcm/send/dead";
  const browser = fakeBrowser({ permission: "granted", subscription: dead });
  browser.holder.current.unsubscribe = async () => {
    browser.log.push("unsubscribe refused");
    throw new Error("could not unsubscribe");
  };
  const { store, server } = makeStore(browser, { "GET /api/push": ENABLED, "POST /api/push/test": GONE });
  store.setIdentity("7", ME);
  await settle();
  const answer = await store.test();
  assert.deepEqual(answer, { tone: "warning", words: "This device was no longer signed up for notifications. Turn it on again." });
  const snapshot = store.getSnapshot();
  assert.equal(stateOf(snapshot), "off");
  assert.equal(snapshot.endpoint, null);
  assert.equal(snapshot.busy, false);
  // The server is not left holding the dead address, and the device is not signed up
  // again by itself at the next app start.
  assert.deepEqual(server.sent("DELETE", "/api/push/subscriptions").map((call) => call.body), [{ endpoint: dead }]);
  assert.equal(readPushMemory(browser.storage).owner, null);
  assert.ok(!browser.log.includes("subscribe"));
});

test("a dead address is dropped and no new one can be made: the device shows off", async () => {
  const dead = "https://fcm.googleapis.com/fcm/send/dead";
  const browser = fakeBrowser({ permission: "granted", subscription: dead });
  (await browser.nav.serviceWorker.getRegistration()).pushManager.subscribe = async () => {
    throw new Error("push service error");
  };
  const { store } = makeStore(browser, { "GET /api/push": ENABLED, "POST /api/push/test": GONE });
  store.setIdentity("7", ME);
  await settle();
  assert.match((await store.test()).words, /Turn it on again/);
  assert.equal(stateOf(store.getSnapshot()), "off");
  assert.equal(browser.holder.current, null);
});

test("the browser forgets an address only when it is the one named", async () => {
  const browser = fakeBrowser({ permission: "granted", subscription: "https://fcm.googleapis.com/fcm/send/abc" });
  assert.equal(await dropDevice({ nav: browser.nav, endpoint: "https://fcm.googleapis.com/fcm/send/other" }), true);
  assert.deepEqual(browser.log, []);
  assert.equal(await dropDevice({ nav: browser.nav, endpoint: "https://fcm.googleapis.com/fcm/send/abc" }), true);
  assert.deepEqual(browser.log, ["unsubscribe https://fcm.googleapis.com/fcm/send/abc"]);
  assert.equal(await dropDevice({ nav: browser.nav, endpoint: "https://fcm.googleapis.com/fcm/send/abc" }), true);
  assert.equal(await dropDevice({ nav: fakeBrowser({ worker: false }).nav, endpoint: "x" }), true);
});

test("after signing out and back in, the same person is offered notifications again and a tap turns them on with no question", async () => {
  // Signing out turned the device off in the browser and forgot the memory; the browser's
  // permission stays granted. Before the fix nothing offered to turn it back on.
  const browser = fakeBrowser({ permission: "granted" });
  const { store, server } = makeStore(browser, { "GET /api/push": ENABLED, "POST /api/push/subscriptions": { id: 5, devices: 1 } });
  store.setIdentity("7", ME);
  await settle();
  let snapshot = store.getSnapshot();
  assert.equal(stateOf(snapshot), "off");
  assert.equal(shouldOffer({ state: stateOf(snapshot), dismissed: snapshot.dismissed }), true);
  // Still nothing done without a tap.
  assert.deepEqual(browser.log, []);
  assert.deepEqual(server.calls.map((call) => `${call.method} ${call.path}`), ["GET /api/push"]);
  await store.turnOn();
  snapshot = store.getSnapshot();
  assert.equal(stateOf(snapshot), "on");
  assert.equal(shouldOffer({ state: stateOf(snapshot), dismissed: snapshot.dismissed }), false);
});

test("drawn on the server (no browser) the store does nothing and does not fail", async () => {
  const server = fakeServer({ "GET /api/push": ENABLED });
  const store = createPushStore({ ask: server.ask, env: () => null });
  store.setIdentity("7", ME);
  await settle();
  assert.equal(await store.turnOn(), undefined);
  assert.equal(await store.turnOff(), undefined);
  store.dismiss();
  store.check();
  assert.equal(stateOf(store.getSnapshot()), "unsupported");
});

// ---- Muted conversations in the totals -----------------------------------------

test("a muted conversation is left out of the totals, as the server leaves it out", () => {
  const list = [
    { id: 1, unread: 3, muted: false },
    { id: 2, unread: 5, muted: true },
    { id: 3, unread: 1 },
  ];
  assert.equal(totalUnread(list), 4);
  assert.equal(totalUnread(list.map((item) => ({ ...item, muted: true }))), 0);
  // Its own count is untouched: muting marks nothing read.
  assert.equal(list[1].unread, 5);
  // Muting takes its share off a total; unmuting puts it back; no change, no move.
  assert.equal(mutedChange({ id: 2, unread: 5, muted: false }, { id: 2, unread: 5, muted: true }), -5);
  assert.equal(mutedChange({ id: 2, unread: 5, muted: true }, { id: 2, unread: 5, muted: false }), 5);
  assert.equal(mutedChange({ id: 2, unread: 5, muted: true }, { id: 2, unread: 5, muted: true }), 0);
  assert.equal(mutedChange(undefined, { id: 2, unread: 5, muted: true }), 0);
  assert.equal(mutedChange({ id: 2, unread: 0 }, { id: 2, unread: 0, muted: true }), 0);
  // The badges add the two server totals, which already leave muted conversations out.
  assert.deepEqual(chatCounts({ unread: 4, jobs_unread: 2 }), { team: 4, jobs: 2, total: 6 });
  assert.equal(muteWords({ muted: false }), "Mute notifications");
  assert.equal(muteWords({ muted: true }), "Unmute notifications");
});

test("muting shows in the lists and the badges at once, and reading a muted conversation moves no badge", () => {
  const store = read("src/chat/chatStore.js");
  assert.match(store, /api\(`\/api\/chat\/conversations\/\$\{conversationId\}\/mute`, \{ method: "PUT", body: \{ muted: Boolean\(muted\) \} \}\)/);
  assert.match(store, /if \(list\.loaded\) showUnread\(\{ unread: totalUnread\(list\.conversations\) \}\);/);
  assert.match(store, /if \(team\?\.unread && !team\.muted\)/);
  assert.match(store, /if \(job\?\.unread && !job\.muted\)/);
});

// ---- Quiet hours ---------------------------------------------------------------

test("the quiet hours form starts from what is saved, with sensible times when none are", () => {
  assert.deepEqual(quietHoursDraft(null), { enabled: false, start: "20:00", end: "06:00" });
  assert.deepEqual(quietHoursDraft({ enabled: false, start: null, end: null }), { enabled: false, start: "20:00", end: "06:00" });
  assert.deepEqual(quietHoursDraft({ enabled: true, start: "08:00", end: "16:00" }), { enabled: true, start: "08:00", end: "16:00" });
  assert.deepEqual(quietHoursDraft({ enabled: true, start: "8pm", end: "25:00" }), { enabled: true, start: "20:00", end: "06:00" });
});

test("the quiet hours form is checked before it is sent, in the server's own words", () => {
  assert.deepEqual(checkQuietHours({ enabled: true, start: "20:00", end: "06:00" }), { body: { enabled: true, start: "20:00", end: "06:00" } });
  assert.deepEqual(checkQuietHours({ enabled: true, start: "08:00", end: "16:00" }), { body: { enabled: true, start: "08:00", end: "16:00" } });
  // Turned off: the saved hours are kept, whatever is in the boxes.
  assert.deepEqual(checkQuietHours({ enabled: false, start: "", end: "nonsense" }), { body: { enabled: false } });
  assert.deepEqual(checkQuietHours(null), { body: { enabled: false } });
  assert.deepEqual(checkQuietHours({ enabled: true, start: "", end: "06:00" }), { error: "Choose when quiet hours start and end." });
  assert.deepEqual(checkQuietHours({ enabled: true, start: "20:00", end: "" }), { error: "Choose when quiet hours start and end." });
  assert.deepEqual(checkQuietHours({ enabled: true, start: "20:00", end: "20:00" }), { error: "Quiet hours cannot start and end at the same time." });
  for (const bad of ["8:00", "24:00", "20:60", "20:00:00", "8pm"]) {
    assert.deepEqual(checkQuietHours({ enabled: true, start: bad, end: "06:00" }), { error: "Use 24-hour times such as 20:00." }, bad);
  }
});

test("Save has something to do only when the form differs from what is saved", () => {
  const saved = { enabled: true, start: "20:00", end: "06:00" };
  assert.equal(quietHoursChanged({ enabled: true, start: "20:00", end: "06:00" }, saved), false);
  assert.equal(quietHoursChanged({ enabled: true, start: "21:00", end: "06:00" }, saved), true);
  assert.equal(quietHoursChanged({ enabled: false, start: "20:00", end: "06:00" }, saved), true);
  // While off, the times in the boxes do not matter.
  assert.equal(quietHoursChanged({ enabled: false, start: "01:00", end: "02:00" }, { enabled: false, start: null, end: null }), false);
  assert.equal(quietHoursChanged({ enabled: true, start: "20:00", end: "06:00" }, null), true);
});

test("quiet hours in words", () => {
  assert.equal(clockWords("20:00"), "8:00 PM");
  assert.equal(clockWords("06:05"), "6:05 AM");
  assert.equal(clockWords("00:00"), "12:00 AM");
  assert.equal(clockWords("12:30"), "12:30 PM");
  assert.equal(clockWords("nope"), "");
  assert.equal(quietHoursWords({ enabled: true, start: "20:00", end: "06:00" }), "8:00 PM to 6:00 AM the next day");
  assert.equal(quietHoursWords({ enabled: true, start: "08:00", end: "16:00" }), "8:00 AM to 4:00 PM");
  assert.equal(quietHoursWords({ enabled: false, start: "08:00", end: "16:00" }), "");
  assert.equal(quietHoursWords({ enabled: true, start: null, end: null }), "");
  assert.equal(quietHoursWords(null), "");
  assert.match(QUIET_HOURS_MEANING, /No notifications during these hours\. Messages still arrive/);
  assert.doesNotMatch(QUIET_HOURS_MEANING, /[—–]/);
});

test("the push helpers touch no browser object by themselves", () => {
  for (const path of ["src/utils/push.js", "src/utils/quietHours.js"]) {
    const source = read(path)
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .replace(/^\s*\/\/.*$/gm, "");
    assert.doesNotMatch(source, /\b(window|document|navigator|localStorage)\b/, path);
    assert.doesNotMatch(source, /setInterval|setTimeout/, path);
  }
});

test("what a device remembered under the app's old name is still read, then moved to the new name", () => {
  const storage = fakeStorage({ "cjt:push": '{"owner":7,"dismissed":true}' });
  assert.deepEqual(readPushMemory(storage), { owner: 7, dismissed: true });
  assert.deepEqual(writePushMemory(storage, { dismissed: false }), { owner: 7, dismissed: false });
  assert.deepEqual([...storage.kept.keys()], ["capleki:push"]);
  // Forgetting clears both names, so nothing old comes back.
  const old = fakeStorage({ "cjt:push": '{"owner":7,"dismissed":true}' });
  forgetPushMemory(old);
  assert.deepEqual(readPushMemory(old), { owner: null, dismissed: false });
});
