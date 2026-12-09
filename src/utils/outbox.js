// The outbox: anything a crew member types or photographs is saved on the phone first, sent
// when there is signal, and sent exactly once. Every item carries an id made on the phone
// (its "client key"); the server remembers the key, so sending the same item twice (after a
// lost answer, a reload, or a second tab) never makes a second message.
// Nothing here touches the browser until an outbox is made, and the page, window, clock and
// timers can be swapped for fakes in tests. Where items are kept: utils/outboxStore.js.
import { memoryStore } from "./outboxStore.js";

// How long to wait before trying again after a send that got no answer or a server error:
// the first wait, the second, and so on. After the last one, every try waits that long.
export const OUTBOX_BACKOFF_MS = Object.freeze([2000, 5000, 15000, 60000]);

// How many items one person may have in the outbox. More than this is refused.
export const OUTBOX_MAX_ITEMS = 200;

// How long one send may take before it is given up on and tried again. A request on a weak
// signal can hang without ever failing, and would otherwise hold its whole scope back.
export const OUTBOX_SEND_TIMEOUT_MS = 60000;

// How long a store that is still opening is waited for before memory is used instead.
export const OUTBOX_STORE_WAIT_MS = 5000;

// Photos get their own, longer limit and their own caps. A photo is megabytes where a
// message is a few bytes, and crews send them from basements and back roads.
// - The time limit covers one whole try: asking the server, sending the photo and its small
//   copy, and the server's last word. Five minutes lets a 1.5 MB photo through on a
//   connection as slow as about 40 kilobits a second. Slower than that, the try is stopped
//   and started again from the beginning after the usual wait. (The server's upload
//   addresses also last five minutes.)
// - The caps are how many photos, and how many megabytes of them, one person may have
//   waiting on the phone. More is refused with words to show, so the phone never fills up
//   quietly. A photo is about 1 MB after the app has made it smaller.
export const OUTBOX_PHOTO_TIMEOUT_MS = 5 * 60 * 1000;
export const OUTBOX_PHOTO_MAX_ITEMS = 40;
export const OUTBOX_PHOTO_MAX_BYTES = 80 * 1024 * 1024;
export const OUTBOX_PHOTOS_FULL =
  "This phone is holding all the photos it can for now. They send when you have signal. Then you can add more.";

// How long things nobody is coming back for stay on the phone: a week.
// - Items of a person who is not the one signed in (they signed out, or it is a shared
//   phone) are never shown to or sent by anyone else, and are kept so their owner can
//   sign in again and send them. After this long they are removed for good.
// - An item the server refused ("failed") that its owner has not retried or removed in
//   this long is removed too. The job it was for may no longer open, so its Retry and
//   Remove buttons may be out of reach.
// Both are checked each time the outbox starts for someone.
export const OUTBOX_KEEP_MS = 7 * 24 * 60 * 60 * 1000;

// The longest a server's "try again in N seconds" is believed.
const MAX_RETRY_AFTER_MS = 60 * 60 * 1000;

const TOO_MUCH = "Too much is still waiting to send. Try again once you have signal.";

// Something that can stop a request: { signal, abort() }, or null in a browser without it.
function newAbort() {
  return typeof AbortController === "function" ? new AbortController() : null;
}

// What a reader gets while nothing is in the outbox. Always this same array.
export const OUTBOX_EMPTY = Object.freeze([]);

function hex(bytes) {
  return [...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

// A random id made on the phone, in the usual UUID form (36 characters, well under the
// server's 64). Uses crypto.randomUUID where the browser has it (secure pages), otherwise
// crypto.getRandomValues, and as a last resort the clock and Math.random, so it never throws.
export function newClientKey({ crypto = globalThis.crypto } = {}) {
  try {
    if (typeof crypto?.randomUUID === "function") return String(crypto.randomUUID()).slice(0, 64);
  } catch {
    // Fall through to the next way.
  }
  let bytes = null;
  try {
    if (typeof crypto?.getRandomValues === "function") bytes = crypto.getRandomValues(new Uint8Array(16));
  } catch {
    bytes = null;
  }
  if (!bytes) {
    bytes = new Uint8Array(16);
    const stamp = Date.now();
    for (let index = 0; index < 16; index += 1) {
      bytes[index] = (Math.floor(Math.random() * 256) ^ (stamp >> (index % 4) * 8)) & 255;
    }
  }
  // Mark it as a version 4 UUID, as randomUUID does.
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const text = hex(bytes);
  return `${text.slice(0, 8)}-${text.slice(8, 12)}-${text.slice(12, 16)}-${text.slice(16, 20)}-${text.slice(20)}`;
}

// What a failed send means, from the error the sender rejected with (api() in api.js gives
// errors a .status; a dropped connection has none):
// - "retry": no answer at all, or 408, 429 or a server error (500 to 599). Try again later.
// - "sign-in": 401. The session ended, so nothing can be sent until the person signs in.
// - "failed": any other answer in the 400s. The server refused it; trying again as it is
//   will not help.
export function sendFailure(error) {
  const status = error?.status;
  if (status === 401) return "sign-in";
  if (typeof status !== "number") return "retry";
  if (status === 408 || status === 429) return "retry";
  if (status >= 400 && status < 500) return "failed";
  return "retry";
}

// How long to wait (ms) before try number tries + 1, after `tries` failed ones. The
// server's own "try again in N seconds" (error.retryAfter, as api.js sets it) wins.
export function retryDelay(tries, error, backoff = OUTBOX_BACKOFF_MS) {
  const seconds = Number(error?.retryAfter);
  if (Number.isFinite(seconds) && seconds > 0) return Math.min(seconds * 1000, MAX_RETRY_AFTER_MS);
  const index = Math.min(Math.max(tries, 1), backoff.length) - 1;
  return backoff[index];
}

// The sentence to show for a send the server refused: the server's own words when it sent
// any (without field names), otherwise the error's message, otherwise a plain fallback.
export function failureMessage(error) {
  const data = error?.data;
  if (error?.status !== 403 && data && typeof data === "object") {
    if (data.errors && typeof data.errors === "object") {
      const said = Object.values(data.errors)
        .flat()
        .filter((line) => typeof line === "string" && line);
      if (said.length) return said.join(" ");
    }
    if (typeof data.error === "string" && data.error) return data.error;
  }
  if (typeof error?.message === "string" && error.message) return error.message;
  return "This could not be sent.";
}

// Items in the order they were added. Two with the same seq (added in the same millisecond
// in two tabs) go by id, so every tab puts them in the same order.
function inOrder(list) {
  return list.sort((a, b) => (a.seq || 0) - (b.seq || 0) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

// Keeps an outbox on the person signed in, whoever notices a change first.
// - start(who), stop(): what to do when someone signs in and when nobody is signed in.
// What it returns:
// - set(who): say who is signed in (see whatsNewIdentity), or null. The same person again
//   does nothing; anyone else stops the outbox or starts it for them.
// - current(): who was last set. The outbox asks this before every send (currentOwner).
// - follow(read): a listener for a store that knows who is signed in (read() gives who).
//   Each time it is called and the answer has changed, that person is set.
export function createOutboxOwner({ start, stop }) {
  let who = null;

  function set(next) {
    const value = next ?? null;
    if (value === who) return;
    who = value;
    if (value === null) stop();
    else start(value);
  }

  function follow(read) {
    let last = read() ?? null;
    return () => {
      const seen = read() ?? null;
      if (seen === last) return;
      last = seen;
      set(seen);
    };
  }

  return { current: () => who, set, follow };
}

// An outbox.
// - store: a store from utils/outboxStore.js, or a promise of one (openStore()). A promise
//   that has not answered after storeWaitMs is given up on and memory is used instead.
// - senders: an object, kind -> async (item) => result. The sender sends item.payload with
//   item.id as the client key. It is read each time, so kinds may be added later; an item
//   whose kind has no sender yet simply waits.
//   The sender is also handed { signal }: an AbortSignal that fires when the send is given
//   up on (see sendTimeoutMs) and when the outbox stops (sign-out, or another person
//   signing in), so a large upload can be stopped instead of left running next to its own
//   second try, or finished under the next person's login. A sender may ignore it.
//   And { stillMine }: () => whether the person this send was started for is still the one
//   signed in and the outbox has not stopped since. A sender that takes several steps
//   asks it before each one.
// - currentOwner: optional, () => who is signed in right now. Nothing is sent while it
//   answers anyone other than the person the outbox was started for.
// - sendTimeoutMs: how long one send may take (0 for no limit). storeWaitMs: see store.
// - kinds: an object, kind -> rules for that kind of item, read each time like senders.
//   Every rule is optional:
//   - timeoutMs: this kind's own time limit for one send, in place of sendTimeoutMs.
//   - maxItems, maxBytes: how many items of this kind, and how many bytes of them (see
//     add's bytes), one person may have waiting. full: the sentence to show when one more
//     is refused. Items the server refused ("failed") are not counted: signal will not
//     send them, and they leave by Retry, Remove or after OUTBOX_KEEP_MS.
// - keepMs: see OUTBOX_KEEP_MS.
//   - failedBlocks: false lets the items behind a refused one of this kind go ahead (photos
//     do not depend on each other the way messages in a conversation do). Default true.
// - makeAbort: makes the thing that stops a send, { signal, abort() }. For tests.
// - now, win, doc, setTimer, clearTimer, isOnline: the clock, window, page, one-shot timers
//   and "is there a connection", for tests.
//
// An item is { id, kind, scope, owner, payload, state, tries, createdAt, seq, error, saved }
// (and bytes, when add was told how big it is):
// id is the client key, scope a free string such as "chat:42", owner who added it, state
// "waiting" | "sending" | "failed", tries how many sends have failed, createdAt and seq
// when it was added (seq also keeps the order of items added in the same millisecond),
// error the sentence to show when it failed (null otherwise), saved whether it is kept on
// the phone (false: it lives only as long as this page stays open). Items are never
// changed in place: a change makes a new object.
//
// What it returns:
// - start(owner): begin for this person (their user id as a string). Loads what was saved
//   and carries on where it stopped; an item that was mid-send when the app died is sent
//   again, which is safe because of the client key. Only this person's items are handled:
//   anyone else's stay in the store untouched. Calling it again for the same person does
//   nothing; for another person it stops first. Resolves when the saved items are loaded.
//   Rows too old to keep are removed from the store here (see OUTBOX_KEEP_MS).
// - stop(): removes every page and window listener and the timer, and forgets the items in
//   memory (they stay in the store). Sends still on their way are told to stop (their
//   signal fires). Readers stay subscribed and see an empty list.
// - add(kind, payload, { scope, bytes }): resolves to { item, error }. The item is shown at
//   once, saved to the store, and only then sent. item.saved says whether the phone kept it
//   (false when the phone is out of room, for one: the item is then still sent, from
//   memory, for as long as the page stays open). bytes: how big the payload is, for kinds
//   with a maxBytes. When it is refused (nobody signed in, or too much waiting) item is
//   null and error is a sentence to show; nothing is thrown.
// - flush(): send everything that is due now. Runs by itself on add, when the connection
//   comes back, when the page shows again, and when a wait is over.
// - retry(id): try a failed (or waiting) item again now. discard(id): throw one away.
//   Both answer false for an item that is not there or is being sent this moment.
// - resume(): carry on after a 401 stopped the queue.
// - subscribe(listener) / getSnapshot(): for useSyncExternalStore. The snapshot is this
//   person's items in the order they were added, and stays the same array until something
//   changes.
// - onSent(listener): listener(item, result) is called once for each item sent, with
//   item.state "sent" and what the sender resolved to. Returns a function that stops it.
// - counts(scope): { waiting, sending, failed, total }, for one scope or (no argument) all.
// - isPaused(): true after a 401, until resume() or the next start.
// - isDurable(): true while items are really being kept on the phone. False in a browser
//   without IndexedDB (some private windows), and after a save that did not work.
//
// The rules:
// - Items of one scope go one at a time, in the order added. The first one that is not yet
//   sent holds back the later ones of that scope, also while it waits or has failed, until
//   it is sent, retried or discarded. Other scopes are not held back. (A kind with
//   failedBlocks false: a failed item of that kind holds nothing back.)
// - An item is never being sent twice at the same moment, also across stop and start.
// - No answer, 408, 429, 500 to 599: the item waits and is tried again (see
//   OUTBOX_BACKOFF_MS and retryDelay). 401: everything stops quietly until resume() or the
//   next start; nothing is dropped. Any other answer in the 400s: the item is "failed" and
//   stays until retry or discard.
// - A send that has not answered after its time limit counts as no answer: it is told to
//   stop (see signal), the item waits and is tried again, and can be retried or discarded.
//   If the old answer still comes and says it was sent, the item is done.
// - The store is read again before anything is sent, and when the page shows or the
//   connection comes back, because another tab may share it: what another tab sent or
//   discarded is dropped here too, and what it added takes its place in line.
// - There is a timer only while something is waiting for its next try or for an answer,
//   the page is showing and there is a connection. It is a one-shot timer, set again after
//   each try.
export function createOutbox({
  store,
  senders = {},
  now = Date.now,
  win = window,
  doc = document,
  setTimer = setTimeout,
  clearTimer = clearTimeout,
  isOnline = () => win.navigator?.onLine !== false,
  maxItems = OUTBOX_MAX_ITEMS,
  backoff = OUTBOX_BACKOFF_MS,
  makeKey = newClientKey,
  currentOwner = null,
  sendTimeoutMs = OUTBOX_SEND_TIMEOUT_MS,
  storeWaitMs = OUTBOX_STORE_WAIT_MS,
  kinds = {},
  makeAbort = newAbort,
  keepMs = OUTBOX_KEEP_MS,
}) {
  const listeners = new Set();
  const sentListeners = new Set();
  let items = new Map(); // id -> item, in sending order
  const due = new Map(); // id -> { at, offline }: when a waiting item may be tried again
  const saving = new Set(); // ids added but not yet in the store
  // id -> { startedAt, limit, abort }: sends with no answer yet. Outlives stop(), which
  // tells each to stop; it leaves this list when its sender has answered.
  const flights = new Map();
  const gone = new Map(); // id -> has the store dropped it yet: sent or discarded here
  const rewrite = new Set(); // ids whose saved copy is out of date (a failed one retried)
  let snapshot = OUTBOX_EMPTY;
  let owner = null;
  let started = false;
  let loaded = false;
  let paused = false;
  let checking = false; // the store is being read again right now
  let timer = null;
  let run = 0; // goes up on every stop, so late answers from before it are ignored
  let lastSeq = 0;
  let loading = Promise.resolve();
  let storeKind = null; // not known until the store has opened
  let lastSave = null; // did the newest save work

  // The store, once it is there. One handed over as a promise gets storeWaitMs to arrive.
  function waitForStore() {
    if (!store || typeof store.then !== "function") return Promise.resolve(store || memoryStore());
    return new Promise((resolve) => {
      const giveUp = setTimer(() => resolve(memoryStore()), storeWaitMs);
      Promise.resolve(store).then(
        (place) => {
          clearTimer(giveUp);
          resolve(place || memoryStore());
        },
        () => {
          clearTimer(giveUp);
          resolve(memoryStore());
        },
      );
    });
  }

  const opened = waitForStore().then((place) => {
    storeKind = place.kind || "custom";
    return place;
  });

  function publish() {
    snapshot = items.size ? Object.freeze([...items.values()]) : OUTBOX_EMPTY;
    for (const listener of [...listeners]) listener();
  }

  function change(id, patch) {
    const next = Object.freeze({ ...items.get(id), ...patch });
    items.set(id, next);
    return next;
  }

  // Save an item, and note on it whether the phone really kept it. The store never sees
  // "sending": what is saved is either waiting or failed.
  function save(item) {
    const mine = run;
    const copy = { ...item, state: item.state === "failed" ? "failed" : "waiting", saved: true };
    return opened
      .then((place) => Promise.resolve(place.put(copy)).then((ok) => ok !== false && place.kind !== "memory"))
      .catch(() => false)
      .then((kept) => {
        lastSave = kept;
        const current = items.get(item.id);
        if (mine === run && current && current.saved !== kept) {
          change(item.id, { saved: kept });
          publish();
        }
        return kept;
      });
  }

  // Take an item out of the store. Until the store has done so, the id is remembered so a
  // fresh read of the store cannot bring the item back.
  function forget(id) {
    gone.set(id, false);
    return opened
      .then((place) => place.remove(id))
      .catch(() => false)
      .then((ok) => {
        if (ok !== false) gone.set(id, true);
      });
  }

  // Everything in the store, or null when it cannot be read.
  function readStore() {
    return opened
      .then((place) => (typeof place.read === "function" ? place.read() : place.all()))
      .then((saved) => (Array.isArray(saved) ? saved : null))
      .catch(() => null);
  }

  function fromStore(row) {
    const state = row.state === "failed" ? "failed" : "waiting";
    return Object.freeze({ ...row, state, saved: storeKind !== "memory" });
  }

  function clearWait() {
    if (timer !== null) clearTimer(timer);
    timer = null;
  }

  // How long one send of this kind may take. 0: no limit.
  function limitFor(kind) {
    const own = kinds[kind]?.timeoutMs;
    return typeof own === "number" ? own : sendTimeoutMs;
  }

  // Does a refused item of this kind hold back the ones behind it?
  function steppedOver(item) {
    return item.state === "failed" && kinds[item.kind]?.failedBlocks === false;
  }

  // The first item of each scope: the only one of its scope that may be sent.
  function heads() {
    const seen = new Set();
    const first = [];
    for (const item of items.values()) {
      if (seen.has(item.scope) || steppedOver(item)) continue;
      seen.add(item.scope);
      first.push(item);
    }
    return first;
  }

  function sendable(item) {
    return (
      item.state === "waiting" &&
      !saving.has(item.id) &&
      !flights.has(item.id) &&
      typeof senders[item.kind] === "function"
    );
  }

  function dueAt(id) {
    return due.get(id)?.at ?? 0;
  }

  function running() {
    return started && loaded && !paused;
  }

  // Is the person signed in still the one this outbox was started for?
  function rightPerson() {
    if (typeof currentOwner !== "function") return true;
    try {
      return currentOwner() === owner;
    } catch {
      return false;
    }
  }

  function canSend() {
    return running() && isOnline() && rightPerson();
  }

  function somethingDue() {
    const time = now();
    return heads().some((item) => sendable(item) && dueAt(item.id) <= time);
  }

  // One timer for the soonest next try or the soonest answer that is overdue, and only
  // while the page is showing and connected.
  function schedule() {
    clearWait();
    if (!canSend() || doc.hidden) return;
    let soonest = null;
    const sooner = (at) => {
      if (soonest === null || at < soonest) soonest = at;
    };
    for (const item of heads()) {
      if (sendable(item)) sooner(dueAt(item.id));
    }
    for (const [id, flight] of flights) {
      if (flight.limit > 0 && items.has(id)) sooner(flight.startedAt + flight.limit);
    }
    if (soonest === null) return;
    timer = setTimer(onTimer, Math.max(0, soonest - now()));
  }

  function onTimer() {
    clearWait();
    flush();
  }

  // Give up on sends that have had no answer for too long: back to waiting, to be tried
  // again like any send that got no answer. True when an item changed.
  function expire() {
    const time = now();
    let changed = false;
    for (const [id, flight] of [...flights]) {
      if (!(flight.limit > 0) || flight.startedAt + flight.limit > time) continue;
      flights.delete(id);
      stopSend(flight);
      const item = items.get(id);
      if (!item || item.state !== "sending") continue;
      const tries = item.tries + 1;
      due.set(id, { at: time + retryDelay(tries, null, backoff), offline: true });
      change(id, { state: "waiting", tries });
      changed = true;
    }
    return changed;
  }

  // Tell a send to stop. A sender that listens to its signal rejects, which is ignored.
  function stopSend(flight) {
    try {
      flight.abort?.();
    } catch {
      // Nothing to stop.
    }
  }

  function tellSent(sent, result) {
    for (const listener of [...sentListeners]) {
      // A listener that throws must not stop the queue.
      try {
        listener(sent, result);
      } catch {
        // Its own problem.
      }
    }
  }

  function sendFailed(id, error) {
    const current = items.get(id);
    const meaning = sendFailure(error);
    if (meaning === "sign-in") {
      paused = true;
      change(id, { state: "waiting" });
      clearWait();
      publish();
      return;
    }
    const tries = current.tries + 1;
    if (meaning === "retry") {
      due.set(id, { at: now() + retryDelay(tries, error, backoff), offline: typeof error?.status !== "number" });
      const next = change(id, { state: "waiting", tries });
      // Not on the phone yet (the save did not work): there is time to try that again too.
      if (!next.saved) save(next);
    } else {
      due.delete(id);
      rewrite.delete(id);
      save(change(id, { state: "failed", tries, error: failureMessage(error) }));
    }
    publish();
    flush();
  }

  function send(item) {
    const id = item.id;
    const mine = run;
    const stopper = makeAbort();
    const flight = { startedAt: now(), limit: limitFor(item.kind), abort: stopper ? () => stopper.abort() : null };
    flights.set(id, flight);
    const sending = change(id, { state: "sending" });
    // Is this send still for the person signed in, with no stop since it began?
    const stillMine = () => mine === run && started && rightPerson();
    let answer;
    try {
      answer = Promise.resolve(senders[item.kind](sending, { signal: stopper?.signal, stillMine }));
    } catch (error) {
      answer = Promise.reject(error);
    }
    answer.then(
      (result) => {
        // Sent, whatever happened here meanwhile (a stop, a time limit, another try): it
        // must not be sent again, and whoever still lists it hears of it once.
        if (flights.get(id) === flight) flights.delete(id);
        forget(id);
        if (!items.has(id)) return;
        const sent = Object.freeze({ ...items.get(id), state: "sent", error: null });
        items.delete(id);
        due.delete(id);
        rewrite.delete(id);
        tellSent(sent, result);
        publish();
        flush();
      },
      (error) => {
        // Already given up on: the item has been dealt with.
        if (flights.get(id) !== flight) return;
        flights.delete(id);
        // An answer from before a stop: the item, if it is listed again, may now be sent.
        if (mine !== run) {
          flush();
          return;
        }
        if (items.has(id)) sendFailed(id, error);
      },
    );
  }

  // Send what is due now. True when something was started.
  function sendDue() {
    if (!canSend()) return false;
    const time = now();
    let sent = false;
    for (const item of heads()) {
      if (!sendable(item) || dueAt(item.id) > time) continue;
      send(item);
      sent = true;
    }
    return sent;
  }

  // Bring the list in line with the store, which another tab may have changed. `known` is
  // what this outbox knew to be in the store before the read began. True when the list
  // changed.
  function reconcile(saved, known) {
    const there = new Map();
    for (const row of saved) {
      if (row && typeof row.id === "string" && row.owner === owner) there.set(row.id, row);
    }
    let changed = false;
    // Sent or discarded in another tab.
    for (const item of [...items.values()]) {
      if (there.has(item.id) || !known.has(item.id)) continue;
      if (item.state === "sending" || flights.has(item.id)) continue;
      items.delete(item.id);
      due.delete(item.id);
      rewrite.delete(item.id);
      changed = true;
    }
    // Added in another tab.
    let added = false;
    for (const row of there.values()) {
      if (items.has(row.id) || gone.has(row.id)) continue;
      items.set(row.id, fromStore(row));
      added = true;
    }
    if (added) {
      const ordered = inOrder([...items.values()]);
      items = new Map(ordered.map((item) => [item.id, item]));
      for (const item of ordered) lastSeq = Math.max(lastSeq, item.seq || 0);
    }
    return changed || added;
  }

  // Read the store again, then send what is due. One read at a time; whatever comes due
  // meanwhile is sent when it is back.
  function check() {
    if (checking) return;
    checking = true;
    const mine = run;
    const known = new Set();
    for (const item of items.values()) {
      if (item.saved && !saving.has(item.id)) known.add(item.id);
    }
    const dropped = [...gone].filter(([, done]) => done).map(([id]) => id);
    readStore().then((saved) => {
      checking = false;
      for (const id of dropped) gone.delete(id);
      if (mine !== run) {
        flush();
        return;
      }
      const changed = saved ? reconcile(saved, known) : false;
      for (const id of [...rewrite]) {
        rewrite.delete(id);
        if (items.has(id)) save(items.get(id));
      }
      const sent = sendDue();
      if (changed || sent) publish();
      schedule();
    });
  }

  function flush({ reread = false } = {}) {
    if (!running()) {
      clearWait();
      return;
    }
    if (expire()) publish();
    if (canSend() && (reread || somethingDue())) check();
    schedule();
  }

  // The connection is back: items that got no answer need not sit out the rest of their wait.
  function onOnline() {
    for (const [id, wait] of [...due]) {
      if (wait.offline) due.delete(id);
    }
    flush({ reread: true });
  }

  function onVisibility() {
    if (doc.hidden) clearWait();
    else flush({ reread: true });
  }

  function stop() {
    if (!started) return;
    started = false;
    loaded = false;
    paused = false;
    owner = null;
    run += 1;
    clearWait();
    doc.removeEventListener("visibilitychange", onVisibility);
    win.removeEventListener("online", onOnline);
    // Whatever is on its way is told to stop: the person who started it is no longer the
    // one signed in, and the rest of its steps would go out under whoever is next.
    for (const flight of flights.values()) stopSend(flight);
    const had = items.size > 0;
    items = new Map();
    due.clear();
    saving.clear();
    rewrite.clear();
    if (had) publish();
  }

  // A saved row that has been on the phone too long to keep: someone else's, or one of
  // this person's that the server refused (see OUTBOX_KEEP_MS).
  function tooOld(row, who, time) {
    if (!(keepMs > 0) || typeof row.createdAt !== "number" || time - row.createdAt <= keepMs) return false;
    return row.owner !== who || row.state === "failed";
  }

  function start(who) {
    const next = String(who);
    if (started && owner === next) return loading;
    stop();
    started = true;
    owner = next;
    const mine = run;
    doc.addEventListener("visibilitychange", onVisibility);
    win.addEventListener("online", onOnline);
    loading = readStore().then((saved) => {
      if (mine !== run) return;
      const merged = new Map();
      const time = now();
      for (const row of saved || []) {
        if (!row || typeof row.id !== "string") continue;
        if (tooOld(row, next, time)) {
          // Nobody is coming back for it: off the phone for good.
          opened.then((place) => place.remove(row.id)).catch(() => {});
          continue;
        }
        if (row.owner !== next || gone.has(row.id)) continue;
        merged.set(row.id, fromStore(row));
      }
      // Anything added while the saved items were loading.
      for (const item of items.values()) merged.set(item.id, item);
      const ordered = inOrder([...merged.values()]);
      items = new Map(ordered.map((item) => [item.id, item]));
      for (const item of ordered) lastSeq = Math.max(lastSeq, item.seq || 0);
      loaded = true;
      // The store was read this moment, so what is due can go without a second look.
      const sent = sendDue();
      if (items.size || sent) publish();
      schedule();
    });
    return loading;
  }

  // The sentence to show when one more item of this kind is too much, or null.
  function fullWords(kind, bytes) {
    const rules = kinds[kind];
    if (!rules || (!(rules.maxItems > 0) && !(rules.maxBytes > 0))) return null;
    let count = 0;
    let held = 0;
    for (const item of items.values()) {
      // A refused item is not waiting for signal, and must not keep new ones out.
      if (item.kind !== kind || item.state === "failed") continue;
      count += 1;
      held += item.bytes || 0;
    }
    const over = (rules.maxItems > 0 && count >= rules.maxItems) || (rules.maxBytes > 0 && held + bytes > rules.maxBytes);
    return over ? rules.full || TOO_MUCH : null;
  }

  async function add(kind, payload, { scope = "", bytes } = {}) {
    if (!started) return { item: null, error: "Sign in to send this." };
    if (items.size >= maxItems) return { item: null, error: TOO_MUCH };
    const size = Number.isFinite(bytes) && bytes > 0 ? Math.round(bytes) : 0;
    const full = fullWords(kind, size);
    if (full) return { item: null, error: full };
    const mine = run;
    const createdAt = now();
    lastSeq = Math.max(createdAt, lastSeq + 1);
    const item = Object.freeze({
      id: makeKey(),
      kind,
      scope: String(scope),
      owner,
      payload,
      state: "waiting",
      tries: 0,
      createdAt,
      seq: lastSeq,
      error: null,
      saved: false,
      ...(size ? { bytes: size } : {}),
    });
    items.set(item.id, item);
    saving.add(item.id);
    publish();
    const kept = await save(item);
    if (mine !== run) return { item: Object.freeze({ ...item, saved: kept }), error: null };
    saving.delete(item.id);
    const current = items.get(item.id) || item;
    flush();
    return { item: current, error: null };
  }

  function retry(id) {
    const item = items.get(id);
    if (!item || item.state === "sending") return false;
    due.delete(id);
    change(id, { state: "waiting", error: null });
    // Its saved copy still says "failed". That is put right once the store has been read
    // again, so an item another tab threw away is not written back.
    if (item.state === "failed") rewrite.add(id);
    publish();
    flush();
    return true;
  }

  function discard(id) {
    const item = items.get(id);
    if (!item || item.state === "sending") return false;
    items.delete(id);
    due.delete(id);
    rewrite.delete(id);
    forget(id);
    publish();
    flush();
    return true;
  }

  function resume() {
    if (!started || !paused) return;
    paused = false;
    flush();
  }

  function subscribe(listener) {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  }

  function getSnapshot() {
    return snapshot;
  }

  function onSent(listener) {
    sentListeners.add(listener);
    return () => {
      sentListeners.delete(listener);
    };
  }

  function counts(scope) {
    const tally = { waiting: 0, sending: 0, failed: 0, total: 0 };
    for (const item of items.values()) {
      if (scope !== undefined && item.scope !== scope) continue;
      tally[item.state] += 1;
      tally.total += 1;
    }
    return tally;
  }

  return {
    start,
    stop,
    add,
    flush,
    retry,
    discard,
    resume,
    subscribe,
    getSnapshot,
    onSent,
    counts,
    isPaused: () => paused,
    isDurable: () => storeKind !== null && storeKind !== "memory" && lastSave !== false,
  };
}
