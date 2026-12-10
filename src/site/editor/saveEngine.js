// The website editor's autosave, as plain JavaScript with no React, so it can be tested.
//
// Edits wait 1.2 s after the last change, then go to the server one at a time, in order,
// so an older save can never land on top of a newer one. Each save says which revision of
// the page it was made from. If the server holds a newer copy (409 or 428), saving stops
// for that page until the owner reloads. If the server cannot be reached, it tries again
// every 5 s.
//
// It is given:
// - send(pageId, data, revision): saves a page. Answers the saved page ({ id, revision }),
//   or fails with the server's error ({ status, data, message }).
// - clock: { setTimeout, clearTimeout }. Tests pass a fake one.
// - revisions: the newest revision known for each page (see createRevisions). The editor
//   shares it, because loading the site teaches it revisions too.
// - on: what to tell the editor. status ("saved", "unsaved", "saving", "retrying" (not
//   saved, and it will try again by itself) or "error"),
//   problem (words to show, or null), conflict (true or false), saved (a page's id).

import { alreadySaved, createRevisions, isConflict, snapshot } from "../saveConflict.js";
import { pageToSave } from "../siteUtils.js";

export const SAVE_AFTER = 1200;
export const TRY_AGAIN_AFTER = 5000;
// After the owner has left the editor: how many more tries, so about half a minute.
const TRIES_AFTER_LEAVING = 6;

const realClock = {
  setTimeout: (run, ms) => setTimeout(run, ms),
  clearTimeout: (id) => clearTimeout(id),
};

export function createSaveEngine({ send, clock = realClock, revisions = createRevisions(null), on = {} }) {
  const tell = (name, value) => on[name]?.(value);
  // Edits that are not saved yet: the newest for each page, by the page's id.
  const pending = new Map();
  // Edits the server refused because it holds a newer copy of their page, by the page's id.
  // They are kept, and not sent again, until the owner reloads.
  const held = new Map();
  let timer = null;
  // The page in the editor, and what the server holds for it (as text).
  let shown = null;
  let lastSaved = null;
  // The saves so far, one after another. sending: how many are on their way right now.
  // landed: how many got there.
  let saving = Promise.resolve(true);
  let sending = 0;
  let landed = 0;
  // Whether the owner has left the editor, and how many more times to try a save after that.
  let gone = false;
  let lastTries = TRIES_AFTER_LEAVING;

  function wait(ms) {
    clock.clearTimeout(timer);
    timer = clock.setTimeout(flush, ms);
  }

  // Save what is waiting. Answers whether everything is saved.
  function flush() {
    clock.clearTimeout(timer);
    saving = saving.then(async () => {
      let lost = false;
      let tried = false;
      const refused = held;
      // Until nothing is waiting: an edit made while a save was on its way is saved too,
      // so "saved" means there is nothing left to lose.
      while (pending.size) {
        const [pageId, data] = pending.entries().next().value;
        pending.delete(pageId);
        sending += 1;
        tried = true;
        tell("status", "saving");
        try {
          const saved = await send(pageId, data, revisions.page(pageId)).catch((error) => {
            // Refused as stale, but the server holds exactly this: an earlier try got there.
            if (alreadySaved(error, data)) return error.data.page;
            throw error;
          });
          revisions.learnPage(saved);
          landed += 1;
          if (pageId === shown) lastSaved = snapshot(data);
          tell("saved", pageId);
          tell("problem", null);
        } catch (error) {
          if (isConflict(error)) {
            // The server holds a newer copy of this page. Saving again would overwrite it, so
            // the edit (or a newer one already waiting) is set aside until the owner reloads.
            refused.set(pageId, pending.get(pageId) || data);
            pending.delete(pageId);
            tell("conflict", true);
            tell("problem", null);
            continue;
          }
          const why = error?.data?.errors?.data?.[0] || error?.message;
          tell("status", "error");
          if (error?.status === 403 || error?.status === 404) {
            // It can never be saved from here (someone who may only look, or the page is
            // gone): let it go and say so, instead of holding them on the page for good.
            lost = true;
            tell("problem", `Your last change was not saved. ${why}`);
            continue;
          }
          // Keep it to try again, unless something newer for that page is already waiting.
          if (!pending.has(pageId)) pending.set(pageId, data);
          tell("problem", `Your last changes are not saved. ${why}`);
          // The server could not be reached: try again shortly, and for half a minute more
          // if the owner has left the editor. A page the server refused waits for the owner
          // to change it.
          if (!error?.status || error.status >= 500) {
            if (gone) lastTries -= 1;
            if (!gone || lastTries > 0) {
              timer = clock.setTimeout(flush, TRY_AGAIN_AFTER);
              tell("status", "retrying");
            }
          }
          return false;
        } finally {
          sending -= 1;
        }
      }
      if (tried || refused.size) tell("status", lost || refused.size ? "error" : "saved");
      // Not everything is saved while an edit is set aside.
      return !refused.size;
    });
    return saving;
  }

  return {
    revisions,
    flush,

    // A page was loaded into the editor, with what the server holds for it.
    load(pageId, data) {
      shown = pageId;
      lastSaved = snapshot(data);
    },

    // The owner changed a page. Answers whether a save is now on its way.
    change(pageId, data) {
      // The editor reports when it tidies the data it was given. That is not a change to
      // save. While a save is on its way it may be a real one all the same: an undo back
      // to what the server held before that save. Then it is saved again.
      if (snapshot(data) === lastSaved && !pending.has(pageId) && !sending) return false;
      if (held.has(pageId)) {
        // Saving stopped for this page (a newer copy is on the server): keep the edit, send nothing.
        held.set(pageId, pageToSave(data));
        return false;
      }
      pending.set(pageId, pageToSave(data));
      tell("status", "unsaved");
      wait(SAVE_AFTER);
      return true;
    },

    // Drop a page's unsaved edit and let any save on its way finish: for a page about to be deleted.
    async discard(pageId) {
      pending.delete(pageId);
      await saving;
      pending.delete(pageId);
      held.delete(pageId);
      if (!held.size) tell("conflict", false);
      if (!pending.size && !held.size) {
        clock.clearTimeout(timer);
        tell("status", "saved");
        tell("problem", null);
      }
    },

    // Put back an edit taken out with discard (the delete did not happen), unless a newer one is waiting.
    restore(pageId, data) {
      if (!data || pending.has(pageId)) return;
      pending.set(pageId, data);
      tell("status", "unsaved");
      wait(SAVE_AFTER);
    },

    // After a conflict, once the server's copy is loaded: drop the edits that were set aside.
    dropHeld() {
      for (const id of held.keys()) pending.delete(id);
      held.clear();
      tell("conflict", false);
      tell("problem", null);
      tell("status", pending.size ? "unsaved" : "saved");
    },

    // The unsaved edit waiting for a page, if any.
    pendingFor: (pageId) => pending.get(pageId),
    // Whether leaving now could lose something: waiting, on its way, or set aside.
    unsaved: () => Boolean(pending.size || sending || held.size),
    // How many saves have got there so far.
    landed: () => landed,

    // The owner opened the editor, or left it. On leaving, what is waiting is saved, and a
    // save that cannot reach the server is tried for about half a minute more.
    enter() {
      gone = false;
    },
    leave() {
      flush();
      gone = true;
    },
  };
}
