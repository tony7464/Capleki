// Run with: npm test. Polish pass 5: the list of the app's own files the build writes into
// index.html, so the service worker can save them (src/config/appFiles.js, public/sw.js).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { APP_FILES_META, appFilesOf, withAppFiles } from "../src/config/appFiles.js";

const chunk = (fileName, facade, imports = [], dynamicImports = [], css = []) => ({
  type: "chunk",
  fileName,
  facadeModuleId: facade && `/x/client/src/${facade}`,
  isEntry: fileName.startsWith("assets/index-"),
  imports,
  dynamicImports,
  viteMetadata: { importedCss: new Set(css) },
});

// Shaped like the real build: App is inside AppRoot, which also leads (on first use) to
// the public pages and AppShell; AppShell imports the shared AppRoot file.
const BUNDLE = Object.fromEntries(
  [
    chunk("assets/index-1.js", "main.jsx", ["assets/jsx-2.js"], ["assets/AppRoot-3.js", "assets/HostSite-9.js"]),
    chunk("assets/jsx-2.js", null),
    chunk("assets/AppRoot-3.js", "AppRoot.jsx", ["assets/jsx-2.js", "assets/api-4.js"], ["assets/AppShell-5.js", "assets/PublicQuotePage-10.js", "assets/WebsitePage-11.js"]),
    chunk("assets/api-4.js", null),
    chunk("assets/AppShell-5.js", "AppShell.jsx", ["assets/AppRoot-3.js", "assets/api-4.js"], ["assets/DashboardPage-6.js", "assets/LoginPage-7.js"], ["assets/AppShell-5.css"]),
    chunk("assets/DashboardPage-6.js", "pages/DashboardPage.jsx", ["assets/api-4.js"], ["assets/ScheduleCalendar-8.js"]),
    chunk("assets/LoginPage-7.js", "pages/LoginPage.jsx", [], ["assets/CrewScene-12.js"]),
    chunk("assets/ScheduleCalendar-8.js", "components/calendar/ScheduleCalendar.jsx"),
    chunk("assets/HostSite-9.js", "site/HostSite.jsx"),
    chunk("assets/PublicQuotePage-10.js", "pages/PublicQuotePage.jsx"),
    chunk("assets/WebsitePage-11.js", "pages/WebsitePage.jsx"),
    chunk("assets/CrewScene-12.js", "components/three/CrewScene.jsx"),
  ].map((item) => [item.fileName, item]),
);
BUNDLE["index.html"] = { type: "asset", fileName: "index.html", source: "<html></html>" };

test("the app's files are listed: AppRoot at once, and everything AppShell can load", () => {
  assert.deepEqual(appFilesOf(BUNDLE), [
    "/assets/AppRoot-3.js",
    "/assets/AppShell-5.css",
    "/assets/AppShell-5.js",
    "/assets/DashboardPage-6.js",
    "/assets/LoginPage-7.js",
    "/assets/ScheduleCalendar-8.js",
    "/assets/api-4.js",
    "/assets/jsx-2.js",
  ]);
});

test("client links, marketing pages, business websites, the editor and the 3D picture are not listed", () => {
  const files = appFilesOf(BUNDLE).join(" ");
  assert.doesNotMatch(files, /PublicQuotePage|WebsitePage|HostSite|CrewScene|index-1/);
  assert.deepEqual(appFilesOf({}), []);
});

test("the list goes into the head in the one tag the worker reads", () => {
  const html = withAppFiles("<html><head><title>x</title></head><body></body></html>", ["/assets/a.js", "/assets/b.css"]);
  assert.match(html, new RegExp(`<meta name="${APP_FILES_META}" content="/assets/a.js /assets/b.css">\\s*</head>`));
  assert.equal(withAppFiles("<head></head>", []), "<head></head>");
  // The worker looks for the same name.
  assert.match(readFileSync(new URL("../public/sw.js", import.meta.url), "utf8"), new RegExp(`name=\\["'\\]${APP_FILES_META}\\["'\\]`));
  // And the build writes it.
  assert.match(readFileSync(new URL("../vite.config.js", import.meta.url), "utf8"), /withAppFiles\(String\(shell\.source\), appFilesOf\(bundle\)\)/);
});
