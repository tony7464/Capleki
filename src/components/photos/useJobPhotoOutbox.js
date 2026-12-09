import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { getOutbox, useOutboxItems } from "../../hooks";
import { unsavedItems } from "../../utils/chat";
import { FULL_SIDE, THUMB_SIDE, PhotoError, shrinkPhoto } from "../../utils/images";
import { useOnline } from "../../utils/online";
import { PHOTO_KIND, photoPayload, photoScope, photoTiles, waitingPhotos } from "../../utils/photoOutbox";
import { photoProgress } from "./photoOutbox";

let nextKey = 0;

// One job's photos that are not on the server yet. Each picked photo is made smaller, saved
// on the phone (the outbox), shown at once, and sent exactly once when there is signal:
// also after a reload, with the app closed in between, or from another page of the app.
// - mode: "direct" or "form", how the server takes photos (see utils/photoOutbox.js).
// - photos: the job's saved photos, so one that has arrived is not shown twice.
// - onSent(photo): a photo of this job reached the server.
// Returns:
// - tiles: the waiting photos, each { item, status, label, error, percent, canRetry,
//   canRemove, kind } (see photoTile and photoTiles). item.payload.thumb or .blob is the picture.
// - preparing: photos being made smaller, or that could not be opened:
//   { key, name, error }. dismiss(key) takes a failed one away.
// - add(files, { kind }), retry(id), remove(id).
// - notice: why the last add was refused (the phone is full of waiting photos), or "".
// - unsaved: true when the phone could not keep one of them, so it is only safe while the
//   app stays open.
export function useJobPhotoOutbox(jobId, { mode, photos, onSent } = {}) {
  const scope = photoScope(jobId);
  const items = useOutboxItems(scope);
  const online = useOnline();
  const progress = useSyncExternalStore(photoProgress.subscribe, photoProgress.getSnapshot, photoProgress.getSnapshot);
  const [preparing, setPreparing] = useState([]);
  const [notice, setNotice] = useState("");
  const [settled, setSettled] = useState(() => new Set());
  const sentRef = useRef(onSent);
  const modeRef = useRef(mode);
  useEffect(() => {
    sentRef.current = onSent;
    modeRef.current = mode;
  });

  useEffect(
    () =>
      getOutbox().onSent((item, result) => {
        // A photo that was deleted meanwhile answers { gone: true }: nothing to show.
        if (item.scope === scope && result && result.id !== undefined) sentRef.current?.(result);
      }),
    [scope],
  );

  const tiles = useMemo(
    () => photoTiles(waitingPhotos(items, photos), { online, progress }),
    [items, photos, online, progress],
  );
  const unsaved = unsavedItems(items, settled).length > 0;

  async function add(files, { kind }) {
    const picked = [...files].map((file) => ({ key: `prepare-${(nextKey += 1)}`, file, name: file.name, error: null }));
    setNotice("");
    setPreparing((current) => [...current, ...picked.map(({ key, name }) => ({ key, name, error: null }))]);
    const drop = (key) => setPreparing((current) => current.filter((entry) => entry.key !== key));
    let full = "";
    for (const { key, file, name } of picked) {
      if (full) {
        drop(key);
        continue;
      }
      try {
        const direct = modeRef.current === "direct";
        // Direct uploads keep a larger photo and bring their own small copy for grids.
        const shrunk = await shrinkPhoto(file, direct ? { maxSide: FULL_SIDE, thumbSide: THUMB_SIDE } : undefined);
        // The tile draws the picture from what is saved, not from this.
        if (shrunk.previewUrl) URL.revokeObjectURL(shrunk.previewUrl);
        const { payload, bytes } = photoPayload({ jobId, kind, mode: direct ? "direct" : "form", shrunk, name });
        const { item, error } = await getOutbox().add(PHOTO_KIND, payload, { scope, bytes });
        if (error) {
          full = error;
          setNotice(error);
        } else if (item) {
          setSettled((current) => new Set(current).add(item.id));
        }
        drop(key);
      } catch (error) {
        const words = error instanceof PhotoError ? error.message : "This photo could not be prepared.";
        setPreparing((current) => current.map((entry) => (entry.key === key ? { ...entry, error: words } : entry)));
      }
    }
  }

  return {
    tiles,
    preparing,
    notice,
    unsaved,
    add,
    retry: (id) => getOutbox().retry(id),
    remove: (id) => getOutbox().discard(id),
    dismiss: (key) => setPreparing((current) => current.filter((entry) => entry.key !== key)),
  };
}
