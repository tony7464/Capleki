import { createPoller } from "./polling.js";
import { canQuote, hasClientAccess } from "./roles.js";

// What's new: the numbers behind the menu badges and the "on the clock" bar, kept in one
// place so the whole app asks the server once (GET /api/whats_new), however many parts of
// the page show them.

// How often the server is asked while the page is on screen.
export const WHATS_NEW_MS = 60000;

// What is shown before the first answer, and after logging out: nothing new.
export const WHATS_NEW_EMPTY = Object.freeze({
  requests: Object.freeze({ unread: 0 }),
  clock: Object.freeze({ entry: null }),
});

const NOBODY = Object.freeze({ who: null, data: WHATS_NEW_EMPTY });

// Who the numbers belong to: this person in this company (user.id is their row in the
// current company, so switching company changes it), or a support view of it. null when
// logged out.
export function whatsNewIdentity(user) {
  if (!user) return null;
  return `${user.id}${user.support_view ? ":support" : ""}`;
}

// The server's answer with every part the app reads present. Anything that is not an
// answer (null, a string) reads as nothing new.
export function whatsNewFrom(answer) {
  const given = answer && typeof answer === "object" ? answer : {};
  const data = { ...WHATS_NEW_EMPTY, ...given };
  // A part sent as null reads as that part's empty value, so readers never meet null.
  for (const key of Object.keys(WHATS_NEW_EMPTY)) {
    if (data[key] === null || typeof data[key] !== "object") data[key] = WHATS_NEW_EMPTY[key];
  }
  return data;
}

// Where the app asks.
export const WHATS_NEW_PATH = "/api/whats_new";

// One ask, for the store's load. ask is api() from api.js. The first try is skipAuth, so
// no answer to it can sign anyone out. Only when the server itself says "not signed in"
// (401) or "not allowed" (403) is it asked once more, the ordinary way: if the server says
// so twice, the app's usual handling runs (sign out, or re-read the session). A dropped
// connection or a server error is never asked again, so a flaky answer changes nothing.
export function askWhatsNew(ask, path = WHATS_NEW_PATH) {
  return ask(path, { skipAuth: true }).catch((error) => {
    if (error?.status === 401 || error?.status === 403) return ask(path);
    throw error;
  });
}

// Whether the owner has changed what this person may open since the app last read the
// session: the answer's access ({ clients, quotes }, as the server sees it now) against the
// user the app holds. False when either is missing, as before the first answer.
export function accessChanged(user, data) {
  const access = data?.access;
  if (!user || !access || typeof access !== "object") return false;
  return Boolean(access.clients) !== hasClientAccess(user) || Boolean(access.quotes) !== canQuote(user);
}

// For acting once on each new thing, however many components notice it. Returns
// act(key, run): runs run() unless key is the one it last ran for. act(null) forgets the
// key, so the same thing coming up again later counts as new.
export function createOnce() {
  let last = null;
  return function act(key, run) {
    if (key === null) {
      last = null;
      return;
    }
    if (key === last) return;
    last = key;
    run();
  };
}

// The store. load() asks the server and resolves to its answer; makePoller is createPoller
// (tests pass one with a fake page and timers).
// - subscribe(listener) / getSnapshot(): for useSyncExternalStore. The snapshot is
//   { who, data }: who it belongs to (see whatsNewIdentity) and the latest answer.
// - setIdentity(who): say who is signed in. A different person or company, or null, clears
//   the values and drops any answer still on its way.
// - The server is asked only while someone is signed in and at least one listener is
//   subscribed: at once, then every ms while the page is showing (see createPoller).
// - refresh(): ask again now. Several calls in the same moment make one request.
// - touch(key): refresh, but only when key differs from the last one (a page change).
// - set(part, value): show a value right away (after clocking out, say) without waiting.
//   Answers asked for before it are dropped; call refresh() after to confirm.
// A failed request keeps the last values, and a late answer never replaces a newer one.
export function createWhatsNewStore({ load, ms = WHATS_NEW_MS, makePoller = createPoller }) {
  const listeners = new Set();
  let snapshot = NOBODY;
  let poller = null;
  let asked = 0; // requests sent so far
  let newest = 0; // answers numbered this or lower are too old to use
  let queued = false;
  let lastKey;

  function show(next) {
    snapshot = next;
    for (const listener of [...listeners]) listener();
  }

  function ask() {
    queued = false;
    if (!poller) return;
    const who = snapshot.who;
    const number = (asked += 1);
    Promise.resolve()
      .then(load)
      .then((answer) => {
        if (number <= newest || who !== snapshot.who) return;
        newest = number;
        const data = whatsNewFrom(answer);
        if (JSON.stringify(data) !== JSON.stringify(snapshot.data)) show({ who, data });
      })
      .catch(() => {
        // A hint only: keep what we had.
      });
  }

  // One request for every call made in the same moment.
  function askSoon() {
    if (queued) return;
    queued = true;
    Promise.resolve().then(ask);
  }

  // Poll only while someone is signed in and someone is reading.
  function sync() {
    const wanted = snapshot.who !== null && listeners.size > 0;
    if (wanted && !poller) {
      poller = makePoller({ fn: askSoon, ms });
      poller.start();
    } else if (!wanted && poller) {
      poller.stop();
      poller = null;
    }
  }

  function subscribe(listener) {
    listeners.add(listener);
    sync();
    return () => {
      listeners.delete(listener);
      sync();
    };
  }

  function getSnapshot() {
    return snapshot;
  }

  function setIdentity(who) {
    const next = who ?? null;
    if (next === snapshot.who) return;
    newest = asked;
    if (poller) {
      poller.stop();
      poller = null;
    }
    show(next === null ? NOBODY : { who: next, data: WHATS_NEW_EMPTY });
    sync();
  }

  function refresh() {
    if (poller) poller.now();
  }

  function touch(key) {
    if (key === lastKey) return;
    lastKey = key;
    refresh();
  }

  function set(part, value) {
    if (snapshot.who === null) return;
    newest = asked;
    show({ who: snapshot.who, data: { ...snapshot.data, [part]: value } });
  }

  return { subscribe, getSnapshot, setIdentity, refresh, touch, set };
}
