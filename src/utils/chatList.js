import {
  LIST_POLL_MS,
  askAgainAt,
  markConversationRead,
  noteOwnMessage,
  removeConversation,
  sortConversations,
  upsertConversation,
} from "./chat.js";
import { createPoller } from "./polling.js";

// The conversation list, kept in one place so the chat page, the chat window and the
// badges agree and the server is asked once, however many of them are on screen.

const EMPTY = Object.freeze([]);
const NOBODY = Object.freeze({ who: null, loaded: false, loading: false, error: null, conversations: EMPTY });

// The store. load() asks the server (GET /api/chat/conversations) and resolves to the list;
// makePoller is createPoller (tests pass one with a fake page and timers).
// - subscribe(listener) / getSnapshot(): for useSyncExternalStore. The snapshot is
//   { who, loaded, loading, error, conversations }: loaded is true once a whole list has
//   arrived; error is set only while there is no list to show.
// - watch(): say a list is on screen. The server is asked at once and then every ms, only
//   while someone is signed in, something is watching and the page is showing. Returns a
//   function that stops watching. Reading a snapshot alone never asks anything.
// - setIdentity(who): who is signed in. A different person or company, or null, clears
//   the list and drops any answer still on its way.
// - refresh(): ask again now (only while watched).
// - upsert(conversation), remove(id), markRead(id, messageId), noteSent(message, myName):
//   show a change right away. An answer asked for before the change is dropped and asked
//   for again, so a late answer never puts back what was just changed.
// - After "too many tries" (429) nothing is asked until the server's wait is over.
// - onAnswer(conversations): called with each whole list the server sends that is used.
export function createChatListStore({ load, ms = LIST_POLL_MS, makePoller = createPoller, now = Date.now, onAnswer }) {
  const listeners = new Set();
  let snapshot = NOBODY;
  let watchers = 0;
  let poller = null;
  let asked = 0; // requests sent so far
  let answered = 0; // requests that have come back, either way
  let newest = 0; // answers numbered this or lower are too old to use
  let quietUntil = 0;
  let queued = false;

  function show(next) {
    snapshot = next;
    for (const listener of [...listeners]) listener();
  }

  function ask() {
    queued = false;
    if (!poller || now() < quietUntil) return;
    const who = snapshot.who;
    const number = (asked += 1);
    if (!snapshot.loaded && !snapshot.loading) show({ ...snapshot, loading: true, error: null });
    Promise.resolve()
      .then(load)
      .then(
        (answer) => {
          answered += 1;
          if (number <= newest || who !== snapshot.who) return;
          newest = number;
          const conversations = sortConversations(Array.isArray(answer) ? answer : []);
          const same = snapshot.loaded && JSON.stringify(conversations) === JSON.stringify(snapshot.conversations);
          if (!same) show({ who, loaded: true, loading: false, error: null, conversations });
          if (onAnswer) onAnswer(conversations);
        },
        (error) => {
          answered += 1;
          if (who !== snapshot.who) return;
          quietUntil = Math.max(quietUntil, askAgainAt(error, now()));
          if (number <= newest) return;
          // With a list on screen, keep it: the next ask will catch up.
          if (!snapshot.loaded) show({ ...snapshot, loading: false, error });
        },
      );
  }

  // One request for every call made in the same moment.
  function askSoon() {
    if (queued) return;
    queued = true;
    Promise.resolve().then(ask);
  }

  function sync() {
    const wanted = snapshot.who !== null && watchers > 0;
    if (wanted && !poller) {
      poller = makePoller({ fn: askSoon, ms });
      // Say at once that the list is on its way, so nothing else fetches a part of it.
      if (!snapshot.loaded && !snapshot.loading) show({ ...snapshot, loading: true, error: null });
      poller.start();
    } else if (!wanted && poller) {
      poller.stop();
      poller = null;
      if (snapshot.loading) show({ ...snapshot, loading: false });
    }
  }

  function subscribe(listener) {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  }

  function watch() {
    let on = true;
    watchers += 1;
    sync();
    return () => {
      if (!on) return;
      on = false;
      watchers -= 1;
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
    quietUntil = 0;
    if (poller) {
      poller.stop();
      poller = null;
    }
    show(next === null ? NOBODY : { ...NOBODY, who: next });
    sync();
  }

  function refresh() {
    if (poller) poller.now();
  }

  // Show a change made here. Answers already on their way were asked before it.
  function change(update) {
    if (snapshot.who === null) return;
    const conversations = update(snapshot.conversations);
    if (conversations === snapshot.conversations) return;
    if (asked > answered) {
      newest = asked;
      if (poller) askSoon();
    }
    show({ ...snapshot, conversations });
  }

  return {
    subscribe,
    watch,
    getSnapshot,
    setIdentity,
    refresh,
    upsert: (conversation) => change((list) => upsertConversation(list, conversation)),
    remove: (id) => change((list) => (list.some((item) => item.id === id) ? removeConversation(list, id) : list)),
    markRead: (id, messageId) => change((list) => markConversationRead(list, id, messageId)),
    noteSent: (message, myName) => change((list) => noteOwnMessage(list, message, myName)),
  };
}

// The chat window in the corner of a computer screen: whether it is open, folded down to
// its title bar, and which conversation it shows (null for the list). Kept outside the
// pages so it stays as it is while the person moves between them; a reload starts closed.
// - subscribe / getSnapshot: for useSyncExternalStore; the snapshot is { open, minimized, conversationId }.
// - toggle(): open it, or close it when it is open.  - close(), minimize(), restore().
// - show(conversationId): show a conversation (null for the list) and unfold the window.
// - reset(): closed and on the list, for when someone signs out.
export function createDockStore() {
  const CLOSED = Object.freeze({ open: false, minimized: false, conversationId: null });
  const listeners = new Set();
  let snapshot = CLOSED;

  function set(next) {
    const merged = { ...snapshot, ...next };
    if (Object.keys(merged).every((key) => merged[key] === snapshot[key])) return;
    snapshot = Object.freeze(merged);
    for (const listener of [...listeners]) listener();
  }

  return {
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    getSnapshot: () => snapshot,
    toggle: () => set(snapshot.open ? { open: false } : { open: true, minimized: false }),
    close: () => set({ open: false }),
    minimize: () => set({ minimized: true }),
    restore: () => set({ minimized: false }),
    show: (conversationId) => set({ open: true, minimized: false, conversationId: conversationId ?? null }),
    reset: () => set(CLOSED),
  };
}
