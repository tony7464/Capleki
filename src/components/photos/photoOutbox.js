// Job photos in the app's outbox: how a waiting photo is sent, and how far each one has got.
// Loaded with the app (see AppShell.jsx), so photos left over from before a reload, or taken
// with no signal, go out by themselves with no job page open.
import { api, apiUpload } from "../../api";
import { registerSender } from "../../hooks";
import { putBlob } from "../../utils/directUpload";
import {
  OUTBOX_PHOTOS_FULL,
  OUTBOX_PHOTO_MAX_BYTES,
  OUTBOX_PHOTO_MAX_ITEMS,
  OUTBOX_PHOTO_TIMEOUT_MS,
} from "../../utils/outbox";
import { PHOTO_KIND, createPhotoSender, createProgressStore } from "../../utils/photoOutbox";

// id -> percent sent, for photos going straight to storage.
export const photoProgress = createProgressStore();

registerSender(
  PHOTO_KIND,
  createPhotoSender({
    api,
    upload: apiUpload,
    put: putBlob,
    // One tab sends a photo at a time, where the browser can say so.
    locks: globalThis.navigator?.locks || null,
    onProgress: photoProgress.set,
  }),
  {
    timeoutMs: OUTBOX_PHOTO_TIMEOUT_MS,
    maxItems: OUTBOX_PHOTO_MAX_ITEMS,
    maxBytes: OUTBOX_PHOTO_MAX_BYTES,
    full: OUTBOX_PHOTOS_FULL,
    // One refused photo does not hold back the others.
    failedBlocks: false,
  },
);
