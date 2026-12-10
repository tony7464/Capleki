import { useCallback, useEffect, useRef, useState } from "react";
import { useLocation } from "react-router-dom";
import { api, setOnForbidden, setOnUnauthorized } from "../api";
import OfflineNotice from "../components/OfflineNotice";
import { getSavedCopies } from "../hooks";
import { setBusinessTimeZone } from "../utils/format";
import { sessionCheckFailure, sessionRecheckFailure, showsOfflineNotice, watchReconnect } from "../utils/online";
import { clearNotifications, forgetPushMemory, setIconCount, signOutDevice } from "../utils/push";
import { pushBrowser } from "../utils/pushBrowser";
import { homePath } from "../utils/roles";
import { sessionWithSaved, signOutSaved } from "../utils/savedCopies";
import { registerServiceWorker } from "../utils/serviceWorker";
import { rememberSignedIn, wasSignedIn } from "./signedIn";
import { AuthContext } from "./useAuth";

// Ask the server who is signed in. Never fails: the answer is { user, offline }, where
// offline means the server could not be reached and this person was signed in here.
// With no signal, a crew member who was signed in here is let in as the person this phone
// remembers (user.saved_copy is true), so they see the saved copy of their jobs instead of
// only "You're offline" (see sessionWithSaved). The server saying nobody is signed in
// wipes everything saved.
function askSession() {
  return api("/api/check_session", { skipAuth: true })
    .then(
      (user) => ({ user, offline: false }),
      (error) => ({ user: null, offline: sessionCheckFailure(error, wasSignedIn()) === "offline" }),
    )
    .then((found) => sessionWithSaved(found, getSavedCopies()));
}

// The same remembered person as before, so a check that is still offline changes nothing.
function sameSavedPerson(before, next) {
  return Boolean(before?.saved_copy && next?.saved_copy && before.id === next.id && before.owner_id === next.owner_id);
}

// user is the /api/check_session payload: id, username, name, role ("owner" or
// "employee"), companies (every company on this login: id, business_name, role,
// current, pending, usable), can_manage_clients, is_active, owner_id, timezone, email_verified,
// and business_email_verified (the owner's, which gates adding clients and jobs).
// verification is the last verification email's send result ({ email,
// email_delivery }) from signup, an email change, or Resend, so the banner can
// say honestly whether it was really emailed.
export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);
  const [verification, setVerification] = useState(null);
  // The session could not be checked because there is no connection, and this person was
  // signed in on this device: they stay where they are and see the offline page, not the
  // login page. checking: a new try is running.
  const [offline, setOffline] = useState(false);
  const [checking, setChecking] = useState(false);
  // Why nobody is signed in, when this page saw it happen: "ended" (the server ended the
  // session) or "chose" (they tapped Log out). The login page explains the first one.
  // Every way of being signed out sets it again, so it is not cleared on signing in.
  const [signedOut, setSignedOut] = useState(null);
  const { pathname } = useLocation();
  // Dates and times across the app are shown in the business time zone (utils/format.js).
  // Set while drawing, so the pages below already use it on their first draw.
  setBusinessTimeZone(user?.timezone);

  // The user as of the last render, for handlers that outlive it.
  const current = useRef(null);
  useEffect(() => {
    current.current = user;
  }, [user]);

  // Someone is signed in, as the server just said: so there is a connection too.
  const signedInAs = useCallback((next) => {
    setUser(next);
    setOffline(false);
  }, []);

  // Re-read the session, for example after the owner changes this person's access.
  // Returns who it found (null when logged out).
  const refresh = useCallback(async () => {
    let next;
    try {
      next = await api("/api/check_session", { skipAuth: true });
    } catch (error) {
      // A dropped signal or a server that is restarting is not a sign-out: keep the
      // person where they are. Only the server saying so (401) logs them out.
      if (sessionRecheckFailure(error) === "keep") return current.current;
      next = null;
    }
    // The server says the session is over, for someone who was signed in.
    if (!next && current.current) setSignedOut("ended");
    setUser(next);
    // The server answered: not offline any more.
    setOffline(false);
    return next;
  }, []);

  // Someone signed in on a page that did not turn the service worker on (signing up, or
  // an invite link): turn it on now, so the app opens with no signal from here on.
  // AuthProvider is never drawn on a business's own web address (see main.jsx).
  const signedIn = Boolean(user);
  useEffect(() => {
    if (signedIn) registerServiceWorker({ prod: import.meta.env.PROD, signedIn: true });
  }, [signedIn]);

  // Remember on this device whether someone is signed in (see signedIn.js).
  // Not while offline: nobody signed out, the server just could not be asked.
  useEffect(() => {
    if (!loading && !offline) rememberSignedIn(Boolean(user));
  }, [user, loading, offline]);

  // Take in the answer of a session check: who is signed in, or that there is no connection.
  const apply = useCallback((found) => {
    setUser((before) => (sameSavedPerson(before, found.user) ? before : found.user));
    setOffline(found.offline);
    setLoading(false);
    setChecking(false);
  }, []);

  // Check again from the offline page, showing that it is checking. One check at a time.
  const asking = useRef(false);
  const retry = useCallback(() => {
    if (asking.current) return undefined;
    asking.current = true;
    setChecking(true);
    return askSession()
      .then(apply)
      .finally(() => {
        asking.current = false;
      });
  }, [apply]);

  // While offline, keep trying by itself: when the connection is back, when the person
  // comes back to the app, and every so often while it is on screen.
  useEffect(() => {
    if (!offline) return undefined;
    return watchReconnect(retry);
  }, [offline, retry]);

  // Whoever the server says is signed in (after logging in, joining, a re-read) is the
  // person this phone remembers, and anyone else's saved copies are wiped. Not for the
  // remembered person shown with no signal: that would make an old copy look new.
  useEffect(() => {
    if (user && !user.saved_copy) getSavedCopies().remember(user);
  }, [user]);

  useEffect(() => {
    setOnUnauthorized(() => {
      // The server says this session is over: nothing saved for it may stay on the phone.
      getSavedCopies().clear();
      setUser(null);
      // The server answered, so this is not "offline": show the login page, not the offline one.
      setOffline(false);
      // Only someone who was signed in is told they were logged out.
      if (current.current) setSignedOut("ended");
    });
    setOnForbidden(async () => {
      const wasLooking = Boolean(current.current?.support_view);
      const next = await refresh();
      // A support view that the owner ended: leave the business's pages for the admin's own.
      if (wasLooking && next && !next.support_view) window.location.assign("/admin");
    });
    askSession().then(apply);
  }, [refresh, apply]);

  async function signup(body) {
    const next = await api("/api/signup", { method: "POST", body, skipAuth: true });
    // Joining with a company code waits for the owner's OK: no session yet.
    if (next.pending) return next;
    signedInAs(next);
    setVerification(next.verification || null);
    return next;
  }

  async function login(body) {
    const next = await api("/api/login", { method: "POST", body, skipAuth: true });
    signedInAs(next);
    return next;
  }

  // Join a business from an emailed invite. The server logs the new employee in.
  async function acceptInvite(token, body) {
    const next = await api(`/api/public/invites/${encodeURIComponent(token)}/accept`, {
      method: "POST",
      body,
      skipAuth: true,
    });
    signedInAs(next);
    setVerification(null);
    return next;
  }

  // Work in another of your companies. Reload into its home page so nothing from the
  // company you left (lists, caches, open forms) is shown in the new one.
  // to: a page of the app to land on instead (a notification's conversation); it takes the
  // place of the current address, so Back does not come through the switch again.
  async function switchCompany(id, to) {
    const next = await api(`/api/companies/${id}/switch`, { method: "POST" });
    if (to) window.location.replace(to);
    else window.location.assign(homePath(next));
    return next;
  }

  // Accept an emailed invite with the account you are logged in to; the server switches you to it.
  async function joinWithInvite(token) {
    const next = await api(`/api/invites/${encodeURIComponent(token)}/join`, { method: "POST" });
    signedInAs(next);
    return next;
  }

  // An admin starts looking at a business as its owner does (read-only), or stops. Both
  // reload, so nothing from one account is left on screen in the other.
  async function startSupportView(businessId) {
    await api(`/api/admin/businesses/${businessId}/support_view`, { method: "POST" });
    window.location.assign("/dashboard");
  }

  async function endSupportView() {
    const businessId = user?.support_view ? user.id : null;
    await api("/api/support_view", { method: "DELETE" });
    window.location.assign(businessId ? `/admin/businesses/${businessId}` : "/admin");
  }

  async function resendVerification() {
    const result = await api("/api/me/email/resend-verification", { method: "POST" });
    setVerification(result);
    return result;
  }

  // Logging out also turns notifications off on this device: the server is told which
  // device this is as it logs out, then the browser forgets it (see signOutDevice), the
  // count on the app's icon is cleared, notifications still on the screen are taken away
  // (they show message previews), and what this device remembered about notifications is
  // dropped, so the next person to sign in here starts fresh. None of the notification
  // steps can hold the logout up: each gives up after a few seconds.
  async function logout() {
    // The saved copies of this person's jobs go first, so they are gone even if the rest
    // of the logout cannot reach the server. If it cannot, they are still signed in, and
    // their pages are saved again from here on (see signOutSaved).
    const { nav, storage, wait } = pushBrowser();
    await signOutSaved(getSavedCopies(), user, () =>
      signOutDevice({
        nav,
        wait,
        logout: (endpoint) => api("/api/logout", { method: "DELETE", body: endpoint ? { push_endpoint: endpoint } : undefined }),
      }),
    );
    setIconCount(0, nav);
    clearNotifications({ nav, wait });
    forgetPushMemory(storage);
    setSignedOut("chose");
    setUser(null);
    setVerification(null);
  }

  return (
    <AuthContext.Provider value={{
        user,
        loading,
        signedOut,
        signup,
        login,
        logout,
        refresh,
        acceptInvite,
        joinWithInvite,
        switchCompany,
        startSupportView,
        endSupportView,
        verification,
        setVerification,
        resendVerification,
      }}>
      {/* Only signed-in pages: a public page still shows what it can. */}
      {showsOfflineNotice({ offline, user, pathname }) ? <OfflineNotice busy={checking} onRetry={retry} /> : children}
    </AuthContext.Provider>
  );
}
