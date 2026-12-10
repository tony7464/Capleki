// Small helpers the website editor's dialogs share.

// The first message the server gave for one field of a form, if it gave one.
export function fieldError(error, key) {
  const found = error?.data?.errors?.[key];
  return found ? [].concat(found)[0] : undefined;
}

// Where the site is, as its owner would say it: "capleki.com/site/acme", or its own address.
export function addressOf(site) {
  return site.url.replace(/^https?:\/\//, "");
}
