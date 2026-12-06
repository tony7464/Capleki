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

// Change this to throw away every saved copy on the next release of this file.
const VERSION = "v1";
const SHELL_CACHE = `capleki-shell-${VERSION}`;
const ASSETS_CACHE = `capleki-assets-${VERSION}`;
// The one name the app's page is saved under, whichever app address it was loaded from.
const SHELL_KEY = "/__capleki_app_shell__";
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

// The /assets/ files a page names: its scripts, preloaded pieces and stylesheets.
function assetsNamedIn(html) {
  const found = new Set();
  for (const match of html.matchAll(/\b(?:src|href)\s*=\s*["'](\/assets\/[^"'?#\s]+)["']/g)) found.add(match[1]);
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
            .filter((name) => name.startsWith("capleki-") && name !== SHELL_CACHE && name !== ASSETS_CACHE)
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

// --- Push notifications: added by a later piece. Nothing happens here yet. ---

// PUSH: self.addEventListener("push", (event) => { ... show the notification ... });

// NOTIFICATIONCLICK: self.addEventListener("notificationclick", (event) => { ... open the page ... });
