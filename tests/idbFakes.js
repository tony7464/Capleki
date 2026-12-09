// For tests: a pretend IndexedDB, for the outbox and the saved copies.

// A small IndexedDB: open with an upgrade the first time, one table keyed by keyPath, put,
// get, getAll and delete inside transactions that finish a moment later. Every database lives in
// `databases`, so a second open finds what the first one saved.
// - hangOpen: open never answers. log.hang = true: reads and writes never answer.
// - log.failWrites = true: every write is refused, as a phone that is out of room does.
// - drop(): the browser closes every open connection under the app, as phones do to a page
//   left in the background. With { tell: true } it also says so (onclose).
export function fakeIndexedDB({ failOpen = false, throwOnOpen = false, hangOpen = false } = {}) {
  const databases = new Map();
  const log = { opens: 0, upgrades: 0, failWrites: false, hang: false };
  const connections = [];
  const later = (run) => queueMicrotask(run);

  function connection(tables) {
    return {
      closed: false,
      objectStoreNames: { contains: (name) => tables.has(name) },
      createObjectStore(name, { keyPath }) {
        tables.set(name, { keyPath, rows: new Map() });
      },
      close() {
        this.closed = true;
      },
      transaction(name, mode) {
        if (this.closed) throw new Error("InvalidStateError: the connection is closed");
        if (!tables.has(name)) throw new Error(`No table ${name}`);
        const table = tables.get(name);
        const transaction = { mode, error: null };
        function request(work) {
          const made = { result: undefined, error: null };
          later(() => {
            if (log.hang) return;
            if (mode === "readwrite" && log.failWrites) {
              transaction.error = new Error("QuotaExceededError");
              transaction.onabort?.();
              return;
            }
            made.result = work();
            made.onsuccess?.();
            later(() => transaction.oncomplete?.());
          });
          return made;
        }
        transaction.objectStore = () => ({
          put(row) {
            if (mode !== "readwrite") throw new Error("read only");
            // As the browser does: what is saved is a copy, and something that cannot be
            // copied is refused on the spot.
            const copy = structuredClone(row);
            return request(() => {
              table.rows.set(copy[table.keyPath], copy);
              return copy[table.keyPath];
            });
          },
          delete(key) {
            if (mode !== "readwrite") throw new Error("read only");
            return request(() => void table.rows.delete(key));
          },
          get(key) {
            return request(() => (table.rows.has(key) ? structuredClone(table.rows.get(key)) : undefined));
          },
          getAll() {
            // In key order, as the browser does.
            return request(() =>
              [...table.rows.keys()].sort().map((key) => structuredClone(table.rows.get(key))),
            );
          },
        });
        return transaction;
      },
    };
  }

  return {
    databases,
    log,
    drop({ tell = false } = {}) {
      for (const open of connections.splice(0)) {
        open.closed = true;
        if (tell) open.onclose?.();
      }
    },
    open(name, version) {
      if (throwOnOpen) throw new Error("SecurityError");
      const request = { result: undefined, error: null };
      later(() => {
        if (hangOpen) return;
        if (failOpen) {
          request.error = new Error("InvalidStateError");
          request.onerror?.();
          return;
        }
        log.opens += 1;
        log.version = version;
        const isNew = !databases.has(name);
        if (isNew) databases.set(name, new Map());
        request.result = connection(databases.get(name));
        connections.push(request.result);
        if (isNew) {
          log.upgrades += 1;
          request.onupgradeneeded?.();
        }
        request.onsuccess?.();
      });
      return request;
    },
  };
}
