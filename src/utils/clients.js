// Clients and requests: small rules used by the clients pages, the requests pages, the
// public request form's settings, and the import page. Kept here so they can be tested
// without a browser.

export const COPY_FAILED = "Could not copy. Select the link and copy it.";

// Put text on the clipboard: "copied", or "failed" when the browser blocks it or has none.
export async function copyText(clipboard, text) {
  try {
    if (!clipboard?.writeText) return "failed";
    await clipboard.writeText(text);
    return "copied";
  } catch {
    return "failed";
  }
}

// How many clients or requests a list page shows (the server allows up to 50).
export const LIST_PAGE_SIZE = 50;

// The page number in an address's ?page=: 1 when it is missing or not a whole number above 0.
export function pageFromParams(params) {
  const raw = params.get("page");
  if (!raw || !/^\d+$/.test(raw)) return 1;
  const page = Number(raw);
  return page >= 1 ? page : 1;
}

// The address's search params with this page: page 1 leaves ?page= out.
export function withPage(params, page) {
  const next = new URLSearchParams(params);
  if (page > 1) next.set("page", String(page));
  else next.delete("page");
  return next;
}

// Where to go when a page came back empty (the last row on it was deleted, or an old link
// asked for ?page=40 of a 2-page list): straight to the last page that has rows, in one step.
// pages: the server's count of pages (0 when the list is empty).
export function lastPageWithRows(page, pages) {
  const last = Number.isInteger(pages) ? pages : page - 1;
  return Math.max(1, Math.min(page - 1, last));
}

// The clients a refused "Convert to client" offers instead (the server's 409 when the request
// looks like a client the business already has), or null for any other failure.
export function convertMatches(error) {
  const matches = error?.status === 409 ? error.data?.matches : null;
  return Array.isArray(matches) && matches.length ? matches : null;
}

// The file name in a Content-Disposition header (attachment; filename="clients.csv"), or
// fallback when there is none.
export function fileNameFrom(disposition, fallback) {
  const found = /filename="?([^";]+)"?/i.exec(String(disposition || ""));
  return found ? found[1].trim() : fallback;
}

// Save a downloaded file in the browser, as a link to it with "download" would. browser:
// { document, URL, setTimeout }, so it can be tested without one.
export function saveBlob(blob, name, browser = globalThis) {
  const url = browser.URL.createObjectURL(blob);
  const link = browser.document.createElement("a");
  link.href = url;
  link.download = name;
  browser.document.body.appendChild(link);
  link.click();
  link.remove();
  // Given back a moment later: some browsers start the save after click() returns.
  browser.setTimeout(() => browser.URL.revokeObjectURL(url), 10_000);
}
