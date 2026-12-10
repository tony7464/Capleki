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

// Whether a failed session check says nothing about who is signed in: the server could
// not be reached (no HTTP status), it is having trouble or restarting (5xx), or it is
// turning requests away for a moment (429). Only a real answer, such as 401, counts.
export function sessionUnknown(error) {
  const status = error?.status;
  return status === undefined || status >= 500 || status === 429;
}

// What to do after the session check fails when the app opens. "offline": the check told
// us nothing (sessionUnknown) and this person was signed in here, so keep them where
// they are and say so. "signed-out": anything else, as before.
export function sessionCheckFailure(error, wasSignedIn) {
  return sessionUnknown(error) && wasSignedIn ? "offline" : "signed-out";
}

// What a failed re-check of the session means for someone already in the app.
// "signed-out": the server said so (401). "keep": anything else, such as a dropped
// signal or the server restarting. They stay signed in and the next request decides.
export function sessionRecheckFailure(error) {
  return error?.status === 401 ? "signed-out" : "keep";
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

// Call fn when the person comes back to this page: its tab is shown again, or its window
// gets focus again. Both often happen together, so a second call within a moment is
// skipped. Returns a function that stops it.
export function watchReturn(fn, { win = window, doc = document, gap = 2000, now = () => Date.now() } = {}) {
  let last = -Infinity;
  const back = () => {
    if (doc.visibilityState === "hidden") return;
    const at = now();
    if (at - last < gap) return;
    last = at;
    fn();
  };
  doc.addEventListener("visibilitychange", back);
  win.addEventListener("focus", back);
  return () => {
    doc.removeEventListener("visibilitychange", back);
    win.removeEventListener("focus", back);
  };
}

function subscribe(onChange) {
  return watchOnline(onChange);
}

// Hook: true while the device has a connection. Draws as online on the server.
export function useOnline() {
  return useSyncExternalStore(subscribe, () => isOnline(), () => true);
}
