// Push notifications on this device: what the browser can do, turning them on and off,
// keeping the server's copy of this device's address up to date, and the count on the
// app's icon. Nothing here touches the browser by itself: the navigator, the window, the
// storage and the function that asks the server are all passed in, so tests can fake them.
//
// The one rule that matters most: the browser's "allow notifications?" question is only
// ever asked from a tap (turnOnDevice). Nothing that runs when a page loads asks it.
import { serverWords } from "./chat.js";
import { isAppShellPath } from "./appShellPaths.js";

// Where the person's devices and their own switch live on the server.
export const PUSH_PATH = "/api/push";
export const SUBSCRIPTIONS_PATH = "/api/push/subscriptions";

// What the service worker (public/sw.js) and the pages say to each other. sw.js cannot
// import, so it carries the same words; tests/push.test.js fails when they differ.
export const PUSH_MESSAGES = Object.freeze({
  // Worker to pages: a push just arrived, so ask the server what is new right now.
  arrived: "capleki:push",
  // Worker to one page: a notification was tapped, go to this address.
  open: "capleki:open",
  // Worker to pages: the browser replaced this device's address, check it with the server.
  sync: "capleki:push-sync",
  // Page to worker: where the API is, for when the worker must talk to it alone.
  config: "capleki:push-config",
});

// ---- What this device can do -------------------------------------------------

// Whether this is an iPhone or an iPad. An iPad says it is a Mac, but a Mac has no touch screen.
export function isApplePhone(nav) {
  if (!nav) return false;
  const agent = String(nav.userAgent || "");
  if (/iPhone|iPad|iPod/i.test(agent)) return true;
  return nav.platform === "MacIntel" && Number(nav.maxTouchPoints) > 1;
}

// Whether the app was opened from its own icon (added to the home screen, or installed),
// not in a browser tab.
export function isStandalone({ nav, win } = {}) {
  if (nav?.standalone === true) return true;
  try {
    return Boolean(win?.matchMedia?.("(display-mode: standalone)").matches);
  } catch {
    return false;
  }
}

// What this browser can do about notifications, in one word:
// - "needs_home_screen": an iPhone or iPad in a browser tab. Notifications only work there
//   once the app is added to the home screen and opened from its icon.
// - "unsupported": no service worker, no push, or no notifications at all.
// - "default" (not asked yet), "granted", "denied": the browser's own answer.
export function pushSupport({ nav, win } = {}) {
  if (!nav || !win) return "unsupported";
  if (isApplePhone(nav) && !isStandalone({ nav, win })) return "needs_home_screen";
  if (!("serviceWorker" in nav) || !nav.serviceWorker) return "unsupported";
  if (!("PushManager" in win) || !("Notification" in win) || !win.Notification) return "unsupported";
  const permission = win.Notification.permission;
  return permission === "granted" || permission === "denied" ? permission : "default";
}

// The state of notifications on this device, for the screens:
// - "unavailable": the server has no keys yet. Nothing can be turned on anywhere.
// - "unsupported", "needs_home_screen": see pushSupport.
// - "blocked": the person (or their browser) said no; only the browser's settings undo it.
// - "on": this device is turned on.  - "off": it could be, and is not.
export function deviceState({ support, enabled, subscribed }) {
  if (!enabled) return "unavailable";
  if (support === "unsupported" || support === "needs_home_screen") return support;
  if (support === "denied") return "blocked";
  return support === "granted" && subscribed ? "on" : "off";
}

const DEVICE_WORDS = Object.freeze({
  unavailable: {
    title: "Not available yet",
    detail: "Notifications are not turned on for Capleki yet. Nothing to do here for now.",
  },
  unsupported: {
    title: "Not supported in this browser",
    detail: "This browser cannot show notifications from Capleki. Try Chrome, Edge, Firefox or Safari, up to date.",
  },
  needs_home_screen: {
    title: "Add Capleki to your Home Screen first",
    detail: "On an iPhone or iPad, notifications only work from the Capleki icon on your Home Screen.",
  },
  blocked: {
    title: "Blocked in this browser",
    detail:
      "Notifications from Capleki are blocked on this device. To allow them, open your browser's site settings for Capleki (the icon beside the address, or Settings, then Notifications on a phone), set Notifications to Allow, then come back here.",
  },
  on: { title: "On", detail: "This device shows a notification when a chat message arrives and you are not looking at it." },
  off: { title: "Off", detail: "This device does not show notifications. Messages still arrive in Chat." },
});

// The state in plain words: { title, detail }.
export function deviceWords(state) {
  return DEVICE_WORDS[state] || DEVICE_WORDS.off;
}

// Whether the switch for this device can be used at all.
export function canSwitchDevice(state) {
  return state === "on" || state === "off";
}

// The steps to add the app to an iPhone's home screen, in order.
export const HOME_SCREEN_STEPS = Object.freeze([
  "Tap the Share button in Safari.",
  "Tap Add to Home Screen.",
  "Open Capleki from its new icon and turn notifications on here.",
]);

// ---- The server's key --------------------------------------------------------

// The server's public key (base64url, no padding) as the bytes pushManager.subscribe()
// wants. Throws on anything that is not base64url.
export function keyToBytes(key) {
  if (typeof key !== "string" || !key || !/^[A-Za-z0-9_-]+$/.test(key)) throw new Error("Not a notification key.");
  const padded = key.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (key.length % 4)) % 4);
  const raw = atob(padded);
  const bytes = new Uint8Array(raw.length);
  for (let index = 0; index < raw.length; index += 1) bytes[index] = raw.charCodeAt(index);
  return bytes;
}

// Bytes (an ArrayBuffer or a typed array) as base64url with no padding.
export function bytesToKey(buffer) {
  const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer?.buffer || buffer || []);
  let raw = "";
  for (const byte of bytes) raw += String.fromCharCode(byte);
  return btoa(raw).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

// Whether a subscription the browser holds was made with this server key. A browser that
// does not say which key it used counts as the same: there is nothing to compare.
export function sameKey(subscription, publicKey) {
  const used = subscription?.options?.applicationServerKey;
  if (!used) return true;
  try {
    return bytesToKey(used) === publicKey;
  } catch {
    return true;
  }
}

// What the server is sent for a device: exactly the three parts it accepts.
export function subscriptionBody(subscription) {
  const given = typeof subscription?.toJSON === "function" ? subscription.toJSON() : subscription || {};
  return { endpoint: given.endpoint, keys: given.keys, expirationTime: given.expirationTime ?? null };
}

// ---- Remembered on this device -----------------------------------------------

// Saved under the app's name. A device that remembered something before the rename has it
// under the old name: that is still read, and moved to the new name the next time it is written.
const MEMORY_KEY = "capleki:push";
const OLD_MEMORY_KEY = "cjt:push";
const NOTHING_REMEMBERED = Object.freeze({ owner: null, dismissed: false });

// What this device remembers: { owner, dismissed }. owner is the id of the person who
// turned notifications on here (so a different person signing in does not inherit them);
// dismissed is that the offer on the Chat list was closed. Storage can be off: then nothing.
export function readPushMemory(storage) {
  try {
    const saved = JSON.parse(storage.getItem(MEMORY_KEY) ?? storage.getItem(OLD_MEMORY_KEY) ?? "null");
    if (!saved || typeof saved !== "object") return NOTHING_REMEMBERED;
    return { owner: Number.isInteger(saved.owner) ? saved.owner : null, dismissed: saved.dismissed === true };
  } catch {
    return NOTHING_REMEMBERED;
  }
}

export function writePushMemory(storage, change) {
  const next = { ...readPushMemory(storage), ...change };
  try {
    if (next.owner === null && !next.dismissed) storage.removeItem(MEMORY_KEY);
    else storage.setItem(MEMORY_KEY, JSON.stringify(next));
    storage.removeItem(OLD_MEMORY_KEY);
  } catch {
    // Not remembered; the offer may show once more.
  }
  return next;
}

// Whether a remembered person id belongs to the person signed in now. A person has one row
// in each of their companies, so any of those ids is them.
export function samePerson(user, id) {
  if (!user || !Number.isInteger(id)) return false;
  return user.id === id || (user.companies || []).some((company) => company.id === id);
}

// Whether to offer notifications at the top of the Chat list: only to someone who has not
// decided on this device. Never when it cannot work here, and only once.
// state: see deviceState. A decision (turning it off, closing the offer, blocking) is
// remembered as `dismissed`. A device that is simply off is offered, whether or not the
// browser was asked before: signing out turns the device off and forgets the decision, so
// the same person signing in again gets the line once, and Turn on works with no question.
export function shouldOffer({ state, dismissed }) {
  if (dismissed) return false;
  return state === "needs_home_screen" || state === "off";
}

// ---- Turning this device on and off ------------------------------------------

// How long to wait for a service worker that is still starting, in milliseconds.
export const WORKER_WAIT_MS = 3000;

// The first of: the work finishing, or the wait running out (then null). wait(ms) is a
// timer that resolves after that long (see pushBrowser.js); tests pass a fake one.
function orNull(work, wait, ms = WORKER_WAIT_MS) {
  return Promise.race([work, wait(ms).then(() => null)]);
}

// The service worker's registration, or null when there is none (a development build, or
// a browser that refused it). Never waits for one that is not coming: a worker that is
// still starting is given a few seconds (it may never finish, when its install failed),
// and with no timer to count them it is not waited for at all.
export async function findRegistration(nav, wait) {
  try {
    const found = await nav.serviceWorker.getRegistration();
    if (!found) return null;
    if (found.active) return found;
    if (typeof wait !== "function") return null;
    // Wait, a little, until it can take a subscription.
    return (await orNull(nav.serviceWorker.ready, wait)) || null;
  } catch {
    return null;
  }
}

// The subscription the browser holds for this device, or null.
export async function currentSubscription(nav, wait) {
  try {
    const registration = await findRegistration(nav, wait);
    return (await registration?.pushManager?.getSubscription()) || null;
  } catch {
    return null;
  }
}

// Ask the person whether Capleki may show notifications. Only ever called from a tap.
// Resolves to "granted", "denied" or "default" (closed without choosing). Old Safari
// answers through a callback, newer browsers through a promise; both are handled.
export function askPermission(win) {
  return new Promise((resolve) => {
    let done = false;
    const finish = (answer) => {
      if (done) return;
      done = true;
      resolve(answer === "granted" || answer === "denied" ? answer : "default");
    };
    try {
      const asked = win.Notification.requestPermission(finish);
      if (asked && typeof asked.then === "function") asked.then(finish, () => finish("default"));
    } catch {
      finish("default");
    }
  });
}

async function quietly(work) {
  try {
    return await work();
  } catch {
    return undefined;
  }
}

async function subscribeWith(registration, publicKey) {
  return registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyToBytes(publicKey) });
}

// Why turning on did not work, in plain words.
const TURN_ON_WORDS = Object.freeze({
  blocked: "Notifications are blocked for Capleki in this browser. Allow them in the browser's site settings, then try again.",
  dismissed: "No choice was made. Tap Turn on again when you are ready.",
  not_ready: "Notifications are not ready on this device yet. Reload the page and try again.",
  unavailable: "Notifications are not available yet.",
  // The browser itself would not make the device's address: nothing to do with the signal.
  browser: "This browser could not turn notifications on. Try again, or try another browser.",
});

// Whether trying again from the same button can help: not when the browser has blocked
// notifications (only its settings undo that) or the server has no keys.
export function canRetryTurnOn(result) {
  return Boolean(result) && !result.ok && result.reason !== "blocked" && result.reason !== "unavailable";
}

export function turnOnWords(result) {
  if (!result || result.ok) return "";
  if (TURN_ON_WORDS[result.reason]) return TURN_ON_WORDS[result.reason];
  return serverWords(result.error, "Notifications could not be turned on. Try again.");
}

// Turn notifications on for this device. Call it straight from a tap: the browser's
// question comes first, before anything else is waited for, as Safari requires.
// ask is api() from api.js. Resolves to { ok: true, endpoint } or { ok: false, reason, error }:
// reason "blocked" (the browser said no), "dismissed" (closed without choosing),
// "not_ready" (no service worker here), "unavailable" (the server has no keys), "browser"
// (the browser would not make the device's address) or "failed" (the server call failed).
// A device the server did not take is turned off again in the browser, so the two agree.
export async function turnOnDevice({ nav, win, ask, publicKey, wait }) {
  if (!publicKey) return { ok: false, reason: "unavailable" };
  const permission = await askPermission(win);
  if (permission === "denied") return { ok: false, reason: "blocked" };
  if (permission !== "granted") return { ok: false, reason: "dismissed" };
  const registration = await findRegistration(nav, wait);
  if (!registration?.pushManager) return { ok: false, reason: "not_ready" };
  let subscription;
  try {
    subscription = await registration.pushManager.getSubscription();
    if (subscription && !sameKey(subscription, publicKey)) {
      await subscription.unsubscribe();
      subscription = null;
    }
    if (!subscription) subscription = await subscribeWith(registration, publicKey);
  } catch (error) {
    return { ok: false, reason: "browser", error };
  }
  try {
    await ask(SUBSCRIPTIONS_PATH, { method: "POST", body: subscriptionBody(subscription) });
  } catch (error) {
    await quietly(() => subscription.unsubscribe());
    return { ok: false, reason: error?.data?.code === "push_unavailable" ? "unavailable" : "failed", error };
  }
  return { ok: true, endpoint: subscription.endpoint };
}

// Turn notifications off for this device: the server forgets its address, then the browser
// does. The browser's part happens even when the server cannot be reached; an address the
// browser has dropped is removed by the server the next time it tries to use it.
export async function turnOffDevice({ nav, ask, wait }) {
  const subscription = await currentSubscription(nav, wait);
  if (!subscription) return { ok: true };
  await quietly(() => ask(SUBSCRIPTIONS_PATH, { method: "DELETE", body: { endpoint: subscription.endpoint } }));
  await quietly(() => subscription.unsubscribe());
  return { ok: true };
}

// Bring the server up to date about this device, after signing in and at every app start.
// It never asks the person anything: without permission already given it does nothing.
// - user: who is signed in.  owner: the remembered id of who turned this device on (or null).
// - A device someone else turned on is turned off here, so they do not get this person's
//   messages and this person is not signed up without choosing.
// - A device made with an older server key is made again with the new one.
// - A device this person turned on whose address the browser dropped is made again.
// - The address is sent to the server every time; that is safe, and it is what brings a
//   device back after its login ran out.
// Resolves to { subscribed, endpoint, owner }: owner is what to remember from now on.
export async function syncDevice({ nav, win, ask, publicKey, user, owner = null, wait }) {
  const off = (keep = owner) => ({ subscribed: false, endpoint: null, owner: keep });
  if (!publicKey || pushSupport({ nav, win }) !== "granted") return off();
  const registration = await findRegistration(nav, wait);
  if (!registration?.pushManager) return off();
  let subscription = await quietly(() => registration.pushManager.getSubscription());
  const mine = owner === null || samePerson(user, owner);
  if (!mine) {
    if (subscription) await quietly(() => subscription.unsubscribe());
    return off(null);
  }
  const wanted = Boolean(subscription) || owner !== null;
  if (subscription && !sameKey(subscription, publicKey)) {
    await quietly(() => subscription.unsubscribe());
    subscription = null;
  }
  if (!subscription && wanted) subscription = await quietly(() => subscribeWith(registration, publicKey));
  if (!subscription) return off();
  try {
    await ask(SUBSCRIPTIONS_PATH, { method: "POST", body: subscriptionBody(subscription) });
  } catch (error) {
    // The server answered and said no (not one of ours, or no keys): turn it off here too.
    // No answer at all means no signal; the device stays on and is sent again next time.
    if (typeof error?.status === "number" && error.status >= 400 && error.status < 500 && error.status !== 429 && error.status !== 401) {
      await quietly(() => subscription.unsubscribe());
      return off(null);
    }
  }
  return { subscribed: true, endpoint: subscription.endpoint, owner: user?.id ?? owner };
}

// Signing out: tell the server which device this is as it logs out, then turn the device
// off in the browser, so the next person to use this phone gets nothing meant for this one.
// logout(endpoint) does the request (endpoint is null when the device is off). If it
// fails, the person is still signed in and the device is left as it was.
// Signing out never waits long for the browser: if the device's address cannot be found
// in a few seconds (a service worker that is stuck starting), the logout goes ahead
// without it. The server also knows this device from the login cookie, and the device is
// still turned off in the browser when the answer comes late.
export async function signOutDevice({ nav, logout, wait }) {
  const looking = nav ? currentSubscription(nav, wait) : Promise.resolve(null);
  const subscription = typeof wait === "function" ? await orNull(looking, wait) : await looking;
  const answer = await logout(subscription?.endpoint || null);
  if (subscription) await quietly(() => subscription.unsubscribe());
  else looking.then((late) => late?.unsubscribe()).catch(() => {});
  return answer;
}

// The browser forgets this device's address when it is the one given: used when the
// notification service says that address is dead while the browser still hands it out.
// Resolves to whether the browser now holds no such address.
export async function dropDevice({ nav, endpoint, wait }) {
  const subscription = await currentSubscription(nav, wait);
  if (!subscription || subscription.endpoint !== endpoint) return true;
  return (await quietly(() => subscription.unsubscribe())) !== undefined;
}

// Take this app's notifications off the screen (after signing out, so the next person to
// pick up this phone cannot read message previews meant for the last one). Never throws.
export async function clearNotifications({ nav, wait }) {
  try {
    const registration = await findRegistration(nav, wait);
    if (typeof registration?.getNotifications !== "function") return 0;
    const showing = (await registration.getNotifications()) || [];
    for (const notification of showing) await quietly(async () => notification.close());
    return showing.length;
  } catch {
    return 0;
  }
}

// ---- The count on the app's icon ---------------------------------------------

// Show a count on the app's icon, or clear it at zero. Only where the device can (an
// installed app on a phone or computer); returns whether it could. Never throws.
export function setIconCount(count, nav) {
  try {
    if (!nav || typeof nav.setAppBadge !== "function") return false;
    const number = Math.max(0, Math.floor(Number(count) || 0));
    const done = number > 0 ? nav.setAppBadge(number) : typeof nav.clearAppBadge === "function" ? nav.clearAppBadge() : nav.setAppBadge(0);
    if (done && typeof done.catch === "function") done.catch(() => {});
    return true;
  } catch {
    return false;
  }
}

// Whether a push was for another of the person's companies than the one open here.
// pushCompany: company_id from the push (the person's id in that company), or null.
// current: the id of the person signed in, in the company that is open.
export function isOtherCompany(pushCompany, current) {
  return Number.isInteger(pushCompany) && Number.isInteger(current) && pushCompany !== current;
}

// ---- Opening the app from a notification -------------------------------------

// The address a notification asks the app to open, as a path inside the app ("/chat/7?company=3"),
// or null when it is anything else: another site, a public page, not an address.
export function appPathFrom(url, origin) {
  if (typeof url !== "string" || !url) return null;
  try {
    const target = new URL(url, origin);
    if (target.origin !== origin || !isAppShellPath(target.pathname)) return null;
    return target.pathname + target.search;
  } catch {
    return null;
  }
}

// What to do about ?company= on a chat address (a notification's link says which of the
// person's companies the conversation is in):
// - { action: "none" }: no company named.
// - { action: "strip", search }: it is the company already open, or not one of theirs:
//   carry on here with the address tidied (search is what is left of the query).
// - { action: "switch", id }: another of their companies: switch to it first.
export function companyStep(user, search) {
  const params = new URLSearchParams(search || "");
  if (!params.has("company")) return { action: "none" };
  const raw = params.get("company");
  params.delete("company");
  const rest = params.toString();
  const strip = { action: "strip", search: rest ? `?${rest}` : "" };
  const id = /^\d+$/.test(raw || "") ? Number(raw) : null;
  if (id === null || !user) return strip;
  const company = (user.companies || []).find((item) => item.id === id);
  if (!company || company.current || !company.usable || user.id === id) return strip;
  return { action: "switch", id };
}

// ---- "Send me a test" --------------------------------------------------------

// What happened to a test notification, in plain words: { tone, words }.
// answer: the server's ({ sent, devices: [{ this_device, accepted, removed, status }] }).
export function testWords(answer) {
  const devices = Array.isArray(answer?.devices) ? answer.devices : [];
  const here = devices.find((device) => device.this_device);
  const others = devices.filter((device) => !device.this_device && device.accepted).length;
  const also = others ? ` Also sent to ${others} other ${others === 1 ? "device" : "devices"}.` : "";
  if (here?.accepted) return { tone: "success", words: `Sent. It should show on this device in a moment.${also}` };
  if (here?.removed) {
    return { tone: "warning", words: `This device was no longer signed up for notifications. Turn it on again.${also}` };
  }
  if (here) {
    return { tone: "warning", words: `The notification service could not be reached for this device. Try again in a minute.${also}` };
  }
  if (others) {
    return { tone: "info", words: `Sent to ${others} other ${others === 1 ? "device" : "devices"}. This device is not turned on.` };
  }
  return { tone: "warning", words: "The test could not be sent. Try again in a minute." };
}

// ---- The store ----------------------------------------------------------------

const NOBODY = Object.freeze({
  who: null,
  loaded: false,
  server: null,
  loadError: null,
  support: "unsupported",
  subscribed: false,
  endpoint: null,
  dismissed: false,
  busy: false,
  error: "",
});

// Notifications for the person signed in, kept in one place so the Account card, the offer
// on the Chat list and the app's start-up agree.
// - ask: api() from api.js.  env(): { nav, win, storage, wait }, or null where there is no
//   browser. wait(ms) is a timer, for giving up on a service worker that never starts.
// - apiBase(): where the API is ("" when it is this same address), told to the service worker.
// - subscribe / getSnapshot: for useSyncExternalStore. The snapshot is { who, loaded, server,
//   loadError, support, subscribed, endpoint, dismissed, busy, error }: server is the answer
//   of GET /api/push (enabled, public_key, devices, preferences, quiet_hours).
// - setIdentity(who, user): who is signed in (null for nobody, or a support view). A new
//   person is loaded and their device brought up to date, without asking them anything.
// - turnOn(): from a tap only.  turnOff().  setMessages(on): the person's own switch.
// - test(): send a test; resolves to { tone, words }.  dismiss(): close the Chat list offer.
// - check(): look at this device again (after the worker says its address changed).
export function createPushStore({ ask, env, apiBase = () => "" }) {
  const listeners = new Set();
  let snapshot = NOBODY;
  let person = null;
  let loads = 0;

  function show(change) {
    snapshot = Object.freeze({ ...snapshot, ...change });
    for (const listener of [...listeners]) listener();
  }

  // Tell the worker where the API is, for the day the browser replaces this device's address.
  async function tellWorker(nav, wait) {
    const registration = await findRegistration(nav, wait);
    await quietly(() => registration?.active?.postMessage({ type: PUSH_MESSAGES.config, api: apiBase() || "" }));
  }

  async function sync(who) {
    const browser = env();
    if (!browser) return;
    const { nav, win, storage, wait } = browser;
    const memory = readPushMemory(storage);
    const support = pushSupport({ nav, win });
    const server = snapshot.server;
    if (!server?.enabled) {
      if (who === snapshot.who) show({ support, subscribed: false, endpoint: null, dismissed: memory.dismissed });
      return;
    }
    const found = await syncDevice({ nav, win, ask, publicKey: server.public_key, user: person, owner: memory.owner, wait });
    if (who !== snapshot.who) return;
    if (found.owner !== memory.owner) writePushMemory(storage, { owner: found.owner });
    show({ support, subscribed: found.subscribed, endpoint: found.endpoint, dismissed: memory.dismissed });
    if (found.subscribed) tellWorker(nav, wait);
  }

  async function load() {
    const who = snapshot.who;
    if (who === null) return;
    const number = (loads += 1);
    try {
      const server = await ask(PUSH_PATH);
      if (number !== loads || who !== snapshot.who) return;
      show({ loaded: true, server, loadError: null });
    } catch (error) {
      if (number !== loads || who !== snapshot.who) return;
      show({ loaded: true, loadError: error });
      return;
    }
    await sync(who);
  }

  function setIdentity(who, user = null) {
    const next = who ?? null;
    if (next === snapshot.who) return;
    person = next === null ? null : user;
    loads += 1;
    snapshot = NOBODY;
    show({ who: next });
    if (next !== null) load();
  }

  // One change at a time, with what went wrong shown in the snapshot.
  async function run(work) {
    if (snapshot.busy || snapshot.who === null) return undefined;
    const who = snapshot.who;
    show({ busy: true, error: "" });
    try {
      return await work(who);
    } catch (error) {
      if (who === snapshot.who) show({ error: serverWords(error) });
      return undefined;
    } finally {
      if (who === snapshot.who) show({ busy: false });
    }
  }

  // The number of devices, read again after one was turned on or off.
  async function recount(who) {
    const server = await quietly(() => ask(PUSH_PATH));
    if (server && who === snapshot.who) show({ server });
  }

  function turnOn() {
    const browser = env();
    if (!browser || snapshot.busy || snapshot.who === null) return Promise.resolve(undefined);
    const { nav, win, storage, wait } = browser;
    // The browser's question is asked here, before anything is waited for.
    const asked = turnOnDevice({ nav, win, ask, publicKey: snapshot.server?.public_key, wait });
    return run(async (who) => {
      const result = await asked;
      if (who !== snapshot.who) return result;
      const support = pushSupport({ nav, win });
      if (result.ok) {
        writePushMemory(storage, { owner: person?.id ?? null, dismissed: true });
        show({ support, subscribed: true, endpoint: result.endpoint, dismissed: true });
        tellWorker(nav, wait);
        await recount(who);
      } else {
        // Saying no is a decision too: the offer does not come back.
        const dismissed = result.reason === "blocked" ? writePushMemory(storage, { dismissed: true }).dismissed : snapshot.dismissed;
        show({ support, subscribed: false, endpoint: null, dismissed, error: turnOnWords(result) });
      }
      return result;
    });
  }

  function turnOff() {
    const browser = env();
    if (!browser) return Promise.resolve(undefined);
    const { nav, win, storage, wait } = browser;
    return run(async (who) => {
      await turnOffDevice({ nav, ask, wait });
      writePushMemory(storage, { owner: null, dismissed: true });
      if (who !== snapshot.who) return;
      show({ support: pushSupport({ nav, win }), subscribed: false, endpoint: null, dismissed: true });
      await recount(who);
    });
  }

  function setMessages(on) {
    return run(async (who) => {
      const server = await ask(`${PUSH_PATH}/preferences`, { method: "PATCH", body: { messages: Boolean(on) } });
      if (who === snapshot.who) show({ server });
    });
  }

  async function test() {
    if (snapshot.busy || snapshot.who === null) return null;
    const who = snapshot.who;
    show({ busy: true, error: "" });
    try {
      const tested = snapshot.endpoint;
      const answer = await ask(`${PUSH_PATH}/test`, { method: "POST", body: tested ? { endpoint: tested } : {} });
      const words = testWords(answer);
      // The push service said this device's address is dead. The browser may still be
      // handing that same address out, so it is dropped here first; then the device is
      // looked at again, which signs a device this person had turned on up afresh.
      const browser = env();
      if (browser && tested && (answer?.devices || []).some((device) => device.this_device && device.removed)) {
        const { nav, win, storage, wait } = browser;
        await dropDevice({ nav, endpoint: tested, wait });
        await sync(who);
        if (who !== snapshot.who) return words;
        // Only a new address counts as signed up again.
        if (snapshot.subscribed && snapshot.endpoint !== tested) {
          return { tone: "info", words: "This device had dropped off and is signed up again. Send another test." };
        }
        // Still the dead address (the browser would not let go of it), or no address at
        // all: the device is off, and the switch says so.
        if (snapshot.subscribed) await turnOffDevice({ nav, ask, wait });
        writePushMemory(storage, { owner: null });
        if (who === snapshot.who) show({ support: pushSupport({ nav, win }), subscribed: false, endpoint: null });
      }
      return words;
    } catch (error) {
      return { tone: "danger", words: serverWords(error, "The test could not be sent. Try again in a minute.") };
    } finally {
      if (who === snapshot.who) show({ busy: false });
    }
  }

  function dismiss() {
    const browser = env();
    if (browser) writePushMemory(browser.storage, { dismissed: true });
    show({ dismissed: true });
  }

  function check() {
    if (snapshot.who !== null && snapshot.loaded) sync(snapshot.who);
  }

  return {
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    getSnapshot: () => snapshot,
    setIdentity,
    reload: load,
    turnOn,
    turnOff,
    setMessages,
    test,
    dismiss,
    check,
  };
}

// The state of this device from a store snapshot (see deviceState).
export function stateOf(snapshot) {
  return deviceState({ support: snapshot.support, enabled: Boolean(snapshot.server?.enabled), subscribed: snapshot.subscribed });
}

// After signing out: forget who turned this device on and that the offer was closed, so the
// next person to sign in here starts fresh.
export function forgetPushMemory(storage) {
  try {
    storage.removeItem(MEMORY_KEY);
    storage.removeItem(OLD_MEMORY_KEY);
  } catch {
    // Nothing was remembered.
  }
}
