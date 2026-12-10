import { useEffect, useState } from "react";
import { api } from "../api";
import ErrorMessage from "../components/ErrorMessage";
import Loading from "../components/Loading";
import { Button } from "../components/ui/Button";
import { Modal } from "../components/ui/Modal";
import { publicationLine, publishedWhen } from "./siteHistory";

// The website's history: the pages waiting to be removed at Publish, each with Undo, and
// the publishes that are kept, each with Restore. Restoring fills the drafts and publishes
// nothing, so it asks first: the drafts as they are now are replaced.
//
// saveFirst: saves the editor's unsaved edits, and answers whether that worked.
// onSite: given the site as it is after an undo. onRestored: given the site and the
// publish's number after a restore.
export default function HistoryPanel({ site, lookOnly, saveFirst, onSite, onRestored, onClose }) {
  const [publications, setPublications] = useState(null);
  const [asking, setAsking] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  useEffect(() => {
    let cancelled = false;
    api("/api/site/publications")
      .then((data) => !cancelled && setPublications(data.publications))
      .catch((err) => {
        if (cancelled) return;
        setPublications([]);
        setError(err);
      });
    return () => {
      cancelled = true;
    };
  }, [site.published_at]);

  async function run(action) {
    setBusy(true);
    setError(null);
    try {
      await action();
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  }

  const undo = (page) => run(async () => onSite((await api(`/api/site/pages/${page.id}/restore`, { method: "POST" })).site));

  const restore = (publication) =>
    run(async () => {
      // What is typed but not saved yet would otherwise land on top of the restored drafts.
      if (!(await saveFirst())) throw new Error("This page has changes that could not be saved. Sort that out first.");
      const restored = (await api(`/api/site/publications/${publication.number}/restore`, { method: "POST" })).site;
      setAsking(null);
      onRestored(restored, publication.number);
    });

  return (
    <Modal title="History" description="Go back to an earlier version of your site, or bring back a page you deleted." onClose={onClose} size="lg">
      <div className="space-y-6">
        {site.deleted_pages.length > 0 && (
          <section>
            <h3 className="text-sm font-semibold text-fg">Deleted pages</h3>
            <p className="mt-0.5 text-sm text-muted">These are removed for good the next time you publish. Until then you can bring them back.</p>
            <ul className="mt-2 divide-y divide-border rounded-xl border border-border">
              {site.deleted_pages.map((page) => (
                <li key={page.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
                  <span className="min-w-0 text-sm">
                    <s className="text-muted">{page.title}</s>
                    <span className="ml-2 text-xs text-muted">{page.published && site.published ? "Still on your live site" : "Not on your live site"}</span>
                  </span>
                  <Button variant="secondary" size="sm" onClick={() => undo(page)} disabled={busy || lookOnly}>Undo</Button>
                </li>
              ))}
            </ul>
          </section>
        )}
        <section>
          <h3 className="text-sm font-semibold text-fg">Published versions</h3>
          <p className="mt-0.5 text-sm text-muted">
            Restoring a version puts it back in the editor. Your live site does not change until you press Publish.
          </p>
          {publications === null ? (
            <Loading label="Loading the history…" />
          ) : publications.length === 0 ? (
            <p className="mt-2 text-sm text-muted">Nothing yet. Each time you publish, that version is kept here.</p>
          ) : (
            <ul className="mt-2 divide-y divide-border rounded-xl border border-border">
              {publications.map((publication) => (
                <li key={publication.number} className="px-3 py-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="min-w-0 text-sm">
                      <span className="font-medium text-fg">Version {publication.number}</span>
                      {publication.latest && <span className="ml-2 text-xs text-muted">The latest publish</span>}
                      <span className="block text-xs text-muted">
                        {[publishedWhen(publication.published_at), publicationLine(publication)].filter(Boolean).join(" · ")}
                      </span>
                    </span>
                    {asking !== publication.number && (
                      <Button variant="secondary" size="sm" onClick={() => setAsking(publication.number)} disabled={busy || lookOnly}>Restore</Button>
                    )}
                  </div>
                  {asking === publication.number && (
                    <div className="mt-2 rounded-lg bg-surface-2 p-3 text-sm">
                      <p className="text-fg">
                        Put version {publication.number} back in the editor? It replaces your drafts: the settings and every page become
                        what they were then, and pages added since are deleted (you can undo that here until you publish).
                      </p>
                      <div className="mt-2 flex flex-wrap gap-2">
                        <Button size="sm" onClick={() => restore(publication)} disabled={busy}>{busy ? "Restoring…" : "Restore this version"}</Button>
                        <Button variant="ghost" size="sm" onClick={() => setAsking(null)} disabled={busy}>Cancel</Button>
                      </div>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>
        <ErrorMessage error={error} />
      </div>
    </Modal>
  );
}
