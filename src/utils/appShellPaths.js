// Which addresses are the signed-in app, as opposed to a public page. The service worker
// (public/sw.js) may answer these, and only these, from its saved copy of the app when
// there is no connection. Everything else always comes from the network: a business's
// website (/site/...), the pages clients open from a link (/quote/, /pay/, /request/,
// /invite/, /verify-email), password resets, the marketing pages, and /api.
//
// This is a list of what is allowed, not of what is refused, so a new public page is
// safe by default. public/sw.js cannot import, so it carries its own copy of this list;
// tests/appShellPaths.test.js fails when the two differ, or when a page in AppShell.jsx's
// PRIVATE table is missing here.

// The first part of every app address: each page in AppShell.jsx's PRIVATE table, plus
// /start (where the installed app opens) and /login.
export const APP_SHELL_PREFIXES = [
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

// Whether an address path (no query, such as "/jobs/12") is one of the app's own pages.
// A prefix matches whole parts only: "/quotes/4" is the app, "/quote/abc" and
// "/quotes.html" are not.
export function isAppShellPath(pathname) {
  if (typeof pathname !== "string") return false;
  return APP_SHELL_PREFIXES.some((prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`));
}

// Signed-in pages that the service worker leaves to the network (they are no use with no
// signal) but that still need a session: the owner's website editor and its preview.
export const OTHER_SIGNED_IN_PREFIXES = ["/website"];

// Whether an address path is a page for signed-in people: one of the app's own pages, or
// one of the others above. Used to decide where the "You're offline" page takes the place
// of the page (see context/AuthContext.jsx); public pages keep showing what they can.
export function isSignedInPath(pathname) {
  if (isAppShellPath(pathname)) return true;
  if (typeof pathname !== "string") return false;
  return OTHER_SIGNED_IN_PREFIXES.some((prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`));
}
