// Turns on the service worker (public/sw.js), which lets the signed-in app open with no
// signal, and shows push notifications (see utils/push.js for turning those on).
// Browser objects are passed in so tests can fake them.
import { isAppShellPath } from "./appShellPaths.js";

// Where the worker file is served, and what it looks after: the whole address, with its
// own rules about which pages it may answer (see utils/appShellPaths.js).
export const WORKER_URL = "/sw.js";

// Whether this page should turn the worker on.
// prod: a built release (in development /sw.js would hold on to old files).
// host: the business whose own web address this is, if any; never there.
// pathname, signedIn: only for people using the app (on one of its pages, or signed in
// on this device last time), so a visitor reading the marketing pages or a client
// opening a quote link gets no worker at all.
// Someone who signs in on such a page (signing up, an invite link) gets it then:
// AuthProvider calls registerServiceWorker again with signedIn true.
export function shouldRegister({ prod, host, pathname, signedIn, nav }) {
  if (!prod || host) return false;
  if (!nav || !("serviceWorker" in nav) || !nav.serviceWorker) return false;
  return Boolean(signedIn) || isAppShellPath(pathname);
}

// Turn the worker on once the page has finished loading, so it never slows the first
// draw. Returns whether it will. Any failure is ignored: the app works without it.
export function registerServiceWorker({
  prod,
  host = null,
  signedIn = false,
  nav = window.navigator,
  win = window,
  doc = document,
} = {}) {
  try {
    if (!shouldRegister({ prod, host, pathname: win.location.pathname, signedIn, nav })) return false;
  } catch {
    return false;
  }
  const register = () => {
    try {
      // updateViaCache "none": the browser always asks the server for sw.js itself.
      Promise.resolve(nav.serviceWorker.register(WORKER_URL, { scope: "/", updateViaCache: "none" })).catch(() => {});
    } catch {
      // No worker this time (private browsing, storage full, blocked by a setting).
    }
  };
  if (doc.readyState === "complete") register();
  else win.addEventListener("load", register, { once: true });
  return true;
}

// Ask the browser to look for a newer worker now. Called when a page's file fails to
// load, which usually means a new release (see utils/chunkReload.js). Never throws.
export function updateServiceWorker({ nav = window.navigator } = {}) {
  try {
    if (!nav?.serviceWorker?.getRegistration) return;
    Promise.resolve(nav.serviceWorker.getRegistration())
      .then((registration) => registration?.update())
      .catch(() => {});
  } catch {
    // Nothing to update.
  }
}
