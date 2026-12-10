// Where the outbox (utils/outbox.js) keeps what is waiting to be sent, so it is still there
// after a reload or after the app is closed. Every store has the same calls, all async, and
// none of them ever throws or rejects:
// - all(): every saved item, in no particular order. [] when they cannot be read.
// - read(): the same, but null when they cannot be read, so "nothing saved" and "could not
//   look" can be told apart.
// - get(id): one saved item, or null when it is not there or cannot be read.
// - put(item): save an item under item.id, replacing one already there. Resolves to true
//   when it is saved, false when it could not be.
// - remove(id): forget an item. Resolves to true when it is gone, false when that failed.
// Nothing here touches the browser until a store is made or opened.

// The database and the one table in it.
export const OUTBOX_DB = "capleki-outbox";
const TABLE = "items";

// How long (ms) the browser gets to open the database or finish one read or write before
// the call is given up on. Some browsers now and then never answer at all.
export const OUTBOX_STORE_WAIT_MS = 4000;

// A store that lives in memory only: for tests, and for browsers that have no IndexedDB or
// refuse it (some private windows). Items in it are lost on a reload.
export function memoryStore() {
  const saved = new Map();
  return {
    kind: "memory",
    async all() {
      return [...saved.values()];
    },
    async read() {
      return [...saved.values()];
    },
    async get(id) {
      return saved.get(id) ?? null;
    },
    async put(item) {
      saved.set(item.id, item);
      return true;
    },
    async remove(id) {
      saved.delete(id);
      return true;
    },
  };
}

// The browser's IndexedDB, or null where there is none or even asking for it fails.
export function browserIndexedDB(scope = globalThis) {
  try {
    return scope.indexedDB || null;
  } catch {
    return null;
  }
}

// A store on IndexedDB: one table keyed by id. Items are saved as they are, so a payload
// may hold Blobs (photos). The database is opened on first use and kept open. When the
// browser closes it under the app (phones do this to pages left in the background), it is
// opened again on the next call.
// - open(): resolves to true once the database is open, false if it cannot be opened.
// - all(), read(), get(id), put(item), remove(id): as described at the top of this file. When the
//   database cannot be opened, or a call fails or gets no answer within waitMs, they answer
//   [], null or false and nothing is thrown.
// - setTimer, clearTimer: one-shot timers for that time limit, for tests. Each is cleared
//   as soon as the browser answers.
export function idbStore({
  indexedDB = browserIndexedDB(),
  name = OUTBOX_DB,
  waitMs = OUTBOX_STORE_WAIT_MS,
  setTimer = setTimeout,
  clearTimer = clearTimeout,
} = {}) {
  let opening = null;

  // The work, or a rejection if it has not answered in time.
  function inTime(work) {
    return new Promise((resolve, reject) => {
      const timer = setTimer(() => {
        const error = new Error("IndexedDB did not answer");
        error.late = true;
        reject(error);
      }, waitMs);
      work.then(
        (value) => {
          clearTimer(timer);
          resolve(value);
        },
        (error) => {
          clearTimer(timer);
          reject(error);
        },
      );
    });
  }

  // Let go of a connection, so the next call opens a fresh one.
  function release(attempt, db) {
    if (opening === attempt) opening = null;
    try {
      db?.close();
    } catch {
      // Already closed.
    }
  }

  function connect() {
    if (opening) return opening;
    let givenUp = false;
    const attempt = inTime(
      new Promise((resolve, reject) => {
        if (!indexedDB) {
          reject(new Error("No IndexedDB here"));
          return;
        }
        const request = indexedDB.open(name, 1);
        request.onupgradeneeded = () => {
          const db = request.result;
          if (!db.objectStoreNames.contains(TABLE)) db.createObjectStore(TABLE, { keyPath: "id" });
        };
        request.onsuccess = () => {
          const db = request.result;
          // It opened after all, but too late: nobody is waiting for this one.
          if (givenUp) {
            release(null, db);
            return;
          }
          // Another tab wants to upgrade or delete the database, or the browser closed it
          // by itself: let go, and open again on the next call.
          db.onversionchange = () => release(attempt, db);
          db.onclose = () => release(attempt, null);
          resolve(db);
        };
        request.onerror = () => reject(request.error || new Error("IndexedDB would not open"));
        request.onblocked = () => reject(new Error("IndexedDB is blocked"));
      }),
    );
    opening = attempt;
    // A failed open is tried again on the next call.
    attempt.catch(() => {
      givenUp = true;
      if (opening === attempt) opening = null;
    });
    return attempt;
  }

  // Run one request on the table and wait until the browser has really written it (the
  // whole transaction is done), not just accepted it. mode is "readonly" or "readwrite".
  // A connection the browser has closed is found out here (it will not start a
  // transaction): it is dropped and the request is tried once more on a fresh one.
  async function run(mode, make, again = true) {
    const attempt = connect();
    const db = await attempt;
    let transaction;
    try {
      transaction = db.transaction(TABLE, mode);
    } catch (error) {
      release(attempt, db);
      if (again) return run(mode, make, false);
      throw error;
    }
    try {
      return await inTime(
        new Promise((resolve, reject) => {
          const request = make(transaction.objectStore(TABLE));
          const failed = () => reject(transaction.error || request.error || new Error("IndexedDB failed"));
          transaction.oncomplete = () => resolve(request.result);
          transaction.onerror = failed;
          transaction.onabort = failed;
        }),
      );
    } catch (error) {
      // No answer at all: this connection is not to be trusted any more.
      if (error?.late) release(attempt, db);
      throw error;
    }
  }

  async function read() {
    try {
      const items = await run("readonly", (table) => table.getAll());
      return Array.isArray(items) ? items : [];
    } catch {
      return null;
    }
  }

  return {
    kind: "indexeddb",
    async open() {
      try {
        await connect();
        return true;
      } catch {
        return false;
      }
    },
    async all() {
      return (await read()) || [];
    },
    read,
    async get(id) {
      try {
        return (await run("readonly", (table) => table.get(id))) ?? null;
      } catch {
        return null;
      }
    },
    async put(item) {
      try {
        await run("readwrite", (table) => table.put(item));
        return true;
      } catch {
        return false;
      }
    },
    async remove(id) {
      try {
        await run("readwrite", (table) => table.delete(id));
        return true;
      } catch {
        return false;
      }
    },
  };
}

// The store the app uses: IndexedDB when it opens, otherwise memory (the outbox still
// works, it just does not survive a reload). Never rejects, and never waits longer than
// waitMs for the browser: a database that neither opens nor fails counts as not there.
export async function openStore({
  indexedDB = browserIndexedDB(),
  name = OUTBOX_DB,
  waitMs = OUTBOX_STORE_WAIT_MS,
  setTimer = setTimeout,
  clearTimer = clearTimeout,
} = {}) {
  if (!indexedDB) return memoryStore();
  try {
    const store = idbStore({ indexedDB, name, waitMs, setTimer, clearTimer });
    if (await store.open()) return store;
  } catch {
    // Fall through to memory.
  }
  return memoryStore();
}
