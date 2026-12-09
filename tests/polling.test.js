// Run with: npm test (node's built-in test runner; no extra dependencies).
import assert from "node:assert/strict";
import { test } from "node:test";
import { createPoller } from "../src/utils/polling.js";
import { fakeBrowser } from "./pollingFakes.js";
import { code } from "./ssr.js";

function counting(browser, options = {}) {
  const state = { calls: 0 };
  state.poller = createPoller({ fn: () => (state.calls += 1), ms: 60000, ...browser.poller, ...options });
  return state;
}

test("nothing happens until it is started", () => {
  const browser = fakeBrowser();
  const state = counting(browser);
  assert.equal(state.calls, 0);
  assert.equal(browser.timers.running(), 0);
  assert.equal(browser.doc.count() + browser.win.count(), 0);
  state.poller.now();
  assert.equal(state.calls, 0);
});

test("start calls at once when showing, then again on every tick", () => {
  const browser = fakeBrowser();
  const state = counting(browser);
  state.poller.start();
  assert.equal(state.calls, 1);
  assert.deepEqual(browser.timers.waits(), [60000]);
  browser.timers.tick();
  browser.timers.tick();
  assert.equal(state.calls, 3);
  assert.equal(browser.timers.running(), 1);
});

test("starting twice keeps one timer and one set of listeners", () => {
  const browser = fakeBrowser();
  const state = counting(browser);
  state.poller.start();
  state.poller.start();
  assert.equal(state.calls, 1);
  assert.equal(browser.timers.running(), 1);
  assert.equal(browser.doc.count(), 1);
  assert.equal(browser.win.count(), 1);
});

test("started while hidden: no call and no timer until the page shows", () => {
  const browser = fakeBrowser({ hidden: true });
  const state = counting(browser);
  state.poller.start();
  assert.equal(state.calls, 0);
  assert.equal(browser.timers.running(), 0);
  assert.equal(browser.timers.made, 0);
  browser.show();
  assert.equal(state.calls, 1);
  assert.equal(browser.timers.running(), 1);
});

test("hiding the page clears the timer: there are no timers at all while hidden", () => {
  const browser = fakeBrowser();
  const state = counting(browser);
  state.poller.start();
  browser.hide();
  assert.equal(browser.timers.running(), 0);
  browser.timers.tick();
  assert.equal(state.calls, 1);
  // Neither the connection coming back nor a refresh starts one while hidden.
  browser.win.fire("online");
  state.poller.now();
  assert.equal(state.calls, 1);
  assert.equal(browser.timers.running(), 0);
});

test("showing again calls at once and starts a single fresh timer", () => {
  const browser = fakeBrowser();
  const state = counting(browser);
  state.poller.start();
  browser.hide();
  browser.show();
  assert.equal(state.calls, 2);
  assert.equal(browser.timers.running(), 1);
  // Hidden and shown many times, and shown twice in a row: still one timer.
  for (let round = 0; round < 5; round += 1) {
    browser.hide();
    browser.show();
    browser.show();
  }
  assert.equal(browser.timers.running(), 1);
  browser.timers.tick();
  assert.equal(state.calls, 2 + 10 + 1);
});

test("the connection coming back calls at once and restarts the timer", () => {
  const browser = fakeBrowser();
  const state = counting(browser);
  state.poller.start();
  const before = browser.timers.made;
  browser.win.fire("online");
  assert.equal(state.calls, 2);
  assert.equal(browser.timers.running(), 1);
  assert.equal(browser.timers.made, before + 1);
});

test("a poller that asks the server rests while the browser says there is no connection", () => {
  const browser = fakeBrowser();
  const net = { online: true };
  let calls = 0;
  const poller = createPoller({ fn: () => (calls += 1), ms: 4000, network: true, isOnline: () => net.online, ...browser.poller });
  poller.start();
  browser.timers.tick();
  assert.equal(calls, 2);
  // No connection: the timer stays (one, as always) but nothing is asked.
  net.online = false;
  for (let tick = 0; tick < 10; tick += 1) browser.timers.tick();
  assert.equal(calls, 2);
  assert.equal(browser.timers.running(), 1);
  // Back: asked at once, then on every tick again.
  net.online = true;
  browser.win.fire("online");
  assert.equal(calls, 3);
  browser.timers.tick();
  assert.equal(calls, 4);
  poller.stop();

  // A poller that asks nothing (the minute clock) keeps ticking with no connection.
  let ticks = 0;
  const clock = createPoller({ fn: () => (ticks += 1), ms: 60000, leading: false, isOnline: () => false, ...browser.poller });
  clock.start();
  browser.timers.tick();
  assert.equal(ticks, 1);
  clock.stop();
  // Every hook poll asks the server, so the hook turns this on.
  assert.match(code("src/hooks.js"), /createPoller\(\{ fn: \(\) => latest\.current\(\), ms, leading, network: true \}\)/);
});

test("now() calls right away and starts the wait over with one timer", () => {
  const browser = fakeBrowser();
  const state = counting(browser);
  state.poller.start();
  state.poller.now();
  state.poller.now();
  assert.equal(state.calls, 3);
  assert.equal(browser.timers.running(), 1);
});

test("stop clears the timer and removes every listener", () => {
  const browser = fakeBrowser();
  const state = counting(browser);
  state.poller.start();
  state.poller.stop();
  assert.equal(browser.timers.running(), 0);
  assert.equal(browser.doc.count(), 0);
  assert.equal(browser.win.count(), 0);
  browser.show();
  browser.win.fire("online");
  browser.timers.tick();
  state.poller.now();
  assert.equal(state.calls, 1);
  // Stopping twice is fine, and it can be started again.
  state.poller.stop();
  state.poller.start();
  assert.equal(state.calls, 2);
  assert.equal(browser.timers.running(), 1);
  assert.equal(browser.doc.count() + browser.win.count(), 2);
});

test("leading false waits for the first tick, but still catches up after being hidden", () => {
  const browser = fakeBrowser();
  const state = counting(browser, { leading: false });
  state.poller.start();
  assert.equal(state.calls, 0);
  assert.equal(browser.timers.running(), 1);
  browser.timers.tick();
  assert.equal(state.calls, 1);
  browser.hide();
  assert.equal(browser.timers.running(), 0);
  browser.show();
  assert.equal(state.calls, 2);
  assert.equal(browser.timers.running(), 1);
});

test("the hooks and the clock bar set no timers of their own: polling goes through the poller", () => {
  for (const path of ["src/hooks.js", "src/components/time/ClockBanner.jsx", "src/utils/whatsNew.js"]) {
    assert.doesNotMatch(code(path), /setInterval/, path);
  }
  assert.match(code("src/utils/polling.js"), /setInterval/);
  // The old one-badge requests are gone from the app's polling.
  const hooks = code("src/hooks.js");
  assert.doesNotMatch(hooks, /unread_count/);
  assert.match(hooks, /askWhatsNew\(api\)/);
  assert.match(code("src/utils/whatsNew.js"), /ask\(path, \{ skipAuth: true \}\)/);
  const banner = code("src/components/time/ClockBanner.jsx");
  // It never asks for the entry itself (GET /api/me/clock). Clocking out is its one request.
  assert.doesNotMatch(banner, /\/api\/me\/clock["`?]/);
  assert.deepEqual(banner.match(/\/api\/[\w/]+/g), ["/api/me/clock_out"]);
  assert.match(banner, /useClockEntry\(pathname\)/);
});
