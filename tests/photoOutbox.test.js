// Run with: npm test (node's built-in test runner; no extra dependencies).
// Job photos through the outbox: saved on the phone, shown at once, sent exactly once.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { createElement as h } from "react";
import {
  OUTBOX_PHOTOS_FULL,
  OUTBOX_PHOTO_MAX_BYTES,
  OUTBOX_PHOTO_MAX_ITEMS,
  OUTBOX_PHOTO_TIMEOUT_MS,
  OUTBOX_KEEP_MS,
  OUTBOX_SEND_TIMEOUT_MS,
  createOutbox,
} from "../src/utils/outbox.js";
import { OUTBOX_DB, memoryStore, openStore } from "../src/utils/outboxStore.js";
import {
  PHOTO_KIND,
  PHOTO_STORAGE_TRIES,
  createPhotoSender,
  createProgressStore,
  photoPayload,
  photoScope,
  photoTile,
  photoTiles,
  waitingPhotos,
  waitingWords,
} from "../src/utils/photoOutbox.js";
import { fakeIndexedDB } from "./idbFakes.js";
import { fakeBrowser } from "./pollingFakes.js";
import { code, startVite, words } from "./ssr.js";

// Let every queued promise step run.
async function settle(turns = 6) {
  for (let round = 0; round < turns; round += 1) {
    for (let turn = 0; turn < 60; turn += 1) await Promise.resolve();
  }
}

function failure(status, data) {
  const error = new Error(status ? `HTTP ${status}` : "Failed to fetch");
  if (status) error.status = status;
  if (data) error.data = data;
  return error;
}

// The server's side of the contract, in memory: job photos with client_key, both ways in.
// - rows: every photo row ever made, pending ones too. files: what storage holds.
// - messages, pushes: one of each per photo that became ready.
// - lose(what): the next request of that kind is carried out, but its answer never
//   arrives (the phone sees a dropped connection). what: "confirm", "form", "start".
// - breakPut(times, { refused }): the next uploads to storage fail.
// - log: every request, in order.
function fakeServer({ direct = true } = {}) {
  const state = {
    rows: [],
    files: new Map(),
    messages: 0,
    pushes: 0,
    log: [],
    losing: new Set(),
    badPuts: 0,
    putRefused: false,
    directOff: !direct,
    gate: null,
    putGate: null,
  };
  let nextId = 40;
  const lose = (what) => state.losing.add(what);
  const lost = (what) => state.losing.delete(what);
  const body = (row, asker) => ({
    id: row.id,
    job_id: row.jobId,
    kind: row.kind,
    caption: row.caption || null,
    client_key: row.uploader === asker ? row.key : null,
  });
  const first = (jobId, who, key) =>
    key ? state.rows.find((row) => row.jobId === jobId && row.uploader === who && row.key === key && row.status !== "pending") : null;
  const ready = (row) => {
    row.status = "ready";
    state.messages += 1;
    state.pushes += 1;
  };

  // who: the person the session cookie belongs to at the moment of the request.
  function connect(session) {
    async function api(path, { method = "GET", body: sent = {}, signal } = {}) {
      if (signal?.aborted) throw new Error("aborted");
      if (state.gate) await state.gate;
      const who = session.who;
      const start = path.match(/^\/api\/jobs\/(\d+)\/photos\/upload-url$/);
      const confirm = path.match(/^\/api\/jobs\/(\d+)\/photos\/(\d+)\/confirm$/);
      if (method === "POST" && start) {
        state.log.push(`start ${sent.client_key}`);
        const jobId = Number(start[1]);
        if (state.directOff) throw failure(503, { errors: { photo: ["Direct uploads are off."] } });
        const before = first(jobId, who, sent.client_key);
        if (before?.status === "deleted") throw failure(410, { errors: { photo: ["This photo was added before and then deleted."] } });
        if (before) return { photo: body(before, who) };
        // As the server does: an upload that did not finish keeps its key, and asking
        // again with that key gets the same row back, not a new one.
        let row = sent.client_key
          ? state.rows.find((entry) => entry.jobId === jobId && entry.uploader === who && entry.key === sent.client_key && entry.status === "pending")
          : null;
        if (!row) {
          row = { id: (nextId += 1), jobId, uploader: who, key: sent.client_key || null, kind: sent.kind, caption: sent.caption, status: "pending" };
          state.rows.push(row);
        }
        if (lost("start")) throw failure();
        return { photo_id: row.id, upload: { url: `put:${row.id}:full` }, thumb_upload: sent.thumb ? { url: `put:${row.id}:thumb` } : null, expires_in: 300 };
      }
      if (method === "POST" && confirm) {
        state.log.push(`confirm ${confirm[2]}`);
        const jobId = Number(confirm[1]);
        // As the server does: only whoever started an upload can confirm it.
        const row = state.rows.find((entry) => entry.id === Number(confirm[2]) && entry.jobId === jobId && entry.uploader === who);
        if (!row) throw failure(404);
        // As the server does: a deleted photo's own address is simply not there any more.
        if (row.status === "deleted") throw failure(404);
        const before = first(jobId, who, row.key || sent.client_key);
        let answer;
        if (before && before !== row) {
          // A second upload under a key already used: it is removed, the first is the answer.
          state.rows.splice(state.rows.indexOf(row), 1);
          state.files.delete(`put:${row.id}:full`);
          state.files.delete(`put:${row.id}:thumb`);
          if (before.status === "deleted") throw failure(410);
          answer = body(before, who);
        } else {
          if (row.status === "pending") {
            if (!state.files.has(`put:${row.id}:full`)) throw failure(400, { errors: { photo: ["The photo did not arrive."] } });
            row.key = row.key || sent.client_key || null;
            ready(row);
          }
          answer = body(row, who);
        }
        if (lost("confirm")) throw failure();
        return answer;
      }
      throw failure(404);
    }

    async function upload(path, form, { signal } = {}) {
      if (signal?.aborted) throw new Error("aborted");
      if (state.gate) await state.gate;
      const who = session.who;
      const jobId = Number(path.match(/^\/api\/jobs\/(\d+)\/photos$/)[1]);
      const key = form.get("client_key");
      state.log.push(`form ${key}`);
      const before = first(jobId, who, key);
      let answer;
      if (before?.status === "deleted") throw failure(410);
      if (before) {
        answer = body(before, who);
      } else {
        const row = { id: (nextId += 1), jobId, uploader: who, key, kind: form.get("kind"), caption: form.get("caption"), status: "pending" };
        state.rows.push(row);
        state.files.set(`form:${row.id}`, form.get("photo"));
        ready(row);
        answer = body(row, who);
      }
      if (lost("form")) throw failure();
      return answer;
    }

    async function put(target, blob, onProgress, signal) {
      state.log.push(`put ${target.url}`);
      if (state.putGate) await state.putGate;
      if (signal?.aborted) throw new Error("upload stopped");
      if (state.badPuts > 0) {
        state.badPuts -= 1;
        throw Object.assign(new Error(state.putRefused ? "storage refused the upload" : "network error"), state.putRefused ? { refused: true } : {});
      }
      onProgress?.(Math.floor(blob.size / 2));
      state.files.set(target.url, blob);
      onProgress?.(blob.size);
    }

    return { api, upload, put };
  }

  return {
    ...state,
    state,
    connect,
    lose,
    breakPut(times, { refused = false } = {}) {
      state.badPuts = times;
      state.putRefused = refused;
    },
    remove(id) {
      const row = state.rows.find((entry) => entry.id === id);
      row.status = "deleted";
    },
    readyRows: () => state.rows.filter((row) => row.status === "ready"),
  };
}

// A form that can be read back, as the browser's FormData.
function fakeForm() {
  const fields = new Map();
  return { append: (name, value) => fields.set(name, value), get: (name) => fields.get(name) ?? null };
}

// The browser's navigator.locks, shared by every "tab" given the same one.
function fakeLocks() {
  const held = new Set();
  return {
    held,
    async request(name, options, run) {
      if (held.has(name)) return run(null);
      held.add(name);
      try {
        return await run({ name });
      } finally {
        held.delete(name);
      }
    },
  };
}

const PHOTO_RULES = {
  timeoutMs: OUTBOX_PHOTO_TIMEOUT_MS,
  maxItems: OUTBOX_PHOTO_MAX_ITEMS,
  maxBytes: OUTBOX_PHOTO_MAX_BYTES,
  full: OUTBOX_PHOTOS_FULL,
  failedBlocks: false,
};

let keys = 0;

// One open app ("tab"): an outbox on a pretend page, with the real photo sender talking to
// the fake server. session.who is who the cookie belongs to. wait(ms) moves the clock and
// runs the timers.
function tab({ server, store = memoryStore(), owner = "7", session = { who: "7" }, locks = null, rules = PHOTO_RULES, start = true, ...options } = {}) {
  const browser = fakeBrowser();
  const clock = { time: 5_000_000 };
  const net = { online: true };
  const progress = createProgressStore();
  const calls = server ? server.connect(session) : null;
  const senders = calls
    ? { [PHOTO_KIND]: createPhotoSender({ ...calls, makeForm: fakeForm, locks, onProgress: progress.set }) }
    : {};
  const box = createOutbox({
    store,
    senders,
    kinds: { [PHOTO_KIND]: rules },
    now: () => clock.time,
    win: browser.win,
    doc: browser.doc,
    setTimer: browser.poller.setTimer,
    clearTimer: browser.poller.clearTimer,
    isOnline: () => net.online,
    makeKey: () => `photo-key-${(keys += 1)}`,
    ...options,
  });
  const sent = [];
  box.onSent((item, result) => sent.push({ item, result }));
  if (start) box.start(owner);
  return {
    box,
    browser,
    clock,
    net,
    sent,
    senders,
    progress,
    session,
    async wait(ms) {
      clock.time += ms;
      browser.timers.tick();
      await settle();
    },
    async goOnline() {
      net.online = true;
      browser.win.fire("online");
      await settle();
    },
  };
}

// A prepared photo, as shrinkPhoto leaves it. size: bytes of the full picture.
function picture({ jobId = 7, kind = "before", mode = "direct", size = 1000, thumb = true } = {}) {
  const shrunk = {
    blob: new Blob(["x".repeat(size)], { type: "image/jpeg" }),
    thumb: thumb ? { blob: new Blob(["t".repeat(20)], { type: "image/jpeg" }) } : null,
    width: 1600,
    height: 1200,
  };
  return photoPayload({ jobId, kind, mode, shrunk, name: "IMG_1.jpg" });
}

async function addPhoto(app, options = {}) {
  const { payload, bytes } = picture(options);
  const result = await app.box.add(PHOTO_KIND, payload, { scope: photoScope(payload.jobId), bytes });
  await settle();
  return result;
}

test("a photo payload carries the picture as blobs, its size, and nothing else of note", () => {
  const { payload, bytes } = picture({ size: 500 });
  assert.deepEqual(Object.keys(payload).sort(), ["blob", "caption", "height", "jobId", "kind", "mode", "name", "thumb", "width"]);
  assert.ok(payload.blob instanceof Blob);
  assert.ok(payload.thumb instanceof Blob);
  assert.equal(bytes, 520);
  assert.equal(picture({ thumb: false, size: 500 }).bytes, 500);
  assert.equal(picture({ mode: "anything" }).payload.mode, "form");
  assert.equal(photoScope(7), "job-photos:7");
});

test("direct: a photo is asked for, uploaded and confirmed once, with its key on both requests", async () => {
  const server = fakeServer();
  const app = tab({ server });
  await settle();
  const { item, error } = await addPhoto(app);
  assert.equal(error, null);
  assert.deepEqual(server.state.log, [`start ${item.id}`, "put put:41:full", "put put:41:thumb", "confirm 41"]);
  assert.equal(server.readyRows().length, 1);
  assert.equal(server.readyRows()[0].key, item.id);
  assert.equal(app.sent.length, 1);
  assert.equal(app.sent[0].result.id, 41);
  assert.equal(app.sent[0].result.client_key, item.id);
  assert.deepEqual(app.box.getSnapshot(), []);
  assert.equal(app.progress.getSnapshot().size, 0, "no progress is left behind");
});

test("exactly once: the confirm's answer is lost, the app is reloaded, and the retry uploads nothing", async () => {
  const indexedDB = fakeIndexedDB();
  const server = fakeServer();
  const first = tab({ server, store: openStore({ indexedDB }) });
  await settle();
  server.lose("confirm");
  const { item } = await addPhoto(first);
  // The server saved it; the phone never heard.
  assert.equal(server.readyRows().length, 1);
  assert.equal(first.sent.length, 0);
  assert.equal(first.box.getSnapshot()[0].state, "waiting");
  assert.equal(first.box.getSnapshot()[0].tries, 1);
  assert.equal(indexedDB.databases.get(OUTBOX_DB).get("items").rows.size, 1, "still on the phone");

  // The app is closed and opened again: a new outbox and a new sender on the same phone.
  first.box.stop();
  const again = tab({ server, store: openStore({ indexedDB }) });
  await settle();
  assert.equal(again.sent.length, 1, "sent at start, with no screen asking");
  assert.equal(again.sent[0].item.id, item.id);
  assert.equal(again.sent[0].result.id, 41, "the first photo is the answer");
  // One more ask, and nothing uploaded a second time.
  assert.deepEqual(server.state.log, [`start ${item.id}`, "put put:41:full", "put put:41:thumb", "confirm 41", `start ${item.id}`]);
  assert.equal(server.state.rows.length, 1);
  assert.equal(server.state.files.size, 2);
  assert.equal(server.state.messages, 1);
  assert.equal(server.state.pushes, 1);
  assert.equal(indexedDB.databases.get(OUTBOX_DB).get("items").rows.size, 0);
});

test("exactly once: on the same page a lost confirm is asked again without sending the files again", async () => {
  const server = fakeServer();
  const app = tab({ server });
  await settle();
  server.lose("confirm");
  const { item } = await addPhoto(app);
  await app.wait(2000);
  assert.deepEqual(server.state.log, [`start ${item.id}`, "put put:41:full", "put put:41:thumb", "confirm 41", "confirm 41"]);
  assert.equal(app.sent.length, 1);
  assert.equal(server.state.rows.length, 1);
  assert.equal(server.state.messages, 1);
});

test("exactly once: an upload that breaks half way starts over and still leaves one photo", async () => {
  const indexedDB = fakeIndexedDB();
  const server = fakeServer();
  const app = tab({ server, store: openStore({ indexedDB }) });
  await settle();
  server.breakPut(1);
  await addPhoto(app);
  assert.equal(app.sent.length, 0);
  assert.equal(app.box.getSnapshot()[0].state, "waiting");
  // A reload in between, then two more broken tries, then it goes through.
  app.box.stop();
  const again = tab({ server, store: openStore({ indexedDB }) });
  server.breakPut(2);
  await settle();
  await again.wait(2000);
  assert.equal(again.sent.length, 0);
  await again.wait(5000);
  assert.equal(again.sent.length, 1);
  assert.equal(server.readyRows().length, 1, "one photo on the job");
  assert.equal(server.state.messages, 1);
  assert.equal(server.state.pushes, 1);
  // Every try used the same place on the job: no unfinished uploads are left behind.
  assert.equal(server.state.rows.length, 1);
});

test("form: the same key sent again after a lost answer gets the first photo, not a second", async () => {
  const indexedDB = fakeIndexedDB();
  const server = fakeServer({ direct: false });
  const app = tab({ server, store: openStore({ indexedDB }) });
  await settle();
  server.lose("form");
  const { item } = await addPhoto(app, { mode: "form", thumb: false });
  assert.equal(server.state.rows.length, 1);
  assert.equal(app.sent.length, 0);
  app.box.stop();
  const again = tab({ server, store: openStore({ indexedDB }) });
  await settle();
  assert.equal(again.sent.length, 1);
  assert.equal(again.sent[0].result.id, 41);
  assert.deepEqual(server.state.log, [`form ${item.id}`, `form ${item.id}`]);
  assert.equal(server.state.rows.length, 1);
  assert.equal(server.state.files.size, 1);
  assert.equal(server.state.messages, 1);
});

test("a photo prepared for direct upload goes through the form when the server says direct is off", async () => {
  const server = fakeServer({ direct: false });
  const app = tab({ server });
  await settle();
  const { item } = await addPhoto(app);
  assert.deepEqual(server.state.log, [`start ${item.id}`, `form ${item.id}`]);
  assert.equal(app.sent.length, 1);
  // The next photo does not ask for direct again.
  const next = await addPhoto(app);
  assert.deepEqual(server.state.log.slice(2), [`form ${next.item.id}`]);
  // A 503 that is not the server's own words (a proxy while the server restarts) is just tried again.
  const plain = createPhotoSender({
    api: async () => {
      throw failure(503);
    },
    upload: async () => assert.fail("the form is not used for a proxy's 503"),
    put: async () => {},
    makeForm: fakeForm,
  });
  await assert.rejects(plain({ id: "k", tries: 0, payload: picture().payload }), (error) => error.status === 503);
});

test("a photo added before and deleted since (410) is finished quietly: nothing shows, nothing is sent again", async () => {
  const indexedDB = fakeIndexedDB();
  const server = fakeServer();
  const app = tab({ server, store: openStore({ indexedDB }) });
  await settle();
  server.lose("confirm");
  await addPhoto(app);
  server.remove(41);
  await app.wait(2000);
  assert.equal(app.sent.length, 1);
  // The confirm found nothing at that address, so the phone asked from the start, and the
  // server said the photo was added before and deleted.
  assert.deepEqual(server.state.log.slice(-2), ["confirm 41", `start ${app.sent[0].item.id}`]);
  assert.deepEqual(app.sent[0].result, { gone: true });
  assert.deepEqual(app.box.getSnapshot(), []);
  assert.equal(server.readyRows().length, 0, "the deleted photo did not come back");
  await settle();
  assert.equal(indexedDB.databases.get(OUTBOX_DB).get("items").rows.size, 0);
});

test("two tabs with locks: one sends, the other waits and then drops the photo without uploading it", async () => {
  const indexedDB = fakeIndexedDB();
  const server = fakeServer();
  const locks = fakeLocks();
  const one = tab({ server, store: openStore({ indexedDB }), locks });
  const two = tab({ server, store: openStore({ indexedDB }), locks });
  await settle();
  // Hold the server's answers so both tabs are trying at the same moment.
  let open;
  server.state.gate = new Promise((resolve) => {
    open = resolve;
  });
  const adding = one.box.add(PHOTO_KIND, picture().payload, { scope: photoScope(7), bytes: 1020 });
  await settle();
  // The second tab comes back on screen, reads the store, finds the photo and tries too.
  two.browser.show();
  await settle();
  assert.equal(two.box.getSnapshot().length, 1);
  assert.equal(two.box.getSnapshot()[0].state, "waiting", "the lock was taken: it waits");
  assert.equal(two.box.getSnapshot()[0].tries, 1);
  server.state.gate = null;
  open();
  await adding;
  await settle();
  assert.equal(one.sent.length, 1);
  // Its wait over, the second tab looks at the store again: the photo is gone from it.
  await two.wait(2000);
  assert.deepEqual(two.box.getSnapshot(), []);
  assert.equal(two.sent.length, 0);
  assert.equal(server.state.log.filter((line) => line.startsWith("start")).length, 1, "one tab talked to the server");
  assert.equal(server.state.rows.length, 1);
  assert.equal(server.state.files.size, 2);
  assert.equal(server.state.messages, 1);
});

test("two tabs without locks: both may send, and the server still keeps one photo", async () => {
  const indexedDB = fakeIndexedDB();
  const server = fakeServer({ direct: false });
  const one = tab({ server, store: openStore({ indexedDB }) });
  const two = tab({ server, store: openStore({ indexedDB }) });
  await settle();
  let open;
  server.state.gate = new Promise((resolve) => {
    open = resolve;
  });
  const adding = one.box.add(PHOTO_KIND, picture({ mode: "form", thumb: false }).payload, { scope: photoScope(7), bytes: 1000 });
  await settle();
  two.browser.show();
  await settle();
  assert.equal(two.box.getSnapshot()[0].state, "sending");
  server.state.gate = null;
  open();
  await adding;
  await settle();
  assert.equal(server.state.log.length, 2, "both asked");
  assert.equal(server.state.rows.length, 1);
  assert.equal(server.state.files.size, 1);
  assert.equal(server.state.messages, 1);
  assert.equal(server.state.pushes, 1);
  assert.equal(one.sent[0].result.id, two.sent[0].result.id);
  assert.deepEqual(one.box.getSnapshot(), []);
  assert.deepEqual(two.box.getSnapshot(), []);
});

test("wrong person: someone else's waiting photos are not shown and not sent", async () => {
  const indexedDB = fakeIndexedDB();
  const server = fakeServer();
  const session = { who: "7" };
  let signedIn = "7";
  const app = tab({ server, store: openStore({ indexedDB }), session, currentOwner: () => signedIn });
  await settle();
  // No signal: the photo waits on the phone.
  app.net.online = false;
  const { item } = await addPhoto(app);
  assert.equal(app.box.getSnapshot().length, 1);
  assert.equal(server.state.log.length, 0);

  // 7 signs out and 8 signs in on the same phone. Signal comes back.
  app.box.stop();
  assert.deepEqual(app.box.getSnapshot(), [], "nothing of 7's shows once they are signed out");
  signedIn = "8";
  session.who = "8";
  await app.box.start("8");
  await app.goOnline();
  await app.wait(60000);
  assert.deepEqual(app.box.getSnapshot(), [], "8 does not see 7's photo");
  assert.equal(server.state.log.length, 0, "and it is not sent under 8's login");
  assert.equal(indexedDB.databases.get(OUTBOX_DB).get("items").rows.size, 1, "it stays on the phone for 7");

  // The outbox still thinks it is 7's, but the person signed in is 8: nothing goes.
  app.box.stop();
  await app.box.start("7");
  await settle();
  assert.equal(app.box.getSnapshot().length, 1);
  assert.equal(server.state.log.length, 0);

  // 7 signs back in: it goes out, once, as 7's.
  signedIn = "7";
  session.who = "7";
  app.box.flush();
  await settle();
  assert.equal(app.sent.length, 1);
  assert.equal(app.sent[0].item.id, item.id);
  assert.equal(server.readyRows().length, 1);
  assert.equal(server.readyRows()[0].uploader, "7");
});

test("a photo on its way when its owner signs out is never finished under the next person's login", async () => {
  // With and without a browser that can stop a request (AbortController): the sender's own
  // check before each step must be enough.
  for (const makeAbort of [undefined, () => null]) {
    const indexedDB = fakeIndexedDB();
    const server = fakeServer();
    const session = { who: "7" };
    let signedIn = "7";
    const app = tab({ server, store: openStore({ indexedDB }), session, currentOwner: () => signedIn, ...(makeAbort ? { makeAbort } : {}) });
    await settle();
    // 7's photo is on its way to storage, slowly.
    let open;
    server.state.putGate = new Promise((resolve) => {
      open = resolve;
    });
    const { item } = await addPhoto(app);
    assert.deepEqual(server.state.log, [`start ${item.id}`, "put put:41:full"]);

    // 7 signs out and 8 signs in on the same phone, with no reload. Then the upload ends.
    app.box.stop();
    signedIn = "8";
    session.who = "8";
    await app.box.start("8");
    server.state.putGate = null;
    open();
    await settle(20);
    await app.wait(60000);

    // Nothing more was asked under 8's login: no confirm, no second upload.
    assert.deepEqual(server.state.log.filter((line) => !line.startsWith("put ")), [`start ${item.id}`]);
    assert.equal(server.readyRows().length, 0);
    assert.deepEqual(app.box.getSnapshot(), [], "8 never sees it");
    assert.equal(app.sent.length, 0);
    assert.equal(indexedDB.databases.get(OUTBOX_DB).get("items").rows.size, 1, "7's photo is still on the phone");

    // 7 signs back in: it goes out once, as 7's, in the place its first try took.
    app.box.stop();
    signedIn = "7";
    session.who = "7";
    await app.box.start("7");
    await settle(20);
    assert.equal(app.sent.length, 1);
    assert.deepEqual(server.readyRows().map((row) => [row.uploader, row.key]), [["7", item.id]]);
    assert.equal(server.state.rows.length, 1, "no second row was made for the same photo");
  }
});

test("a confirm that finds nothing does not start over once the person has changed", async () => {
  // The cookie changed (another tab signed in as someone else) and this page has just
  // heard. The server answers the confirm 404, as it does to anyone but the uploader.
  const server = fakeServer();
  const session = { who: "7" };
  const calls = server.connect(session);
  let mine = true;
  const item = { id: "key-1", kind: PHOTO_KIND, tries: 0, payload: picture().payload };
  const realPut = calls.put;
  let puts = 0;
  // The page does not know yet: the confirm goes out as 8, gets 404, and the restart is
  // asked. By then the page knows, and the restart stops before asking anything.
  const realApi = calls.api;
  const watching = createPhotoSender({
    ...calls,
    makeForm: fakeForm,
    api: async (path, options) => {
      try {
        return await realApi(path, options);
      } catch (error) {
        if (error.status === 404) mine = false;
        throw error;
      }
    },
    put: async (...args) => {
      await realPut(...args);
      puts += 1;
      // After the last file is in storage, someone else is signed in.
      if (puts === 2) session.who = "8";
    },
  });
  await assert.rejects(watching(item, { stillMine: () => mine }), (error) => error.status === undefined);
  assert.deepEqual(server.state.log.filter((line) => !line.startsWith("put ")), ["start key-1", "confirm 41"]);
  assert.equal(server.state.rows.filter((row) => row.uploader === "8").length, 0, "nothing was made under 8's login");
  assert.equal(server.readyRows().length, 0);
});

test("a photo that cannot reach storage is tried again in the same place: one row, however many tries", async () => {
  const server = fakeServer();
  const app = tab({ server });
  await settle();
  server.breakPut(1000);
  const { item } = await addPhoto(app);
  for (let tries = 0; tries < 70; tries += 1) await app.wait(60000);
  assert.ok(server.state.log.filter((line) => line === `start ${item.id}`).length >= 60, "it kept asking");
  assert.equal(server.state.rows.length, 1, "and still takes one place on the job");
  assert.equal(app.box.getSnapshot()[0].state, "waiting");
  // Storage answers again: it arrives once.
  server.breakPut(0);
  await app.wait(60000);
  assert.equal(app.sent.length, 1);
  assert.equal(server.readyRows().length, 1);
});

test("refused photos do not count toward the cap, and old ones nobody can reach are cleared away", async () => {
  const indexedDB = fakeIndexedDB();
  const server = fakeServer();
  const rules = { ...PHOTO_RULES, maxItems: 3 };
  const app = tab({ server, store: openStore({ indexedDB }), rules });
  await settle();
  // The job was deleted while three photos waited: the server refuses each (404).
  app.net.online = false;
  for (let count = 0; count < 3; count += 1) await addPhoto(app, { jobId: 99, mode: "form" });
  const refuse = app.senders[PHOTO_KIND];
  app.senders[PHOTO_KIND] = async (item, ctx) => {
    if (item.payload.jobId === 99) throw failure(404, { error: "Not found" });
    return refuse(item, ctx);
  };
  await app.goOnline();
  assert.deepEqual(app.box.getSnapshot().map((item) => item.state), ["failed", "failed", "failed"]);
  // A photo for another job is still taken, and sent.
  const other = await addPhoto(app, { jobId: 7 });
  assert.equal(other.error, null, "refused photos must not keep new ones out");
  assert.equal(app.sent.length, 1);

  // Six days later they are still there (Retry and Remove still work where the job opens).
  const rows = () => [...indexedDB.databases.get(OUTBOX_DB).get("items").rows.values()];
  app.box.stop();
  const later = tab({ server, store: openStore({ indexedDB }), rules, start: false });
  later.clock.time = app.clock.time + OUTBOX_KEEP_MS - 60000;
  await later.box.start("7");
  await settle();
  assert.equal(later.box.getSnapshot().length, 3);
  // After a week they are removed from the phone.
  later.box.stop();
  later.clock.time = app.clock.time + OUTBOX_KEEP_MS + 60000;
  await later.box.start("7");
  await settle();
  assert.deepEqual(later.box.getSnapshot(), []);
  assert.equal(rows().length, 0);
});

test("photos left by someone who signed out are kept for a week, then removed from the phone", async () => {
  assert.equal(OUTBOX_KEEP_MS, 7 * 24 * 60 * 60 * 1000);
  const indexedDB = fakeIndexedDB();
  const server = fakeServer();
  const rows = () => [...indexedDB.databases.get(OUTBOX_DB).get("items").rows.values()];
  const mine = tab({ server, store: openStore({ indexedDB }), isOnline: () => false });
  await settle();
  await addPhoto(mine);
  mine.box.stop();
  const added = mine.clock.time;

  // 8 signs in three days later: 7's photo is not shown, not sent, and still there for 7.
  const theirs = tab({ server, store: openStore({ indexedDB }), owner: "8", session: { who: "8" }, start: false });
  theirs.clock.time = added + 3 * 24 * 60 * 60 * 1000;
  await theirs.box.start("8");
  await settle();
  assert.deepEqual(theirs.box.getSnapshot(), []);
  assert.equal(rows().length, 1);
  // 8 has a photo of their own waiting, from just now.
  theirs.net.online = false;
  await addPhoto(theirs);
  theirs.box.stop();

  // Past a week, the next time anyone opens the app, 7's is removed for good; 8's own
  // waiting photo, however old, is never dropped while 8 is the one signed in.
  theirs.clock.time = added + OUTBOX_KEEP_MS + 4 * 24 * 60 * 60 * 1000;
  await theirs.box.start("8");
  await settle();
  assert.deepEqual(rows().map((row) => row.owner), ["8"]);
  assert.equal(theirs.box.getSnapshot().length, 1);
  assert.equal(server.readyRows().length, 0, "nothing of 7's was ever sent by 8");
});

test("caps: only so many photos, and so many bytes, may wait on the phone, with words when full", async () => {
  assert.equal(OUTBOX_PHOTO_MAX_ITEMS, 40);
  assert.equal(OUTBOX_PHOTO_MAX_BYTES, 80 * 1024 * 1024);
  assert.doesNotMatch(OUTBOX_PHOTOS_FULL, /—/);

  // By count.
  const server = fakeServer();
  const counted = tab({ server, rules: { ...PHOTO_RULES, maxItems: 3 } });
  await settle();
  counted.net.online = false;
  for (let count = 0; count < 3; count += 1) assert.equal((await addPhoto(counted)).error, null);
  const refused = await addPhoto(counted);
  assert.equal(refused.item, null);
  assert.equal(refused.error, OUTBOX_PHOTOS_FULL);
  assert.equal(counted.box.getSnapshot().length, 3, "the refused one was never listed");
  // Other kinds are not counted against photos, and photos have room again once one is sent.
  counted.senders.chat = async () => "ok";
  assert.equal((await counted.box.add("chat", { body: "hi" }, { scope: "chat:1" })).error, null);
  await counted.goOnline();
  assert.equal(counted.sent.filter((entry) => entry.item.kind === PHOTO_KIND).length, 3);
  assert.equal((await addPhoto(counted)).error, null);

  // By size: three 400-byte photos fit under 1500 bytes, a fourth does not.
  const sized = tab({ server: fakeServer(), rules: { ...PHOTO_RULES, maxItems: 100, maxBytes: 1500 } });
  await settle();
  sized.net.online = false;
  for (let count = 0; count < 3; count += 1) {
    const { item } = await addPhoto(sized, { size: 400, thumb: false });
    assert.equal(item.bytes, 400);
  }
  assert.equal((await addPhoto(sized, { size: 400, thumb: false })).error, OUTBOX_PHOTOS_FULL);
  assert.equal((await addPhoto(sized, { size: 200, thumb: false })).error, null, "a smaller one still fits");
  // Removing one makes room.
  assert.equal(sized.box.discard(sized.box.getSnapshot()[0].id), true);
  assert.equal((await addPhoto(sized, { size: 400, thumb: false })).error, null);
});

test("caps survive a reload: what was saved before still counts", async () => {
  const indexedDB = fakeIndexedDB();
  const server = fakeServer();
  const first = tab({ server, store: openStore({ indexedDB }), rules: { ...PHOTO_RULES, maxItems: 2 } });
  await settle();
  first.net.online = false;
  await addPhoto(first);
  await addPhoto(first);
  first.box.stop();
  const again = tab({ server, store: openStore({ indexedDB }), rules: { ...PHOTO_RULES, maxItems: 2 }, isOnline: () => false });
  await settle();
  assert.equal(again.box.getSnapshot().length, 2);
  assert.ok(again.box.getSnapshot()[0].payload.blob instanceof Blob, "the picture came back as a picture");
  assert.equal((await addPhoto(again)).error, OUTBOX_PHOTOS_FULL);
});

test("the phone is out of room: the photo is not lost, the person can be told, and it is still sent", async () => {
  const indexedDB = fakeIndexedDB();
  const server = fakeServer();
  const app = tab({ server, store: openStore({ indexedDB }) });
  await settle();
  app.net.online = false;
  indexedDB.log.failWrites = true;
  const { item, error } = await addPhoto(app);
  // Not an error thrown, not a silent loss: it is listed, and marked as not kept.
  assert.equal(error, null);
  assert.equal(item.saved, false);
  assert.equal(app.box.getSnapshot().length, 1);
  assert.equal(app.box.getSnapshot()[0].saved, false);
  assert.equal(app.box.isDurable(), false);
  assert.equal(indexedDB.databases.get(OUTBOX_DB).get("items").rows.size, 0);
  // Signal returns while the app is still open: it goes out from memory, once.
  await app.goOnline();
  assert.equal(app.sent.length, 1);
  assert.equal(server.readyRows().length, 1);

  // A photo that could not be kept is kept after all once the phone has room and a try fails.
  app.net.online = false;
  const second = await addPhoto(app);
  assert.equal(second.item.saved, false);
  indexedDB.log.failWrites = false;
  server.breakPut(1);
  await app.goOnline();
  // (the broken upload made it wait, and waiting saves it again)
  assert.equal(app.box.getSnapshot()[0].saved, true);
  assert.equal(indexedDB.databases.get(OUTBOX_DB).get("items").rows.size, 1);
});

test("time limits: a photo gets five minutes where a message gets one, and is told to stop when it runs out", async () => {
  assert.equal(OUTBOX_SEND_TIMEOUT_MS, 60000);
  assert.equal(OUTBOX_PHOTO_TIMEOUT_MS, 5 * 60 * 1000);
  const app = tab({ rules: PHOTO_RULES, sendTimeoutMs: OUTBOX_SEND_TIMEOUT_MS });
  const calls = [];
  const hanging = (item, { signal } = {}) =>
    new Promise((resolve, reject) => {
      calls.push({ item, signal, resolve });
      signal?.addEventListener("abort", () => reject(new Error("stopped")));
    });
  app.senders[PHOTO_KIND] = hanging;
  app.senders.chat = hanging;
  await settle();
  await app.box.add("chat", { body: "hi" }, { scope: "chat:1" });
  await addPhoto(app);
  assert.equal(calls.length, 2);
  const [chat, photo] = calls;
  assert.ok(photo.signal instanceof AbortSignal);
  // The one timer waits for the sooner limit: the message's minute.
  assert.deepEqual(app.browser.timers.waits(), [60000]);

  await app.wait(60000);
  const state = () => Object.fromEntries(app.box.getSnapshot().map((item) => [item.kind, `${item.state}/${item.tries}`]));
  assert.deepEqual(state(), { chat: "waiting/1", photo: "sending/0" }, "after a minute only the message is given up on");
  assert.equal(chat.signal.aborted, true);
  assert.equal(photo.signal.aborted, false);

  // Up to the very last second of five minutes the photo is left alone.
  app.senders.chat = () => new Promise(() => {});
  await app.wait(4 * 60 * 1000 - 1000);
  assert.equal(state().photo, "sending/0");
  assert.equal(photo.signal.aborted, false);
  await app.wait(1000);
  assert.equal(state().photo, "waiting/1", "at five minutes it goes back to waiting");
  assert.equal(photo.signal.aborted, true, "and the upload is told to stop");
  // It is tried again after the usual wait, as a new send with a new signal.
  await app.wait(2000);
  assert.equal(calls.filter((call) => call.item.kind === PHOTO_KIND).length, 2);
  assert.equal(calls.at(-1).signal.aborted, false);
  calls.at(-1).resolve({ id: 1 });
  await settle();
  assert.equal(app.sent.length, 1);
});

test("the real sender passes the stop signal to every request it makes", async () => {
  const seen = [];
  const sender = createPhotoSender({
    api: async (path, { signal }) => {
      seen.push(["api", signal]);
      return path.endsWith("/upload-url") ? { photo_id: 5, upload: { url: "u" }, thumb_upload: { url: "t" } } : { id: 5 };
    },
    upload: async (path, form, { signal }) => {
      seen.push(["upload", signal]);
      return { id: 6 };
    },
    put: async (target, blob, onProgress, signal) => {
      seen.push(["put", signal]);
    },
    makeForm: fakeForm,
  });
  const stopper = new AbortController();
  await sender({ id: "k1", tries: 0, payload: picture().payload }, { signal: stopper.signal });
  await sender({ id: "k2", tries: 0, payload: picture({ mode: "form" }).payload }, { signal: stopper.signal });
  assert.deepEqual(seen.map(([name]) => name), ["api", "put", "put", "api", "upload"]);
  for (const [, signal] of seen) assert.equal(signal, stopper.signal);
  // The app's own calls take it too.
  assert.match(code("src/api.js"), /export async function api\(path, \{ method = "GET", body, skipAuth = false, headers, signal \} = \{\}\)/);
  assert.match(code("src/api.js"), /fetch\(apiUrl\(path\), \{ method, credentials: "include", body: formData, signal \}\)/);
  assert.match(code("src/utils/directUpload.js"), /signal\?\.addEventListener\?\.\("abort", \(\) => request\.abort\(\), \{ once: true \}\)/);
});

test("a refused photo says why and waits for Retry or Remove, without holding the others back", async () => {
  const server = fakeServer();
  const app = tab({ server });
  const calls = server.connect(app.session);
  const real = createPhotoSender({ ...calls, makeForm: fakeForm });
  let refuse = true;
  app.senders[PHOTO_KIND] = (item, extra) => {
    if (refuse && item.payload.kind === "issue") {
      return Promise.reject(failure(400, { errors: { photo: ["This job has the most photos it can hold."] } }));
    }
    return real(item, extra);
  };
  await settle();
  const bad = await addPhoto(app, { kind: "issue" });
  const good = await addPhoto(app, { kind: "after" });
  assert.equal(app.sent.length, 1, "the photo behind the refused one went out");
  assert.equal(app.sent[0].item.id, good.item.id);
  const [left] = app.box.getSnapshot();
  assert.equal(left.id, bad.item.id);
  assert.equal(left.state, "failed");
  assert.equal(left.error, "This job has the most photos it can hold.");
  assert.equal(app.browser.timers.running(), 0, "a refused photo is not tried again by itself");

  // Retry sends that one again; Remove takes it off the phone.
  refuse = false;
  assert.equal(app.box.retry(bad.item.id), true);
  await settle();
  assert.equal(app.sent.length, 2);
  refuse = true;
  const again = await addPhoto(app, { kind: "issue" });
  assert.equal(app.box.discard(again.item.id), true);
  assert.deepEqual(app.box.getSnapshot(), []);
  assert.equal(server.readyRows().length, 2);

  // Messages still go strictly in order: a refused one holds its conversation back.
  app.senders.chat = (item) => (item.payload.body === "one" ? Promise.reject(failure(400)) : Promise.resolve("ok"));
  await app.box.add("chat", { body: "one" }, { scope: "chat:1" });
  await app.box.add("chat", { body: "two" }, { scope: "chat:1" });
  await settle();
  assert.deepEqual(app.box.getSnapshot().map((item) => `${item.payload.body}:${item.state}`), ["one:failed", "two:waiting"]);
});

test("storage that keeps refusing a photo is given up on with plain words, not tried for ever", async () => {
  const server = fakeServer();
  const app = tab({ server });
  await settle();
  server.breakPut(100, { refused: true });
  await addPhoto(app);
  for (let round = 1; round < PHOTO_STORAGE_TRIES; round += 1) {
    assert.equal(app.box.getSnapshot()[0].state, "waiting", `try ${round}`);
    await app.wait(60000);
  }
  const [item] = app.box.getSnapshot();
  assert.equal(item.state, "failed");
  assert.equal(item.error, "Photo storage would not take this photo. Try again, or remove it.");
  assert.equal(server.readyRows().length, 0);
});

test("while a photo uploads its progress is published, and cleared when the try ends", async () => {
  const progress = createProgressStore();
  const seen = [];
  progress.subscribe(() => seen.push(Object.fromEntries(progress.getSnapshot())));
  const server = fakeServer();
  const sender = createPhotoSender({ ...server.connect({ who: "7" }), makeForm: fakeForm, onProgress: progress.set });
  await sender({ id: "p1", tries: 0, payload: picture({ size: 980 }).payload });
  assert.deepEqual(seen, [{ p1: 0 }, { p1: 49 }, { p1: 98 }, { p1: 99 }, {}]);
  // Setting the same value twice tells nobody.
  const before = progress.getSnapshot();
  progress.set("p1", null);
  assert.equal(progress.getSnapshot(), before);
});

test("what a waiting photo's tile says", () => {
  const item = (patch) => ({ id: "a", kind: PHOTO_KIND, state: "waiting", tries: 0, error: null, ...patch });
  assert.deepEqual(photoTile(item({})), { status: "sending", label: "Sending", error: null, percent: null, canRetry: false, canRemove: true, kind: null });
  assert.equal(photoTile(item({ payload: { kind: "after" } })).kind, "after", "the tile knows the photo's label");
  assert.equal(photoTile(item({ state: "sending" }), { percent: 40 }).label, "Sending");
  assert.equal(photoTile(item({ state: "sending" }), { percent: 40 }).percent, 40);
  assert.equal(photoTile(item({ state: "sending" })).canRemove, false, "not while it is going out this moment");
  assert.equal(photoTile(item({}), { online: false }).label, "Waiting for signal");
  assert.equal(photoTile(item({ tries: 2 })).label, "Waiting for signal");
  assert.equal(photoTile(item({ tries: 2 })).canRemove, true);
  const failed = photoTile(item({ state: "failed", error: "Photos must be JPEG, PNG, WebP, or HEIC." }));
  assert.deepEqual(failed, {
    status: "failed",
    label: "Not sent",
    error: "Photos must be JPEG, PNG, WebP, or HEIC.",
    percent: null,
    canRetry: true,
    canRemove: true,
    kind: null,
  });
  assert.equal(photoTile(item({ state: "failed" })).error, "This photo could not be sent.");

  // Photos of one job go one at a time. One queued behind a photo that is waiting for
  // signal cannot go either, and must not say "Sending".
  const queue = photoTiles([item({ id: "a", tries: 1 }), item({ id: "b" }), item({ id: "c" })]);
  assert.deepEqual(queue.map((tile) => [tile.item.id, tile.label, tile.status]), [
    ["a", "Waiting for signal", "waiting"],
    ["b", "Waiting for signal", "waiting"],
    ["c", "Waiting for signal", "waiting"],
  ]);
  assert.equal(waitingWords(queue), "3 photos are saved on this device. They send when you have signal.");
  // Behind one that is really going out, it is about to go: "Sending".
  const moving = photoTiles([item({ id: "a", state: "sending" }), item({ id: "b" })], { progress: new Map([["a", 30]]) });
  assert.deepEqual(moving.map((tile) => [tile.label, tile.percent]), [["Sending", 30], ["Sending", null]]);
  // A refused photo holds nothing back, so the one behind it is on its way.
  const pastFailed = photoTiles([item({ id: "a", state: "failed", tries: 1 }), item({ id: "b" })]);
  assert.deepEqual(pastFailed.map((tile) => tile.label), ["Not sent", "Sending"]);
  assert.deepEqual(photoTiles([item({ id: "a" }), item({ id: "b" })], { online: false }).map((tile) => tile.label), ["Waiting for signal", "Waiting for signal"]);
  assert.deepEqual(photoTiles([]), []);

  const tiles = (...list) => list.map((status) => ({ status }));
  assert.equal(waitingWords([]), "");
  assert.equal(waitingWords(tiles("sending")), "1 photo is saved on this device and still sending.");
  assert.equal(waitingWords(tiles("sending", "waiting"), { online: false }), "2 photos are saved on this device. They send when you have signal.");
  assert.equal(waitingWords(tiles("waiting"), { online: false }), "1 photo is saved on this device. It sends when you have signal.");
  assert.equal(waitingWords(tiles("sending", "waiting")), "2 photos are saved on this device. They send when you have signal.", "the server cannot be reached");
  assert.equal(waitingWords(tiles("failed", "sending")), "1 photo is saved on this device and still sending. 1 photo was not sent.");
  assert.equal(waitingWords(tiles("failed", "failed")), "2 photos were not sent.");

  // A photo the list already shows (the server echoes its key) is not shown a second time.
  const waiting = [item({ id: "a" }), item({ id: "b" }), { id: "c", kind: "chat" }];
  assert.deepEqual(waitingPhotos(waiting, [{ id: 1, client_key: "a" }, { id: 2, client_key: null }]).map((entry) => entry.id), ["b"]);
  assert.deepEqual(waitingPhotos([], []), []);
});

test("the photo card adds through the outbox, and the sender is loaded with the app", () => {
  const card = code("src/components/JobPhotos.jsx");
  assert.match(card, /useJobPhotoOutbox\(jobId, \{/);
  assert.doesNotMatch(card, /usePhotoUploads/, "no second way to add a job photo");
  assert.match(card, /Not saved on this device\. Keep this page open until it sends\./);
  // Polish pass 5: the outbox's own lines in the same box say device too, not phone.
  assert.doesNotMatch(code("src/utils/photoOutbox.js"), /this phone/);
  const hook = code("src/components/photos/useJobPhotoOutbox.js");
  // Made smaller first, then kept, with its size so the caps can count it.
  assert.match(hook, /await shrinkPhoto\(file, direct \? \{ maxSide: FULL_SIDE, thumbSide: THUMB_SIDE \} : undefined\)/);
  assert.match(hook, /getOutbox\(\)\.add\(PHOTO_KIND, payload, \{ scope, bytes \}\)/);
  assert.match(hook, /useOutboxItems\(scope\)/);
  const shared = code("src/components/photos/photoOutbox.js");
  assert.match(shared, /registerSender\(\s*PHOTO_KIND,/);
  assert.match(shared, /timeoutMs: OUTBOX_PHOTO_TIMEOUT_MS,\s*maxItems: OUTBOX_PHOTO_MAX_ITEMS,\s*maxBytes: OUTBOX_PHOTO_MAX_BYTES,\s*full: OUTBOX_PHOTOS_FULL,/);
  assert.match(shared, /failedBlocks: false/);
  assert.match(code("src/AppShell.jsx"), /^import "\.\/components\/photos\/photoOutbox";$/m);
  // The chat composer does not attach photos, so there is no second place to wire.
  assert.doesNotMatch(code("src/chat/Composer.jsx"), /type="file"/);
  for (const path of ["src/utils/photoOutbox.js", "src/components/photos/photoOutbox.js", "src/components/photos/useJobPhotoOutbox.js", "src/components/photos/WaitingPhotos.jsx"]) {
    assert.doesNotMatch(code(path), /setInterval|localStorage|sessionStorage/, path);
  }
});

let site;

before(async () => {
  site = await startVite();
});

after(async () => {
  await site?.close();
});

test("the tiles as drawn: Sending, Waiting for signal, and a refused photo with Retry and Remove", async () => {
  const { WaitingPhotoTile, PreparingPhotoTile, FailedPhotos } = await site.load("/src/components/photos/WaitingPhotos.jsx");
  const item = { id: "a", kind: PHOTO_KIND, state: "waiting", tries: 0, payload: picture().payload };
  const sending = await site.render(h(WaitingPhotoTile, { tile: { item, ...photoTile({ ...item, state: "sending" }, { percent: 40 }) }, onRemove() {} }));
  assert.equal(words(sending), "Before photo. Sending 40%", "the label it will be saved under shows on the tile");
  assert.match(sending, /role="progressbar"/);
  assert.match(sending, /<img src="blob:/, "the picture is drawn from what is saved on the phone");
  assert.doesNotMatch(sending, /<button/, "nothing to press while it is going out");

  const waiting = await site.render(h(WaitingPhotoTile, { tile: { item, ...photoTile(item, { online: false }) }, onRemove() {} }));
  assert.equal(words(waiting), "Before photo. Waiting for signal");
  assert.match(waiting, /aria-label="Remove photo\. It will not be sent\."/);
  // A full-size place to press, on a small tile.
  assert.match(waiting, /<button[^>]*class="[^"]*h-11 w-11/);

  assert.equal(words(await site.render(h(PreparingPhotoTile, { entry: { key: "p", error: null }, onDismiss() {} }))), "Getting ready");
  const unreadable = await site.render(h(PreparingPhotoTile, { entry: { key: "p", error: "Only photos can be added." }, onDismiss() {} }));
  assert.equal(words(unreadable), "Only photos can be added.");

  const failed = { ...item, state: "failed", error: "This job has the most photos it can hold." };
  const list = await site.render(h(FailedPhotos, { tiles: [{ item: failed, ...photoTile(failed) }], onRetry() {}, onRemove() {} }));
  assert.equal(words(list), "Not sent. Before photo. This job has the most photos it can hold. Retry Remove");
  assert.equal(list.match(/<button[^>]*class="[^"]*h-11/g).length, 2, "both buttons are full-size");
  assert.equal(await site.render(h(FailedPhotos, { tiles: [], onRetry() {}, onRemove() {} })), "");
});
