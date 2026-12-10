import { useEffect, useRef, useState } from "react";
import { Link, NavLink, useLocation } from "react-router-dom";
import { useAuth } from "../context/useAuth";
import { CHAT_BUTTON_ID, chatDock, useChatDock, useChatUnread } from "../chat/chatStore";
import { useUnreadRequests } from "../hooks";
import { badgeText, unreadWords } from "../utils/chat";
import { ADMIN_LINK, SETTINGS_LINK, isUnder, linksFor } from "../utils/navLinks";
import { canSeeRequests, isOwner, isPlatformAdmin } from "../utils/roles";
import CompanySwitcher from "./CompanySwitcher";
import ThemeToggle from "./ThemeToggle";
import { useLogout } from "./useLogout";
import { Avatar } from "./ui/Avatar";
import { ButtonLink } from "./ui/Button";
import { Toast } from "./ui/Feedback";
import { ChatIcon, ChevronDownIcon, LogOutIcon, SettingsIcon } from "./ui/Icons";
import { LogoMark, Wordmark } from "./ui/Logo";
import { cx } from "./ui/styles";

// The owner's top bar has no room for every link, so related links share a small
// menu there. The More sheet on phones (BottomTabs.jsx) lists them as plain links.
const LINK_GROUPS = [
  ["Billing", new Set(["/quotes", "/invoices", "/price-book", "/reports", "/stats"])],
  ["Team", new Set(["/employees", "/timesheets"])],
];

function groupOf(path) {
  return LINK_GROUPS.find(([, paths]) => paths.has(path));
}

// The unread count beside Requests. Hidden at 0; "99+" past 99.
function UnreadBadge({ count }) {
  if (!count) return null;
  return (
    <span className="ml-1.5 inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-primary px-1.5 text-[11px] font-semibold leading-none text-primary-fg">
      <span aria-hidden="true">{count > 99 ? "99+" : count}</span>
      <span className="sr-only">, {count} new</span>
    </span>
  );
}

// A menu link's words, with the unread count beside Requests. Shared with the More sheet.
export function LinkLabel({ to, label, unread }) {
  return (
    <span className="inline-flex items-center">
      {label}
      {to === "/requests" && <UnreadBadge count={unread} />}
    </span>
  );
}

// The Chat button in the top bar of a computer screen, with the number of unread messages
// on it (also in its spoken name). It opens and closes the chat window in the corner.
// current: the person is on the chat page itself, so there is no window to open.
export function ChatButton({ unread = 0, open = false, current = false, onClick }) {
  return (
    <button
      type="button"
      id={CHAT_BUTTON_ID}
      onClick={onClick}
      aria-label={unread > 0 ? `Chat, ${unreadWords(unread)}` : "Chat"}
      aria-haspopup="dialog"
      aria-expanded={current ? undefined : open}
      aria-current={current ? "page" : undefined}
      title="Chat"
      className={cx(
        "relative hidden h-9 w-9 items-center justify-center rounded-lg transition-colors md:inline-flex",
        open || current ? "bg-primary-soft text-primary-soft-fg" : "text-muted hover:bg-surface-2 hover:text-fg",
      )}
    >
      <ChatIcon className="h-[18px] w-[18px]" />
      {unread > 0 && (
        <span
          aria-hidden="true"
          className="absolute -right-1 -top-1 inline-flex h-4.5 min-w-4.5 items-center justify-center rounded-full bg-primary px-1 text-[10px] font-semibold leading-none text-primary-fg ring-2 ring-surface"
        >
          {badgeText(unread)}
        </span>
      )}
    </button>
  );
}

// A small dropdown with a group of links, in the top bar.
function GroupMenu({ label, links, linkClass, pathname }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  const active = links.some(([to]) => isUnder(pathname, to));

  // Close on a click outside or Escape.
  useEffect(() => {
    if (!open) return undefined;
    const onPointer = (event) => {
      if (!ref.current?.contains(event.target)) setOpen(false);
    };
    const onKey = (event) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        aria-expanded={open}
        aria-haspopup="true"
        onClick={() => setOpen((value) => !value)}
        className={cx(linkClass({ isActive: active }), "inline-flex items-center gap-1")}
      >
        {label}
        <ChevronDownIcon className={cx("h-3.5 w-3.5 transition-transform", open && "rotate-180")} />
      </button>
      {open && (
        <div className="absolute left-0 top-full z-40 mt-1.5 w-44 rounded-xl border border-border bg-surface p-1 shadow-pop">
          {links.map(([to, label]) => (
            <NavLink
              key={to}
              to={to}
              onClick={() => setOpen(false)}
              className={({ isActive }) =>
                cx(
                  "block rounded-lg px-3 py-2 text-sm font-medium",
                  isActive ? "bg-primary-soft text-primary-soft-fg" : "text-fg hover:bg-surface-2",
                )
              }
            >
              {label}
            </NavLink>
          ))}
        </div>
      )}
    </div>
  );
}

// compact hides the name on phones, where the logged-out buttons need the room.
// tight hides it from tablet width up, where the menu needs the room.
function Brand({ compact, tight }) {
  return (
    <Link to="/" className="flex items-center gap-2.5 whitespace-nowrap rounded-lg text-[19px]">
      <LogoMark className="h-8 w-8" />
      <span className={compact ? "hidden sm:inline" : tight ? "md:hidden" : undefined}>
        <Wordmark />
      </span>
    </Link>
  );
}

// The top bar. From the md width up it holds the whole menu. On phones it keeps the logo and
// the theme switch; the tab bar at the bottom (BottomTabs.jsx) is the menu there.
export default function NavBar() {
  const { user, loading, logout } = useAuth();
  const { pathname } = useLocation();
  const unread = useUnreadRequests(!loading && canSeeRequests(user), pathname);
  const chatUnread = useChatUnread(pathname);
  const dock = useChatDock();
  const onChatPage = isUnder(pathname, "/chat");

  const loggingOut = useLogout(logout);

  const desktopLink = ({ isActive }) =>
    cx(
      "rounded-lg px-2 py-1.5 text-[13px] font-medium transition-colors lg:px-3 lg:text-sm",
      isActive ? "bg-brand text-primary-fg shadow-glow" : "text-muted hover:bg-surface-2 hover:text-fg",
    );

  return (
    <header className="sticky top-0 z-30 px-2 pt-2 sm:px-4 sm:pt-3">
      <div className="glass mx-auto flex h-14 max-w-6xl items-center gap-2 rounded-2xl border border-border px-3 shadow-card sm:px-4">
        <Brand compact={!user} tight={Boolean(user)} />
        {!loading && user && (
          <nav aria-label="Main" className="ml-1 hidden items-center gap-0.5 md:flex lg:ml-6 lg:gap-1">
            {linksFor(user).map(([to, label], index, links) => {
              const group = groupOf(to);
              const members = group ? links.filter(([path]) => group[1].has(path)) : [];
              if (members.length > 1) {
                return to === members[0][0] ? (
                  <GroupMenu key={group[0]} label={group[0]} links={members} linkClass={desktopLink} pathname={pathname} />
                ) : null;
              }
              return (
                <NavLink key={to} to={to} className={desktopLink}>
                  <LinkLabel to={to} label={label} unread={unread} />
                </NavLink>
              );
            })}
          </nav>
        )}
        <div className="ml-auto flex items-center gap-1">
          <ThemeToggle />
          {!loading && user && (
            <>
              <ChatButton
                unread={chatUnread}
                open={dock.open && !onChatPage}
                current={onChatPage}
                onClick={onChatPage ? undefined : chatDock.toggle}
              />
              <CompanySwitcher />
              {isPlatformAdmin(user) && (
                <NavLink
                  to={ADMIN_LINK[0]}
                  className={({ isActive }) =>
                    cx(
                      "hidden h-9 items-center rounded-lg px-2.5 text-[13px] font-semibold transition-colors md:inline-flex",
                      isActive ? "bg-primary-soft text-primary-soft-fg" : "text-muted hover:bg-surface-2 hover:text-fg",
                    )
                  }
                >
                  {ADMIN_LINK[1]}
                </NavLink>
              )}
              {isOwner(user) && (
                <NavLink
                  to={SETTINGS_LINK[0]}
                  aria-label={SETTINGS_LINK[1]}
                  title={SETTINGS_LINK[1]}
                  className={({ isActive }) =>
                    cx(
                      "hidden h-9 w-9 items-center justify-center rounded-lg transition-colors md:inline-flex",
                      isActive ? "bg-primary-soft text-primary-soft-fg" : "text-muted hover:bg-surface-2 hover:text-fg",
                    )
                  }
                >
                  <SettingsIcon className="h-[18px] w-[18px]" />
                </NavLink>
              )}
              <NavLink
                to="/account"
                className={({ isActive }) =>
                  cx(
                    "hidden items-center gap-2 rounded-lg p-1 text-sm font-medium transition-colors md:flex lg:pr-2.5",
                    isActive ? "bg-primary-soft text-primary-soft-fg" : "text-fg hover:bg-surface-2",
                  )
                }
              >
                <Avatar person={user} size="sm" />
                <span className="sr-only lg:not-sr-only lg:max-w-28 lg:truncate">{user.name}</span>
              </NavLink>
              <button
                type="button"
                onClick={loggingOut.run}
                disabled={loggingOut.busy}
                title={loggingOut.busy ? "Logging out…" : "Log out"}
                className="hidden h-9 items-center gap-1.5 rounded-lg px-2.5 text-sm font-medium text-muted hover:bg-surface-2 hover:text-fg disabled:opacity-60 md:inline-flex"
              >
                <LogOutIcon />
                <span className="sr-only whitespace-nowrap xl:not-sr-only">{loggingOut.busy ? "Logging out…" : "Log out"}</span>
              </button>
            </>
          )}
          {!loading && !user && (
            <>
              <ButtonLink to="/login" variant="ghost" size="sm">Log in</ButtonLink>
              <ButtonLink to="/signup" size="sm">Sign up</ButtonLink>
            </>
          )}
        </div>
      </div>
      {/* Outside the glass bar, so it is pinned to the screen and not to the bar. */}
      {loggingOut.problem && <Toast onClose={loggingOut.dismiss}>{loggingOut.problem}</Toast>}
    </header>
  );
}
