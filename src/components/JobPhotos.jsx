import { useEffect, useRef, useState } from "react";
import { useAuth } from "../context/useAuth";
import { useSavedAsync } from "../hooks";
import { uploadMode } from "../utils/directUpload";
import { KIND_LABELS, PHOTO_KINDS, photoSrc } from "../utils/jobPhotos";
import { useOnline } from "../utils/online";
import { waitingWords } from "../utils/photoOutbox";
import { savedCopyWords } from "../utils/savedCopies";
import LoadError from "./LoadError";
import Loading from "./Loading";
import PhotoButtons from "./photos/PhotoButtons";
import PhotoLightbox from "./photos/PhotoLightbox";
import { FailedPhotos, PreparingPhotoTile, WaitingPhotoTile } from "./photos/WaitingPhotos";
import { useJobPhotoOutbox } from "./photos/useJobPhotoOutbox";
import { Card } from "./ui/Card";
import { Alert } from "./ui/Feedback";
import { cx } from "./ui/styles";

const FILTERS = [["all", "All"], ...PHOTO_KINDS];

// A job's photos: take or choose photos, label them Before / After / Progress / Issue,
// and look through them. reloadKey: bump to fetch again (after the job chat changed a photo, say).
// onChange(photos, enabled) after every load or change (enabled: photo storage is on);
// onPhotosChanged() after this card changes them.
// A new photo goes through the outbox: it is saved on the phone first, shows at once as
// "Sending", and is sent exactly once when there is signal, also after a reload or with the
// app closed in between (see photos/useJobPhotoOutbox.js). With no signal the card shows
// the last list the phone saw, marked as a saved copy, and photos can still be added.
export default function JobPhotos({ jobId, reloadKey = 0, defaultKind = "progress", onChange, onPhotosChanged }) {
  const { user } = useAuth();
  const online = useOnline();
  const { data, setData, error, savedAt } = useSavedAsync(`/api/jobs/${jobId}/photos`, reloadKey);
  const [kind, setKind] = useState(defaultKind);
  const [filter, setFilter] = useState("all");
  const [open, setOpen] = useState(null);
  const photos = data?.photos;
  const uploads = useJobPhotoOutbox(jobId, {
    // Straight to storage when the server offers it; the files never pass through the API.
    mode: uploadMode(data) === "direct" ? "direct" : "form",
    photos,
    onSent(photo) {
      // A whole new list (not a change to the old one), so the phone's saved copy has it too.
      if (data && !data.photos.some((item) => item.id === photo.id)) setData({ ...data, photos: [...data.photos, photo] });
      onPhotosChanged?.();
    },
  });

  const onChangeRef = useRef(onChange);
  useEffect(() => {
    onChangeRef.current = onChange;
  });
  const enabled = data?.enabled;
  useEffect(() => {
    if (photos) onChangeRef.current?.(photos, enabled);
  }, [photos, enabled]);

  // Sent photos leave these lists and appear in the grid as real photos.
  const failed = uploads.tiles.filter((tile) => tile.status === "failed");
  const going = uploads.tiles.filter((tile) => tile.status !== "failed");
  const pending = [...uploads.tiles, ...uploads.preparing];
  const waiting = waitingWords(uploads.tiles, { online });
  // A saved copy's pictures cannot be fetched with no signal (their addresses are on the
  // internet and run out after an hour), so only how many there are is shown.
  const offlineCopy = savedAt !== null;

  function replace(photo) {
    setData((current) => ({ ...current, photos: current.photos.map((item) => (item.id === photo.id ? photo : item)) }));
    onPhotosChanged?.();
  }

  function drop(photoId) {
    setData((current) => ({ ...current, photos: current.photos.filter((item) => item.id !== photoId) }));
    onPhotosChanged?.();
  }

  if (error) {
    return (
      <Card title="Photos">
        <LoadError error={error} />
      </Card>
    );
  }
  if (!data) {
    return (
      <Card title="Photos">
        <Loading label="Loading photos…" />
      </Card>
    );
  }

  const counts = Object.fromEntries(PHOTO_KINDS.map(([value]) => [value, photos.filter((p) => p.kind === value).length]));
  const listed = offlineCopy ? [] : photos;
  const shown = filter === "all" ? listed : listed.filter((photo) => photo.kind === filter);
  const room = data.max_photos - photos.length - pending.length;

  return (
    <Card title="Photos" description="Before and after shots, progress, and anything the owner should see.">
      {data.enabled ? (
        <div className="space-y-3">
          <fieldset>
            <legend className="mb-1.5 text-sm font-medium text-fg">New photos are</legend>
            <div className="flex flex-wrap gap-1.5 pointer-coarse:gap-2">
              {PHOTO_KINDS.map(([value, label]) => (
                <label
                  key={value}
                  className={cx(
                    "inline-flex cursor-pointer items-center rounded-full border px-3 py-1 text-sm font-medium transition-colors has-focus-visible:ring-4 has-focus-visible:ring-ring pointer-coarse:min-h-11 pointer-coarse:px-4",
                    kind === value
                      ? "border-primary bg-primary-soft text-primary-soft-fg"
                      : "border-border text-muted hover:bg-surface-2 hover:text-fg",
                  )}
                >
                  <input
                    type="radio"
                    name={`photo-kind-${jobId}`}
                    value={value}
                    checked={kind === value}
                    onChange={() => setKind(value)}
                    className="sr-only"
                  />
                  {label}
                </label>
              ))}
            </div>
          </fieldset>
          <PhotoButtons onFiles={(files) => uploads.add(files.slice(0, Math.max(0, room)), { kind })} disabled={room <= 0} />
          {room <= 0 && <p className="text-xs text-muted">This job has the most photos it can hold ({data.max_photos}).</p>}
          {uploads.notice && <Alert tone="warning">{uploads.notice}</Alert>}
          {waiting && <p role="status" className="text-sm text-muted">{waiting}</p>}
          {uploads.unsaved && (
            <p role="alert" className="text-sm font-medium text-warning">
              Not saved on this device. Keep this page open until it sends.
            </p>
          )}
        </div>
      ) : (
        <Alert tone="info">Photo storage is not set up yet, so photos cannot be added. Ask the business owner.</Alert>
      )}

      {offlineCopy && (
        <p role="status" className="mt-4 rounded-lg bg-warning-soft px-3 py-2.5 text-sm text-warning-soft-fg">
          {savedCopyWords(savedAt, { timeZone: user?.timezone, online })}{" "}
          {photos.length === 0
            ? "No photos were on this job then."
            : `${photos.length === 1 ? "1 photo is" : `${photos.length} photos are`} on this job. ${photos.length === 1 ? "It shows" : "They show"} when you are back online.`}
        </p>
      )}

      <FailedPhotos tiles={failed} onRetry={uploads.retry} onRemove={uploads.remove} />

      {!offlineCopy && photos.length > 0 && (
        <div className="mt-5 flex flex-wrap gap-1.5 pointer-coarse:gap-2" role="group" aria-label="Show photos">
          {FILTERS.map(([value, label]) => {
            const count = value === "all" ? photos.length : counts[value];
            if (value !== "all" && !count) return null;
            return (
              <button
                key={value}
                type="button"
                aria-pressed={filter === value}
                onClick={() => setFilter(value)}
                className={cx(
                  "rounded-lg px-2.5 py-1 text-xs font-medium pointer-coarse:min-h-11 pointer-coarse:px-3.5 pointer-coarse:text-sm",
                  filter === value ? "bg-surface-3 text-fg" : "text-muted hover:bg-surface-2 hover:text-fg",
                )}
              >
                {label} <span className="tabular-nums text-muted">{count}</span>
              </button>
            );
          })}
        </div>
      )}

      {shown.length === 0 && going.length === 0 && uploads.preparing.length === 0 ? (
        !offlineCopy &&
        failed.length === 0 && (
          <p className="mt-4 rounded-lg bg-surface-2 px-3 py-4 text-center text-sm text-muted">
            {photos.length === 0 ? "No photos yet." : `No ${KIND_LABELS[filter].toLowerCase()} photos.`}
          </p>
        )
      ) : (
        <ul className="mt-3 grid grid-cols-3 gap-2 sm:grid-cols-4">
          {shown.map((photo, index) => (
            <li key={photo.id}>
              <button
                type="button"
                onClick={() => setOpen(index)}
                className="relative block aspect-square w-full overflow-hidden rounded-lg border border-border bg-surface-2 transition hover:opacity-90"
                aria-label={`Open ${KIND_LABELS[photo.kind].toLowerCase()} photo ${index + 1}${photo.caption ? `: ${photo.caption}` : ""}`}
              >
                <img src={photoSrc(photo, "thumb")} alt="" loading="lazy" className="h-full w-full object-cover" />
                {/* A dark label reads on light and dark photos alike. */}
                <span className="absolute bottom-1 left-1 rounded-full bg-black/70 px-2 py-0.5 text-[11px] font-medium text-white">
                  {KIND_LABELS[photo.kind]}
                </span>
              </button>
            </li>
          ))}
          {going.map((tile) => (
            <li key={tile.item.id}>
              <WaitingPhotoTile tile={tile} onRemove={uploads.remove} />
            </li>
          ))}
          {uploads.preparing.map((entry) => (
            <li key={entry.key}>
              <PreparingPhotoTile entry={entry} onDismiss={uploads.dismiss} />
            </li>
          ))}
        </ul>
      )}

      {open !== null && shown[open] && (
        <PhotoLightbox
          photos={shown}
          index={open}
          onIndex={setOpen}
          onClose={() => setOpen(null)}
          onChanged={replace}
          onDeleted={drop}
        />
      )}
    </Card>
  );
}
