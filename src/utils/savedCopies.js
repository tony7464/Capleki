// Saved copies: the last answer the phone got for a few crew pages (today's jobs, a job's
// page, its checklist and materials), kept on the phone so they still show with no signal.
// - Written by the pages themselves, into IndexedDB (a database of its own, through the
//   same store as the outbox, utils/outboxStore.js). The service worker never keeps an API
//   answer and has no part in this.
// - Kept per person and per company. Everything is wiped on sign-out, and anyone else's
//   copies are wiped when a different person signs in.
// - Only what the API already sent to that person, and never money: any field that names a
//   price or an amount is taken out before saving, even though the API does not send those
//   to crew in the first place.
// - Small and short-lived: see the limits below.
// Nothing here touches the browser until a store is handed in, and the clock can be faked.

// The database the copies live in.
export const SAVED_DB = "capleki-saved";

// A copy older than this is not shown and is thrown away: two days.
export const SAVED_MAX_AGE_MS = 48 * 60 * 60 * 1000;
// The most copies one person has, the most one copy may weigh, and the most they may weigh
// together (counted as characters of JSON). Past these, the oldest go first.
export const SAVED_MAX_ENTRIES = 80;
export const SAVED_MAX_ENTRY_BYTES = 200 * 1024;
export const SAVED_MAX_BYTES = 2 * 1024 * 1024;
// A copy saved less than this long ago is not fetched again just to keep it fresh.
export const SAVED_FRESH_MS = 15 * 60 * 1000;
// How many of today's jobs have their pages fetched ahead, so they open with no signal.
export const SAVED_AHEAD_JOBS = 10;

// Where the remembered person is kept.
const PERSON_ID = "person";

// Who a copy belongs to: the person and the company they are working in. null for nobody,
// and for a support view (an admin looking at a business), which saves nothing.
export function savedOwner(user) {
  if (!user || user.support_view || user.id === undefined || user.id === null) return null;
  return `${user.id}@${user.owner_id ?? "own"}`;
}

// Field names that carry money. Matched as whole words between underscores, so "prices"
// inside another word is not caught by accident, but "price", "price_cents", "unit_price",
// "amount_due", "balance", "hourly_rate", "pay_rate", "fee" and "tip" are. This errs toward
// leaving a field out: nothing the saved pages show is named like any of these.
const MONEY_WORD = /(^|_)(price|prices|priced|cost|costs|amount|amounts|cents|subtotal|balance|wage|wages|hourly|revenue|earnings|invoice|invoices|deposit|deposits|paid|payment|payments|tax|taxes|profit|margin|rate|rates|fee|fees|tip|tips|discount|discounts|salary|salaries|charge|charges|charged|pay|payroll|payout|payouts|refund|refunds|owed|due)(_|$)/i;
// "total" is money on a quote ("total", "quote_total") and a count on a checklist. It is
// left out when it is written as text ("$1,250.00"), or sits next to a money field.
const TOTAL_WORD = /(^|_)(total|totals)(_|$)/i;

export function isMoneyField(name) {
  return MONEY_WORD.test(String(name));
}

// A copy of an API answer with every money field left out, at any depth.
export function withoutMoney(value) {
  if (Array.isArray(value)) return value.map(withoutMoney);
  if (!value || typeof value !== "object") return value;
  const names = Object.keys(value);
  const hasMoney = names.some(isMoneyField);
  const clean = {};
  for (const name of names) {
    const inner = value[name];
    if (isMoneyField(name)) continue;
    if (TOTAL_WORD.test(name) && (hasMoney || typeof inner === "string")) continue;
    clean[name] = withoutMoney(inner);
  }
  return clean;
}

// Why the page is not the live one, in words that are true: with no connection at all,
// "You're offline."; with a connection that does not reach the server (a weak signal, or
// the server restarting), "Can't reach Capleki right now."
export function unreachableWords(online = false) {
  return online ? "Can't reach Capleki right now." : "You're offline.";
}

// What to do when a page that keeps a saved copy could not be loaded, from the error:
// - "copy": the server could not be reached or is having trouble (no answer, 408, 429,
//   500 to 599). Show the saved copy if there is one, and keep asking.
// - "drop": the page is gone or not allowed (403, 404). Forget the copy.
// - "error": anything else. Show the error.
export function copyFallback(error) {
  const status = error?.status;
  if (typeof status !== "number") return "copy";
  if (status === 403 || status === 404) return "drop";
  if (status === 408 || status === 429 || status >= 500) return "copy";
  return "error";
}

// The line that marks a saved copy: "Saved copy from 2:15 PM. You're offline."
// A copy from another day says which: "Saved copy from Mon 2:15 PM. You're offline."
// online: the phone has a connection but the server did not answer; the line then ends
// "Can't reach Capleki right now." (see unreachableWords).
export function savedCopyWords(at, { now = Date.now(), timeZone, locale = "en-US", online = false } = {}) {
  const zone = timeZone ? { timeZone } : {};
  const day = (time) => new Intl.DateTimeFormat("en-CA", { ...zone, year: "numeric", month: "2-digit", day: "2-digit" }).format(time);
  const shape = { hour: "numeric", minute: "2-digit", ...zone };
  if (day(at) !== day(now)) shape.weekday = "short";
  let when;
  try {
    when = new Intl.DateTimeFormat(locale, shape).format(at).replace(",", "").replace(/\s/g, " ");
  } catch {
    when = new Date(at).toISOString().slice(11, 16);
  }
  return `Saved copy from ${when}. ${unreachableWords(online)}`;
}

// The pages of one job that are kept for offline: the job, its checklist, its materials,
// and its photo list (so photos can be added with no signal).
export function jobPagePaths(jobId) {
  return [`/api/jobs/${jobId}`, `/api/jobs/${jobId}/checklist`, `/api/jobs/${jobId}/materials`, `/api/jobs/${jobId}/photos`];
}

// The pages to fetch ahead for a jobs list: every page of the jobs dated today, at most
// SAVED_AHEAD_JOBS of them.
export function aheadPaths(jobs, today, limit = SAVED_AHEAD_JOBS) {
  return (jobs || [])
    .filter((job) => job && job.date === today && job.status !== "cancelled")
    .slice(0, limit)
    .flatMap((job) => jobPagePaths(job.id));
}

// The saved copies.
// - store: a store from utils/outboxStore.js, or a promise of one.
// What it returns (nothing rejects; a phone that cannot save simply has no copies):
// - save(owner, path, data): keep the answer for this path. False when it was not kept
//   (too big, the phone refused: out of room, say, or owner is not the person last
//   remembered: so an answer that arrives after sign-out is not kept after all).
// - load(owner, path): { data, at } for a copy that is this person's and not too old, or null.
// - age(owner, path): when that copy was saved, or null.
// - drop(owner, path): forget one copy (the server said the page is gone, say).
// - remember(user): note who is signed in, for person(), and throw away everyone else's
//   copies and any that are too old. Call it whenever the server says who is signed in.
// - person(): the person last remembered, if that was a crew member and not too long ago:
//   who the app opens as when there is no signal. null otherwise.
// - clear(): forget everything, the person included. For sign-out.
// - keepAhead(owner, paths, load): fetch each path that has no fresh copy with load(path)
//   and save it, one at a time, stopping at the first that fails. Resolves to how many
//   were saved.
export function createSavedCopies({ store, now = Date.now }) {
  const place = Promise.resolve(store).catch(() => null);
  let fetching = false;
  // The one person whose answers may be saved: whoever the server last said is signed in.
  let signedIn = null;

  const rowId = (owner, path) => `${owner}|${path}`;

  async function rows() {
    const opened = await place;
    if (!opened) return [];
    try {
      const all = await opened.all();
      return Array.isArray(all) ? all : [];
    } catch {
      return [];
    }
  }

  async function remove(id) {
    const opened = await place;
    if (!opened) return false;
    try {
      return (await opened.remove(id)) !== false;
    } catch {
      return false;
    }
  }

  function expired(row) {
    return !(typeof row?.at === "number") || now() - row.at > SAVED_MAX_AGE_MS || row.at > now() + 60000;
  }

  // Keep one person's copies within the limits: too old first, then the oldest.
  async function prune(owner) {
    const mine = (await rows()).filter((row) => row && row.id !== PERSON_ID && row.owner === owner);
    mine.sort((a, b) => (b.at || 0) - (a.at || 0));
    let count = 0;
    let bytes = 0;
    for (const row of mine) {
      count += 1;
      bytes += row.bytes || 0;
      if (expired(row) || count > SAVED_MAX_ENTRIES || bytes > SAVED_MAX_BYTES) await remove(row.id);
    }
  }

  async function save(owner, path, data) {
    if (!owner || owner !== signedIn || !path || data === undefined || data === null) return false;
    const opened = await place;
    if (!opened || owner !== signedIn) return false;
    let clean;
    let bytes;
    try {
      clean = withoutMoney(data);
      bytes = JSON.stringify(clean).length;
    } catch {
      return false;
    }
    if (bytes > SAVED_MAX_ENTRY_BYTES) {
      // Too big to keep. An older copy of the same page would now be out of date: drop it.
      await remove(rowId(owner, path));
      return false;
    }
    const put = async () => {
      try {
        return (await opened.put({ id: rowId(owner, path), owner, path, at: now(), bytes, data: clean })) !== false;
      } catch {
        return false;
      }
    };
    if (await put()) {
      await prune(owner);
      return true;
    }
    // The phone would not take it (out of room, most likely). Make room and try once more:
    // unless the person signed out meanwhile, when nothing of theirs may be written.
    await prune(owner);
    if (owner !== signedIn) return false;
    return put();
  }

  async function read(owner, path) {
    if (!owner || !path) return null;
    const opened = await place;
    if (!opened) return null;
    const row = await Promise.resolve()
      .then(() => opened.get(rowId(owner, path)))
      .catch(() => null);
    if (!row || row.owner !== owner || row.path !== path) return null;
    if (expired(row)) {
      await remove(row.id);
      return null;
    }
    return row;
  }

  async function load(owner, path) {
    const row = await read(owner, path);
    return row ? { data: row.data, at: row.at } : null;
  }

  async function age(owner, path) {
    const row = await read(owner, path);
    return row ? row.at : null;
  }

  async function drop(owner, path) {
    if (!owner || !path) return false;
    return remove(rowId(owner, path));
  }

  async function remember(user) {
    const owner = savedOwner(user);
    signedIn = owner;
    const opened = await place;
    if (!opened || !owner) return false;
    // Everyone else's copies go, and so do this person's that are too old.
    for (const row of await rows()) {
      if (!row || row.id === PERSON_ID) continue;
      if (row.owner !== owner || expired(row)) await remove(row.id);
    }
    // Signed out, or someone else signed in, while that was going on: not remembered.
    if (signedIn !== owner) return false;
    try {
      return (await opened.put({ id: PERSON_ID, owner, at: now(), user: withoutMoney(user) })) !== false;
    } catch {
      return false;
    }
  }

  async function person() {
    const opened = await place;
    if (!opened) return null;
    const row = await Promise.resolve()
      .then(() => opened.get(PERSON_ID))
      .catch(() => null);
    if (!row || expired(row) || !row.user || savedOwner(row.user) !== row.owner) return null;
    // Crew only: an owner's pages are not kept, so there would be nothing to show.
    if (row.user.role !== "employee") return null;
    return row.user;
  }

  async function clear() {
    signedIn = null;
    let done = true;
    for (const row of await rows()) {
      if (row?.id !== undefined && !(await remove(row.id))) done = false;
    }
    // In case the list could not be read: the person is the one row that must not stay.
    if (!(await remove(PERSON_ID))) done = false;
    return done;
  }

  async function keepAhead(owner, paths, load) {
    if (!owner || fetching) return 0;
    fetching = true;
    let saved = 0;
    try {
      for (const path of paths) {
        const at = await age(owner, path);
        if (at !== null && now() - at < SAVED_FRESH_MS) continue;
        let data;
        try {
          data = await load(path);
        } catch (error) {
          // No answer: there is no signal, so stop. An answer that says no: skip this page.
          if (error?.status === undefined) break;
          if (error.status === 404 || error.status === 403) await drop(owner, path);
          continue;
        }
        if (await save(owner, path, data)) saved += 1;
      }
    } finally {
      fetching = false;
    }
    return saved;
  }

  return { save, load, age, drop, remember, person, clear, keepAhead };
}

// What the session check found, with the remembered person filled in when there is no
// signal: { user, offline }.
// - The server says who is signed in: that person is remembered (and anyone else's copies
//   go). found is returned as it is.
// - The server says nobody is: everything saved is wiped.
// - The server could not be reached: the remembered crew member is who the app opens as,
//   marked saved_copy: true, so they see their saved pages instead of only "You're offline".
export async function sessionWithSaved(found, saved) {
  if (found.user) {
    saved.remember(found.user);
    return found;
  }
  if (!found.offline) {
    saved.clear();
    return found;
  }
  const kept = await saved.person();
  return kept ? { user: { ...kept, saved_copy: true }, offline: true } : found;
}

// Sign out, with the saved copies wiped first so they are gone even if the server cannot
// be reached. If signing out then fails (no signal), the person is still signed in: they
// are remembered again, so their pages are saved again from here on, and the error is
// passed on for the page to show.
// - saved: the saved copies. user: who is signed in. signOut(): the rest of signing out.
export async function signOutSaved(saved, user, signOut) {
  const wiped = saved.clear();
  try {
    return await signOut();
  } catch (error) {
    // Only once the wipe is over, or it would take the remembered person away again.
    await wiped;
    if (user && !user.saved_copy) await saved.remember(user);
    throw error;
  }
}
