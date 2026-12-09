import { useEffect, useReducer, useRef, useState, useSyncExternalStore } from "react";
import { api } from "../api";
import { getOutbox, usePolling } from "../hooks";
import {
  PHOTO_RETRY_MS,
  THREAD_POLL_MS,
  askAgainAt,
  chatScope,
  messagesPath,
  newThread,
  nextCursor,
  oldestPhotoMessageId,
  photoLinksDue,
  serverWords,
  threadReducer,
} from "../utils/chat";

// The most edits and deletes the server puts in one answer; a full answer means ask again.
const MAX_CHANGED = 100;
// The most messages the server gives in one page, and the most pages read to get fresh
// photo addresses for everything shown.
const FULL_PAGE = 100;
const MAX_LINK_PAGES = 10;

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
//   When the server cannot be reached, or answers with a server error, several times in a
//   row, it waits longer each time (up to a minute; see askAgainAt), and starts over at
//   once when the connection comes back or the app comes back on screen.
// - enabled false: nothing is asked (the thread is drawn but not on screen, as on a job's
//   page with the chat card scrolled away). It catches up at once when enabled again.
// - Answers are merged by message id, so nothing shows twice and a late answer never
//   undoes a newer one; an answer for a conversation this is no longer showing is dropped.
// - A message of this person's that the outbox has just sent is added at once.
// - onArrive(messages): called with the new messages of each poll that has any.
// - A photo's addresses work for an hour. A thread with photos that has been open for 45
//   minutes reads its messages again for fresh ones (also when the page comes back after
//   a long time away), and so does a picture that fails to load.
// Returns { state, gone, dispatch, retry, loadEarlier, earlierError, pollNow, refreshPhotos }:
// state is as in threadReducer (utils/chat.js); gone is true when the server says the
// conversation is not there (deleted, or this person was taken out of it); pollNow() asks
// for what is new right away (after a photo was added on the same page, say) and stays the
// same function; refreshPhotos() is for a picture that did not load.
export function useThread(id, { onArrive, enabled = true } = {}) {
  const [state, dispatch] = useReducer(threadReducer, id, newThread);
  const [attempt, setAttempt] = useState(0);
  const [gone, setGone] = useState(false);
  const [earlierError, setEarlierError] = useState(null);
  const cursor = useRef(0);
  const changes = useRef(0);
  const busy = useRef(false);
  const quietUntil = useRef(0);
  const failures = useRef(0); // polls in a row that got no answer or a server error
  const alive = useRef(true);
  const linksAt = useRef(0); // when the photo addresses shown were handed out
  const linksTried = useRef(0);
  const linksBusy = useRef(false);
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
        linksAt.current = Date.now();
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

  // Read the messages shown again, newest page first and back to the oldest photo, and
  // keep their fresh photo addresses. One at a time, and after a failure not for a minute.
  async function freshLinks() {
    const oldest = oldestPhotoMessageId(state.messages);
    if (linksBusy.current || !oldest) return;
    linksBusy.current = true;
    linksTried.current = Date.now();
    try {
      const fresh = [];
      let before;
      for (let page = 0; page < MAX_LINK_PAGES; page += 1) {
        const answer = await api(messagesPath(id, { before, limit: FULL_PAGE }));
        if (!alive.current) return;
        const list = answer.messages || [];
        fresh.push(...list);
        if (!list.length || list[0].id <= oldest || !answer.has_more) break;
        before = list[0].id;
      }
      linksAt.current = linksTried.current;
      dispatch({ type: "refreshed", id, messages: fresh });
    } catch (error) {
      quietUntil.current = Math.max(quietUntil.current, askAgainAt(error, Date.now()));
    } finally {
      linksBusy.current = false;
    }
  }

  // A picture did not load: its address may have run out.
  function refreshPhotos() {
    if (Date.now() - linksTried.current >= PHOTO_RETRY_MS) freshLinks();
  }

  async function poll() {
    if (busy.current || Date.now() < quietUntil.current) return;
    if (photoLinksDue(state.messages, linksAt.current, Date.now())) refreshPhotos();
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
        failures.current = 0;
        more = Boolean(answer.has_more) || (answer.changed?.length || 0) >= MAX_CHANGED;
      }
    } catch (error) {
      failures.current += 1;
      quietUntil.current = askAgainAt(error, Date.now(), failures.current);
      if (error?.status === 404 && alive.current) setGone(true);
    } finally {
      busy.current = false;
    }
  }

  // The connection is back, or the app is back on screen: no need to sit out the rest of
  // a wait that a run of failures set. Declared before the poller, so it hears first.
  useEffect(() => {
    const again = () => {
      if (document.hidden || failures.current === 0) return;
      failures.current = 0;
      quietUntil.current = 0;
    };
    window.addEventListener("online", again);
    document.addEventListener("visibilitychange", again);
    return () => {
      window.removeEventListener("online", again);
      document.removeEventListener("visibilitychange", again);
    };
  }, []);

  const pollNow = usePolling(poll, THREAD_POLL_MS, { enabled: enabled && state.status === "ready" && !gone });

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

  return { state, gone, dispatch, retry, loadEarlier, earlierError, pollNow, refreshPhotos };
}

// True while this element is on screen (always true when it is not being watched, or the
// browser cannot say). For a thread that sits part way down a longer page: give it the
// small mark under the newest message, so the messages only count as read once the newest
// one has really been scrolled to, inside the thread's own window and on the page.
// element: the DOM element itself (keep it in state with a callback ref), or null while
// it is not drawn; then, and until the browser has said where it is, it counts as off screen.
// The bottom strip of the screen does not count: on a phone the tab bar covers it.
const COVERED_BOTTOM_PX = 72;

export function useInView(element, enabled = true) {
  const watched = enabled && typeof IntersectionObserver === "function";
  const [seen, setSeen] = useState(null); // the element last reported as on screen
  useEffect(() => {
    if (!watched || !element) return undefined;
    const observer = new IntersectionObserver(
      (entries) => {
        const latest = entries[entries.length - 1];
        setSeen(latest?.isIntersecting ? element : null);
      },
      { rootMargin: `0px 0px -${COVERED_BOTTOM_PX}px 0px` },
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, [element, watched]);
  return !watched || (element !== null && seen === element);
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
