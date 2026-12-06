import { useEffect, useReducer, useRef, useState, useSyncExternalStore } from "react";
import { api } from "../api";
import { getOutbox, usePolling } from "../hooks";
import { THREAD_POLL_MS, askAgainAt, chatScope, messagesPath, newThread, nextCursor, serverWords, threadReducer } from "../utils/chat";

// The most edits and deletes the server puts in one answer; a full answer means ask again.
const MAX_CHANGED = 100;

// The time right now, for useMinuteClock.
export function currentTime() {
  return Date.now();
}

function subscribeVisibility(onChange) {
  document.addEventListener("visibilitychange", onChange);
  return () => document.removeEventListener("visibilitychange", onChange);
}

// True while the page is on screen (not a hidden tab, not the app in the background).
export function usePageVisible() {
  return useSyncExternalStore(subscribeVisibility, () => !document.hidden, () => true);
}

// One open conversation's messages, kept up to date. Give the component that calls this
// the conversation id as its key, so another conversation starts from nothing.
// - Loads the newest page, then asks every 4 seconds for what is new and what was edited
//   or deleted (GET .../messages?after=&changes_since=), only while the page is showing,
//   one request at a time. After "too many tries" it waits as long as the server says.
// - Answers are merged by message id, so nothing shows twice and a late answer never
//   undoes a newer one; an answer for a conversation this is no longer showing is dropped.
// - A message of this person's that the outbox has just sent is added at once.
// - onArrive(messages): called with the new messages of each poll that has any.
// Returns { state, gone, dispatch, retry, loadEarlier, earlierError }: state is as in
// threadReducer (utils/chat.js); gone is true when the server says the conversation is
// not there (deleted, or this person was taken out of it).
export function useThread(id, { onArrive } = {}) {
  const [state, dispatch] = useReducer(threadReducer, id, newThread);
  const [attempt, setAttempt] = useState(0);
  const [gone, setGone] = useState(false);
  const [earlierError, setEarlierError] = useState(null);
  const cursor = useRef(0);
  const changes = useRef(0);
  const busy = useRef(false);
  const quietUntil = useRef(0);
  const alive = useRef(true);
  const arrive = useRef(onArrive);
  useEffect(() => {
    arrive.current = onArrive;
  });
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    api(messagesPath(id))
      .then((answer) => {
        if (cancelled) return;
        cursor.current = nextCursor(cursor.current, answer);
        changes.current = Math.max(changes.current, answer.changes || 0);
        dispatch({ type: "loaded", id, answer });
      })
      .catch((error) => {
        if (cancelled) return;
        if (error?.status === 404) setGone(true);
        dispatch({ type: "failed", id, error });
      });
    return () => {
      cancelled = true;
    };
  }, [id, attempt]);

  async function poll() {
    if (busy.current || Date.now() < quietUntil.current) return;
    busy.current = true;
    try {
      let more = true;
      while (more && alive.current) {
        const answer = await api(messagesPath(id, { after: cursor.current, changesSince: changes.current }));
        if (!alive.current) return;
        cursor.current = nextCursor(cursor.current, answer);
        changes.current = Math.max(changes.current, answer.changes || 0);
        dispatch({ type: "polled", id, answer });
        if (answer.messages?.length && arrive.current) arrive.current(answer.messages);
        more = Boolean(answer.has_more) || (answer.changed?.length || 0) >= MAX_CHANGED;
      }
    } catch (error) {
      quietUntil.current = askAgainAt(error, Date.now());
      if (error?.status === 404 && alive.current) setGone(true);
    } finally {
      busy.current = false;
    }
  }

  usePolling(poll, THREAD_POLL_MS, { enabled: state.status === "ready" && !gone });

  useEffect(() => {
    const scope = chatScope(id);
    return getOutbox().onSent((item, message) => {
      if (item.scope === scope) dispatch({ type: "sent", id, message });
    });
  }, [id]);

  function retry() {
    dispatch({ type: "retry", id });
    setAttempt((count) => count + 1);
  }

  // The page of messages older than the oldest one shown.
  async function loadEarlier() {
    if (state.loadingEarlier || !state.messages.length) return;
    dispatch({ type: "earlier-start", id });
    setEarlierError(null);
    try {
      const answer = await api(messagesPath(id, { before: state.messages[0].id }));
      dispatch({ type: "earlier", id, answer });
    } catch (error) {
      dispatch({ type: "earlier-failed", id });
      setEarlierError(serverWords(error));
    }
  }

  return { state, gone, dispatch, retry, loadEarlier, earlierError };
}

// Calls onClose on Escape or a press outside ref's element, while open. For small menus.
export function useDismiss(open, ref, onClose) {
  const close = useRef(onClose);
  useEffect(() => {
    close.current = onClose;
  });
  useEffect(() => {
    if (!open) return undefined;
    const onPointer = (event) => {
      if (!ref.current?.contains(event.target)) close.current();
    };
    const onKey = (event) => {
      if (event.key !== "Escape") return;
      event.stopPropagation();
      close.current();
    };
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey, true);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey, true);
    };
  }, [open, ref]);
}

function subscribeViewport(onChange) {
  const viewport = window.visualViewport;
  if (!viewport) return () => {};
  viewport.addEventListener("resize", onChange);
  viewport.addEventListener("scroll", onChange);
  return () => {
    viewport.removeEventListener("resize", onChange);
    viewport.removeEventListener("scroll", onChange);
  };
}

function readViewport() {
  const viewport = window.visualViewport;
  return viewport ? `${Math.round(viewport.height)}|${Math.round(viewport.offsetTop)}` : "";
}

// The part of the screen that is really visible on a phone, which gets shorter when the
// keyboard opens: { height, top } in px, or null when the browser cannot say (then CSS
// dvh units are used). A full-screen thread is sized to it, so the composer stays in view
// above the keyboard. With enabled false it is null and nothing is listened to.
export function useVisibleArea(enabled = true) {
  const text = useSyncExternalStore(enabled ? subscribeViewport : subscribeToNothing, enabled ? readViewport : readNothing, readNothing);
  if (!text) return null;
  const [height, top] = text.split("|").map(Number);
  return { height, top };
}

function subscribeToNothing() {
  return () => {};
}

function readNothing() {
  return "";
}
