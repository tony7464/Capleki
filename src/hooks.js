import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { useLocation } from "react-router-dom";
import { api } from "./api";
import { useAuth } from "./context/useAuth";
import { isOwner } from "./utils/roles";
import { ASYNC_EMPTY, asyncEdited, asyncFailed, asyncLoaded, asyncView } from "./utils/asyncState";
import { PICKER_SIZE, clientSearchPath } from "./utils/clientSearch";
import { lastPageWithRows, pageFromParams, withPage } from "./utils/clients";
import { stripeLiveFrom } from "./utils/invoices";
import { OUTBOX_EMPTY, createOutbox, createOutboxOwner } from "./utils/outbox";
import { openStore } from "./utils/outboxStore";
import { RECONNECT_EVERY_MS } from "./utils/online";
import { onPageRestored } from "./utils/pageRestore";
import { createPoller } from "./utils/polling";
import { SAVED_DB, copyFallback, createSavedCopies, savedOwner } from "./utils/savedCopies";
import { returnCard } from "./utils/settings";
import { onClockChanged } from "./utils/timeEntries";
import {
  WHATS_NEW_EMPTY,
  accessChanged,
  askWhatsNew,
  createOnce,
  createWhatsNewStore,
  whatsNewIdentity,
} from "./utils/whatsNew";

// `load` must be a stable function (api or fetchAll), not an inline arrow.
// Change reloadKey to fetch the same path again.
// - data: the last answer. It stays while another path loads, so nothing flashes; a page
//   that must not show it under the new path (other dates, say) checks current or loading.
// - current: data is the answer for this path. loading: this path has no answer yet.
// - error: only a failure of this path, and it goes away when a later load works.
// See utils/asyncState.js.
export function useAsync(load, path, reloadKey = 0) {
  const [state, setState] = useState(ASYNC_EMPTY);

  useEffect(() => {
    let cancelled = false;
    load(path)
      .then((value) => {
        if (!cancelled) setState(asyncLoaded(path, value));
      })
      .catch((err) => {
        if (!cancelled) setState((current) => asyncFailed(current, path, err, reloadKey));
      });
    return () => {
      cancelled = true;
    };
  }, [load, path, reloadKey]);

  const setData = useCallback((update) => setState((current) => asyncEdited(current, path, update)), [path]);
  const { data, current, error, loading, retrying } = asyncView(state, path, reloadKey);
  return { data, setData, error, loading, current, retrying };
}

// useAsync with a "Try again": retry() asks for the same path again. retrying: a new try is
// on its way while the last failure is still shown.
export function useRetryAsync(load, path) {
  const [attempt, setAttempt] = useState(0);
  const result = useAsync(load, path, attempt);
  const retry = useCallback(() => setAttempt((count) => count + 1), []);
  return { ...result, retry };
}

// Coming back to Settings from Stripe or QuickBooks (?billing=…, ?stripe=…, ?quickbooks=…) or
// a link to one card (#payments): brings card id into view once, when ready (it has loaded),
// so the owner lands next to the result instead of at the top of the page.
export function useScrollToCard(id, ready) {
  const location = useLocation();
  // Read once: the cards take ?billing=… and the like out of the address after the first draw.
  const [target] = useState(() => returnCard(location.search, location.hash));
  const done = useRef(false);
  useEffect(() => {
    if (!ready || done.current || target !== id) return;
    done.current = true;
    document.getElementById(id)?.scrollIntoView({ block: "start" });
  }, [id, ready, target]);
}

// Calls fn when the browser brings this page back as it was left (Back from Stripe, say),
// so a button left on "Opening…" can be made to work again. fn may be an inline function.
export function usePageRestored(fn) {
  const latest = useRef(fn);
  useEffect(() => {
    latest.current = fn;
  });
  useEffect(() => onPageRestored(() => latest.current()), []);
}

// control: { page, setPage } kept elsewhere (the address, see useUrlPage), in place of
// the hook's own page number.
export function usePaged(path, query = "", control = null) {
  const [ownPage, setOwnPage] = useState(1);
  const page = control ? control.page : ownPage;
  const setPage = control ? control.setPage : setOwnPage;
  // The latest setPage, so a new one (the address changed) does not load the page again.
  const stepBack = useRef(setPage);
  useEffect(() => {
    stepBack.current = setPage;
  });
  const [result, setResult] = useState(null);
  const [error, setError] = useState(null);
  const [reloadKey, setReloadKey] = useState(0);
  // The try that the error on screen came from, so "Try again" can tell when a new one is on its way.
  const [errorTry, setErrorTry] = useState(0);

  useEffect(() => {
    const params = new URLSearchParams(query);
    params.set("page", String(page));
    let cancelled = false;
    api(`${path}?${params}`)
      .then((data) => {
        if (cancelled) return;
        // Nothing on this page (its last row was deleted, or an old link went past the end),
        // so go to the last page with rows in one step, not one page per request.
        if (data.items.length === 0 && page > 1) {
          stepBack.current(lastPageWithRows(page, data.pages), { replace: true });
          return;
        }
        // A load that worked clears the error of an earlier one (a dropped connection, say).
        setError(null);
        setResult(data);
      })
      .catch((err) => {
        if (cancelled) return;
        setError(err);
        setErrorTry(reloadKey);
      });
    return () => {
      cancelled = true;
    };
  }, [path, query, page, reloadKey]);

  function reload() {
    setReloadKey((key) => key + 1);
  }

  function reset() {
    if (page !== 1) setPage(1);
    else reload();
  }

  return { page, setPage, result, setResult, error, reload, reset, retrying: error !== null && errorTry !== reloadKey };
}

// The page number of a list kept in the address (?page=), so a reload, a shared link, or
// Back from a client keeps the page. Pass what useSearchParams gives; the result is the
// control for usePaged. A new page is a new history entry, so Back goes to the page before.
export function useUrlPage(searchParams, setSearchParams) {
  const page = pageFromParams(searchParams);
  const setPage = useCallback(
    (next, { replace = false } = {}) => setSearchParams((current) => withPage(current, next), { replace }),
    [setSearchParams],
  );
  return { page, setPage };
}

// Wait this long after the last change before searching clients.
const CLIENT_SEARCH_DELAY = 300;

// Active clients matching query (GET /api/clients?q=, see utils/clientSearch.js), searched a
// moment after typing stops. "" searches nothing. What comes back is for this query only:
// while a newer one waits or loads, items is empty and loading is true, so a slow answer to
// an earlier query never shows. error: this search failed (items is then empty); retry()
// searches the same words again.
export function useClientSearch(query, { perPage = PICKER_SIZE } = {}) {
  const path = clientSearchPath(query, perPage);
  const [attempt, setAttempt] = useState(0);
  const [answer, setAnswer] = useState({ key: "", items: [], total: 0, error: null });
  const key = path ? `${attempt} ${path}` : "";

  useEffect(() => {
    if (!path) return undefined;
    const searched = `${attempt} ${path}`;
    let cancelled = false;
    const timer = setTimeout(() => {
      api(path)
        .then((page) => {
          if (!cancelled) setAnswer({ key: searched, items: page.items, total: page.total, error: null });
        })
        .catch((error) => {
          if (!cancelled) setAnswer({ key: searched, items: [], total: 0, error });
        });
    }, CLIENT_SEARCH_DELAY);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [path, attempt]);

  const current = Boolean(key) && answer.key === key;
  return {
    items: current ? answer.items : [],
    total: current ? answer.total : 0,
    error: current ? answer.error : null,
    loading: Boolean(key) && !current,
    retry: () => setAttempt((count) => count + 1),
  };
}

// Whether the business has any active clients, for a form that needs one: null until known.
// One client is asked for, not the whole list. A failed check counts as yes, so the form
// still shows and its client search says what went wrong. enabled false: true, nothing asked.
export function useHasClients(enabled = true) {
  const [has, setHas] = useState(null);

  useEffect(() => {
    if (!enabled) return undefined;
    let cancelled = false;
    api("/api/clients?per_page=1")
      .then((page) => {
        if (!cancelled) setHas(page.total > 0);
      })
      .catch(() => {
        if (!cancelled) setHas(true);
      });
    return () => {
      cancelled = true;
    };
  }, [enabled]);

  return enabled ? has : true;
}

export function useSubmit(onSubmit, resetOnSuccess) {
  const [error, setError] = useState(null);
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(event, body) {
    event.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      await onSubmit(body);
      if (resetOnSuccess) event.target.reset();
    } catch (err) {
      setError(err);
    } finally {
      setSubmitting(false);
    }
  }

  return { error, submitting, handleSubmit };
}

// GET /api/schedule (or another schedule path, such as /api/schedule/team) for a
// { start, end } range (inclusive "YYYY-MM-DD" dates).
// Keeps the last data while the next range loads, so the calendar does not flash.
// Bump reloadKey to fetch the same range again.
export function useSchedule(range, reloadKey = 0, path = "/api/schedule") {
  const [state, setState] = useState({ key: null, data: null, error: null });
  const key = range ? `${path}|${range.start}|${range.end}|${reloadKey}` : null;

  useEffect(() => {
    if (!range) return undefined;
    const requestKey = `${path}|${range.start}|${range.end}|${reloadKey}`;
    let cancelled = false;
    api(`${path}?start=${range.start}&end=${range.end}`)
      .then((data) => {
        if (!cancelled) setState({ key: requestKey, data, error: null });
      })
      .catch((error) => {
        if (!cancelled) setState((current) => ({ ...current, key: requestKey, error }));
      });
    return () => {
      cancelled = true;
    };
  }, [range, reloadKey, path]);

  function setData(update) {
    setState((current) => ({ ...current, data: update(current.data) }));
  }

  return { data: state.data, error: state.error, loading: state.key !== key, setData };
}

const PREFS_PATH = "/api/me/schedule_preferences";
export const DEFAULT_SCHEDULE_PREFS = { view: null, hidden_employee_ids: [], show_unassigned: true, show_lunches: true };
// Wait this long after the last change before saving, so a run of clicks is one request.
const PREFS_SAVE_DELAY = 400;

// Sends PATCHes one at a time, each with every field changed since the last save.
function createPrefsSaver(onSaved, onError) {
  let pending = {};
  let timer = null;
  let saving = false;

  async function flush() {
    clearTimeout(timer);
    timer = null;
    if (saving || !Object.keys(pending).length) return;
    const body = pending;
    pending = {};
    saving = true;
    try {
      await api(PREFS_PATH, { method: "PATCH", body });
      onSaved();
    } catch (error) {
      // Keep the failed fields so Retry (or the next change) sends them again.
      pending = { ...body, ...pending };
      onError(error);
      return;
    } finally {
      saving = false;
    }
    if (Object.keys(pending).length) flush();
  }

  return {
    queue(patch) {
      Object.assign(pending, patch);
      clearTimeout(timer);
      timer = setTimeout(flush, PREFS_SAVE_DELAY);
    },
    flush,
    // On unmount: send anything still waiting, without waiting for the delay.
    flushPending() {
      if (timer) flush();
    },
  };
}

// The logged-in user's own team schedule settings, saved on the server.
// prefs is null until loaded; if loading fails, the defaults are used and loadError is set.
// update(patch) changes them right away and saves shortly after.
export function useSchedulePrefs() {
  const [prefs, setPrefs] = useState(null);
  const [loadError, setLoadError] = useState(null);
  const [saveError, setSaveError] = useState(null);
  const [saver] = useState(() => createPrefsSaver(() => setSaveError(null), setSaveError));

  useEffect(() => {
    let cancelled = false;
    api(PREFS_PATH)
      .then((data) => {
        if (!cancelled) setPrefs(data);
      })
      .catch((error) => {
        if (cancelled) return;
        setPrefs(DEFAULT_SCHEDULE_PREFS);
        setLoadError(error);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => () => saver.flushPending(), [saver]);

  function update(patch) {
    setPrefs((current) => ({ ...current, ...patch }));
    saver.queue(patch);
  }

  function dismissErrors() {
    setLoadError(null);
    setSaveError(null);
  }

  return { prefs, loadError, saveError, update, retry: saver.flush, dismissErrors };
}

function subscribeMedia(query) {
  return (onChange) => {
    const list = window.matchMedia(query);
    list.addEventListener("change", onChange);
    return () => list.removeEventListener("change", onChange);
  };
}

// True while the CSS media query matches; follows window resizes.
export function useMediaQuery(query) {
  const [subscribe] = useState(() => subscribeMedia(query));
  return useSyncExternalStore(subscribe, () => window.matchMedia(query).matches, () => false);
}

// Calls fn now, then every ms while the page is showing. Nothing runs while the tab or the
// installed app is hidden, or while the browser says there is no connection; fn is called
// again at once when it comes back or the connection returns (see createPoller in
// utils/polling.js). fn may be an inline function: the latest
// one is used. With enabled false nothing runs. Change key (a pathname, say) to call again
// right away. Returns refresh(), which stays the same function: call it to run fn now.
// leading false: the first call comes after the first wait, not at once.
export function usePolling(fn, ms, { enabled = true, key = "", leading = true } = {}) {
  const latest = useRef(fn);
  useEffect(() => {
    latest.current = fn;
  });
  const poller = useRef(null);
  const [refresh] = useState(() => () => {
    if (poller.current) poller.current.now();
  });

  useEffect(() => {
    if (!enabled) return undefined;
    // Every user of this hook asks the server something, so it rests with no connection.
    const made = createPoller({ fn: () => latest.current(), ms, leading, network: true });
    poller.current = made;
    made.start();
    return () => {
      made.stop();
      poller.current = null;
    };
  }, [enabled, ms, key, leading]);

  return refresh;
}

// now() again every minute, for "now" lines. It does not tick while the page is hidden, and
// catches up at once when it shows again.
const MINUTE_MS = 60000;

export function useMinuteClock(now) {
  const [, setTick] = useState(0);
  useEffect(() => {
    const poller = createPoller({ fn: () => setTick((tick) => tick + 1), ms: MINUTE_MS, leading: false });
    poller.start();
    return poller.stop;
  }, []);
  return now();
}

// A horizontal swipe on a touch screen: left for next, right for previous.
// Spread the returned handlers on the swipe area and give it touch-action: pan-y, so
// vertical scrolling still works. Mostly vertical moves, slow drags, mouse input,
// gestures that start inside a sideways-scrolling [data-noswipe] area, and calendar
// drags are ignored.
const SWIPE_MIN_PX = 56;
const SWIPE_MAX_MS = 800;

export function useSwipe({ onPrev, onNext, enabled = true }) {
  const start = useRef(null);
  return {
    onPointerDown(event) {
      start.current = null;
      if (!enabled || event.pointerType === "mouse" || !event.isPrimary) return;
      const scroller = event.target.closest?.("[data-noswipe]");
      if (scroller && scroller.scrollWidth > scroller.clientWidth) return;
      start.current = { x: event.clientX, y: event.clientY, time: Date.now() };
    },
    onPointerUp(event) {
      const from = start.current;
      start.current = null;
      if (!from) return;
      const dx = event.clientX - from.x;
      const dy = event.clientY - from.y;
      if (Math.abs(dx) < SWIPE_MIN_PX || Math.abs(dx) < Math.abs(dy) * 1.5) return;
      if (Date.now() - from.time > SWIPE_MAX_MS) return;
      if (document.querySelector(".fc-event-dragging, .fc-event-resizing")) return;
      if (dx < 0) onNext();
      else onPrev();
    },
    onPointerCancel() {
      start.current = null;
    },
  };
}

// The requests inbox badge. Pages call notifyRequestsChanged() after opening or
// changing a request, so the menu count updates without waiting for the next poll.
const REQUESTS_CHANGED = "cjt:requests-changed";

export function notifyRequestsChanged() {
  window.dispatchEvent(new Event(REQUESTS_CHANGED));
}

// What's new, for the whole app: one GET /api/whats_new a minute while the page is showing,
// shared by everything that reads it (see utils/whatsNew.js). skipAuth, so a flaky answer
// never signs anyone out; a plain "not signed in" or "not allowed" from the server is
// confirmed with one ordinary request, which signs out or re-reads the session as any
// other request would (see askWhatsNew). Exported for tests; components use the hooks below.
export const whatsNewStore = createWhatsNewStore({
  load: () => askWhatsNew(api),
});

// Re-read the session once for each change of access the server reports, not once for
// every component that notices it.
const recheckOnce = createOnce();

// Ask the server what's new right now (one request, however many callers ask at once).
export function refreshWhatsNew() {
  whatsNewStore.refresh();
}

// For a reader that is switched off: listens to nothing.
function subscribeToNothing() {
  return () => {};
}

// What's new for the person signed in, as GET /api/whats_new answers it:
// { requests: { unread }, clock: { entry } }. Nothing new (WHATS_NEW_EMPTY) when logged out,
// with enabled false, and until the first answer. It needs no provider: every component
// that calls this shares one request. Asks again when key (a pathname) changes, every
// minute, and on notifyRequestsChanged() or notifyClockChanged(). The values are cleared
// when the person logs out or changes company. When the answer shows the owner has changed
// what this person may open, the session is read again so the menu catches up.
export function useWhatsNew({ enabled = true, key } = {}) {
  const auth = useAuth();
  const user = auth?.user;
  const recheck = auth?.refresh;
  const who = whatsNewIdentity(user);
  const on = enabled && who !== null;
  const snapshot = useSyncExternalStore(
    on ? whatsNewStore.subscribe : subscribeToNothing,
    whatsNewStore.getSnapshot,
    whatsNewStore.getSnapshot,
  );

  useEffect(() => {
    whatsNewStore.setIdentity(who);
  }, [who]);

  useEffect(() => {
    if (!on) return undefined;
    window.addEventListener(REQUESTS_CHANGED, refreshWhatsNew);
    const stop = onClockChanged(refreshWhatsNew);
    return () => {
      window.removeEventListener(REQUESTS_CHANGED, refreshWhatsNew);
      stop();
    };
  }, [on]);

  useEffect(() => {
    if (on && key !== undefined) whatsNewStore.touch(key);
  }, [on, key]);

  const mine = on && snapshot.who === who;
  const access = mine && accessChanged(user, snapshot.data) ? JSON.stringify(snapshot.data.access) : null;
  useEffect(() => {
    if (!mine) return;
    recheckOnce(access === null ? null : `${who} ${access}`, () => {
      if (typeof recheck === "function") recheck();
    });
  }, [mine, who, access, recheck]);

  return mine ? snapshot.data : WHATS_NEW_EMPTY;
}

// New requests nobody has opened, for people who can see the inbox. 0 otherwise.
// Re-checks when pathname changes, every minute, and on notifyRequestsChanged().
export function useUnreadRequests(enabled, pathname) {
  const { requests } = useWhatsNew({ enabled: Boolean(enabled), key: pathname });
  return enabled ? requests.unread || 0 : 0;
}

// Show a clock entry (or null) in the bar right away, before the server confirms it.
function showClockEntry(entry) {
  whatsNewStore.set("clock", { entry });
}

// Your open clock entry, or null: for the "on the clock" bar. Re-checks when pathname
// changes, every minute, and on notifyClockChanged(). setEntry(entry) shows a change at
// once; refresh() asks the server again.
export function useClockEntry(pathname) {
  const { clock } = useWhatsNew({ key: pathname });
  return { entry: clock.entry || null, setEntry: showClockEntry, refresh: refreshWhatsNew };
}

// Stable, for useAsync when nothing is to be fetched.
function nothing() {
  return Promise.resolve(null);
}

// GET /api/business/texting: how the business's texts to customers are doing (TextingAlert).
// Owners only: for anyone else, and with enabled false, it is null and nothing is asked, as
// the server would refuse it.
export function useTextingSummary(enabled = true) {
  const { user } = useAuth();
  const ask = enabled && isOwner(user);
  const { data } = useAsync(ask ? api : nothing, ask ? "/api/business/texting" : "");
  return ask ? data : null;
}

// The whole answer of GET /api/business/stripe (owners only), or null until it is in, when
// it cannot be had, or with enabled false. For warning that a client cannot pay online
// (onlinePaymentWarning in utils/invoices.js) and for the mode (stripeLiveFrom).
export function useStripeStatus(enabled = true) {
  const { data } = useAsync(enabled ? api : nothing, enabled ? "/api/business/stripe" : "");
  return enabled ? data : null;
}

// The server's Stripe mode, from GET /api/business/stripe, the answer Settings shows
// (SettingsPaymentsCard), read as Settings reads it (stripeLiveFrom in utils/invoices.js):
// true when it takes real payments, false in test or mock mode, and null until it answers,
// when it cannot, or while Stripe is not configured. With enabled false it is null and
// nothing is asked, so a page only asks when a link needs it (needsServerMode).
export function useStripeLive(enabled = true) {
  const { data } = useAsync(enabled ? api : nothing, enabled ? "/api/business/stripe" : "");
  return enabled ? stripeLiveFrom(data) : null;
}

// The outbox, for the whole app: what this person has typed or photographed that is not on
// the server yet (see utils/outbox.js). It is saved on the phone first, sent when there is
// signal, and sent exactly once.

// How each kind of item is sent, and each kind's own rules (time limit, caps; see kinds in
// createOutbox). Screens add their own with registerSender.
const outboxSenders = {};
const outboxKinds = {};
let sharedOutbox = null;

// Who the outbox belongs to: it is started for whoever signs in and stopped when nobody is
// signed in, and it asks this before every send.
const outboxOwner = createOutboxOwner({
  start: (who) => getOutbox().start(who),
  stop: () => {
    if (sharedOutbox) sharedOutbox.stop();
  },
});

// The app's one outbox, made the first time it is needed (never while the page is drawn on
// the server). Screens call add, retry, discard and onSent on it. From then on it also
// follows who is signed in through what's new (whatsNewStore), which the menu and the clock
// bar keep up to date on every page: so it stops on sign-out and changes hands when
// someone else signs in, also while no outbox screen is open.
export function getOutbox() {
  if (!sharedOutbox) {
    sharedOutbox = createOutbox({
      store: openStore(),
      senders: outboxSenders,
      kinds: outboxKinds,
      currentOwner: outboxOwner.current,
    });
    whatsNewStore.subscribe(outboxOwner.follow(() => whatsNewStore.getSnapshot().who));
  }
  return sharedOutbox;
}

// Say how one kind of item is sent: send(item) sends item.payload with item.id as the
// client key and resolves to the server's answer, or rejects with the error from api().
// It is also handed { signal }, which fires when the send is given up on. rules: this
// kind's own time limit and caps (see kinds in createOutbox), for photos.
// Anything of that kind already waiting is sent now. Returns a function that takes the
// sender away again.
export function registerSender(kind, send, rules) {
  outboxSenders[kind] = send;
  if (rules) outboxKinds[kind] = rules;
  if (sharedOutbox) sharedOutbox.flush();
  return () => {
    if (outboxSenders[kind] !== send) return;
    delete outboxSenders[kind];
    delete outboxKinds[kind];
  };
}

function subscribeOutbox(listener) {
  return getOutbox().subscribe(listener);
}

function readOutbox() {
  return sharedOutbox ? sharedOutbox.getSnapshot() : OUTBOX_EMPTY;
}

function noOutbox() {
  return OUTBOX_EMPTY;
}

// Keeps the outbox on the person signed in: it starts with their items, stops when they
// sign out, and starts over when someone else signs in or the company changes, so nothing
// is ever sent under the wrong login. A support view counts as someone else. Safe to call
// from many components at once.
export function useOutboxOwner() {
  const auth = useAuth();
  const who = whatsNewIdentity(auth?.user);
  useEffect(() => {
    outboxOwner.set(who);
  }, [who]);
}

// This person's outbox items for one scope (such as "chat:42"), in the order they were
// added: each is { id, kind, scope, payload, state: "waiting" | "sending" | "failed",
// tries, createdAt, error, saved }; saved false means the phone could not keep it, so it is
// lost if the app is closed before it is sent. A new array only when the outbox changes.
// Empty when signed out and while the page is drawn on the server.
export function useOutboxItems(scope) {
  useOutboxOwner();
  const all = useSyncExternalStore(subscribeOutbox, readOutbox, noOutbox);
  return useMemo(() => all.filter((item) => item.scope === scope), [all, scope]);
}

// Saved copies, for the whole app: the last answer the phone got for a few crew pages, so
// they still show with no signal (see utils/savedCopies.js). Made the first time it is
// needed, never while the page is drawn on the server.
let sharedSaved = null;

export function getSavedCopies() {
  if (!sharedSaved) sharedSaved = createSavedCopies({ store: openStore({ name: SAVED_DB }) });
  return sharedSaved;
}

// Like useAsync(api, path), for a page that should still show with no signal.
// - Every answer is saved on the phone for the person signed in (never money; see
//   utils/savedCopies.js).
// - When the server cannot be reached, or is having trouble (a 500, a gateway error while
//   it restarts, "too many tries"; see copyFallback), and there is a saved copy, data is
//   that copy and savedAt is when it was saved (a time in ms). Show savedCopyWords(savedAt)
//   with it, and let nothing on it be changed. Otherwise savedAt is null.
// - While a saved copy (or one of those errors) shows, the page asks again by itself:
//   when the connection is back, when the app comes back on screen, and every 20 seconds
//   while it is showing. The fresh answer replaces the copy.
// - The server saying the page is gone or not allowed (403, 404) forgets the copy.
// - setData(value) also saves a whole new answer (the reply to a tick, say); setData with a
//   function (a change shown before the server confirms it) saves nothing.
// Change reloadKey to fetch the same path again.
export function useSavedAsync(path, reloadKey = 0) {
  const auth = useAuth();
  const owner = savedOwner(auth?.user);
  const [state, setState] = useState({ key: null, data: null, error: null, savedAt: null });
  const [again, setAgain] = useState(0);
  // Another path or person starts from nothing; the same path asked again keeps what shows.
  const key = `${owner}|${path}`;

  useEffect(() => {
    let cancelled = false;
    const asked = `${owner}|${path}`;
    api(path)
      .then((value) => {
        if (cancelled) return;
        setState({ key: asked, data: value, error: null, savedAt: null });
        getSavedCopies().save(owner, path, value);
      })
      .catch(async (error) => {
        const fallback = copyFallback(error);
        if (fallback === "copy") {
          const copy = await getSavedCopies().load(owner, path);
          if (cancelled) return;
          if (copy) {
            setState({ key: asked, data: copy.data, error: null, savedAt: copy.at });
            return;
          }
        } else if (fallback === "drop") {
          getSavedCopies().drop(owner, path);
        }
        if (!cancelled) setState((current) => ({ key: asked, data: current.key === asked ? current.data : null, error, savedAt: null }));
      });
    return () => {
      cancelled = true;
    };
  }, [owner, path, reloadKey, again]);

  const mine = state.key === key;
  const savedAt = mine ? state.savedAt : null;
  const error = mine ? state.error : null;
  const waiting = savedAt !== null || (error !== null && copyFallback(error) === "copy");
  usePolling(() => setAgain((count) => count + 1), RECONNECT_EVERY_MS, { enabled: waiting, leading: false });

  const [setData] = useState(() => (update) => {
    setState((current) => {
      const data = typeof update === "function" ? update(current.data) : update;
      return { ...current, data };
    });
  });
  const saveAnswer = useRef(null);
  useEffect(() => {
    saveAnswer.current = (value) => {
      if (savedAt === null && value && typeof value === "object") getSavedCopies().save(owner, path, value);
    };
  });
  const [setAndSave] = useState(() => (update) => {
    setData(update);
    if (typeof update !== "function") saveAnswer.current?.(update);
  });

  return { data: mine ? state.data : null, setData: setAndSave, error, savedAt };
}
