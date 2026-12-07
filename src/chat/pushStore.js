import { useEffect, useRef, useSyncExternalStore } from "react";
import { useNavigate } from "react-router-dom";
import { api, currentApiBase } from "../api";
import { useAuth } from "../context/useAuth";
import { refreshWhatsNew } from "../hooks";
import { PUSH_MESSAGES, appPathFrom, createPushStore, isOtherCompany, setIconCount, stateOf } from "../utils/push";
import { pushBrowser } from "../utils/pushBrowser";
import { inSupportView } from "../utils/roles";
import { whatsNewIdentity } from "../utils/whatsNew";
import { chatList, jobChats, useChatUnread } from "./chatStore";

// Push notifications for the person signed in, for the whole app (see createPushStore in
// utils/push.js). This small file is loaded with the app, like chatStore.js.

export const pushStore = createPushStore({ ask: api, env: pushBrowser, apiBase: currentApiBase });

// Notifications as the screens need them: the store's snapshot plus `state`, this device
// in one word ("on", "off", "blocked", "unsupported", "needs_home_screen", "unavailable").
export function usePush() {
  const snapshot = useSyncExternalStore(pushStore.subscribe, pushStore.getSnapshot, pushStore.getSnapshot);
  return { ...snapshot, state: stateOf(snapshot) };
}

// For the signed-in layout, once (see ChatShell):
// - Says who is signed in, which brings this device's notification address up to date with
//   the server at every app start. It never asks the person anything. A support view is
//   read only, so it counts as nobody here.
// - Listens to the service worker: a push arrived (ask what is new at once, so the badges
//   and the lists do not wait for their next turn), a notification was tapped (go to its
//   conversation; only ever a page of the app), or the browser replaced this device's address.
// - Keeps the count on the app's icon in step with the unread chat total, where the device
//   has one, and clears it at zero and when nobody is signed in. The count is the open
//   company's: when a push for another of the person's companies arrives, the worker has
//   just put that company's number on the icon, so this page puts its own back.
export function usePushShell() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const who = user && !inSupportView(user) ? whatsNewIdentity(user) : null;
  const unread = useChatUnread();
  // The latest count and company, for the listener below (it must not start again each time).
  const latest = useRef({ unread, company: user?.id ?? null });
  useEffect(() => {
    latest.current = { unread, company: user?.id ?? null };
  }, [unread, user]);

  useEffect(() => {
    pushStore.setIdentity(who, user);
  }, [who, user]);

  // Right after signing in the service worker may still be starting, and the first look at
  // this device finds nothing. Look once more when it is ready.
  useEffect(() => {
    const worker = window.navigator.serviceWorker;
    if (who === null || !worker?.ready) return undefined;
    let current = true;
    worker.ready
      .then(() => {
        if (current && !pushStore.getSnapshot().subscribed) pushStore.check();
      })
      .catch(() => {});
    return () => {
      current = false;
    };
  }, [who]);

  useEffect(() => {
    const worker = window.navigator.serviceWorker;
    if (who === null || !worker?.addEventListener) return undefined;
    const onMessage = (event) => {
      const data = event.data;
      if (!data || typeof data !== "object") return;
      if (data.type === PUSH_MESSAGES.arrived) {
        refreshWhatsNew();
        chatList.refresh();
        jobChats.refresh();
        if (isOtherCompany(data.company_id, latest.current.company)) setIconCount(latest.current.unread, window.navigator);
      } else if (data.type === PUSH_MESSAGES.open) {
        const path = appPathFrom(data.url, window.location.origin);
        if (path) navigate(path);
      } else if (data.type === PUSH_MESSAGES.sync) {
        pushStore.check();
      }
    };
    worker.addEventListener("message", onMessage);
    return () => worker.removeEventListener("message", onMessage);
  }, [who, navigate]);

  useEffect(() => {
    setIconCount(who === null ? 0 : unread, window.navigator);
  }, [who, unread]);
}
