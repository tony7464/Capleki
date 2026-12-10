import { ADMIN_LINK, SETTINGS_LINK, isUnder, linksFor } from "./navLinks.js";
import { isOwner, isPlatformAdmin } from "./roles.js";

// The More tab. It has no address: it opens a sheet with every other page.
export const MORE_TAB = { key: "more", label: "More", icon: "more" };

// The Chat tab: team chat, for everyone who is signed in.
export const CHAT_TAB = { key: "chat", label: "Chat", icon: "chat", to: "/chat" };

// The tabs along the bottom of a phone for this person, left to right. Empty when nobody is
// signed in. Each tab is { key, label, icon, to }; More comes last and has no "to".
//   Owner: Today is the dashboard, Schedule is the team schedule.
//   Employee and manager: Today is My jobs, Schedule is their own calendar (a manager finds
//   the team schedule under More).
// A platform admin gets the tabs of their own role; Admin is under More.
// Chat (the team's conversations) is the same for everyone and sits just before More.
// To add a tab later, add it to the list before MORE_TAB: the bar gives every tab an equal
// share of the width.
export function tabsFor(user) {
  if (!user) return [];
  const owner = isOwner(user);
  return [
    { key: "today", label: "Today", icon: "today", to: owner ? "/dashboard" : "/my-jobs" },
    { key: "schedule", label: "Schedule", icon: "schedule", to: owner ? "/schedule" : "/calendar" },
    CHAT_TAB,
    MORE_TAB,
  ];
}

// The key of the tab to light up at this address, or null when there are no tabs.
// A tab is lit on its own page and on pages under it, so an employee's job (/my-jobs/12)
// lights Today. Every other signed-in page lights More, because that is where its link
// lives: the owner's jobs (/jobs, /jobs/12), clients, settings, a manager's team schedule.
export function activeTab(pathname, tabs) {
  if (!tabs.length) return null;
  const match = tabs.find((tab) => tab.to && isUnder(pathname, tab.to));
  if (match) return match.key;
  return tabs.some((tab) => tab.key === MORE_TAB.key) ? MORE_TAB.key : null;
}

// The links in the More sheet for this person, as [path, label]: every menu link that is not
// already a tab, then Settings for owners and Admin for platform admins.
export function moreLinksFor(user) {
  if (!user) return [];
  const tabPaths = new Set(tabsFor(user).map((tab) => tab.to));
  return [
    ...linksFor(user).filter(([to]) => !tabPaths.has(to)),
    ...(isOwner(user) ? [SETTINGS_LINK] : []),
    ...(isPlatformAdmin(user) ? [ADMIN_LINK] : []),
  ];
}
