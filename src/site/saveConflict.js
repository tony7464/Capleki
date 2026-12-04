// Saving the website without overwriting someone else's work.
//
// Every page, and the site's settings, carry a revision: a number the server raises with
// each change. A save says which revision it was made from (the If-Match header). If the
// server holds a newer one (another tab, another device, support), it refuses the save
// with 409 and sends what it holds; with no revision at all it refuses with 428. Either
// way the editor stops saving that page and offers to reload it.

export const PAGE_CHANGED = "This page was changed somewhere else (another tab or device). Reload to see the latest version.";
export const SETTINGS_CHANGED = "These settings were changed somewhere else (another tab or device). Reload to see the latest version.";
export const LOSE_CHANGES = "Reloading drops the changes you made here that are not saved.";

// The part of a page's data that is saved. Compared as text to tell a real change from the
// editor tidying what it was given.
export function snapshot(data) {
  return JSON.stringify({ content: data?.content || [], root: data?.root || { props: {} } });
}

function isRevision(value) {
  return Number.isInteger(value) && value >= 0;
}

// The headers for a save made from this revision. None when the revision is not known:
// the server then refuses the save, which is treated like any other conflict.
export function ifMatch(revision) {
  return isRevision(revision) ? { "If-Match": String(revision) } : {};
}

// Whether a failed save was refused because the server's copy is newer (409 with that
// copy), or because the save did not say what it was made from (428). Other 409s, such as
// an address that is taken, come with "errors" and are not this.
export function isConflict(error) {
  if (!error) return false;
  if (error.status === 428) return true;
  const data = error.data;
  return error.status === 409 && Boolean(data) && !data.errors && Boolean(data.page || data.site);
}

// Whether a save that was refused as stale had in fact already landed: the server's copy
// is exactly what was being sent. That happens when a save got there but its answer was
// lost on the way, and it was sent again. Nothing was overwritten, so it is not a conflict.
export function alreadySaved(error, data) {
  const held = error?.status === 409 && !error.data?.errors ? error.data?.page : null;
  return Boolean(held?.data) && isRevision(held.revision) && snapshot(held.data) === snapshot(data);
}

// The newest revision known for each page, by the page's id. Revisions only go up, so an
// answer that arrives late (an older list of pages, after a newer save) never takes one back.
export function createRevisions(site) {
  const pages = new Map();
  const book = {
    page: (id) => pages.get(id),
    learnPage(page) {
      if (!page || !isRevision(page.revision)) return;
      const known = pages.get(page.id);
      if (known === undefined || page.revision > known) pages.set(page.id, page.revision);
    },
    learn(next) {
      for (const page of next?.pages || []) book.learnPage(page);
    },
  };
  book.learn(site);
  return book;
}
