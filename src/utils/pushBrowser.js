// The real browser, for the push helpers (utils/push.js), which only ever use what they
// are handed. null while a page is drawn on the server.
// wait(ms) is a timer: it resolves after that long. The helpers use it to give up on a
// service worker that never starts, so nothing (signing out, most of all) hangs on one.
export function pushBrowser() {
  if (typeof window === "undefined") return null;
  let storage = null;
  try {
    storage = window.localStorage;
  } catch {
    // Storage is off (private browsing): nothing is remembered on this device.
  }
  const wait = (ms) => new Promise((resolve) => window.setTimeout(resolve, ms));
  return { nav: window.navigator, win: window, storage, wait };
}
