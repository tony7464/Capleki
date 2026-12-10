import { canSeeRequests, canSeeTeamSchedule, hasClientAccess, isOwner } from "./roles.js";

// The owner's menu, in order, as [path, label].
export const OWNER_LINKS = [
  ["/dashboard", "Dashboard"],
  ["/schedule", "Schedule"],
  ["/jobs", "Jobs"],
  ["/clients", "Clients"],
  ["/requests", "Requests"],
  ["/quotes", "Quotes"],
  ["/invoices", "Invoices"],
  ["/price-book", "Price book"],
  ["/employees", "Employees"],
  ["/timesheets", "Timesheets"],
  ["/reports", "Reports"],
  ["/stats", "Statistics"],
  ["/website", "Website"],
];

// Settings sits beside the account link on wide screens, and in the More sheet on phones.
export const SETTINGS_LINK = ["/settings", "Settings"];

// Only for the people who run Capleki (see utils/roles.js).
export const ADMIN_LINK = ["/admin", "Admin"];

// The menu links for this person, in order, as [path, label]. Empty when nobody is signed in.
export function linksFor(user) {
  if (!user) return [];
  if (isOwner(user)) return OWNER_LINKS;
  return [
    ["/my-jobs", "My jobs"],
    ["/calendar", "Calendar"],
    ["/shopping", "Shopping list"],
    ["/my-hours", "My hours"],
    ...(canSeeTeamSchedule(user) ? [["/schedule", "Team schedule"]] : []),
    ...(hasClientAccess(user) ? [["/clients", "Clients"]] : []),
    ...(canSeeRequests(user) ? [["/requests", "Requests"]] : []),
  ];
}

// True when the address is this menu path or a page under it ("/jobs/12" is under "/jobs").
export function isUnder(pathname, to) {
  return pathname === to || pathname.startsWith(`${to}/`);
}
