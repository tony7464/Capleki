// Run with: npm test. The push part of the service worker (public/sw.js), run against a fake
// browser: a push always shows a notification, a tap only ever opens the app's own pages,
// the app icon's count, and what happens when the browser replaces the device's address.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const SOURCE = readFileSync(new URL("../public/sw.js", import.meta.url), "utf8");
const ORIGIN = "https://capleki.example";

// A window the browser has open. log gets "focus <url>".
function fakeWindow(path, { focused = false, visible = false, origin = ORIGIN, log = [], focusFails = false } = {}) {
  const client = {
    url: origin + path,
    focused,
    visibilityState: visible || focused ? "visible" : "hidden",
    messages: [],
    postMessage: (message) => client.messages.push(message),
    focus: async () => {
      if (focusFails) throw new Error("Not allowed to focus a window.");
      log.push(`focus ${client.url}`);
      return client;
    },
  };
  return client;
}

// Start the worker with windows open. badge false: a device with no icon count.
// showThrows: showNotification throws at once that many times, instead of answering no.
// held: the address the browser already holds.  subscribeFails: no new one can be made.
function startWorker({ windows = [], badge = true, showFails = 0, showThrows = 0, matchFails = false, network, held = null, subscribeFails = false, origin = ORIGIN } = {}) {
  const handlers = {};
  const shown = [];
  const opened = [];
  const badges = [];
  const fetched = [];
  const boxes = new Map();
  const made = [];
  let failures = showFails;
  let throwsLeft = showThrows;
  const caches = {
    open: async (name) => {
      if (!boxes.has(name)) boxes.set(name, new Map());
      const box = boxes.get(name);
      return { match: async (key) => box.get(key)?.clone(), put: async (key, response) => box.set(key, response) };
    },
    keys: async () => [...boxes.keys()],
    delete: async (name) => boxes.delete(name),
  };
  const self = {
    location: { origin },
    addEventListener: (type, handler) => {
      handlers[type] = handler;
    },
    skipWaiting: () => {},
    clients: {
      claim: async () => {},
      matchAll: async (options) => {
        assert.deepEqual(options, { type: "window", includeUncontrolled: true });
        if (matchFails) throw new Error("no clients");
        return windows;
      },
      openWindow: async (url) => {
        opened.push(url);
        return null;
      },
    },
    registration: {
      showNotification: (title, options) => {
        if (throwsLeft > 0) {
          throwsLeft -= 1;
          throw new TypeError("showNotification threw");
        }
        if (failures > 0) {
          failures -= 1;
          return Promise.reject(new Error("could not show"));
        }
        shown.push({ title, ...options });
        return Promise.resolve();
      },
      pushManager: {
        getSubscription: async () => held,
        subscribe: async (options) => {
          if (subscribeFails) throw new DOMException("Registration failed - permission denied", "NotAllowedError");
          made.push(options);
          return { endpoint: "https://fcm.googleapis.com/fcm/send/made", toJSON: () => ({ endpoint: "https://fcm.googleapis.com/fcm/send/made", expirationTime: null, keys: { p256dh: "p", auth: "a" } }) };
        },
      },
    },
    navigator: badge
      ? { setAppBadge: async (count) => badges.push(["set", count]), clearAppBadge: async () => badges.push(["clear"]) }
      : {},
  };
  const fetch = async (url, options) => {
    fetched.push({ url, ...options });
    if (network) return network(url, options);
    return new Response("{}", { status: 200 });
  };
  new Function("self", "caches", "fetch", SOURCE)(self, caches, fetch);

  // Send one event; resolves once everything the worker asked to wait for is done.
  async function send(type, extra = {}) {
    const waits = [];
    handlers[type]({ ...extra, waitUntil: (promise) => waits.push(promise) });
    await Promise.all(waits);
  }
  // A push whose data is this value (an object is sent as JSON; undefined is no data at all).
  const push = (payload, { broken = false } = {}) =>
    send("push", {
      data:
        payload === undefined
          ? null
          : {
              json: () => {
                if (broken) throw new SyntaxError("Unexpected token");
                return JSON.parse(JSON.stringify(payload));
              },
            },
    });
  // A tap on a notification carrying this data.
  async function tap(data) {
    const notification = { data, closed: 0, close: () => (notification.closed += 1) };
    await send("notificationclick", { notification });
    return notification;
  }
  return { handlers, shown, opened, badges, fetched, boxes, made, send, push, tap };
}

const MESSAGE = {
  type: "chat_message",
  title: "Lena Park in Gutter crew",
  body: "Bring the long ladder",
  tag: "chat-7",
  url: "/chat/7?company=3",
  conversation_id: 7,
  conversation_kind: "group",
  message_id: 41,
  company_id: 3,
  badge: 4,
};

test("a push shows a notification with the server's words, its tag, and where to go", async () => {
  const worker = startWorker();
  await worker.push(MESSAGE);
  assert.deepEqual(worker.shown, [
    {
      title: "Lena Park in Gutter crew",
      body: "Bring the long ladder",
      tag: "chat-7",
      renotify: false,
      icon: "/icons/icon-192.png",
      badge: "/icons/badge-96.png",
      data: { url: "/chat/7?company=3" },
    },
  ]);
  // The files it names are really there.
  for (const file of ["icon-192.png", "badge-96.png"]) {
    const bytes = readFileSync(new URL(`../public/icons/${file}`, import.meta.url));
    assert.deepEqual([...bytes.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10], file);
  }
});

test("the test push shows too, and goes to the chat list", async () => {
  const worker = startWorker();
  await worker.push({ type: "test", title: "Capleki", body: "Test notification. It works.", tag: "test", url: "/chat" });
  assert.equal(worker.shown[0].title, "Capleki");
  assert.equal(worker.shown[0].body, "Test notification. It works.");
  assert.equal(worker.shown[0].tag, "test");
  assert.deepEqual(worker.shown[0].data, { url: "/chat" });
  // No count in it: the icon is left alone.
  assert.deepEqual(worker.badges, []);
});

test("an empty or unreadable push still shows a plain New message", async () => {
  const cases = [
    (worker) => worker.push(undefined),
    (worker) => worker.push({}, { broken: true }),
    (worker) => worker.push({}),
    (worker) => worker.push([1, 2]),
    (worker) => worker.push("hello"),
    (worker) => worker.push(null),
    (worker) => worker.push({ title: 5, body: { x: 1 }, tag: ["a"], url: 9, badge: "4" }),
    (worker) => worker.push({ title: "   ", body: "" }),
  ];
  for (const [index, run] of cases.entries()) {
    const worker = startWorker();
    await run(worker);
    assert.equal(worker.shown.length, 1, `case ${index}`);
    assert.equal(worker.shown[0].title, "Capleki", `case ${index}`);
    assert.equal(worker.shown[0].body, "New message", `case ${index}`);
    assert.equal(worker.shown[0].tag, "capleki", `case ${index}`);
    assert.equal(worker.shown[0].renotify, false, `case ${index}`);
    assert.deepEqual(worker.shown[0].data, { url: "/chat" }, `case ${index}`);
    assert.deepEqual(worker.badges, [], `case ${index}`);
  }
});

test("a notification is shown even when everything around it fails", async () => {
  // The first try at showing fails: a plain one is shown instead.
  const worker = startWorker({ showFails: 1 });
  await worker.push(MESSAGE);
  assert.deepEqual(worker.shown, [{ title: "Capleki", body: "New message", data: { url: "/chat" } }]);
  // A browser that throws on the spot, instead of answering no: the plain one still shows.
  // (Before the fix the throw escaped the handler and nothing at all was shown.)
  const thrower = startWorker({ showThrows: 1 });
  await thrower.push(MESSAGE);
  assert.deepEqual(thrower.shown, [{ title: "Capleki", body: "New message", data: { url: "/chat" } }]);
  // The windows cannot be listed, and the device has no icon count.
  const bare = startWorker({ matchFails: true, badge: false });
  await bare.push(MESSAGE);
  assert.equal(bare.shown.length, 1);
  assert.equal(bare.shown[0].title, "Lena Park in Gutter crew");
});

test("very long words are cut, not refused", async () => {
  const worker = startWorker();
  await worker.push({ ...MESSAGE, title: "T".repeat(500), body: "B".repeat(2000), tag: "g".repeat(300) });
  assert.equal(worker.shown[0].title.length, 120);
  assert.equal(worker.shown[0].body.length, 300);
  assert.equal(worker.shown[0].tag.length, 64);
});

test("the count on the app's icon is set from the push, cleared at zero, and skipped where there is none", async () => {
  const worker = startWorker();
  await worker.push(MESSAGE);
  await worker.push({ ...MESSAGE, badge: 0 });
  await worker.push({ ...MESSAGE, badge: 12 });
  assert.deepEqual(worker.badges, [["set", 4], ["clear"], ["set", 12]]);
  // Not a whole number at or above zero: left alone.
  const odd = startWorker();
  for (const badge of [-1, 2.5, "4", null, undefined, {}]) await odd.push({ ...MESSAGE, badge });
  assert.deepEqual(odd.badges, []);
  assert.equal(odd.shown.length, 6);
  // No icon count on this device.
  const none = startWorker({ badge: false });
  await none.push(MESSAGE);
  assert.equal(none.shown.length, 1);
});

test("open app windows are told a push arrived, so their numbers catch up at once; public pages are not", async () => {
  const app = fakeWindow("/jobs/4");
  const chat = fakeWindow("/chat/7", { focused: true });
  const website = fakeWindow("/site/ann-co");
  const landing = fakeWindow("/");
  const elsewhere = fakeWindow("/chat", { origin: "https://other.example" });
  const worker = startWorker({ windows: [app, chat, website, landing, elsewhere] });
  await worker.push(MESSAGE);
  const told = { type: "capleki:push", conversation_id: 7, company_id: 3 };
  assert.deepEqual(app.messages, [told]);
  assert.deepEqual(chat.messages, [told]);
  assert.deepEqual(website.messages, []);
  assert.deepEqual(landing.messages, []);
  assert.deepEqual(elsewhere.messages, []);
  // The message carries no words from the push: only which conversation.
  await worker.push(undefined);
  assert.deepEqual(app.messages[1], { type: "capleki:push", conversation_id: null, company_id: null });
});

test("a tap brings an open app window forward and tells it where to go", async () => {
  const log = [];
  const hidden = fakeWindow("/jobs/4", { log });
  const front = fakeWindow("/schedule", { focused: true, log });
  const worker = startWorker({ windows: [hidden, front] });
  const notification = await worker.tap({ url: "/chat/7?company=3" });
  assert.equal(notification.closed, 1);
  assert.deepEqual(log, [`focus ${ORIGIN}/schedule`]);
  assert.deepEqual(front.messages, [{ type: "capleki:open", url: "/chat/7?company=3" }]);
  assert.deepEqual(hidden.messages, []);
  assert.deepEqual(worker.opened, []);

  // None in front: one that is showing, else the first.
  const showing = fakeWindow("/jobs/4", { visible: true });
  const other = fakeWindow("/clients");
  await startWorker({ windows: [other, showing] }).tap({ url: "/chat/7" });
  assert.deepEqual(showing.messages, [{ type: "capleki:open", url: "/chat/7" }]);
  assert.deepEqual(other.messages, []);
});

test("with no app window open, or one that cannot be brought forward, a tap opens a new one", async () => {
  const none = startWorker();
  await none.tap({ url: "/chat/7?company=3" });
  assert.deepEqual(none.opened, ["/chat/7?company=3"]);

  // A business's website or the landing page in a tab is not the app.
  const website = fakeWindow("/site/ann-co", { focused: true });
  const publicOnly = startWorker({ windows: [website, fakeWindow("/", { visible: true })] });
  await publicOnly.tap({ url: "/chat/7" });
  assert.deepEqual(publicOnly.opened, ["/chat/7"]);
  assert.deepEqual(website.messages, []);

  const stuck = fakeWindow("/jobs/4", { focusFails: true });
  const blocked = startWorker({ windows: [stuck] });
  await blocked.tap({ url: "/chat/7" });
  assert.deepEqual(blocked.opened, ["/chat/7"]);
  assert.deepEqual(stuck.messages, []);

  const failing = startWorker({ matchFails: true });
  await failing.tap({ url: "/chat/7" });
  assert.deepEqual(failing.opened, ["/chat/7"]);
});

test("a window on the sign-in page is not handed a tap: a new window is opened, so the address is kept", async () => {
  // Nobody is signed in on those pages, so nothing there listens for where to go.
  for (const path of ["/login", "/login?next=%2Fjobs", "/start", "/start/"]) {
    const log = [];
    const signedOut = fakeWindow(path, { focused: true, log });
    const worker = startWorker({ windows: [signedOut] });
    await worker.tap({ url: "/chat/7?company=3" });
    assert.deepEqual(worker.opened, ["/chat/7?company=3"], path);
    assert.deepEqual(signedOut.messages, [], path);
    assert.deepEqual(log, [], path);
  }
  // With a signed-in window open too, that one is used, even though the other is in front.
  const login = fakeWindow("/login", { focused: true });
  const app = fakeWindow("/jobs/4");
  const both = startWorker({ windows: [login, app] });
  await both.tap({ url: "/chat/7" });
  assert.deepEqual(app.messages, [{ type: "capleki:open", url: "/chat/7" }]);
  assert.deepEqual(login.messages, []);
  assert.deepEqual(both.opened, []);
});

test("a tap only ever opens the app's own pages on this address, whatever the push said", async () => {
  const bad = [
    "https://evil.example/chat/7",
    "//evil.example/chat/7",
    "/\\evil.example/chat",
    "\\\\evil.example/chat",
    "http://capleki.example/chat/7",
    "https://capleki.example.evil.example/chat",
    "https://capleki.example@evil.example/chat",
    "javascript:alert(1)",
    "data:text/html,<script>alert(1)</script>",
    "/site/ann-co",
    "/quote/abc",
    "/pay/abc",
    "/",
    "/api/logout",
    "/chat/../site/ann-co",
    "/chatter",
    "",
    "   ",
    7,
    null,
    undefined,
    { href: "/chat" },
  ];
  for (const url of bad) {
    // Both when the push arrives...
    const worker = startWorker();
    await worker.push({ ...MESSAGE, url });
    assert.deepEqual(worker.shown[0].data, { url: "/chat" }, `push ${String(url)}`);
    // ...and again when the notification is tapped, with no window open and with one.
    await worker.tap({ url });
    assert.deepEqual(worker.opened, ["/chat"], `tap ${String(url)}`);
    const open = fakeWindow("/jobs/4", { focused: true });
    await startWorker({ windows: [open] }).tap({ url });
    assert.deepEqual(open.messages, [{ type: "capleki:open", url: "/chat" }], `tap with a window ${String(url)}`);
  }
  // A notification with no data at all.
  const worker = startWorker();
  await worker.tap(undefined);
  await worker.tap(null);
  assert.deepEqual(worker.opened, ["/chat", "/chat"]);
});

test("the app's own addresses are kept as paths, whole address or not", async () => {
  const good = [
    ["/chat/7?company=3", "/chat/7?company=3"],
    ["/chat", "/chat"],
    [`${ORIGIN}/chat/7`, "/chat/7"],
    ["/chat/7#latest", "/chat/7"],
    ["/my-jobs/12", "/my-jobs/12"],
    ["/jobs/12", "/jobs/12"],
  ];
  for (const [url, path] of good) {
    const worker = startWorker();
    await worker.push({ ...MESSAGE, url });
    assert.deepEqual(worker.shown[0].data, { url: path }, url);
    await worker.tap(worker.shown[0].data);
    assert.deepEqual(worker.opened, [path], url);
  }
});

test("nothing in the worker's own words carries money or contact details", () => {
  const push = SOURCE.slice(SOURCE.indexOf("// --- Push notifications ---"));
  assert.ok(push.length > 1000);
  const code = push.replace(/^\s*\/\/.*$/gm, "");
  assert.doesNotMatch(code, /price|total|amount|cents|invoice|phone|email/i);
  // It shows only what the server sent as title and body.
  assert.match(push, /pushText\(push\.title, "Capleki", 120\)/);
  assert.match(push, /body: pushText\(push\.body, "New message", 300\)/);
});

// ---- When the browser replaces this device's address ---------------------------

const API = "https://api.capleki.example";
const config = (worker, api) => worker.send("message", { data: { type: "capleki:push-config", api } });

test("the worker remembers where the API is only when a page tells it something sensible", async () => {
  const worker = startWorker();
  const refused = [
    "http://api.capleki.example",
    "https://api.capleki.example/path",
    "javascript:alert(1)",
    "nonsense",
    null,
    7,
    undefined,
    // Another site, however it is dressed up: a device's address is never sent there.
    "https://evil.example",
    "https://api.capleki.example.evil.example",
    "https://evilcapleki.example",
    "https://capleki.example.evil",
  ];
  for (const api of refused) await config(worker, api);
  assert.equal(worker.boxes.get("capleki-push")?.size || 0, 0);
  await worker.send("message", { data: { type: "something-else", api: API } });
  await worker.send("message", { data: null });
  assert.equal(worker.boxes.get("capleki-push")?.size || 0, 0);
  await config(worker, API);
  assert.deepEqual(await worker.boxes.get("capleki-push").get("/__capleki_push_config__").clone().json(), { api: API });
  // The same address as the pages (the API served with the app).
  await config(worker, "");
  assert.deepEqual(await worker.boxes.get("capleki-push").get("/__capleki_push_config__").clone().json(), { api: "" });
  // This very host, and from the www name the API beside the bare name.
  await config(worker, ORIGIN);
  assert.deepEqual(await worker.boxes.get("capleki-push").get("/__capleki_push_config__").clone().json(), { api: ORIGIN });
  const www = startWorker({ origin: "https://www.capleki.example" });
  await config(www, API);
  assert.deepEqual(await www.boxes.get("capleki-push").get("/__capleki_push_config__").clone().json(), { api: API });
  await config(www, "https://evil.example");
  assert.deepEqual(await www.boxes.get("capleki-push").get("/__capleki_push_config__").clone().json(), { api: API });
});

test("an address learned before is checked again when it is used", async () => {
  const worker = startWorker();
  await config(worker, API);
  // Something else got into the saved note: it is not used.
  worker.boxes.get("capleki-push").set("/__capleki_push_config__", new Response(JSON.stringify({ api: "https://evil.example" })));
  await worker.send("pushsubscriptionchange", { oldSubscription: { endpoint: "https://fcm.googleapis.com/fcm/send/old" }, newSubscription: { endpoint: "https://fcm.googleapis.com/fcm/send/new", keys: {} } });
  assert.deepEqual(worker.fetched, []);
});

test("when no new address can be made, the old one is still removed from the server", async () => {
  // Permission was taken away: the browser says the address changed and will make no new one.
  const page = fakeWindow("/jobs/4");
  const worker = startWorker({ windows: [page], subscribeFails: true });
  await config(worker, API);
  const key = new Uint8Array([4, 1, 2, 3]).buffer;
  await worker.send("pushsubscriptionchange", { oldSubscription: { endpoint: "https://fcm.googleapis.com/fcm/send/old", options: { applicationServerKey: key } }, newSubscription: null });
  assert.deepEqual(worker.fetched.map((call) => [call.method, JSON.parse(call.body)]), [["DELETE", { endpoint: "https://fcm.googleapis.com/fcm/send/old" }]]);
  assert.deepEqual(page.messages, [{ type: "capleki:push-sync" }]);
});

test("an event that names no addresses uses the one the browser already holds", async () => {
  const held = { endpoint: "https://updates.push.services.mozilla.com/wpush/v2/held", toJSON: () => ({ endpoint: "https://updates.push.services.mozilla.com/wpush/v2/held", keys: { p256dh: "p", auth: "a" } }) };
  const worker = startWorker({ held });
  await config(worker, API);
  await worker.send("pushsubscriptionchange", {});
  assert.deepEqual(worker.fetched.map((call) => [call.method, JSON.parse(call.body)]), [
    ["POST", { endpoint: "https://updates.push.services.mozilla.com/wpush/v2/held", keys: { p256dh: "p", auth: "a" }, expirationTime: null }],
  ]);
  assert.deepEqual(worker.made, []);
});

test("the old address is kept on the server when the new one was not taken", async () => {
  const worker = startWorker({ network: () => new Response("{}", { status: 401 }) });
  await config(worker, API);
  await worker.send("pushsubscriptionchange", { oldSubscription: { endpoint: "https://fcm.googleapis.com/fcm/send/old" }, newSubscription: { endpoint: "https://fcm.googleapis.com/fcm/send/new", keys: {} } });
  assert.deepEqual(worker.fetched.map((call) => call.method), ["POST"]);
});

test("a replaced address is sent to the server with the login cookie, the old one removed, and open pages told", async () => {
  const page = fakeWindow("/jobs/4");
  const worker = startWorker({ windows: [page] });
  await config(worker, API);
  const next = { endpoint: "https://fcm.googleapis.com/fcm/send/new", toJSON: () => ({ endpoint: "https://fcm.googleapis.com/fcm/send/new", expirationTime: null, keys: { p256dh: "p", auth: "a" }, extra: 1 }) };
  await worker.send("pushsubscriptionchange", { oldSubscription: { endpoint: "https://fcm.googleapis.com/fcm/send/old" }, newSubscription: next });
  assert.deepEqual(
    worker.fetched.map((call) => [call.method, call.url, call.credentials, call.headers["Content-Type"], JSON.parse(call.body)]),
    [
      ["POST", `${API}/api/push/subscriptions`, "include", "application/json", { endpoint: "https://fcm.googleapis.com/fcm/send/new", keys: { p256dh: "p", auth: "a" }, expirationTime: null }],
      ["DELETE", `${API}/api/push/subscriptions`, "include", "application/json", { endpoint: "https://fcm.googleapis.com/fcm/send/old" }],
    ],
  );
  assert.deepEqual(page.messages, [{ type: "capleki:push-sync" }]);
  assert.deepEqual(worker.made, []);
});

test("when the browser hands over no new address the worker makes one with the same key", async () => {
  const worker = startWorker();
  await config(worker, "");
  const key = new Uint8Array([4, 1, 2, 3]).buffer;
  await worker.send("pushsubscriptionchange", { oldSubscription: { endpoint: "https://fcm.googleapis.com/fcm/send/old", options: { applicationServerKey: key } }, newSubscription: null });
  assert.deepEqual(worker.made, [{ userVisibleOnly: true, applicationServerKey: key }]);
  assert.equal(worker.fetched[0].url, "/api/push/subscriptions");
  assert.equal(JSON.parse(worker.fetched[0].body).endpoint, "https://fcm.googleapis.com/fcm/send/made");
});

test("with nowhere to send it, or no signal, the worker fails quietly and the pages are still told", async () => {
  const page = fakeWindow("/chat");
  const unknown = startWorker({ windows: [page] });
  await unknown.send("pushsubscriptionchange", { oldSubscription: { endpoint: "https://fcm.googleapis.com/fcm/send/old" }, newSubscription: { endpoint: "https://fcm.googleapis.com/fcm/send/new", keys: {} } });
  assert.deepEqual(unknown.fetched, []);
  assert.deepEqual(page.messages, [{ type: "capleki:push-sync" }]);

  const other = fakeWindow("/chat");
  const offline = startWorker({
    windows: [other],
    network: () => {
      throw new TypeError("Failed to fetch");
    },
  });
  await config(offline, API);
  await offline.send("pushsubscriptionchange", { oldSubscription: null, newSubscription: { endpoint: "https://fcm.googleapis.com/fcm/send/new", keys: {} } });
  assert.deepEqual(other.messages, [{ type: "capleki:push-sync" }]);
  // Nothing at all to go on.
  await startWorker().send("pushsubscriptionchange", {});
});
