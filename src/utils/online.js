// Whether this device has a connection, as the browser reports it. Browser objects are
// passed in so tests can fake them.
import { useSyncExternalStore } from "react";
import { isSignedInPath } from "./appShellPaths.js";

// How often the offline page checks again by itself while it is on screen.
export const RECONNECT_EVERY_MS = 20000;

// True unless the browser says outright that there is no connection.
export function isOnline(nav = window.navigator) {
  return nav?.onLine !== false;
}

// Call onChange whenever the connection comes or goes. Returns a function that stops it.
export function watchOnline(onChange, win = window) {
  win.addEventListener("online", onChange);
  win.addEventListener("offline", onChange);
  return () => {
    win.removeEventListener("online", onChange);
    win.removeEventListener("offline", onChange);
  };
}

// What to do after the session check fails. "offline": the server could not be reached
// (the error has no HTTP status) and this person was signed in here, so keep them where
// they are and say so. "signed-out": anything else, as before.
export function sessionCheckFailure(error, wasSignedIn) {
  return error?.status === undefined && wasSignedIn ? "offline" : "signed-out";
}

// Whether the "You're offline" page takes the place of the page: the session could not be
// checked, nobody is known to be signed in, and the address is a signed-in page. Once
// someone is signed in (they logged in, or accepted an invite) it never shows.
export function showsOfflineNotice({ offline, user, pathname }) {
  return Boolean(offline) && !user && isSignedInPath(pathname);
}

// While the offline page shows, call retry whenever the server may be reachable again:
// when the browser says the connection is back, when the person comes back to the app,
// and every so often while the app is on screen. The browser's "online" event alone is
// not enough: it does not fire when the server was down while the device stayed
// connected, or on a phone that never noticed it lost signal. Returns a function that
// stops it.
export function watchReconnect(retry, { win = window, doc = document, every = RECONNECT_EVERY_MS } = {}) {
  const visible = () => doc.visibilityState !== "hidden";
  const onOnline = () => retry();
  const onVisible = () => {
    if (visible()) retry();
  };
  win.addEventListener("online", onOnline);
  doc.addEventListener("visibilitychange", onVisible);
  const timer = win.setInterval(onVisible, every);
  return () => {
    win.removeEventListener("online", onOnline);
    doc.removeEventListener("visibilitychange", onVisible);
    win.clearInterval(timer);
  };
}

function subscribe(onChange) {
  return watchOnline(onChange);
}

// Hook: true while the device has a connection. Draws as online on the server.
export function useOnline() {
  return useSyncExternalStore(subscribe, () => isOnline(), () => true);
}
