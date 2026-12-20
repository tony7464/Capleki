import { useCallback, useEffect, useSyncExternalStore } from "react";
import { api } from "../api";
import { useAuth } from "../context/useAuth";
import { inSupportView, isOwner } from "../utils/roles";

// The owner's billing (GET /api/billing), loaded once and shared by every banner and prompt
// that needs the plan, the trial, the crew count or the website trial. Only the owner asks:
// crew never see billing, and a support view asks Stripe nothing.
//
// One request serves every component on screen. It is asked again when the tab comes back
// into view (after Stripe, say) if the answer is older than FRESH_MS, and whenever
// refreshBilling() is called (after a Publish, say).

const PATH = "/api/billing";
const FRESH_MS = 60_000;

let state = { data: null, error: null, loading: false, loadedAt: 0, userId: null };
let pending = null;
const listeners = new Set();

function set(changes) {
  state = { ...state, ...changes };
  for (const listener of listeners) listener();
}

function subscribe(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

const snapshot = () => state;

// Ask again now. Errors are kept, not thrown: a banner that cannot load simply does not show.
export function refreshBilling() {
  if (pending) return pending;
  set({ loading: true });
  pending = api(PATH)
    .then((data) => set({ data, error: null, loading: false, loadedAt: Date.now() }))
    .catch((error) => set({ error, loading: false, loadedAt: Date.now() }))
    .finally(() => {
      pending = null;
    });
  return pending;
}

// Forget what was loaded (tests, and signing out).
export function resetBilling() {
  pending = null;
  set({ data: null, error: null, loading: false, loadedAt: 0, userId: null });
}

function refreshIfStale() {
  if (Date.now() - state.loadedAt >= FRESH_MS) refreshBilling();
}

// { billing, error, loading, enabled, refresh }. enabled: whether this person may see billing.
export default function useBilling() {
  const { user } = useAuth();
  const enabled = Boolean(user) && isOwner(user) && !inSupportView(user);
  const userId = user?.id ?? null;
  const current = useSyncExternalStore(subscribe, snapshot, snapshot);

  useEffect(() => {
    if (!enabled) return undefined;
    if (state.userId !== userId) {
      set({ data: null, error: null, loadedAt: 0, userId });
    }
    if (!state.loadedAt && !pending) refreshBilling();
    const onVisible = () => {
      if (document.visibilityState === "visible") refreshIfStale();
    };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", onVisible);
    return () => {
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", onVisible);
    };
  }, [enabled, userId]);

  const refresh = useCallback(() => (enabled ? refreshBilling() : Promise.resolve()), [enabled]);
  return {
    billing: enabled ? current.data : null,
    error: enabled ? current.error : null,
    loading: enabled && current.loading,
    enabled,
    refresh,
  };
}
