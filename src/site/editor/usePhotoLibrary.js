import { useCallback, useEffect, useMemo, useState } from "react";
import { api } from "../../api";

// The site's own photos in the editor, and the question "which photo?" a block or a setting
// is waiting on. open: the Photos dialog is open. flush: saves what is waiting (useAutosave).
export function usePhotoLibrary({ open, flush }) {
  // The site's own photos, null until they are known. And the question "which photo?" a block or a
  // setting is waiting on: { several, answer }.
  const [library, setLibrary] = useState(null);
  const [picking, setPicking] = useState(null);
  // Counts up to ask for the site's photos again, after a load that failed.
  const [libraryRound, setLibraryRound] = useState(0);
  useEffect(() => {
    let cancelled = false;
    api("/api/site/images")
      .then((data) => !cancelled && setLibrary({ images: data.images, max: data.max_images, enabled: data.enabled }))
      .catch(() => !cancelled && setLibrary((current) => (current && !current.failed ? current : { failed: true })));
    return () => {
      cancelled = true;
    };
  }, [libraryRound]);

  // Ask the owner for a photo (or several) from the site's photos. Answers their ids, or null.
  const choose = useCallback(
    ({ several = false } = {}) =>
      new Promise((answer) => {
        setPicking((current) => {
          // One question at a time: the one before goes unanswered.
          current?.answer(null);
          return { several, answer };
        });
      }),
    [],
  );
  const photos = useMemo(() => ({ images: library?.images || [], choose }), [library, choose]);
  const changeLibrary = useCallback((change) => setLibrary((current) => ({ ...current, images: change(current.images) })), []);

  // Where each photo is used changes as pages are saved, so it is asked for again whenever
  // the site's photos are opened (once what is waiting has been saved): the "in use" mark
  // and the warning before a delete are then about the pages as they are now.
  const photosOpen = open || Boolean(picking);
  useEffect(() => {
    if (!photosOpen) return undefined;
    let cancelled = false;
    flush()
      .then(() => api("/api/site/images"))
      .then((data) => {
        if (cancelled) return;
        const used = new Map(data.images.map((image) => [image.id, image.used_on]));
        // Only where they are used: photos added or deleted here meanwhile stay as they are.
        setLibrary((current) => current && { ...current, images: current.images.map((image) => (used.has(image.id) ? { ...image, used_on: used.get(image.id) } : image)) });
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [photosOpen, flush]);

  // The owner's answer to "which photo?": their ids, or null when they closed it.
  const answer = useCallback(
    (ids) => {
      picking.answer(ids);
      setPicking(null);
    },
    [picking],
  );

  // Try again after a load that failed.
  const retry = useCallback(() => {
    setLibrary(null);
    setLibraryRound((value) => value + 1);
  }, []);

  return { library, ready: Boolean(library && !library.failed), picking, photos, changeLibrary, answer, retry };
}
