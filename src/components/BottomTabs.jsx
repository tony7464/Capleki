import { useState } from "react";
import { Link, NavLink, useLocation } from "react-router-dom";
import { useAuth } from "../context/useAuth";
import { useChatUnread } from "../chat/chatStore";
import { useUnreadRequests } from "../hooks";
import { badgeText, unreadWords } from "../utils/chat";
import { canSeeRequests, roleLabel, usableCompanies } from "../utils/roles";
import { activeTab, moreLinksFor, tabsFor } from "../utils/tabs";
import { CompanyList } from "./CompanySwitcher";
import { LinkLabel } from "./NavBar";
import { Avatar } from "./ui/Avatar";
import { Toast } from "./ui/Feedback";
import { CalendarIcon, ChatIcon, HomeIcon, LogOutIcon, MoreIcon } from "./ui/Icons";
import { Modal } from "./ui/Modal";
import { cx } from "./ui/styles";
import { useLogout } from "./useLogout";

// The picture for each tab (the "icon" of a tab in utils/tabs.js).
const ICONS = { today: HomeIcon, schedule: CalendarIcon, chat: ChatIcon, more: MoreIcon };

// One tab: a picture over a short word, at least 44px tall.
const tabClass = (active) =>
  cx(
    "relative flex min-h-11 flex-1 basis-0 flex-col items-center justify-center gap-0.5 text-[11px] font-medium leading-none transition-colors",
    active ? "text-primary" : "text-muted hover:text-fg",
  );

// count: a number badge on the picture (unread chat messages). dot: a plain dot (More).
function TabFace({ tab, active, dot, count = 0 }) {
  const Icon = ICONS[tab.icon];
  return (
    <>
      <span className={cx("relative flex h-7 w-14 items-center justify-center rounded-full", active && "bg-primary-soft text-primary-soft-fg")}>
        <Icon className="h-5 w-5" />
        {dot && <span aria-hidden="true" className="absolute right-3 top-0.5 h-2.5 w-2.5 rounded-full bg-primary ring-2 ring-surface" />}
        {count > 0 && (
          <span
            aria-hidden="true"
            className="absolute -top-1 left-8 inline-flex h-4.5 min-w-4.5 items-center justify-center rounded-full bg-primary px-1 text-[10px] font-semibold leading-none text-primary-fg ring-2 ring-surface"
          >
            {badgeText(count)}
          </span>
        )}
      </span>
      {tab.label}
    </>
  );
}

// What the More sheet lists: every page that is not a tab, then the account, the companies,
// and Log out. Drawn inside the sheet; on its own it needs no browser, so tests can draw it.
// loggingOut: the logout is running, so its button waits and says so.
export function MoreList({ user, unread, onClose, onLogout, loggingOut = false }) {
  const linkClass = ({ isActive }) =>
    cx(
      "block rounded-lg px-3 py-2.5 text-base font-medium",
      isActive ? "bg-primary-soft text-primary-soft-fg" : "text-fg hover:bg-surface-2",
    );
  return (
    <nav aria-label="More pages" className="-mx-2 -my-2 space-y-1">
      {moreLinksFor(user).map(([to, label]) => (
        <NavLink key={to} to={to} className={linkClass} onClick={onClose}>
          <LinkLabel to={to} label={label} unread={unread} />
        </NavLink>
      ))}
      <div className="my-2 border-t border-border" />
      <NavLink to="/account" className={linkClass} onClick={onClose}>
        <span className="flex items-center gap-3">
          <Avatar person={user} size="md" />
          <span>
            <span className="block leading-tight">{user.name}</span>
            <span className="block text-xs font-normal text-muted">
              {[roleLabel(user), user.business_name].filter(Boolean).join(" · ")} · Account
            </span>
          </span>
        </span>
      </NavLink>
      {usableCompanies(user).length > 1 && (
        <div className="mt-1 rounded-xl border border-border p-1">
          <p className="px-3 pb-1 pt-2 text-xs font-semibold uppercase tracking-wide text-muted">Switch company</p>
          <CompanyList onDone={onClose} />
        </div>
      )}
      <button
        type="button"
        onClick={onLogout}
        disabled={loggingOut}
        className="flex w-full items-center gap-2 rounded-lg px-3 py-2.5 text-left text-base font-medium text-fg hover:bg-surface-2 disabled:opacity-60"
      >
        <LogOutIcon className="h-5 w-5 text-muted" />
        {loggingOut ? "Logging out…" : "Log out"}
      </button>
    </nav>
  );
}

// The bar itself, drawn from what it is given: this person's tabs, the one lit for this
// address, a dot on More (with the count in its spoken name) when requests are unread, and
// the number of unread chat messages on Chat (also in its spoken name).
export function TabBar({ user, pathname, unread = 0, chatUnread = 0, moreOpen = false, onMore }) {
  const tabs = tabsFor(user);
  const active = activeTab(pathname, tabs);
  return (
    <nav
      aria-label="Tabs"
      className="glass fixed inset-x-0 bottom-0 z-30 border-t border-border pb-[env(safe-area-inset-bottom)] md:hidden print:hidden"
    >
      <div className="mx-auto flex h-(--tabbar-h) max-w-lg items-stretch px-2">
        {tabs.map((tab) =>
          tab.to ? (
            // Lit by activeTab, so a page under the tab (a job's own page) lights it too.
            <Link
              key={tab.key}
              to={tab.to}
              aria-current={active === tab.key ? "page" : undefined}
              aria-label={tab.key === "chat" && chatUnread > 0 ? `${tab.label}, ${unreadWords(chatUnread)}` : undefined}
              className={tabClass(active === tab.key)}
            >
              <TabFace tab={tab} active={active === tab.key} count={tab.key === "chat" ? chatUnread : 0} />
            </Link>
          ) : (
            <button
              key={tab.key}
              type="button"
              onClick={onMore}
              aria-haspopup="dialog"
              aria-expanded={moreOpen}
              aria-current={active === tab.key ? "true" : undefined}
              aria-label={unread > 0 ? `${tab.label}, ${unread} new ${unread === 1 ? "request" : "requests"}` : undefined}
              className={tabClass(active === tab.key)}
            >
              <TabFace tab={tab} active={active === tab.key} dot={unread > 0} />
            </button>
          ),
        )}
      </div>
    </nav>
  );
}

// The bar and its More sheet for one signed-in person. Whether the sheet is open is kept
// here, so it is forgotten the moment this person is signed out (see TabsGate). The sheet
// belongs to the page it was opened on: moving to another page closes it.
function SignedInTabs({ user, logout }) {
  const { pathname } = useLocation();
  const [openOn, setOpenOn] = useState(null);
  const moreOpen = openOn === pathname;
  const setMoreOpen = (open) => setOpenOn(open ? pathname : null);
  const unread = useUnreadRequests(canSeeRequests(user), pathname);
  const chatUnread = useChatUnread(pathname);

  const loggingOut = useLogout(logout);

  // The sheet stays open, with the button waiting, until the server has answered. When
  // it could not be reached, the sheet closes and a message says they are still logged in.
  async function handleLogout() {
    const done = await loggingOut.run();
    if (!done) setMoreOpen(false);
  }

  return (
    <>
      <TabBar
        user={user}
        pathname={pathname}
        unread={unread}
        chatUnread={chatUnread}
        moreOpen={moreOpen}
        onMore={() => setMoreOpen(true)}
      />
      {moreOpen && (
        <Modal title="More" onClose={() => setMoreOpen(false)}>
          <MoreList
            user={user}
            unread={unread}
            onClose={() => setMoreOpen(false)}
            onLogout={handleLogout}
            loggingOut={loggingOut.busy}
          />
        </Modal>
      )}
      {loggingOut.problem && <Toast onClose={loggingOut.dismiss}>{loggingOut.problem}</Toast>}
    </>
  );
}

// Decides whether there is a bar at all: none while the session check runs or with nobody
// signed in. The bar is keyed to the person, so when a session ends (logging out, or the
// server saying it has expired) the bar is thrown away, and the next sign-in starts with
// the More sheet closed.
export function TabsGate({ user, loading, logout }) {
  if (loading || !user) return null;
  return <SignedInTabs key={user.id} user={user} logout={logout} />;
}

// The tab bar along the bottom of a phone: Today, Schedule, Chat, More. It replaces the top menu
// below the md width, and shows only to someone who is signed in. Its height is --tabbar-h
// in index.css, which the page padding and the floating buttons also use to stay clear of it.
export default function BottomTabs() {
  const { user, loading, logout } = useAuth();
  return <TabsGate user={user} loading={loading} logout={logout} />;
}
