// Capleki's service worker: lets the signed-in app open with no signal.
//
// A plain script, written by hand: no imports and no build step. The rules:
//  - Opening a page always asks the network first, so a new release is never hidden
//    behind an old copy. Only when the network cannot be reached, and only for one of
//    the app's own pages (APP_SHELL_PREFIXES), is the saved copy of the app shown.
//  - Public pages are never answered from a saved copy and never saved: a business's
//    website (/site/...), the pages clients open from a link, the marketing pages.
//  - /assets/ files have a new name whenever they change, so a saved one is always right.
//  - Everything else (every /api call, icons, the manifest, any write) is left alone.
//  - Push notifications (the last part of this file): every push shows a notification,
//    and a tap on one opens the app at the conversation. Only the app's own pages are
//    ever opened, whatever the push says.

// Change this to throw away every saved copy on the next release of this file.
const VERSION = "v2";
const SHELL_CACHE = `capleki-shell-${VERSION}`;
const ASSETS_CACHE = `capleki-assets-${VERSION}`;
// The one name the app's page is saved under, whichever app address it was loaded from.
const SHELL_KEY = "/__capleki_app_shell__";
// Where the API is, kept for the push part below. It has no version in its name: it must
// outlive a new release of this file.
const PUSH_CACHE = "capleki-push";
const PUSH_CONFIG_KEY = "/__capleki_push_config__";
// The most /assets/ files kept; the oldest are dropped first.
const MAX_ASSETS = 200;

// The same list as src/utils/appShellPaths.js (a test fails when they differ).
const APP_SHELL_PREFIXES = [
  "/start",
  "/login",
  "/dashboard",
  "/schedule",
  "/jobs",
  "/employees",
  "/timesheets",
  "/clients",
  "/requests",
  "/visits",
  "/quotes",
  "/invoices",
  "/price-book",
  "/reports",
  "/stats",
  "/settings",
  "/import",
  "/admin",
  "/my-jobs",
  "/calendar",
  "/my-hours",
  "/shopping",
  "/account",
  "/chat",
];

// Whether an address path is one of the app's own pages. Whole parts only: "/quotes/4"
// is the app, "/quote/abc" is a client's page.
function isAppShellPath(pathname) {
  return APP_SHELL_PREFIXES.some((prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`));
}

// Whether an answer is a real file worth saving. A missing file is answered with the
// app's page instead (status 200, HTML); saving that as a script would break the app.
function isRealAsset(response) {
  const type = response.headers.get("Content-Type") || "";
  return response.status === 200 && response.type !== "opaque" && !type.includes("text/html");
}

// Whether an answer is the app's own page: HTML, and not a business's website, which is
// marked with a site-host tag (see src/utils/siteHost.js).
function isAppShell(response, html) {
  const type = response.headers.get("Content-Type") || "";
  return response.status === 200 && type.includes("text/html") && !/<meta[^>]+name=["']site-host["']/i.test(html);
}

// The /assets/ files a page names: its scripts, preloaded pieces and stylesheets, and the
// app's own files, which load on first use and so are listed in one tag by the build:
//   <meta name="capleki-app-files" content="/assets/a.js /assets/b.css">
// (src/config/appFiles.js). Without them the app would not open with no signal.
function assetsNamedIn(html) {
  const found = new Set();
  for (const match of html.matchAll(/\b(?:src|href)\s*=\s*["'](\/assets\/[^"'?#\s]+)["']/g)) found.add(match[1]);
  const list = html.match(/<meta[^>]+name=["']capleki-app-files["'][^>]*>/i);
  const content = list && list[0].match(/content=["']([^"']*)["']/i);
  for (const path of content ? content[1].split(/\s+/) : []) {
    if (/^\/assets\/[^"'?#\s]+$/.test(path)) found.add(path);
  }
  return [...found];
}

// The address path a saved file is kept under.
function pathOfKey(key) {
  return new URL(key.url).pathname;
}

// The /assets/ files the saved copy of the app names. Empty when no copy is saved.
async function assetsOfSavedShell() {
  try {
    const cache = await caches.open(SHELL_CACHE);
    const saved = await cache.match(SHELL_KEY);
    return saved ? assetsNamedIn(await saved.text()) : [];
  } catch {
    return [];
  }
}

// Drop the oldest saved /assets/ files past the cap. Never one the saved copy of the app
// names (or one in keep): a file whose name has not changed for many releases is the
// oldest here and still needed, and without it the app would open blank with no signal.
async function trimAssets(cache, keep = []) {
  const keys = await cache.keys();
  let extra = keys.length - MAX_ASSETS;
  if (extra <= 0) return;
  const needed = new Set([...keep, ...(await assetsOfSavedShell())]);
  for (const key of keys) {
    if (extra <= 0) break;
    if (needed.has(pathOfKey(key))) continue;
    await cache.delete(key);
    extra -= 1;
  }
}

// Save the files a page needs that are not saved yet, so it can open with no signal.
// Answers whether every one of them is now saved.
async function saveAssets(paths) {
  const cache = await caches.open(ASSETS_CACHE);
  const saved = await Promise.all(
    paths.map(async (path) => {
      try {
        if (await cache.match(path)) return true;
        const response = await fetch(path);
        if (!isRealAsset(response)) return false;
        await cache.put(path, response);
        return true;
      } catch {
        // Not saved this time; it is fetched again when the page asks for it.
        return false;
      }
    }),
  );
  await trimAssets(cache, paths);
  return saved.every(Boolean);
}

// Keep a copy of the app's page, and of the files it names. The files come first, and
// the page replaces the saved one only when every file it names is saved: a copy whose
// files are missing would open blank with no signal, where the older copy still works.
async function saveShell(response) {
  const html = await response.text();
  if (!isAppShell(response, html)) return;
  if (!(await saveAssets(assetsNamedIn(html)))) return;
  const cache = await caches.open(SHELL_CACHE);
  // A fresh answer, so a redirect on the way here does not stop the copy being used later.
  await cache.put(SHELL_KEY, new Response(html, { headers: { "Content-Type": "text/html; charset=utf-8" } }));
}

// Opening one of the app's own pages: the network first, always, keeping a copy of the
// answer. With no connection, the saved copy; with none saved, it fails as it would
// without this worker.
async function openAppPage(event) {
  try {
    const response = await fetch(event.request);
    event.waitUntil(saveShell(response.clone()).catch(() => {}));
    return response;
  } catch (error) {
    const cache = await caches.open(SHELL_CACHE);
    const saved = await cache.match(SHELL_KEY);
    if (saved) return saved;
    throw error;
  }
}

// An /assets/ file: the saved one when there is one, else the network, saving a copy.
async function loadAsset(event) {
  const cache = await caches.open(ASSETS_CACHE);
  const saved = await cache.match(event.request);
  if (saved) return saved;
  const response = await fetch(event.request);
  if (isRealAsset(response)) {
    const copy = response.clone();
    event.waitUntil(
      cache
        .put(event.request, copy)
        .then(() => trimAssets(cache))
        .catch(() => {}),
    );
  }
  return response;
}

// A new worker takes over at once. That is safe because pages are fetched from the
// network first: the worker never holds anyone on an old release. While installing it
// saves the app's page (through /start), so the app opens offline even if the person
// never reloads after this first visit. A failure here does not stop the install.
self.addEventListener("install", (event) => {
  self.skipWaiting();
  event.waitUntil(
    fetch("/start", { credentials: "same-origin" })
      .then(saveShell)
      .catch(() => {}),
  );
});

// Throw away what older versions of this worker saved, then look after the open tabs.
self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((names) =>
        Promise.all(
          names
            .filter((name) => name.startsWith("capleki-") && name !== SHELL_CACHE && name !== ASSETS_CACHE && name !== PUSH_CACHE)
            .map((name) => caches.delete(name)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  // Another address (the API in production, fonts, maps): not ours to answer.
  if (url.origin !== self.location.origin) return;
  if (request.mode === "navigate") {
    // A public page (a business's website, a client's link, the marketing pages) goes
    // straight to the network, untouched: never saved, never answered from a copy.
    if (isAppShellPath(url.pathname)) event.respondWith(openAppPage(event));
    return;
  }
  if (url.pathname.startsWith("/assets/")) event.respondWith(loadAsset(event));
  // Anything else goes to the network as if this worker were not here.
});

// --- Push notifications ------------------------------------------------------------
//
// The server sends a small encrypted note when a chat message arrives (see server/push.py):
//   { title, body, tag, url, badge, conversation_id, company_id, type }
// Rules:
//  - Every push shows a notification, always. iPhone and Chrome both take away the right
//    to receive pushes from an app that gets one and shows nothing.
//  - A push that cannot be read still shows a plain "New message".
//  - A tap opens the app at the push's address, and only ever one of the app's own pages
//    on this same address (APP_SHELL_PREFIXES). Anything else opens the chat list instead.
//  - Open pages are told a push arrived, so their unread numbers catch up at once.

// What this worker and the pages say to each other: the same words as PUSH_MESSAGES in
// src/utils/push.js (a test fails when they differ).
const PUSH_MESSAGES = {
  arrived: "capleki:push",
  open: "capleki:open",
  sync: "capleki:push-sync",
  config: "capleki:push-config",
};
// Where a tap goes when the push names no address of ours.
const PUSH_FALLBACK_URL = "/chat";
const PUSH_ICON = "/icons/icon-192.png";
// A small one-colour shape for the phone's status bar (Android).
const PUSH_BADGE_ICON = "/icons/badge-96.png";

// What a push says, as an object. {} when it is empty or cannot be read.
function readPush(event) {
  try {
    const data = event.data ? event.data.json() : null;
    return data && typeof data === "object" && !Array.isArray(data) ? data : {};
  } catch {
    return {};
  }
}

// A line of text from a push, cut to a sensible length, or the fallback.
function pushText(value, fallback, max) {
  return typeof value === "string" && value.trim() ? value.trim().slice(0, max) : fallback;
}

// The address a tap may open: a page of the app on this same address, as a path. A push
// naming anything else (another site, a public page, something that is not an address)
// opens the chat list.
function safeAppUrl(url) {
  try {
    if (typeof url !== "string" || !url) return PUSH_FALLBACK_URL;
    const target = new URL(url, self.location.origin);
    if (target.origin !== self.location.origin || !isAppShellPath(target.pathname)) return PUSH_FALLBACK_URL;
    return target.pathname + target.search;
  } catch {
    return PUSH_FALLBACK_URL;
  }
}

// The open windows that are showing the app (not a public page of this address).
async function appWindows() {
  try {
    const found = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    return found.filter((client) => {
      try {
        const at = new URL(client.url);
        return at.origin === self.location.origin && isAppShellPath(at.pathname);
      } catch {
        return false;
      }
    });
  } catch {
    return [];
  }
}

async function tellAppWindows(message) {
  for (const client of await appWindows()) {
    try {
      client.postMessage(message);
    } catch {
      // That window has gone.
    }
  }
}

// Show the notification for a push. A second push with the same tag (the same
// conversation) takes the place of the first without buzzing again.
// An async function on purpose: whatever goes wrong in here, even a browser that throws
// instead of answering, comes out as a failed promise, so the plain fallback still shows.
async function showPush(push) {
  const tag = pushText(push.tag, "capleki", 64);
  return self.registration.showNotification(pushText(push.title, "Capleki", 120), {
    body: pushText(push.body, "New message", 300),
    tag,
    renotify: false,
    icon: PUSH_ICON,
    badge: PUSH_BADGE_ICON,
    data: { url: safeAppUrl(push.url) },
  });
}

// The unread count on the app's icon, where the device has one: set, or cleared at zero.
// Left alone when the push carries no count. The count is for the company the message is
// in; an open page puts its own company's count back when that is a different one.
async function setIconCount(count) {
  const nav = self.navigator;
  if (!Number.isInteger(count) || count < 0 || !nav || typeof nav.setAppBadge !== "function") return;
  if (count > 0) await nav.setAppBadge(count);
  else if (typeof nav.clearAppBadge === "function") await nav.clearAppBadge();
  else await nav.setAppBadge(0);
}

self.addEventListener("push", (event) => {
  const push = readPush(event);
  event.waitUntil(
    Promise.all([
      // If the full notification cannot be shown, a plain one still is.
      showPush(push).catch(() => self.registration.showNotification("Capleki", { body: "New message", data: { url: PUSH_FALLBACK_URL } })),
      setIconCount(push.badge).catch(() => {}),
      tellAppWindows({
        type: PUSH_MESSAGES.arrived,
        conversation_id: Number.isInteger(push.conversation_id) ? push.conversation_id : null,
        company_id: Number.isInteger(push.company_id) ? push.company_id : null,
      }),
    ]),
  );
});

// Whether a window is on a page shown to someone not signed in (or still on the way in).
// Such a page is not listening for where to go, so a tap must not be handed to it.
function isSignedOutPage(client) {
  try {
    const path = new URL(client.url).pathname;
    return ["/login", "/start"].some((prefix) => path === prefix || path.startsWith(`${prefix}/`));
  } catch {
    return true;
  }
}

// A tap on a notification: bring an open app window to the front and tell it where to
// go, or open a new one when none is open (or it cannot be brought forward). A window on
// the sign-in page does not count as open: a new one is opened, which keeps the address.
async function openFromPush(url) {
  const windows = (await appWindows()).filter((client) => !isSignedOutPage(client));
  const best = windows.find((client) => client.focused) || windows.find((client) => client.visibilityState === "visible") || windows[0];
  if (best && typeof best.focus === "function") {
    try {
      const front = (await best.focus()) || best;
      front.postMessage({ type: PUSH_MESSAGES.open, url });
      return;
    } catch {
      // Could not be brought forward: open a new window below.
    }
  }
  if (typeof self.clients.openWindow === "function") await self.clients.openWindow(url);
}

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  // Checked again here: the address is only ever one of the app's own pages.
  const url = safeAppUrl(event.notification.data && event.notification.data.url);
  event.waitUntil(openFromPush(url).catch(() => {}));
});

// Where the API is, as an open page last told this worker: "" when it is this same
// address, or an https address on this same site (this host, or a name under it, such as
// api.capleki.com for capleki.com and www.capleki.com). null for anything else, and when
// nothing usable was ever told: a device's address is never sent to another site.
function checkedApi(value) {
  if (value === "") return "";
  try {
    const at = new URL(value);
    if (at.protocol !== "https:" || at.origin !== value) return null;
    const site = new URL(self.location.origin).hostname.replace(/^www\./, "");
    return at.hostname === site || at.hostname.endsWith(`.${site}`) ? value : null;
  } catch {
    return null;
  }
}

async function savedApi() {
  try {
    const cache = await caches.open(PUSH_CACHE);
    const saved = await cache.match(PUSH_CONFIG_KEY);
    return saved ? checkedApi((await saved.json()).api) : null;
  } catch {
    return null;
  }
}

self.addEventListener("message", (event) => {
  const data = event.data;
  if (!data || data.type !== PUSH_MESSAGES.config) return;
  const api = checkedApi(data.api);
  if (api === null) return;
  event.waitUntil(
    caches
      .open(PUSH_CACHE)
      .then((cache) => cache.put(PUSH_CONFIG_KEY, new Response(JSON.stringify({ api }), { headers: { "Content-Type": "application/json" } })))
      .catch(() => {}),
  );
});

function sendToApi(api, method, body) {
  return fetch(`${api}/api/push/subscriptions`, {
    method,
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

// The address the browser holds for this device now, or null.
async function heldSubscription() {
  try {
    return (await self.registration.pushManager.getSubscription()) || null;
  } catch {
    return null;
  }
}

// The new address after the browser replaced the old one: the one the browser hands over,
// else the one it already holds, else one made here with the same key. null when there is
// none and none can be made (permission was taken away, for one).
async function nextSubscription(event, old) {
  if (event.newSubscription) return event.newSubscription;
  const held = await heldSubscription();
  if (held) return held;
  const key = old && old.options && old.options.applicationServerKey;
  if (!key) return null;
  try {
    return await self.registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
  } catch {
    return null;
  }
}

// The browser replaced this device's notification address (some do, now and then). Find
// or make the new one, tell the server about it with the person's login cookie, and tell
// any open page to check as well. The old address is removed from the server once the new
// one is taken, and also when there is no new one at all. If none of that works here, the
// app does the same the next time it is opened.
async function renewSubscription(event) {
  const old = event.oldSubscription || null;
  const next = await nextSubscription(event, old);
  const api = await savedApi();
  if (api === null) return;
  const body = next ? (typeof next.toJSON === "function" ? next.toJSON() : next) : null;
  if (body) {
    const answer = await sendToApi(api, "POST", { endpoint: body.endpoint, keys: body.keys, expirationTime: body.expirationTime == null ? null : body.expirationTime });
    // The new one was not taken (not signed in, say): leave the old one for the app to sort out.
    if (!answer || !answer.ok) return;
  }
  if (old && old.endpoint && (!body || old.endpoint !== body.endpoint)) await sendToApi(api, "DELETE", { endpoint: old.endpoint }).catch(() => {});
}

self.addEventListener("pushsubscriptionchange", (event) => {
  event.waitUntil(
    renewSubscription(event)
      .catch(() => {})
      .then(() => tellAppWindows({ type: PUSH_MESSAGES.sync })),
  );
});
