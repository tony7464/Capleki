// The website's history, and the changes that wait for Publish.
//
// Each Publish keeps a copy of what went live, and the owner can put one back into the
// drafts. A deleted page and a new address for the site are drafts too: the page stays on
// the live site, and the site at its old address, until the next Publish. After that the
// old address leads to the new one: the API answers 301 with where the site is now.

const NAME = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

function isName(value) {
  return typeof value === "string" && value.length <= 60 && NAME.test(value);
}

// Where to send a visitor when a site's page could not be loaded because the site has
// moved: the same page at the site's new address, as a path in this app. null for any
// other failure, and for an answer that does not name a site.
export function movedTo(error) {
  const redirect = error?.status === 301 ? error.data?.redirect : null;
  if (!redirect || !isName(redirect.slug)) return null;
  // A page that could not be an address is left out: the visitor lands on the home page.
  return `/site/${redirect.slug}${isName(redirect.page) ? `/${redirect.page}` : ""}`;
}

// The address the owner asked to move the site to, while it waits for Publish. null when none is.
export function waitingAddress(site) {
  return site?.draft_slug && site.draft_slug !== site.slug ? site.draft_slug : null;
}

// The address to show in the settings: the one that is waiting, or else the one the site has.
export function editedAddress(site) {
  return waitingAddress(site) || site.slug;
}

// The site's address on the app, as its owner would say it: "capleki.com/site/acme".
// host is where the app is open (window.location.host): sites are served from that same place.
export function siteAddress(host, slug) {
  return `${host || "capleki.com"}/site/${slug || "your-name"}`;
}

// The app address a site lives under, as the server gives it in site.url
// ("https://capleki.com/site/acme" gives "capleki.com"), so every address in the editor
// agrees. host (the address the app is open on) when site.url has none: a site with its
// own web address connected, or no site yet.
export function siteBase(site, host) {
  const match = /^https?:\/\/([^/]+)\/site\/[^/]+\/?$/.exec(String(site?.url || ""));
  return match ? match[1] : host;
}

// The part the server puts in front of the address in the TXT record's name: "_capleki"
// for _capleki.www.acme.com. Read from the record, so the example always matches it.
export function proofLabel(proofName, domain) {
  const name = String(proofName || "");
  const end = `.${domain || ""}`;
  return domain && name.endsWith(end) ? name.slice(0, -end.length) : "_capleki";
}

// What to say under the address box, for what is typed there now.
export function addressNote(site, typed) {
  if (typed === site.slug) {
    return waitingAddress(site) ? "Saving this keeps your site where it is: the move that was waiting is dropped." : "";
  }
  if (!site.published) return "The new address is used once you publish.";
  return `The new address goes live when you publish. Until then your site stays at /site/${site.slug}; afterwards that address leads to the new one.`;
}

// One line about a kept publish: how many pages, and who published it when that is known.
export function publicationLine(publication) {
  const count = publication.page_count;
  const pages = `${count} ${count === 1 ? "page" : "pages"}`;
  return publication.published_by ? `${pages} · published by ${publication.published_by}` : pages;
}

// When a publish was made, in the reader's own time. "" for a date that cannot be read.
export function publishedWhen(value, locale) {
  const date = new Date(value);
  if (!value || Number.isNaN(date.getTime())) return "";
  return date.toLocaleString(locale, { dateStyle: "medium", timeStyle: "short" });
}
