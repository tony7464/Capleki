import { useEffect } from "react";
import { KIND_LABELS } from "../../utils/jobPhotos";
import { Button } from "../ui/Button";
import { Spinner } from "../ui/Feedback";
import { AlertIcon, XIcon } from "../ui/Icons";

// Addresses for pictures kept on the phone: one per picture, shared by every tile that
// shows it, and given back to the browser a moment after the last tile showing it is gone.
const blobUrls = new WeakMap(); // blob -> { url, users }
const LET_GO_MS = 1000;

function urlFor(blob) {
  let entry = blobUrls.get(blob);
  if (!entry) {
    entry = { url: URL.createObjectURL(blob), users: 0 };
    blobUrls.set(blob, entry);
  }
  return entry;
}

// An address for a picture kept on the phone, for as long as it is on screen.
function useBlobUrl(blob) {
  useEffect(() => {
    if (!blob) return undefined;
    const entry = urlFor(blob);
    entry.users += 1;
    return () => {
      entry.users -= 1;
      // One-shot, and only if nothing took the picture up again meanwhile.
      setTimeout(() => {
        if (entry.users > 0 || blobUrls.get(blob) !== entry) return;
        blobUrls.delete(blob);
        URL.revokeObjectURL(entry.url);
      }, LET_GO_MS);
    };
  }, [blob]);
  return blob && typeof URL.createObjectURL === "function" ? urlFor(blob).url : null;
}

function Picture({ item, className }) {
  const url = useBlobUrl(item.payload.thumb || item.payload.blob);
  return url ? <img src={url} alt="" className={className} /> : null;
}

// A photo that is saved on the phone and on its way: the picture, with "Sending" or
// "Waiting for signal" on it, how much has gone when that is known, and a way to take it
// back while it is not being sent this moment. Its label (Before, After, ...) shows in
// the top corner, so it is clear what it will be saved as.
export function WaitingPhotoTile({ tile, onRemove }) {
  const { item, status, label, percent } = tile;
  const kind = KIND_LABELS[tile.kind] || null;
  return (
    <div className="relative aspect-square overflow-hidden rounded-lg border border-border bg-surface-2">
      <Picture item={item} className="h-full w-full object-cover opacity-70" />
      {kind && (
        <span className="absolute left-1 top-1 rounded-full bg-black/70 px-2 py-0.5 text-[11px] font-medium text-white">
          {kind}
          <span className="sr-only"> photo.</span>
        </span>
      )}
      <span role="status" className="absolute inset-x-1 bottom-1 flex items-center justify-center gap-1 rounded-full bg-black/70 px-2 py-0.5 text-center text-[11px] font-medium leading-tight text-white">
        {status === "sending" && <Spinner className="h-3 w-3 shrink-0 text-white motion-reduce:animate-none" />}
        <span>
          {label}
          {percent !== null && <span className="tabular-nums"> {percent}%</span>}
        </span>
      </span>
      {percent !== null && (
        <span
          role="progressbar"
          aria-label="Upload progress"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={percent}
          className="absolute inset-x-0 bottom-0 h-1 bg-surface/70"
        >
          <span className="block h-full bg-primary transition-[width] duration-200 motion-reduce:transition-none" style={{ width: `${percent}%` }} />
        </span>
      )}
      {tile.canRemove && (
        <button
          type="button"
          onClick={() => onRemove(item.id)}
          aria-label="Remove photo. It will not be sent."
          className="absolute right-0 top-0 flex h-11 w-11 items-start justify-end p-1"
        >
          <span className="flex h-7 w-7 items-center justify-center rounded-full bg-black/60 text-white">
            <XIcon className="h-4 w-4" />
          </span>
        </button>
      )}
    </div>
  );
}

// A photo being made smaller before it is kept, or one that could not be opened.
export function PreparingPhotoTile({ entry, onDismiss }) {
  if (!entry.error) {
    return (
      <div role="status" className="flex aspect-square flex-col items-center justify-center gap-1 rounded-lg border border-border bg-surface-2 text-[11px] font-medium text-muted">
        <Spinner className="h-5 w-5 motion-reduce:animate-none" />
        Getting ready
      </div>
    );
  }
  return (
    <div role="alert" className="relative flex aspect-square flex-col items-center justify-center gap-1 rounded-lg border border-danger bg-surface-2 p-1.5 text-center">
      <AlertIcon className="h-4 w-4 text-danger" />
      <span className="line-clamp-4 text-[11px] font-medium leading-tight text-danger">{entry.error}</span>
      <button type="button" onClick={() => onDismiss(entry.key)} aria-label="Dismiss" className="absolute right-0 top-0 flex h-11 w-11 items-start justify-end p-1">
        <span className="flex h-7 w-7 items-center justify-center rounded-full bg-black/60 text-white">
          <XIcon className="h-4 w-4" />
        </span>
      </button>
    </div>
  );
}

// Photos the server refused, each with why (its own words) and what to do about it.
export function FailedPhotos({ tiles, onRetry, onRemove }) {
  if (!tiles.length) return null;
  return (
    <ul className="mt-3 space-y-2" aria-label="Photos that were not sent">
      {tiles.map(({ item, error, kind }) => (
        <li key={item.id} role="alert" className="flex flex-wrap items-center gap-3 rounded-lg border border-danger/40 bg-danger-soft px-3 py-2.5">
          <span className="h-14 w-14 shrink-0 overflow-hidden rounded-md bg-surface-2">
            <Picture item={item} className="h-full w-full object-cover" />
          </span>
          <p className="min-w-0 flex-1 basis-40 text-sm text-danger-soft-fg">
            <span className="font-semibold">Not sent.</span> {KIND_LABELS[kind] ? `${KIND_LABELS[kind]} photo. ` : ""}{error}
          </p>
          <span className="flex gap-2">
            <Button variant="secondary" className="h-11" onClick={() => onRetry(item.id)}>Retry</Button>
            <Button variant="ghost" className="h-11" onClick={() => onRemove(item.id)}>Remove</Button>
          </span>
        </li>
      ))}
    </ul>
  );
}
