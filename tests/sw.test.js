// Run with: npm test. The service worker itself (public/sw.js), run here against a fake
// browser: fake caches, a fake network, and the events a browser would send it.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { APP_SHELL_PREFIXES } from "../src/utils/appShellPaths.js";

const SOURCE = readFileSync(new URL("../public/sw.js", import.meta.url), "utf8");
const ORIGIN = "https://capleki.example";
const SHELL = `<!doctype html><html><head><title>Capleki</title>
<script type="module" crossorigin src="/assets/index-abc.js"></script>
<link rel="modulepreload" crossorigin href="/assets/chunk-def.js">
<link rel="stylesheet" crossorigin href="/assets/index-ghi.css">
<link rel="icon" href="/icons/icon.svg"></head><body><div id="root"></div></body></html>`;

const html = (body = SHELL) => new Response(body, { headers: { "Content-Type": "text/html; charset=utf-8" } });
const script = (body = "export {}") => new Response(body, { headers: { "Content-Type": "text/javascript" } });
const pathOf = (key) => (typeof key === "string" ? key : new URL(key.url).pathname);

// The browser's caches: named boxes of answers, oldest first.
function fakeCaches() {
  const boxes = new Map();
  const open = async (name) => {
    if (!boxes.has(name)) boxes.set(name, new Map());
    const box = boxes.get(name);
    return {
      match: async (key) => box.get(pathOf(key))?.clone(),
      put: async (key, response) => {
        box.delete(pathOf(key));
        box.set(pathOf(key), response);
      },
      delete: async (key) => box.delete(pathOf(key)),
      // As in a browser: the keys are requests, with whole addresses.
      keys: async () => [...box.keys()].map((path) => ({ url: ORIGIN + path })),
    };
  };
  return { boxes, open, keys: async () => [...boxes.keys()], delete: async (name) => boxes.delete(name) };
}

// Start the worker. network(path, request) answers a fetch, or throws when offline.
function startWorker(network) {
  const handlers = {};
  const caches = fakeCaches();
  const fetched = [];
  const state = { skipped: 0, claimed: 0 };
  const self = {
    location: { origin: ORIGIN },
    addEventListener: (type, handler) => {
      handlers[type] = handler;
    },
    skipWaiting: () => (state.skipped += 1),
    clients: { claim: async () => (state.claimed += 1) },
    registration: {},
  };
  const fetch = async (request) => {
    const path = pathOf(typeof request === "string" ? new URL(request, ORIGIN).pathname : request);
    fetched.push(path);
    return network(path, request);
  };
  new Function("self", "caches", "fetch", SOURCE)(self, caches, fetch);

  // Send one event; resolves once everything the worker asked to wait for is done.
  async function send(type, extra = {}) {
    const waits = [];
    let answer;
    handlers[type]({ ...extra, waitUntil: (promise) => waits.push(promise), respondWith: (promise) => (answer = promise) });
    const outcome = answer === undefined ? undefined : await Promise.resolve(answer).then((response) => ({ response }), (error) => ({ error }));
    await Promise.all(waits);
    return outcome;
  }
  const request = (path, { mode = "navigate", method = "GET", origin = ORIGIN } = {}) => ({ url: origin + path, mode, method });
  const open = (path, options) => send("fetch", { request: request(path, options) });
  return { handlers, caches, fetched, state, send, open };
}

const online = (path) => (path.startsWith("/assets/") ? script(`// ${path}`) : html());
const offline = () => {
  throw new TypeError("Failed to fetch");
};

test("it is a plain script: nothing imported, nothing exported", () => {
  assert.doesNotMatch(SOURCE, /^\s*(import|export)\s/m);
  assert.doesNotMatch(SOURCE, /importScripts/);
  const worker = startWorker(online);
  assert.deepEqual(Object.keys(worker.handlers).sort(), ["activate", "fetch", "install", "message", "notificationclick", "push", "pushsubscriptionchange"]);
  // A new version name, so phones throw away what the last release of this file saved.
  assert.match(SOURCE, /const VERSION = "v2";/);
});

test("installing takes over at once and saves the app with the files it names", async () => {
  const worker = startWorker(online);
  await worker.send("install");
  assert.equal(worker.state.skipped, 1);
  assert.deepEqual([...worker.caches.boxes.get("capleki-shell-v2").keys()], ["/__capleki_app_shell__"]);
  assert.deepEqual([...worker.caches.boxes.get("capleki-assets-v2").keys()].sort(), ["/assets/chunk-def.js", "/assets/index-abc.js", "/assets/index-ghi.css"]);
  assert.equal(worker.fetched[0], "/start");
});

test("installing with no connection still installs", async () => {
  const worker = startWorker(offline);
  await worker.send("install");
  assert.equal(worker.state.skipped, 1);
});

test("activating drops what older versions saved and claims the open tabs", async () => {
  const worker = startWorker(online);
  for (const name of ["capleki-shell-v1", "capleki-assets-v1", "capleki-shell-v2", "capleki-assets-v2", "capleki-push", "someone-elses"]) await worker.caches.open(name);
  await worker.send("activate");
  // What the push part keeps (where the API is) has no version: it outlives a release.
  assert.deepEqual([...worker.caches.boxes.keys()].sort(), ["capleki-assets-v2", "capleki-push", "capleki-shell-v2", "someone-elses"]);
  assert.equal(worker.state.claimed, 1);
});

test("an app page comes from the network when there is one, even with a copy saved", async () => {
  let release = 1;
  const worker = startWorker((path) => (path.startsWith("/assets/") ? script() : html(SHELL.replace("Capleki", `Release ${release}`))));
  assert.match(await (await worker.open("/my-jobs")).response.text(), /Release 1/);
  release = 2;
  assert.match(await (await worker.open("/schedule")).response.text(), /Release 2/);
  // And the saved copy is now the new release, under the one fixed name.
  const shell = worker.caches.boxes.get("capleki-shell-v2");
  assert.deepEqual([...shell.keys()], ["/__capleki_app_shell__"]);
  assert.match(await shell.get("/__capleki_app_shell__").clone().text(), /Release 2/);
});

test("with no connection every app page opens from the saved copy", async () => {
  let down = false;
  const worker = startWorker((path) => (down ? offline() : online(path)));
  await worker.open("/start");
  down = true;
  for (const prefix of APP_SHELL_PREFIXES) {
    for (const path of [prefix, `${prefix}/42`]) {
      const outcome = await worker.open(path);
      assert.equal(await outcome.response.text(), SHELL, path);
      assert.match(outcome.response.headers.get("Content-Type"), /text\/html/);
    }
  }
  // Its files too, without the network.
  const before = worker.fetched.length;
  const asset = await worker.open("/assets/index-abc.js", { mode: "cors" });
  assert.equal(await asset.response.text(), "// /assets/index-abc.js");
  assert.equal(worker.fetched.length, before);
});

test("with no connection and nothing saved an app page fails as it would without the worker", async () => {
  const worker = startWorker(offline);
  const outcome = await worker.open("/my-jobs");
  assert.match(outcome.error.message, /Failed to fetch/);
});

const PUBLIC_PAGES = [
  "/",
  "/pricing",
  "/terms",
  "/privacy",
  "/sms-consent",
  "/site/ann-co",
  "/site/ann-co/about-us",
  "/quote/abc",
  "/pay/abc",
  "/pay/abc/mock-checkout",
  "/request/abc",
  "/invite/abc",
  "/verify-email",
  "/reset-password",
  "/forgot-password",
  "/signup",
  "/website",
  "/api/calendar/abc.ics",
  "/sitemap.xml",
  "/site",
  "/payments",
];

test("public pages are not touched: not answered, not saved, online or offline", async () => {
  for (const network of [online, offline]) {
    let down = false;
    const worker = startWorker((path) => (down ? offline() : network(path)));
    if (network === offline) {
      // A copy of the app is saved first, so there is something it could wrongly answer with.
      down = false;
      const saver = startWorker(online);
      await saver.open("/start");
      worker.caches.boxes.set("capleki-shell-v2", saver.caches.boxes.get("capleki-shell-v2"));
      down = true;
    }
    for (const path of PUBLIC_PAGES) {
      assert.equal(await worker.open(path), undefined, path);
    }
    assert.deepEqual(worker.fetched, []);
    assert.deepEqual([...(worker.caches.boxes.get("capleki-assets-v2")?.keys() || [])], []);
  }
});

test("API calls, icons, the manifest, writes and other addresses are left alone", async () => {
  const worker = startWorker(online);
  for (const [path, options] of [
    ["/api/check_session", { mode: "cors" }],
    ["/api/jobs", { mode: "cors" }],
    ["/api/public/sites/ann-co", { mode: "cors" }],
    ["/icons/icon-192.png", { mode: "no-cors" }],
    ["/manifest.webmanifest", { mode: "cors" }],
    ["/robots.txt", { mode: "cors" }],
    ["/sw.js", { mode: "same-origin" }],
    ["/my-jobs", { method: "POST" }],
    ["/assets/index-abc.js", { method: "POST", mode: "cors" }],
    ["/assets/index-abc.js", { method: "HEAD", mode: "cors" }],
    ["/assets/index-abc.js", { mode: "cors", origin: "https://www.acmewindows.example" }],
    ["/my-jobs", { origin: "https://api.capleki.example" }],
    ["/jobs", { mode: "cors" }],
  ]) {
    assert.equal(await worker.open(path, options), undefined, `${options.method || "GET"} ${path}`);
  }
  assert.deepEqual(worker.fetched, []);
  assert.equal(worker.caches.boxes.size, 0);
});

test("an /assets/ file is fetched once, then served from the saved copy", async () => {
  const worker = startWorker(online);
  const first = await worker.open("/assets/JobsPage-xyz.js", { mode: "cors" });
  const second = await worker.open("/assets/JobsPage-xyz.js", { mode: "cors" });
  assert.equal(await first.response.text(), "// /assets/JobsPage-xyz.js");
  assert.equal(await second.response.text(), "// /assets/JobsPage-xyz.js");
  assert.deepEqual(worker.fetched, ["/assets/JobsPage-xyz.js"]);
});

test("a missing file answered with the app's page, or an error, is never saved as a file", async () => {
  const answers = { "/assets/gone.js": () => html(), "/assets/broken.js": () => new Response("no", { status: 500 }), "/assets/none.js": () => new Response("no", { status: 404 }) };
  const worker = startWorker((path) => answers[path]());
  for (const path of Object.keys(answers)) {
    await worker.open(path, { mode: "cors" });
    await worker.open(path, { mode: "cors" });
  }
  assert.deepEqual(worker.fetched, Object.keys(answers).flatMap((path) => [path, path]));
  assert.deepEqual([...(worker.caches.boxes.get("capleki-assets-v2")?.keys() || [])], []);
});

test("an answer that is not the app's page is never saved as the app", async () => {
  const site = SHELL.replace("<title>", '<meta name="site-host" content="ann-co"><title>');
  const answers = [html(site), new Response("down", { status: 503, headers: { "Content-Type": "text/html" } }), new Response("{}", { headers: { "Content-Type": "application/json" } })];
  for (const answer of answers) {
    const worker = startWorker(() => answer);
    const outcome = await worker.open("/my-jobs");
    assert.equal(outcome.response, answer);
    assert.equal(worker.caches.boxes.get("capleki-shell-v2")?.size || 0, 0);
  }
});

test("the saved files are capped, oldest dropped first", async () => {
  const worker = startWorker(online);
  for (let index = 0; index < 205; index += 1) await worker.open(`/assets/file-${index}.js`, { mode: "cors" });
  const kept = [...worker.caches.boxes.get("capleki-assets-v2").keys()];
  assert.equal(kept.length, 200);
  assert.equal(kept[0], "/assets/file-5.js");
  assert.equal(kept.at(-1), "/assets/file-204.js");
});

test("a new release replaces the saved app only once all its files are saved", async () => {
  let release = "abc";
  let lost = false;
  const page = () => html(SHELL.replace("index-abc.js", `index-${release}.js`));
  const worker = startWorker((path) => {
    if (!path.startsWith("/assets/")) return page();
    if (lost && path === "/assets/index-new.js") return offline();
    return script(`// ${path}`);
  });
  await worker.open("/my-jobs");
  // The new page arrives, then the signal drops before its big file does.
  release = "new";
  lost = true;
  await worker.open("/my-jobs");
  const shell = worker.caches.boxes.get("capleki-shell-v2");
  assert.match(await shell.get("/__capleki_app_shell__").clone().text(), /index-abc\.js/);
  // With no signal the older copy still opens, with every file it names.
  const saved = [...worker.caches.boxes.get("capleki-assets-v2").keys()];
  for (const path of ["/assets/index-abc.js", "/assets/chunk-def.js", "/assets/index-ghi.css"]) assert.ok(saved.includes(path), path);
  assert.ok(!saved.includes("/assets/index-new.js"));
  // Next time the file gets through, and the new release is saved.
  lost = false;
  await worker.open("/my-jobs");
  assert.match(await shell.get("/__capleki_app_shell__").clone().text(), /index-new\.js/);
});

test("a file that is not a real file keeps the older saved app in place", async () => {
  let release = "abc";
  const worker = startWorker((path) => {
    if (!path.startsWith("/assets/")) return html(SHELL.replace("index-abc.js", `index-${release}.js`));
    // A missing file is answered with the app's page.
    return path === "/assets/index-gone.js" ? html() : script();
  });
  await worker.open("/start");
  release = "gone";
  await worker.open("/start");
  assert.match(await worker.caches.boxes.get("capleki-shell-v2").get("/__capleki_app_shell__").clone().text(), /index-abc\.js/);
});

test("the files the saved app names are never dropped, however old", async () => {
  const worker = startWorker(online);
  await worker.open("/start");
  for (let index = 0; index < 205; index += 1) await worker.open(`/assets/file-${index}.js`, { mode: "cors" });
  const kept = [...worker.caches.boxes.get("capleki-assets-v2").keys()];
  assert.equal(kept.length, 200);
  assert.deepEqual(kept.slice(0, 3), ["/assets/index-abc.js", "/assets/chunk-def.js", "/assets/index-ghi.css"]);
  // The oldest of the others went instead.
  assert.equal(kept[3], "/assets/file-8.js");
  assert.equal(kept.at(-1), "/assets/file-204.js");
});

test("saving a new release at the cap drops neither its files nor the saved app's", async () => {
  let release = "abc";
  const worker = startWorker((path) => (path.startsWith("/assets/") ? script() : html(SHELL.replace("index-abc.js", `index-${release}.js`))));
  await worker.open("/start");
  for (let index = 0; index < 197; index += 1) await worker.open(`/assets/file-${index}.js`, { mode: "cors" });
  release = "new";
  await worker.open("/start");
  const kept = [...worker.caches.boxes.get("capleki-assets-v2").keys()];
  assert.equal(kept.length, 200);
  for (const path of ["/assets/index-abc.js", "/assets/chunk-def.js", "/assets/index-ghi.css", "/assets/index-new.js"]) assert.ok(kept.includes(path), path);
  assert.ok(!kept.includes("/assets/file-0.js"));
});

// Polish pass 5: the app's own files load on first use, so the page does not name them in a
// script or link tag. The build lists them in one tag (src/config/appFiles.js).
const LISTED = SHELL.replace(
  "</head>",
  '<meta name="capleki-app-files" content="/assets/AppRoot-1.js /assets/AppShell-2.js /assets/DashboardPage-3.js /assets/AppShell-4.css"></head>',
);

test("installing also saves the app's own files the build lists, so it opens with no signal", async () => {
  const worker = startWorker((path) => (path.startsWith("/assets/") ? script(`// ${path}`) : html(LISTED)));
  await worker.send("install");
  const saved = [...worker.caches.boxes.get("capleki-assets-v2").keys()].sort();
  for (const path of ["/assets/AppRoot-1.js", "/assets/AppShell-2.js", "/assets/DashboardPage-3.js", "/assets/AppShell-4.css", "/assets/index-abc.js"]) {
    assert.ok(saved.includes(path), path);
  }
  // With no signal later, every one of them comes from the saved copy.
  const offlineWorker = startWorker(offline);
  offlineWorker.caches.boxes.set("capleki-assets-v2", worker.caches.boxes.get("capleki-assets-v2"));
  offlineWorker.caches.boxes.set("capleki-shell-v2", worker.caches.boxes.get("capleki-shell-v2"));
  const opened = await offlineWorker.open("/assets/AppRoot-1.js", { mode: "cors" });
  assert.equal(await opened.response.text(), "// /assets/AppRoot-1.js");
});

test("the app's listed files are never dropped at the cap, however old", async () => {
  const worker = startWorker((path) => (path.startsWith("/assets/") ? script() : html(LISTED)));
  await worker.open("/start");
  for (let index = 0; index < 205; index += 1) await worker.open(`/assets/file-${index}.js`, { mode: "cors" });
  const kept = [...worker.caches.boxes.get("capleki-assets-v2").keys()];
  for (const path of ["/assets/AppRoot-1.js", "/assets/AppShell-2.js", "/assets/DashboardPage-3.js", "/assets/AppShell-4.css"]) assert.ok(kept.includes(path), path);
});

test("a listed file that is not under /assets/ is ignored", async () => {
  const odd = SHELL.replace("</head>", '<meta name="capleki-app-files" content="/api/me https://evil.example/x.js /assets/ok-1.js"></head>');
  const worker = startWorker((path) => (path.startsWith("/assets/") ? script() : html(odd)));
  await worker.send("install");
  assert.ok(!worker.fetched.includes("/api/me"));
  assert.ok(worker.caches.boxes.get("capleki-assets-v2").has("/assets/ok-1.js"));
});
