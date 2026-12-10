// Run with: npm test. The rule for which addresses the service worker may answer from its
// saved copy of the app. Getting it wrong would show the app in place of a public page.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { APP_SHELL_PREFIXES, OTHER_SIGNED_IN_PREFIXES, isAppShellPath, isSignedInPath } from "../src/utils/appShellPaths.js";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

// The paths in AppShell.jsx's PRIVATE table, as written there.
function privatePaths() {
  const source = read("src/AppShell.jsx");
  const start = source.indexOf("const PRIVATE = [");
  assert.notEqual(start, -1, "AppShell.jsx still has a PRIVATE table");
  const table = source.slice(start, source.indexOf("\n];", start));
  return [...table.matchAll(/^\s*\["(\/[^"]+)"/gm)].map((match) => match[1]);
}

test("every public page is left to the network", () => {
  const publicPaths = [
    "/",
    "/pricing",
    "/terms",
    "/privacy",
    "/sms-consent",
    "/site/ann-co",
    "/site/ann-co/",
    "/site/ann-co/about-us",
    "/quote/abc123",
    "/pay/abc123",
    "/pay/abc123/mock-checkout",
    "/request/abc123",
    "/invite/abc123",
    "/verify-email",
    "/reset-password",
    "/forgot-password",
    "/signup",
    "/api/check_session",
    "/api/public/sites/ann-co",
    "/api/calendar/abc.ics",
    "/website",
    "/website/preview/about-us",
    "/sw.js",
    "/manifest.webmanifest",
    "/robots.txt",
    "/sitemap.xml",
    "/index.html",
    "/icons/icon-192.png",
    "/assets/index-abc123.js",
    "/marketing/og.png",
  ];
  for (const path of publicPaths) assert.equal(isAppShellPath(path), false, path);
});

test("every page in the PRIVATE table is the app, with real ids in place", () => {
  const paths = privatePaths();
  assert.ok(paths.length >= 29, `found ${paths.length} private pages`);
  for (const path of paths) {
    const real = path.replace(/:[a-z]+/gi, "42");
    assert.equal(isAppShellPath(real), true, real);
    assert.equal(isAppShellPath(`${real}/`), true, `${real}/`);
  }
});

test("the list holds the PRIVATE pages, /start and /login, and nothing more", () => {
  const firstParts = new Set(privatePaths().map((path) => `/${path.split("/")[1]}`));
  assert.deepEqual([...APP_SHELL_PREFIXES].sort(), [...firstParts, "/start", "/login"].sort());
  assert.equal(new Set(APP_SHELL_PREFIXES).size, APP_SHELL_PREFIXES.length, "no prefix twice");
  for (const prefix of APP_SHELL_PREFIXES) assert.match(prefix, /^\/[a-z-]+$/, prefix);
});

test("the app's other pages are the app too", () => {
  for (const path of ["/start", "/login", "/jobs/12", "/my-jobs/7", "/quotes/new", "/visits/new", "/admin/businesses/3", "/clients/9", "/chat", "/chat/7"]) {
    assert.equal(isAppShellPath(path), true, path);
  }
});

test("lookalikes are judged by whole parts of the address", () => {
  const notTheApp = [
    "/site",
    "/sitemap.xml",
    "/payments",
    "/pay",
    "/quote",
    "/request",
    "/requestsx",
    "/quotes.html",
    "/jobsite",
    "/jobs.json",
    "/loginx",
    "/start.html",
    "/my-jobs-old",
    "/administrator",
    "/statsy",
    "/chats",
    "/chatter",
    "/chat.html",
    "/Jobs",
    "/LOGIN",
    "jobs",
    "//jobs",
    "/x/jobs",
    "/site/jobs",
    "/quote/quotes",
    "/api/jobs",
    "",
  ];
  for (const path of notTheApp) assert.equal(isAppShellPath(path), false, path);
  // The client's pages and the owner's pages one letter apart.
  assert.equal(isAppShellPath("/quote/abc"), false);
  assert.equal(isAppShellPath("/quotes/abc"), true);
  assert.equal(isAppShellPath("/request/abc"), false);
  assert.equal(isAppShellPath("/requests/abc"), true);
  for (const odd of [undefined, null, 5, {}]) assert.equal(isAppShellPath(odd), false);
});

test("the service worker's own copy of the list is the same list", () => {
  const worker = read("public/sw.js");
  const list = worker.match(/const APP_SHELL_PREFIXES = \[([\s\S]*?)\];/);
  assert.ok(list, "sw.js has an APP_SHELL_PREFIXES list");
  const copied = [...list[1].matchAll(/"([^"]+)"/g)].map((match) => match[1]);
  assert.deepEqual(copied, APP_SHELL_PREFIXES);
});

test("every page behind a sign-in counts as a signed-in page, and no public page does", () => {
  const source = read("src/App.jsx");
  // Routes written out with a ProtectedRoute of their own, outside the PRIVATE table.
  const guarded = [...source.matchAll(/<Route path="(\/[^"]*)" element=\{<ProtectedRoute/g)].map((match) => match[1]);
  assert.ok(guarded.includes("/website"), "App.jsx still guards /website by hand");
  for (const path of [...guarded, ...privatePaths(), "/start", "/login"]) {
    const real = path.replace(/:[a-z]+/gi, "42");
    assert.equal(isSignedInPath(real), true, real);
  }
  assert.deepEqual(OTHER_SIGNED_IN_PREFIXES, ["/website"]);
  // The worker still leaves the editor to the network.
  assert.equal(isAppShellPath("/website"), false);
  assert.equal(isSignedInPath("/website/preview/about-us"), true);
  for (const path of ["/", "/pricing", "/terms", "/privacy", "/sms-consent", "/site/ann-co", "/quote/abc", "/pay/abc", "/request/abc", "/invite/abc", "/verify-email", "/reset-password", "/forgot-password", "/signup", "/websites", "/website.html", "", undefined, null]) {
    assert.equal(isSignedInPath(path), false, String(path));
  }
});
