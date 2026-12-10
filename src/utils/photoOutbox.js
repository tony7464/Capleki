// Job photos through the outbox (utils/outbox.js): a photo taken on a job is made smaller,
// saved on the phone, shown at once, and sent exactly once when there is signal.
// The network calls are passed in, so every step can be tested without a browser.
//
// Which way a photo travels, and why. The server offers two ways to add a photo and both
// now take the photo's client key, so both are exactly once:
// - "direct": ask the API for upload addresses, send the files straight to storage, then
//   ask the API to confirm. This is what production offers, and what the outbox uses there.
//   The API runs as one process with a few threads; a photo crawling through it on a weak
//   signal would hold one of those for minutes. Sent this way the API only ever sees two
//   small requests.
// - "form": the file goes through the API in one request. Used where the server has no
//   direct uploads (local development), and as the fallback when the server says so.
// A retry always starts by asking the API again with the same key. If the earlier try had
// in fact been saved, the API answers with that photo and nothing is uploaded twice. If it
// had not finished, the API hands back the same upload (the same place on the job, fresh
// addresses), so a photo that takes many tries on a weak signal still counts once toward
// the job's limit.
import { startBody } from "./directUpload.js";

export const PHOTO_KIND = "photo";

// After this many tries that storage itself refused, stop trying and say so.
export const PHOTO_STORAGE_TRIES = 6;

// The outbox scope of one job's photos, for useOutboxItems and add.
export function photoScope(jobId) {
  return `job-photos:${jobId}`;
}

// What goes in the outbox for one prepared photo.
// shrunk: what shrinkPhoto gave ({ blob, thumb, width, height }).
// Returns { payload, bytes }: bytes is what it takes up on the phone.
export function photoPayload({ jobId, kind, caption = "", mode, shrunk, name = "" }) {
  const thumb = shrunk.thumb?.blob || null;
  return {
    payload: {
      jobId,
      kind,
      caption,
      mode: mode === "direct" ? "direct" : "form",
      blob: shrunk.blob,
      thumb,
      width: shrunk.width,
      height: shrunk.height,
      name,
    },
    bytes: shrunk.blob.size + (thumb ? thumb.size : 0),
  };
}

// An error the outbox reads as "no answer, try again later".
function tryLater(message) {
  return new Error(message);
}

// An error the outbox reads as refused: it stops trying and shows the words.
function refused(message) {
  const error = new Error(message);
  error.status = 400;
  return error;
}

// Makes the function that sends one photo item. Give it to registerSender.
// - api(path, options), upload(path, formData, options): as in api.js (both take signal).
// - put(target, blob, onProgress, signal): sends a file to storage (putBlob).
// - makeForm(): a new FormData.
// - locks: the browser's navigator.locks, when it has them. One photo is sent by one tab at
//   a time: a second tab that tries finds the lock taken and waits its turn (the server
//   would refuse the double anyway, but megabytes would have been sent for nothing).
// - onProgress(id, percent | null): how much of this item has been sent (direct only).
// The outbox hands the sender { signal, stillMine } (see createOutbox). A photo takes
// several steps, and the person may sign out, or someone else sign in, between two of
// them. So before every step the sender asks whether it was told to stop and whether the
// photo's owner is still the one signed in; if not it stops there with "no answer", and
// the photo stays on the phone for its owner. Without this, the rest of the steps would
// go out under the next person's login and the photo would be saved as theirs.
// It resolves to the saved photo, or to { gone: true } when the photo was added before
// and deleted since (the server's 410), which is also the end of it.
export function createPhotoSender({ api, upload, put, makeForm = () => new FormData(), locks = null, onProgress = () => {} }) {
  // id -> { photoId, sent }: how far a direct upload got on this page, so a confirm whose
  // answer was lost is asked again without sending the files again.
  const progress = new Map();
  // Set once the server said it has no direct uploads.
  let formOnly = false;

  // Stop here unless this send may still go on (see above).
  function carryOn({ signal, stillMine }) {
    if (signal?.aborted || (typeof stillMine === "function" && !stillMine())) {
      throw tryLater("This photo was stopped. It is still saved on this device.");
    }
  }

  async function sendForm(item, ctx) {
    const { signal } = ctx;
    carryOn(ctx);
    const { jobId, kind, caption, blob } = item.payload;
    const form = makeForm();
    form.append("photo", blob, "photo.jpg");
    form.append("kind", kind);
    if (caption) form.append("caption", caption);
    form.append("client_key", item.id);
    return upload(`/api/jobs/${jobId}/photos`, form, { signal });
  }

  // again: whether a confirm that finds nothing may start the upload over (once).
  async function sendDirect(item, ctx, again = true) {
    const { signal } = ctx;
    const { jobId, kind, caption, blob, thumb, width, height, name } = item.payload;
    const base = `/api/jobs/${jobId}/photos`;
    let step = progress.get(item.id);
    carryOn(ctx);
    if (!step?.sent) {
      progress.delete(item.id);
      const source = { blob, thumb: thumb ? { blob: thumb } : null, width, height, name, fields: { kind, ...(caption ? { caption } : {}) } };
      const started = await api(`${base}/upload-url`, {
        method: "POST",
        body: { ...startBody(source), client_key: item.id },
        signal,
      });
      // Saved on an earlier try: nothing to upload.
      if (started.photo) return started.photo;
      step = { photoId: started.photo_id, sent: false };
      const parts = [[started.upload, blob]];
      if (started.thumb_upload && thumb) parts.push([started.thumb_upload, thumb]);
      const total = parts.reduce((sum, [, part]) => sum + part.size, 0);
      const sent = parts.map(() => 0);
      onProgress(item.id, 0);
      for (const [index, [target, part]] of parts.entries()) {
        carryOn(ctx);
        try {
          await put(target, part, (bytes) => {
            sent[index] = bytes;
            const all = sent.reduce((sum, value) => sum + value, 0);
            onProgress(item.id, total ? Math.max(0, Math.min(99, Math.floor((all / total) * 100))) : 0);
          }, signal);
        } catch (error) {
          // Storage said no, again and again: stop, and say so. Otherwise try again later
          // from the start (the addresses only last a few minutes).
          if (error?.refused && item.tries + 1 >= PHOTO_STORAGE_TRIES) {
            throw refused("Photo storage would not take this photo. Try again, or remove it.");
          }
          throw tryLater("The photo did not reach storage.");
        }
      }
      step.sent = true;
      progress.set(item.id, step);
    }
    try {
      carryOn(ctx);
      const photo = await api(`${base}/${step.photoId}/confirm`, { method: "POST", body: { client_key: item.id }, signal });
      progress.delete(item.id);
      return photo;
    } catch (error) {
      // The API answered and said no: this upload is over, the next try starts afresh.
      // No answer: the files are there, so only the confirm is asked again.
      if (error?.status) progress.delete(item.id);
      // Nothing at that address (the upload was cleared away, or the photo was saved and
      // then deleted), or the files are not all there: ask from the start, which settles
      // it. The key makes that safe. (Not when the person changed meanwhile: a 404 is also
      // what the server says to someone else confirming this person's upload.)
      if (again && (error?.status === 404 || error?.status === 409)) return sendDirect(item, ctx, false);
      throw error;
    }
  }

  async function send(item, ctx) {
    try {
      if (item.payload.mode === "direct" && !formOnly) {
        try {
          return await sendDirect(item, ctx);
        } catch (error) {
          // The server's own "direct uploads are off" (not a proxy's 503): use the form.
          if (error?.status !== 503 || !error.data?.errors?.photo) throw error;
          formOnly = true;
        }
      }
      return await sendForm(item, ctx);
    } catch (error) {
      if (error?.status === 410) return { gone: true };
      throw error;
    } finally {
      onProgress(item.id, null);
    }
  }

  return async function sendPhotoItem(item, { signal, stillMine } = {}) {
    const ctx = { signal, stillMine };
    if (typeof locks?.request !== "function") return send(item, ctx);
    return locks.request(`capleki-photo-${item.id}`, { ifAvailable: true }, (lock) => {
      if (!lock) throw tryLater("Another tab is sending this photo.");
      return send(item, ctx);
    });
  };
}

// How much of each photo has been sent, for the tiles: a tiny store.
// set(id, percent | null), get(id), subscribe(listener), getSnapshot() (a new Map only when
// something changed).
export function createProgressStore() {
  const listeners = new Set();
  let snapshot = new Map();
  return {
    set(id, percent) {
      if (percent === null ? !snapshot.has(id) : snapshot.get(id) === percent) return;
      const next = new Map(snapshot);
      if (percent === null) next.delete(id);
      else next.set(id, percent);
      snapshot = next;
      for (const listener of [...listeners]) listener();
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    getSnapshot: () => snapshot,
  };
}

// Outbox items still to show as tiles: photos whose saved copy is not in the job's list
// yet (the server gives a photo's client_key back to whoever added it).
export function waitingPhotos(items, photos) {
  if (!items?.length) return [];
  const arrived = new Set((photos || []).map((photo) => photo.client_key).filter(Boolean));
  return items.filter((item) => item.kind === PHOTO_KIND && !arrived.has(item.id));
}

// What one waiting photo's tile shows:
// { status: "sending" | "waiting" | "failed", label, error, percent, canRetry, canRemove }.
// - "Sending": on its way, or about to be.
// - "Waiting for signal": there is no connection, or a try got no answer and the next one
//   is waiting.
// - failed: the server refused it. error is why, in its own words, with Retry and Remove.
// A photo can be removed whenever it is not being sent this very moment.
// behindStuck: an earlier photo of the same job is itself waiting for signal. Photos of
// one job go one at a time, so this one cannot go either, and says so.
// kind is the photo's label ("before", "after", ...), for the tile to show.
export function photoTile(item, options = {}) {
  return { ...tileState(item, options), kind: item.payload?.kind || null };
}

function tileState(item, { online = true, percent = null, behindStuck = false } = {}) {
  if (item.state === "failed") {
    return { status: "failed", label: "Not sent", error: item.error || "This photo could not be sent.", percent: null, canRetry: true, canRemove: true };
  }
  if (item.state === "sending") {
    return { status: "sending", label: "Sending", error: null, percent: typeof percent === "number" ? percent : null, canRetry: false, canRemove: false };
  }
  const stuck = !online || item.tries > 0 || behindStuck;
  return {
    status: stuck ? "waiting" : "sending",
    label: stuck ? "Waiting for signal" : "Sending",
    error: null,
    percent: null,
    canRetry: false,
    canRemove: true,
  };
}

// The tiles of one job's waiting photos, in the order they were added: each is
// { item, ...photoTile }. progress: id -> percent sent (a Map), when known.
// A photo queued behind one that is waiting for signal waits for signal too.
export function photoTiles(items, { online = true, progress = null } = {}) {
  let stuckAhead = false;
  return (items || []).map((item) => {
    const tile = photoTile(item, { online, percent: progress?.get(item.id) ?? null, behindStuck: stuckAhead });
    // A refused photo holds nothing back (failedBlocks is false for photos).
    if (tile.status === "waiting") stuckAhead = true;
    return { item, ...tile };
  });
}

// One line under the photo buttons about what is still on the phone. "" when nothing is.
// "Still sending" only while every one of them is on its way: with no connection, or with
// one waiting for its next try, it says they send when there is signal.
export function waitingWords(tiles, { online = true } = {}) {
  const failed = tiles.filter((tile) => tile.status === "failed").length;
  const going = tiles.length - failed;
  const moving = online && !tiles.some((tile) => tile.status === "waiting");
  const parts = [];
  if (going) {
    const many = going === 1 ? "1 photo is" : `${going} photos are`;
    parts.push(
      moving
        ? `${many} saved on this device and still sending.`
        : `${many} saved on this device. ${going === 1 ? "It sends" : "They send"} when you have signal.`,
    );
  }
  if (failed) parts.push(failed === 1 ? "1 photo was not sent." : `${failed} photos were not sent.`);
  return parts.join(" ");
}
