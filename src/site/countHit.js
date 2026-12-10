import { apiUrl } from "../api";
import { requestHref } from "./siteUtils";

// Counts for the owner's Results card: a visit to a page of a live website, and a tap on its
// phone number, its email address or its quote button (POST /api/public/sites/<slug>/count,
// server/site_counts.py).
//
// What is sent is only the page's id and what happened. There are no cookies of our own, no id
// kept in the browser (no localStorage), no fingerprinting and no other company's scripts. The
// server keeps four numbers per site, page and day, and nothing about the visitor.
//
// Nothing is sent from the editor or from the owner's preview of their drafts. On the app's
// own addresses the request goes with the browser's session, so the server can leave out the
// business's own visits; a visitor has no session there, and on a business's own web address
// nobody is logged in.

// What can be counted (the server's site_counts.KINDS).
export const KINDS = ["view", "call", "email", "quote"];

// Whether this page of the site counts at all. context: what useSite() gives.
export function counts(context) {
  return Boolean(
    context && !context.editing && !context.preview && typeof context.site?.slug === "string" && context.site.slug && Number.isInteger(context.pageId),
  );
}

// Send one count. context: what useSite() gives ({ site, pageId, editing, preview }).
// kind: one of KINDS. send: fetch (a test passes its own). Returns whether it was sent.
// A count is a small JSON POST that is kept going while the browser leaves the page
// (keepalive), and its answer is never read: a count that fails is simply not counted.
export function countHit(context, kind, send = globalThis.fetch) {
  if (!counts(context) || !KINDS.includes(kind) || typeof send !== "function") return false;
  try {
    const sent = send(apiUrl(`/api/public/sites/${encodeURIComponent(context.site.slug)}/count`), {
      method: "POST",
      keepalive: true,
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ page_id: context.pageId, kind }),
    });
    sent?.catch?.(() => {});
  } catch {
    return false;
  }
  return true;
}

// What a tap on a link counts as: "call" for a phone number, "email" for an email address,
// "quote" for the business's request form. null for anything else.
export function tapKind(href, site) {
  if (typeof href !== "string") return null;
  if (/^tel:/i.test(href)) return "call";
  if (/^mailto:/i.test(href)) return "email";
  const form = requestHref(site);
  return form && href === form ? "quote" : null;
}

// The click handler of a link on the site: in the editor it goes nowhere; on the live site
// it counts the tap (when it is one) and then follows the link as usual.
// kind: what it counts as, or null to count nothing.
export function onLinkClick(context, kind) {
  if (context?.editing) return (event) => event.preventDefault();
  if (!kind) return undefined;
  return () => {
    countHit(context, kind);
  };
}
