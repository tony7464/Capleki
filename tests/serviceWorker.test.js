// Run with: npm test. Turning the service worker on, and knowing when there is no connection.
import assert from "node:assert/strict";
import process from "node:process";
import { test } from "node:test";
import { setImmediate } from "node:timers";
import {
  RECONNECT_EVERY_MS,
  isOnline,
  sessionCheckFailure,
  sessionRecheckFailure,
  sessionUnknown,
  showsOfflineNotice,
  watchOnline,
  watchReconnect,
} from "../src/utils/online.js";
import { WORKER_URL, registerServiceWorker, shouldRegister, updateServiceWorker } from "../src/utils/serviceWorker.js";

// A browser's navigator with service workers; calls are kept for the test to read.
function fakeNav({ registerFails = false, registration } = {}) {
  const calls = { register: [], update: 0, getRegistration: 0 };
  const found = registration === undefined ? { update: () => (calls.update += 1) } : registration;
  return {
    calls,
    serviceWorker: {
      register: (...args) => {
        calls.register.push(args);
        return registerFails ? Promise.reject(new Error("blocked")) : Promise.resolve({});
      },
      getRegistration: () => {
        calls.getRegistration += 1;
        return Promise.resolve(found);
      },
    },
  };
}

function fakeWin(pathname = "/my-jobs") {
  const listeners = {};
  return {
    listeners,
    location: { pathname },
    addEventListener: (type, handler) => {
      listeners[type] = handler;
    },
    removeEventListener: (type, handler) => {
      if (listeners[type] === handler) delete listeners[type];
    },
  };
}

const settle = () => new Promise((resolve) => setImmediate(resolve));

test("the worker is for built releases of the app, for people using the app", () => {
  const nav = fakeNav();
  const yes = { prod: true, host: null, pathname: "/my-jobs", signedIn: false, nav };
  assert.equal(shouldRegister(yes), true);
  assert.equal(shouldRegister({ ...yes, pathname: "/", signedIn: true }), true);
  assert.equal(shouldRegister({ ...yes, pathname: "/start" }), true);
  assert.equal(shouldRegister({ ...yes, prod: false }), false);
  // Never on a business's own web address.
  assert.equal(shouldRegister({ ...yes, host: "ann-co" }), false);
  assert.equal(shouldRegister({ ...yes, host: "ann-co", signedIn: true }), false);
  // A visitor on a public page gets no worker.
  for (const pathname of ["/", "/pricing", "/site/ann-co", "/quote/abc", "/pay/abc", "/request/abc", "/invite/abc"]) {
    assert.equal(shouldRegister({ ...yes, pathname }), false, pathname);
  }
  // A browser without service workers.
  assert.equal(shouldRegister({ ...yes, nav: {} }), false);
  assert.equal(shouldRegister({ ...yes, nav: undefined }), false);
});

test("it is turned on after the page has loaded", () => {
  const nav = fakeNav();
  const win = fakeWin();
  assert.equal(registerServiceWorker({ prod: true, nav, win, doc: { readyState: "loading" } }), true);
  assert.equal(nav.calls.register.length, 0);
  win.listeners.load();
  assert.deepEqual(nav.calls.register, [[WORKER_URL, { scope: "/", updateViaCache: "none" }]]);
  assert.equal(WORKER_URL, "/sw.js");
});

test("it is turned on at once when the page already loaded", () => {
  const nav = fakeNav();
  assert.equal(registerServiceWorker({ prod: true, nav, win: fakeWin("/login"), doc: { readyState: "complete" } }), true);
  assert.equal(nav.calls.register.length, 1);
});

test("it is not turned on in development, on a business's address, or for a visitor", () => {
  const doc = { readyState: "complete" };
  for (const options of [
    { prod: false },
    { prod: undefined },
    { prod: true, host: "ann-co" },
    { prod: true, win: fakeWin("/quote/abc") },
    { prod: true, win: fakeWin("/") },
  ]) {
    const nav = fakeNav();
    const win = options.win || fakeWin();
    assert.equal(registerServiceWorker({ nav, win, doc, ...options }), false);
    assert.equal(nav.calls.register.length, 0);
    assert.deepEqual(win.listeners, {});
  }
});

test("a failure to turn it on is swallowed", async () => {
  const failed = [];
  const note = (reason) => failed.push(reason);
  process.on("unhandledRejection", note);
  try {
    registerServiceWorker({ prod: true, nav: fakeNav({ registerFails: true }), win: fakeWin(), doc: { readyState: "complete" } });
    const throwing = { serviceWorker: { register: () => { throw new Error("no"); } } };
    assert.equal(registerServiceWorker({ prod: true, nav: throwing, win: fakeWin(), doc: { readyState: "complete" } }), true);
    const noAddress = { get location() { throw new Error("no"); } };
    assert.equal(registerServiceWorker({ prod: true, nav: fakeNav(), win: noAddress, doc: { readyState: "complete" } }), false);
    await settle();
    assert.deepEqual(failed, []);
  } finally {
    process.off("unhandledRejection", note);
  }
});

test("asking for a newer worker updates the registration, and never throws", async () => {
  const nav = fakeNav();
  updateServiceWorker({ nav });
  await settle();
  assert.equal(nav.calls.update, 1);
  // No worker registered, no service workers at all, or the browser refusing.
  const none = fakeNav({ registration: null });
  updateServiceWorker({ nav: none });
  updateServiceWorker({ nav: {} });
  updateServiceWorker({ nav: null });
  updateServiceWorker({ nav: { serviceWorker: { getRegistration: () => Promise.reject(new Error("no")) } } });
  updateServiceWorker({ nav: { serviceWorker: { getRegistration: () => { throw new Error("no"); } } } });
  await settle();
  assert.equal(none.calls.getRegistration, 1);
});

test("a chunk-load error asks for a newer worker in both places that handle it", async () => {
  const { code } = await import("./ssr.js");
  for (const path of ["src/main.jsx", "src/components/ErrorBoundary.jsx"]) {
    const source = code(path);
    assert.ok(source.indexOf("updateServiceWorker()") > 0, path);
    assert.ok(source.indexOf("updateServiceWorker()") < source.indexOf("reloadForNewVersion()"), `${path}: before the reload`);
  }
  // Registration is from the app's entry file, and nowhere in the page's own HTML.
  assert.match(code("src/main.jsx"), /registerServiceWorker\(\{ prod: import\.meta\.env\.PROD, host, signedIn: wasSignedIn\(\) \}\)/);
  assert.doesNotMatch(code("index.html"), /serviceWorker/);
});

test("online unless the browser says otherwise", () => {
  assert.equal(isOnline({ onLine: true }), true);
  assert.equal(isOnline({ onLine: false }), false);
  assert.equal(isOnline({}), true);
  assert.equal(isOnline(null), true);
});

test("watching the connection hears it come and go, until stopped", () => {
  const win = fakeWin();
  let heard = 0;
  const stop = watchOnline(() => (heard += 1), win);
  win.listeners.online();
  win.listeners.offline();
  assert.equal(heard, 2);
  stop();
  assert.deepEqual(win.listeners, {});
});

test("a session check that cannot reach the server keeps a signed-in person in the app", () => {
  const network = new TypeError("Failed to fetch");
  const refused = Object.assign(new Error("Unauthorized"), { status: 401 });
  const broken = Object.assign(new Error("Something went wrong"), { status: 500 });
  assert.equal(sessionCheckFailure(network, true), "offline");
  // Never signed in here: the login page, as before.
  assert.equal(sessionCheckFailure(network, false), "signed-out");
  // The server answered that nobody is signed in: that is its answer, connection or not.
  assert.equal(sessionCheckFailure(refused, true), "signed-out");
  // A server that is restarting, in trouble, or turning requests away for a moment has
  // not said anybody is signed out.
  const busy = Object.assign(new Error("Too many attempts"), { status: 429 });
  const restarting = Object.assign(new Error("Bad gateway"), { status: 502 });
  for (const error of [broken, restarting, busy]) {
    assert.equal(sessionCheckFailure(error, true), "offline");
    assert.equal(sessionCheckFailure(error, false), "signed-out");
    assert.equal(sessionUnknown(error), true);
  }
  assert.equal(sessionUnknown(refused), false);
  assert.equal(sessionUnknown(Object.assign(new Error("Forbidden"), { status: 403 })), false);
});

test("a failed re-check keeps a signed-in person in unless the server says they are signed out", async () => {
  const { code } = await import("./ssr.js");
  const at = (status) => Object.assign(new Error("x"), { status });
  assert.equal(sessionRecheckFailure(new TypeError("Failed to fetch")), "keep");
  assert.equal(sessionRecheckFailure(at(500)), "keep");
  assert.equal(sessionRecheckFailure(at(502)), "keep");
  assert.equal(sessionRecheckFailure(at(429)), "keep");
  assert.equal(sessionRecheckFailure(at(401)), "signed-out");
  // The page does what the helper says, and never drops the person on any other failure.
  const auth = code("src/context/AuthContext.jsx");
  assert.match(auth, /if \(sessionRecheckFailure\(error\) === "keep"\) return current\.current;/);
  assert.doesNotMatch(auth, /check_session", \{ skipAuth: true \}\)\.catch/);
});

test("the offline page and the banner say it plainly", async () => {
  const { startVite, words } = await import("./ssr.js");
  const { createElement: h } = await import("react");
  const app = await startVite();
  try {
    const { default: OfflineNotice } = await app.load("/src/components/OfflineNotice.jsx");
    const { default: OfflineBanner } = await app.load("/src/components/OfflineBanner.jsx");
    const notice = words(await app.render(h(OfflineNotice, { onRetry() {} })));
    assert.match(notice, /You're offline/);
    assert.match(notice, /Capleki will reconnect when you have signal\./);
    assert.match(notice, /Try again/);
    assert.doesNotMatch(notice, /—/);
    // Drawn as online on the server, so the banner is hidden until the browser says otherwise.
    assert.equal(await app.render(h(OfflineBanner)), "");
  } finally {
    await app.close();
  }
  const { code } = await import("./ssr.js");
  const banner = code("src/components/OfflineBanner.jsx");
  assert.match(banner, /No connection/);
  assert.match(banner, /print:hidden/);
  assert.match(code("src/AppShell.jsx"), /<ClockBanner \/>\s*<OfflineBanner \/>/);
});

test("signing in on a page that had no worker turns it on then", async () => {
  // Signing up or accepting an invite: not an app address, and nobody was signed in at load.
  for (const pathname of ["/signup", "/invite/abc", "/"]) {
    const nav = fakeNav();
    assert.equal(registerServiceWorker({ prod: true, signedIn: false, nav, win: fakeWin(pathname), doc: { readyState: "complete" } }), false, pathname);
    assert.equal(registerServiceWorker({ prod: true, signedIn: true, nav, win: fakeWin(pathname), doc: { readyState: "complete" } }), true, pathname);
    assert.equal(nav.calls.register.length, 1, pathname);
  }
  // AuthProvider does that as soon as someone is signed in.
  const { code } = await import("./ssr.js");
  const auth = code("src/context/AuthContext.jsx");
  assert.match(auth, /if \(signedIn\) registerServiceWorker\(\{ prod: import\.meta\.env\.PROD, signedIn: true \}\);\s*\}, \[signedIn\]\);/);
});

// A window and a document that keep their listeners and timers for the test to fire.
function fakePage() {
  const heard = { win: {}, doc: {} };
  const timers = new Map();
  let nextTimer = 1;
  const doc = {
    visibilityState: "visible",
    addEventListener: (type, handler) => (heard.doc[type] = handler),
    removeEventListener: (type, handler) => {
      if (heard.doc[type] === handler) delete heard.doc[type];
    },
  };
  const win = {
    addEventListener: (type, handler) => (heard.win[type] = handler),
    removeEventListener: (type, handler) => {
      if (heard.win[type] === handler) delete heard.win[type];
    },
    setInterval: (handler, ms) => {
      timers.set(nextTimer, { handler, ms });
      return nextTimer++;
    },
    clearInterval: (id) => timers.delete(id),
  };
  return { win, doc, heard, timers };
}

test("while offline it tries again when signal is back, on coming back to the app, and on a timer", () => {
  const { win, doc, heard, timers } = fakePage();
  let tries = 0;
  const stop = watchReconnect(() => (tries += 1), { win, doc });
  assert.equal(tries, 0);
  // The browser says the connection is back.
  heard.win.online();
  assert.equal(tries, 1);
  // The phone never said it lost signal: coming back to the app is enough.
  doc.visibilityState = "hidden";
  heard.doc.visibilitychange();
  assert.equal(tries, 1);
  doc.visibilityState = "visible";
  heard.doc.visibilitychange();
  assert.equal(tries, 2);
  // The server was down while the device stayed connected: a slow timer, on screen only.
  const [timer] = [...timers.values()];
  assert.equal(timers.size, 1);
  assert.equal(timer.ms, RECONNECT_EVERY_MS);
  assert.ok(RECONNECT_EVERY_MS >= 15000 && RECONNECT_EVERY_MS <= 30000);
  timer.handler();
  assert.equal(tries, 3);
  doc.visibilityState = "hidden";
  timer.handler();
  assert.equal(tries, 3);
  stop();
  assert.deepEqual(heard, { win: {}, doc: {} });
  assert.equal(timers.size, 0);
});

test("the offline page takes the place of signed-in pages only, and never of a signed-in person's", () => {
  const offline = { offline: true, user: null };
  for (const pathname of ["/my-jobs", "/dashboard", "/jobs/12", "/start", "/login", "/website", "/website/preview/about-us"]) {
    assert.equal(showsOfflineNotice({ ...offline, pathname }), true, pathname);
    assert.equal(showsOfflineNotice({ offline: false, user: null, pathname }), false, pathname);
    // Signed in since (logged in, accepted an invite): the page, not the notice.
    assert.equal(showsOfflineNotice({ offline: true, user: { id: 1 }, pathname }), false, pathname);
  }
  // A public page still shows what it can.
  for (const pathname of ["/", "/signup", "/invite/abc", "/quote/abc", "/pay/abc", "/site/ann-co", "/forgot-password"]) {
    assert.equal(showsOfflineNotice({ ...offline, pathname }), false, pathname);
  }
});

test("AuthProvider clears offline whenever the server answers, and uses the rules above", async () => {
  const { code } = await import("./ssr.js");
  const auth = code("src/context/AuthContext.jsx");
  // Every way of signing in goes through signedInAs, which clears offline.
  assert.match(auth, /const signedInAs = useCallback\(\(next\) => \{\s*setUser\(next\);\s*setOffline\(false\);\s*\}, \[\]\);/);
  for (const name of ["signup", "login", "acceptInvite", "joinWithInvite"]) {
    const start = auth.indexOf(`async function ${name}(`);
    assert.ok(start > 0, name);
    const body = auth.slice(start, auth.indexOf("\n  }\n", start));
    assert.match(body, /signedInAs\(next\);/, name);
    assert.doesNotMatch(body, /setUser\(/, name);
  }
  // refresh clears it when the server answered, and changes nothing when it could not be asked.
  const refresh = auth.slice(auth.indexOf("const refresh = useCallback"), auth.indexOf("return next;", auth.indexOf("const refresh = useCallback")));
  assert.match(refresh, /if \(sessionRecheckFailure\(error\) === "keep"\) return current\.current;/);
  assert.match(refresh, /setUser\(next\);\s*setOffline\(false\);/);
  // The notice and the retries are the tested rules, not ones written in place.
  assert.match(auth, /showsOfflineNotice\(\{ offline, user, pathname \}\) \? <OfflineNotice busy=\{checking\} onRetry=\{retry\} \/> : children/);
  assert.match(auth, /if \(!offline\) return undefined;\s*return watchReconnect\(retry\);/);
  assert.doesNotMatch(auth, /addEventListener\("online"/);
});
