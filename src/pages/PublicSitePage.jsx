import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { api, apiUrl } from "../api";
import Loading from "../components/Loading";
import { pageTitle } from "../site/seo";
import { movedTo } from "../site/siteHistory";
import SiteView from "../site/SiteView";

// A business's website as visitors see it: /site/<site> is the home page and
// /site/<site>/<page> the others. preview: the owner's drafts, before publishing.
// host: the site's name when this is the business's own web address (utils/siteHost.js),
// where the home page is / and the others /<page>.
// missing: an address the site cannot have a page at (deeper than /<page>), so none is asked for.
export default function PublicSitePage({ preview = false, host = null, missing = false }) {
  const params = useParams();
  const slug = host || params.slug;
  const page = params.page || "";
  const path = preview
    ? `/api/site/preview${page ? `?page=${encodeURIComponent(page)}` : ""}`
    : `/api/public/sites/${encodeURIComponent(slug)}${page ? `?page=${encodeURIComponent(page)}` : ""}`;
  // What was loaded, kept with the address it is for, so one page never shows under another's address.
  const [loaded, setLoaded] = useState(null);
  // Counts up to ask again after a load that failed (Try again).
  const [tries, setTries] = useState(0);
  const navigate = useNavigate();
  // This page's own path in the app, to tell a move from an answer that leads back here.
  const here = `/site/${slug}${page ? `/${page}` : ""}`;

  useEffect(() => {
    if (missing) return undefined;
    let cancelled = false;
    api(path, { skipAuth: !preview })
      .then((data) => !cancelled && setLoaded({ path, data }))
      .catch((error) => {
        if (cancelled) return;
        // The site has moved to a new address: go there, to the same page. The old address
        // is left out of the browser's history, so Back does not bounce off it.
        const moved = preview || host ? null : movedTo(error);
        if (moved && moved !== here) navigate(moved, { replace: true });
        else setLoaded({ path, error });
      });
    return () => {
      cancelled = true;
    };
  }, [path, preview, host, missing, here, navigate, tries]);

  const current = missing ? { path, error: { status: 404 } } : loaded?.path === path ? loaded : null;
  const data = current?.data;

  useEffect(() => {
    if (!data) return undefined;
    const before = document.title;
    // The same as the server writes: the page's own search title when the owner wrote one,
    // else the page's name beside the business's, each only if there is one.
    document.title = pageTitle({ data: data.page.data, name: data.site.name, pageTitle: data.page.title, home: !data.page.slug });
    // The page's own address and words for search engines, in place of the app's. The
    // server writes the same into the page it sends first (routes/site_pages.py); this
    // keeps them right as a visitor goes from page to page.
    const canonical = preview ? null : document.querySelector('link[rel="canonical"]');
    const home = canonical?.getAttribute("href");
    const address = data.site.url || `${window.location.origin}/site/${data.site.slug}`;
    canonical?.setAttribute("href", data.page.slug ? `${address}/${data.page.slug}` : address);
    const about = preview ? null : document.querySelector('meta[name="description"]');
    const words = about?.getAttribute("content");
    if (data.page.description) about?.setAttribute("content", data.page.description);
    // The business's icon in the browser tab, in place of the app's.
    const icon = preview ? null : document.querySelector('link[rel="icon"]');
    const appIcon = icon?.getAttribute("href");
    icon?.setAttribute("href", apiUrl(`/api/public/sites/${data.site.slug}/icon.png`));
    return () => {
      document.title = before;
      if (home) canonical.setAttribute("href", home);
      if (words) about.setAttribute("content", words);
      if (appIcon) icon.setAttribute("href", appIcon);
    };
  }, [data, preview]);

  if (!current) return <Loading label="Loading…" />;
  if (current.error) {
    const gone = current.error.status === 404;
    // The site's home page: / on its own address, else /site/<site>. None when that is this very page.
    const home = host ? "/" : `/site/${slug}`;
    const showHome = gone && !preview && (page || missing);
    // Plain colors: this page stands in for a business's website, not the app.
    return (
      <main className="min-h-dvh bg-white px-4 py-24 text-center text-slate-900">
        <div className="mx-auto max-w-md">
          <h1 className="text-2xl font-bold">{gone ? "This page is not here" : "This page could not be loaded"}</h1>
          <p className="mt-2 text-sm text-slate-600">
            {gone ? "The website may have been taken down, or the address may be mistyped." : "Check your connection, then try again."}
          </p>
          <div className="mt-6 flex flex-wrap justify-center gap-3">
            {!gone && (
              <button
                type="button"
                onClick={() => {
                  setLoaded(null);
                  setTries((value) => value + 1);
                }}
                className="inline-flex min-h-11 items-center rounded-xl bg-slate-900 px-5 text-sm font-semibold text-white"
              >
                Try again
              </button>
            )}
            {showHome && (
              <Link to={home} className="inline-flex min-h-11 items-center rounded-xl border border-slate-300 px-5 text-sm font-semibold text-slate-900">
                Go to the home page
              </Link>
            )}
            {preview && (
              <Link to="/website" className="inline-flex min-h-11 items-center text-sm font-semibold text-slate-900 underline">
                Back to the editor
              </Link>
            )}
          </div>
        </div>
      </main>
    );
  }

  // In a preview the pages are the owner's drafts, so its links stay inside the preview.
  // On the business's own address the pages are at the top: / and /<page>.
  const site = preview ? { ...data.site, base: "/website/preview" } : host ? { ...data.site, base: "" } : data.site;
  return (
    <>
      {preview && (
        <div className="flex flex-wrap items-center justify-between gap-3 bg-warning-soft px-4 py-2 text-sm text-warning-soft-fg">
          <span>This is a preview of your drafts. Visitors see the published site.</span>
          <Link to="/website" className="font-semibold underline">
            Back to the editor
          </Link>
        </div>
      )}
      <SiteView site={site} page={data.page} preview={preview} />
    </>
  );
}
