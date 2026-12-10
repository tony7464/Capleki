import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { createElement as h } from "react";
import { code, startVite, words } from "./ssr.js";

// R-159: an unknown address shows "Page not found", not a blank page.
// R-160: the first file every visitor downloads is small; each part loads on first use.

let app;
let App;

before(async () => {
  app = await startVite();
  ({ default: App } = await app.load("/src/App.jsx"));
});

after(async () => {
  await app?.close();
});

const OWNER = { id: 1, name: "Olive Owner", role: "owner", business_name: "Test Co", companies: [] };
const signedIn = (user) => ({ user, loading: false, logout: async () => {} });
const LOGGED_OUT = { user: null, loading: false };
const render = (path, auth = LOGGED_OUT) => app.render(h(App), { path, auth });

test("an unknown app address says the page is not found, with a way home", async () => {
  for (const [path, auth] of [
    ["/nowhere", LOGGED_OUT],
    ["/jobs/12/oops", signedIn(OWNER)],
  ]) {
    const html = await render(path, auth);
    const text = words(html);
    assert.match(text, /Page not found/, path);
    assert.match(text, /The link may be old or mistyped\./, path);
    assert.match(html, /<a[^>]*href="\/"[^>]*>Go to the home page<\/a>/, path);
    assert.doesNotMatch(text, /—/, path);
  }
  // Signed in, it sits inside the app with its menu.
  assert.match(await render("/nowhere", signedIn(OWNER)), /aria-label="Tabs"/);
});

test("a known page still draws, not the not-found page", async () => {
  const text = words(await render("/login"));
  assert.doesNotMatch(text, /Page not found/);
  assert.match(text, /Log in/i);
});

test("a client's link with something extra on the end says so, with no way into the app", async () => {
  // Polish pass 5: every client link, not only /pay, so these never load the app's menu.
  for (const path of ["/pay/abc/something-else", "/pay/abc/mock-checkout/x", "/quote/abc/extra", "/request/abc/extra", "/invite/abc/extra"]) {
    const html = await render(path);
    const text = words(html);
    assert.match(text, /Page not found/, path);
    assert.match(text, /Check the link you were sent, or ask the business for a new one\./, path);
    assert.doesNotMatch(html, /href="\/"/, path);
    assert.doesNotMatch(html, /aria-label="Tabs"/, path);
  }
});

test("the website editor's unknown addresses say so, with a way back to the editor", async () => {
  const html = await render("/website/nothing", signedIn(OWNER));
  assert.match(words(html), /Page not found/);
  assert.match(html, /<a[^>]*href="\/website"[^>]*>Back to your website<\/a>/);
  // A preview deeper than a page is the site's own "not here" page.
  assert.match(words(await render("/website/preview/a/b", signedIn(OWNER))), /This page is not here/);
  // Still for owners only.
  assert.doesNotMatch(words(await render("/website/nothing")), /Page not found/);
});

test("a business's website deeper than a page shows the site's own not-here page", async () => {
  const text = words(await render("/site/ann-co/a/b"));
  assert.match(text, /This page is not here/);
  assert.match(text, /Go to the home page/);
});

test("the first file loads only what every visitor needs", () => {
  const main = code("src/main.jsx");
  assert.match(main, /^import Root from "\.\/Root";$/m);
  assert.doesNotMatch(main, /from "\.\/(App|AppRoot|AppShell|site\/HostSite|context\/AuthContext|context\/ThemeContext)"/);
  // Root.jsx picks the app or a business's own website, and loads only that one.
  const root = code("src/Root.jsx");
  assert.match(root, /const AppRoot = lazy\(\(\) => import\("\.\/AppRoot"\)\)/);
  assert.match(root, /const HostSite = lazy\(\(\) => import\("\.\/site\/HostSite"\)\)/);
  assert.equal([...root.matchAll(/^import /gm)].length, 2);
  // App.jsx (the public links and marketing pages) loads every page, and the app with its
  // menu, on first use.
  const appCode = code("src/App.jsx");
  assert.doesNotMatch(appCode, /from "\.\/(pages|chat)\//);
  assert.doesNotMatch(appCode, /from "\.\/components\/(NavBar|BottomTabs|QuickAddButton|time\/ClockBanner|OfflineBanner|VerifyEmail)"/);
  assert.doesNotMatch(appCode, /import "\.\/components\/photos\/photoOutbox"/);
  assert.match(appCode, /const AppShell = lazy\(\(\) => import\("\.\/AppShell"\)\)/);
  // So does the app's own layout.
  assert.doesNotMatch(code("src/AppShell.jsx"), /from "\.\/pages\//);
});

test("pages are not fetched in the background, so a failed fetch never reloads the tab", () => {
  // Polish pass 5: a background import that failed (no signal) fired vite:preloadError,
  // which main.jsx answers with a reload. The service worker saves the app's files instead
  // (src/config/appFiles.js, tests/appFiles.test.js).
  const shell = code("src/AppShell.jsx");
  assert.doesNotMatch(shell, /warmPages|\.load = load/);
  assert.match(shell, /const DashboardPage = lazy\(\(\) => import\("\.\/pages\/DashboardPage"\)\)/);
  assert.match(shell, /<Route path="\*" element=\{<NotFound \/>\} \/>/);
  assert.doesNotMatch(code("src/main.jsx"), /warm/);
});
