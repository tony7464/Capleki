// The app's public pages other than the home page, and what each says about itself to
// search engines and link previews. Used twice: the build writes each one a copy of
// index.html with this head (vite.config.js), since link previews run no script; and the
// page sets the same in the browser as a visitor moves around (LandingPage, App).
// Plain JavaScript with no imports, so the build config can read it too.

export const SITE_ORIGIN = "https://capleki.com";

export const PUBLIC_PAGES = {
  "/pricing": { title: "Pricing: Capleki" },
  "/terms": { title: "Terms of Service: Capleki" },
  "/privacy": { title: "Privacy Policy: Capleki" },
  "/sms-consent": { title: "SMS Consent: Capleki" },
};

function escapeAttribute(text) {
  return String(text).replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

// index.html with the head of the page at path: its own title, canonical address, and
// og:url and og:title. Anything else in the head is left as it is. null for a path that
// is not one of PUBLIC_PAGES.
export function pageHeadHtml(html, path) {
  const page = PUBLIC_PAGES[path];
  if (!page) return null;
  const url = escapeAttribute(`${SITE_ORIGIN}${path}`);
  const title = escapeAttribute(page.title);
  return html
    .replace(/<title>[^<]*<\/title>/, `<title>${title}</title>`)
    .replace(/(<link rel="canonical" href=")[^"]*(")/, `$1${url}$2`)
    .replace(/(<meta property="og:url" content=")[^"]*(")/, `$1${url}$2`)
    .replace(/(<meta property="og:title" content=")[^"]*(")/, `$1${title}$2`);
}

// In the browser: point the canonical address and og:url at the page shown (path), and
// answer a function that puts back what was there. doc: the page's document.
export function applyPageHead(doc, path) {
  const url = `${SITE_ORIGIN}${PUBLIC_PAGES[path] ? path : "/"}`;
  const tags = [
    [doc.querySelector('link[rel="canonical"]'), "href"],
    [doc.querySelector('meta[property="og:url"]'), "content"],
  ].filter(([tag]) => tag);
  const before = tags.map(([tag, name]) => tag.getAttribute(name));
  for (const [tag, name] of tags) tag.setAttribute(name, url);
  return () => tags.forEach(([tag, name], index) => tag.setAttribute(name, before[index]));
}
