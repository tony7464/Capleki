// Run with: npm test. A job's conversation: its rules with no screen (who may remove what,
// photo messages, the Jobs list a page at a time, the unread counts), and its screens drawn
// by the real app on the server (the Job chat card, a thread with photos and event lines,
// the list's two parts). Plus checks of how the job pages are put together.
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { after, before, test } from "node:test";
import { createElement as h } from "react";
import {
  CONVERSATION_FRESH_MS,
  JOBS_PAGE,
  JOB_CARD_TAIL,
  JOB_CARD_WINDOW,
  LIST_POLL_MS,
  PHOTO_LINK_MS,
  PHOTO_RETRY_MS,
  SEGMENTS,
  addJobPage,
  arrivalWords,
  canEditNow,
  canRemoveAny,
  chatCounts,
  conversationStale,
  deleteAction,
  earlierUnreadWords,
  emptyThreadWords,
  isJobChat,
  jobConversationPath,
  jobDayText,
  jobPagePath,
  jobPageWords,
  jobsListPath,
  mergeJobPage,
  mergeMessages,
  newThread,
  newerConversation,
  oldestPhotoMessageId,
  photoLinksDue,
  previewText,
  removalWords,
  tailRows,
  threadPhotos,
  threadReducer,
  threadRows,
  unreadAbove,
  unreadMessages,
  withPhoto,
  withoutPhoto,
} from "../src/utils/chat.js";
import { createChatListStore, createOnPageStore, createSegmentStore } from "../src/utils/chatList.js";
import { createPoller } from "../src/utils/polling.js";
import { fakeBrowser } from "./pollingFakes.js";
import { code, part, startVite, words } from "./ssr.js";

let app;
let App;
let JobChatCardView;
let ThreadMessages;
let ThreadHeader;
let EarlierNote;
let OnPageNotice;
let ChatListView;
let SegmentTabs;

before(async () => {
  app = await startVite();
  ({ default: App } = await app.load("/src/App.jsx"));
  ({ JobChatCardView } = await app.load("/src/chat/JobChatCard.jsx"));
  ({ ThreadMessages } = await app.load("/src/chat/MessageBubble.jsx"));
  ({ ThreadHeader, EarlierNote } = await app.load("/src/chat/ChatThread.jsx"));
  ({ OnPageNotice } = await app.load("/src/chat/ChatDock.jsx"));
  ({ ChatListView, SegmentTabs } = await app.load("/src/chat/ChatList.jsx"));
});

after(async () => {
  await app?.close();
});

async function settle() {
  for (let turn = 0; turn < 10; turn += 1) await Promise.resolve();
}

const OWNER = { id: 1, name: "Olive Owner", role: "owner", business_name: "Test Co", companies: [] };
const LENA = { id: 2, name: "Lena Park", role: "employee", can_manage_clients: true, business_name: "Test Co", companies: [] };
const SAM = { id: 3, name: "Sam Ortiz", role: "employee", business_name: "Test Co", companies: [] };
const SUPPORT = { ...OWNER, support_view: { until: "2026-12-06T16:00:00+00:00" } };
const signedIn = (user) => ({ user, loading: false, logout: async () => {} });
const draw = (element, user = SAM, path = "/my-jobs/12") => app.render(element, { path, auth: signedIn(user) });

const UTC = { locale: "en-US", timeZone: "UTC" };
const NOW = Date.parse("2026-12-06T15:00:00Z");
const attr = (tag, name) => tag.match(new RegExp(`\\b${name}="([^"]*)"`))?.[1];
const openTag = (element) => element.match(/^<[^>]+>/)?.[0] || "";
const classes = (element) => (attr(openTag(element), "class") || "").split(" ");

const JOB = { id: 12, label: "Window cleaning · Pat Client", date: "2026-12-08", time: "09:00", status: "scheduled", kind: "work" };

function jobChat(id, extra = {}) {
  return {
    id,
    kind: "job",
    name: JOB.label,
    members: null,
    other: null,
    job: JOB,
    last_message: null,
    last_message_at: null,
    last_read_message_id: null,
    unread: 0,
    muted: false,
    can_post: true,
    cannot_post_reason: null,
    can_manage: false,
    can_leave: false,
    changes: 0,
    created_at: "2026-12-01T10:00:00+00:00",
    ...extra,
  };
}

const GROUP = jobChat(2, { kind: "group", name: "Gutter crew", job: null, members: [] });

const PHOTO = {
  id: 7,
  job_id: 12,
  note_id: null,
  kind: "before",
  caption: "Front windows",
  url: "/api/jobs/12/photos/7/file",
  thumb_url: "/api/jobs/12/photos/7/file?size=thumb",
  width: 1600,
  height: 800,
  size_bytes: 48211,
  original_filename: null,
  created_at: "2026-12-06T14:30:00+00:00",
  uploader: { id: 3, username: "sam", name: "Sam Ortiz", color: "#16a34a" },
  can_edit: true,
};

function message(id, extra = {}) {
  return {
    id,
    conversation_id: 44,
    kind: "text",
    body: `message ${id}`,
    deleted: false,
    author: { id: 3, name: "Sam Ortiz", color: "#16a34a" },
    mine: false,
    can_edit: false,
    can_delete: false,
    photo: null,
    client_key: null,
    created_at: "2026-12-06T14:50:00+00:00",
    edited_at: null,
    deleted_at: null,
    ...extra,
  };
}

const photoMessage = (id, extra = {}) => message(id, { kind: "photo", body: "", photo: PHOTO, ...extra });

// ---- Addresses and words ---------------------------------------------------------------

test("a job's conversation is asked for by the job, and the Jobs list a page at a time", () => {
  assert.equal(jobConversationPath(12), "/api/jobs/12/conversation");
  assert.equal(jobsListPath(), `/api/chat/conversations?scope=jobs&limit=${JOBS_PAGE}`);
  assert.equal(jobsListPath({ cursor: "1794195498525794.49" }), "/api/chat/conversations?scope=jobs&limit=30&cursor=1794195498525794.49");
});

test("the way back to the job is the owner's page for the owner and the crew's page for everyone else", () => {
  assert.equal(jobPagePath(OWNER, 12), "/jobs/12");
  assert.equal(jobPagePath(SUPPORT, 12), "/jobs/12");
  assert.equal(jobPagePath(LENA, 12), "/my-jobs/12");
  assert.equal(jobPagePath(SAM, 12), "/my-jobs/12");
  assert.equal(jobPageWords(JOB), "Open job");
  assert.equal(jobPageWords({ ...JOB, kind: "estimate" }), "Open visit");
});

test("a job's day reads the same wherever the reader is, with the year when it is another year", () => {
  assert.equal(jobDayText(JOB, { now: NOW, locale: "en-US" }), "Tue, Dec 8");
  assert.equal(jobDayText({ date: "2027-01-04" }, { now: NOW, locale: "en-US" }), "Jan 4, 2027");
  assert.equal(jobDayText({ date: "" }, { now: NOW }), "");
  assert.equal(jobDayText(null, { now: NOW }), "");
});

test("the unread counts: one for Team, one for Jobs, and their sum for the Chat tab and button", () => {
  assert.deepEqual(chatCounts({ unread: 4, jobs_unread: 2 }), { team: 4, jobs: 2, total: 6 });
  // An answer from before the server counted jobs, and no answer yet.
  assert.deepEqual(chatCounts({ unread: 4 }), { team: 4, jobs: 0, total: 4 });
  assert.deepEqual(chatCounts(undefined), { team: 0, jobs: 0, total: 0 });
  assert.deepEqual(chatCounts({ unread: -1, jobs_unread: "x" }), { team: 0, jobs: 0, total: 0 });
  assert.deepEqual(SEGMENTS.map(([value, label]) => `${value}:${label}`), ["team:Team", "jobs:Jobs"]);
});

test("a job's conversation has its own words when empty, and its last photo or event previews plainly", () => {
  assert.equal(isJobChat(jobChat(44)), true);
  assert.equal(isJobChat(GROUP), false);
  assert.equal(emptyThreadWords(jobChat(44)), "Nothing here yet. Notes, photos and updates on this job show here.");
  const photo = jobChat(44, { last_message: { id: 9, kind: "photo", author_name: "Sam Ortiz", body: "Front windows", deleted: false } });
  assert.equal(previewText(photo, LENA), "Sam: Front windows");
  assert.equal(previewText(photo, SAM), "You: Front windows");
  const event = jobChat(44, { last_message: { id: 9, kind: "system", author_name: null, body: "Sam Ortiz is on the way, about 20 min.", deleted: false } });
  assert.equal(previewText(event, LENA), "Sam Ortiz is on the way, about 20 min.");
});

// ---- Who may take a message away ---------------------------------------------------------

test("only the owner and managers may remove anyone's message, and only in a job's conversation", () => {
  assert.equal(canRemoveAny(jobChat(44), OWNER), true);
  assert.equal(canRemoveAny(jobChat(44), LENA), true);
  assert.equal(canRemoveAny(jobChat(44), SAM), false);
  for (const user of [OWNER, LENA, SAM]) assert.equal(canRemoveAny(GROUP, user), false, user.name);
  // A support view reads; it never removes.
  assert.equal(canRemoveAny(jobChat(44), SUPPORT), false);
  assert.equal(canRemoveAny(null, OWNER), false);
});

test("Delete is the author's for 15 minutes; Remove is the owner's and managers', at any time", () => {
  const at = (minutes) => NOW + minutes * 60000;
  const sent = new Date(NOW).toISOString();
  const mine = message(1, { mine: true, can_edit: true, can_delete: true, created_at: sent });
  const theirs = message(2, { can_delete: true, created_at: sent });
  // The author, in any conversation: Edit and Delete, until the 15 minutes run out.
  assert.equal(deleteAction(mine, { now: at(14) }), "delete");
  assert.equal(canEditNow(mine, at(14)), true);
  assert.equal(deleteAction(mine, { now: at(16) }), null);
  assert.equal(canEditNow(mine, at(16)), false);
  // The owner or a manager in a job's conversation: Remove on anyone's, also days later.
  assert.equal(deleteAction(theirs, { now: at(3000), removeAny: true }), "remove");
  assert.equal(deleteAction(mine, { now: at(16), removeAny: true }), "remove");
  // Their own fresh message is still simply theirs to delete.
  assert.equal(deleteAction(mine, { now: at(1), removeAny: true }), "delete");
  // A plain employee never gets it on someone else's: the server says no, and so does this.
  assert.equal(deleteAction(message(3, { can_delete: false }), { now: at(1), removeAny: false }), null);
  assert.equal(deleteAction(message(3, { can_delete: false }), { now: at(1), removeAny: true }), null);
  assert.equal(deleteAction(theirs, { now: at(1), removeAny: false }), null);
  // Never a line the app wrote, never one already deleted.
  assert.equal(deleteAction(message(4, { kind: "system", can_delete: true }), { now: at(1), removeAny: true }), null);
  assert.equal(deleteAction(message(5, { deleted: true, can_delete: true }), { now: at(1), removeAny: true }), null);
  // A photo: whoever may delete the photo itself (the server's can_delete), with no time limit.
  assert.equal(deleteAction(photoMessage(6, { mine: true, can_delete: true, created_at: sent }), { now: at(3000) }), "delete");
  assert.equal(deleteAction(photoMessage(7, { can_delete: true }), { now: at(3000) }), "remove");
  assert.equal(deleteAction(photoMessage(8, { can_delete: false }), { now: at(1), removeAny: true }), null);
  // An answer from before the server sent can_delete falls back to the author's own right.
  const old = message(9, { mine: true, can_edit: true, created_at: sent });
  delete old.can_delete;
  assert.equal(deleteAction(old, { now: at(1) }), "delete");
});

test("removing asks first, in words that say what everyone else will see", () => {
  assert.deepEqual(removalWords(message(1), "remove"), {
    action: "Remove",
    title: "Remove this message?",
    detail: "Everyone on the job will see that a message was removed.",
    busy: "Removing…",
  });
  assert.equal(removalWords(message(1), "delete").title, "Delete this message?");
  assert.equal(removalWords(message(1), "delete").action, "Delete");
  const photo = removalWords(photoMessage(2), "remove");
  assert.equal(photo.title, "Remove this photo?");
  assert.equal(photo.detail, "It is deleted from the job for everyone. This cannot be undone.");
  assert.equal(removalWords(photoMessage(2), "delete").title, "Delete this photo?");
});

// ---- Photo messages --------------------------------------------------------------------

test("a photo's new label or caption, and a change in who may remove a message, reach a thread already shown", () => {
  const shown = [message(1), photoMessage(2)];
  // The same again changes nothing: the very same array comes back.
  assert.equal(mergeMessages(shown, [photoMessage(2), message(1)]), shown);
  const relabelled = mergeMessages(shown, [photoMessage(2, { photo: { ...PHOTO, kind: "after", caption: "All done" } })]);
  assert.equal(relabelled[1].photo.kind, "after");
  assert.equal(relabelled[1].photo.caption, "All done");
  // The addresses the server hands out work for an hour: a newer copy's are the ones kept.
  const signed = { ...PHOTO, url: "https://r2.example/full?sig=2", thumb_url: "https://r2.example/thumb?sig=2" };
  const resigned = mergeMessages(shown, [photoMessage(2, { photo: signed })]);
  assert.equal(resigned[1].photo.thumb_url, "https://r2.example/thumb?sig=2");
  assert.equal(resigned[1].photo.url, "https://r2.example/full?sig=2");
  assert.equal(resigned[0], shown[0], "the other messages are the very same objects");
  const removable = mergeMessages(shown, [message(1, { can_delete: true })]);
  assert.equal(removable[0].can_delete, true);
  // A deleted photo's message wins over any older copy, and has no photo.
  const gone = mergeMessages(shown, [photoMessage(2, { deleted: true, photo: null, body: null })]);
  assert.equal(gone[1].deleted, true);
  assert.equal(mergeMessages(gone, [photoMessage(2)]), gone);
});

test("a thread with photos that has been open for 45 minutes asks for fresh addresses, before the hour they last", () => {
  const SERVER_LINK_MS = 60 * 60 * 1000; // SIGNED_URL_SECONDS in server/storage.py
  assert.ok(PHOTO_LINK_MS < SERVER_LINK_MS, "asked for again before they stop working");
  assert.ok(PHOTO_RETRY_MS >= 60000, "a picture that keeps failing asks at most once a minute");
  const loadedAt = NOW;
  const withPhotos = [message(1), photoMessage(2)];
  assert.equal(photoLinksDue(withPhotos, loadedAt, loadedAt + PHOTO_LINK_MS - 1), false);
  assert.equal(photoLinksDue(withPhotos, loadedAt, loadedAt + PHOTO_LINK_MS), true);
  // 70 minutes on, as when someone leaves the job's page open while working.
  assert.equal(photoLinksDue(withPhotos, loadedAt, loadedAt + 70 * 60 * 1000), true);
  // Nothing to refresh without a photo still there.
  assert.equal(photoLinksDue([message(1)], loadedAt, loadedAt + SERVER_LINK_MS), false);
  assert.equal(photoLinksDue([photoMessage(2, { deleted: true, photo: null })], loadedAt, loadedAt + SERVER_LINK_MS), false);
  // The messages are read again back to the oldest photo shown.
  assert.equal(oldestPhotoMessageId([message(1), photoMessage(2, { deleted: true, photo: null }), photoMessage(3), photoMessage(4)]), 3);
  assert.equal(oldestPhotoMessageId([message(1)]), 0);
});

test("fresh copies replace the addresses of photos already shown, and add nothing that was not shown", () => {
  let state = threadReducer(newThread(44), { type: "loaded", id: 44, answer: { messages: [message(5), photoMessage(6)], has_more: true, last_read_message_id: 6 } });
  const signed = { ...PHOTO, url: "https://r2.example/full?sig=9", thumb_url: "https://r2.example/thumb?sig=9" };
  const before = state;
  state = threadReducer(state, { type: "refreshed", id: 44, messages: [message(4), message(5), photoMessage(6, { photo: signed }), message(7)] });
  assert.deepEqual(state.messages.map((item) => item.id), [5, 6], "an older and a newer message are left to their own requests");
  assert.equal(state.messages[1].photo.url, "https://r2.example/full?sig=9");
  assert.equal(state.messages[0], before.messages[0]);
  assert.deepEqual([state.hasMore, state.lastReadId], [true, 6]);
  // The same again, or an answer for another conversation, changes nothing.
  assert.equal(threadReducer(state, { type: "refreshed", id: 44, messages: [photoMessage(6, { photo: signed })] }), state);
  assert.equal(threadReducer(state, { type: "refreshed", id: 45, messages: [photoMessage(6)] }), state);
  // Not before the thread has loaded.
  const loading = newThread(44);
  assert.equal(threadReducer(loading, { type: "refreshed", id: 44, messages: [photoMessage(6)] }), loading);
});

test("the thread asks for fresh photo addresses while it polls, and when a picture does not load", () => {
  const hook = code("src/chat/useThread.js");
  assert.match(hook, /if \(photoLinksDue\(state\.messages, linksAt\.current, Date\.now\(\)\)\) refreshPhotos\(\);/);
  assert.match(hook, /if \(Date\.now\(\) - linksTried\.current >= PHOTO_RETRY_MS\) freshLinks\(\);/);
  assert.match(hook, /dispatch\(\{ type: "refreshed", id, messages: fresh \}\);/);
  assert.match(hook, /linksAt\.current = Date\.now\(\);\s*dispatch\(\{ type: "loaded", id, answer \}\);/);
  assert.doesNotMatch(hook, /setInterval/);
  assert.match(code("src/chat/MessageBubble.jsx"), /<img src=\{photoSrc\(photo, "thumb"\)\} alt="" loading="lazy" onError=\{onError\}/);
  assert.match(code("src/chat/ChatThread.jsx"), /onPhotoError=\{thread\.refreshPhotos\}/);
});

test("the photos of a thread open one after another; a change or a delete here shows at once", () => {
  const other = { ...PHOTO, id: 8, kind: "after", caption: "" };
  const messages = [message(1), photoMessage(2), photoMessage(3, { deleted: true, photo: null }), photoMessage(4, { photo: other })];
  assert.deepEqual(threadPhotos(messages).map((photo) => photo.id), [7, 8]);
  const changed = withPhoto(messages[1], { ...PHOTO, caption: "Side windows" });
  assert.equal(changed.photo.caption, "Side windows");
  assert.equal(withPhoto(messages[3], { ...PHOTO, caption: "x" }), messages[3], "another photo's message is untouched");
  assert.equal(withPhoto(messages[0], PHOTO), messages[0]);
  const dropped = withoutPhoto(messages[1]);
  assert.deepEqual([dropped.deleted, dropped.photo, dropped.body, dropped.can_delete], [true, null, null, false]);
});

test("a photo from someone else is announced; an event line is not", () => {
  assert.equal(arrivalWords([photoMessage(2)]), "Sam Ortiz added a photo: Front windows");
  assert.equal(arrivalWords([photoMessage(2, { photo: { ...PHOTO, caption: "" } })]), "Sam Ortiz added a photo");
  assert.equal(arrivalWords([photoMessage(2, { mine: true })]), "");
  assert.equal(arrivalWords([message(3, { kind: "system", body: "Sam Ortiz marked the job complete." })]), "");
});

test("on a phone the card keeps the newest few rows, under their day, the first with its name", () => {
  const texts = [1, 2, 3, 4, 5, 6, 7, 8].map((id) => message(id, { created_at: `2026-12-0${id <= 3 ? 5 : 6}T10:0${id}:00+00:00` }));
  const rows = threadRows(texts, [], { now: NOW, ...UTC });
  assert.equal(JOB_CARD_TAIL, 5);
  const tail = tailRows(rows, 3);
  assert.equal(tail.cut, 5);
  assert.deepEqual(tail.rows.map((row) => (row.type === "day" ? row.label : row.message.id)), ["Today", 6, 7, 8]);
  // Message 6 was in the middle of a run; cut loose from it, it says who is talking.
  assert.equal(rows.find((row) => row.message?.id === 6).first, false);
  assert.equal(tail.rows[1].first, true);
  // Across a day change the divider is already inside what is kept.
  assert.deepEqual(tailRows(rows, 6).rows.map((row) => (row.type === "day" ? row.label : row.message.id)), ["Yesterday", 3, "Today", 4, 5, 6, 7, 8]);
  // Few enough: nothing is cut, and the same rows come back.
  const all = tailRows(rows, 8);
  assert.equal(all.cut, 0);
  assert.equal(all.rows, rows);
  // Something typed and not sent yet counts as one of the rows kept.
  const waiting = { id: "k", payload: { body: "Almost there" }, state: "sending", tries: 0, createdAt: NOW - 1000 };
  const withPending = tailRows(threadRows(texts, [waiting], { now: NOW, ...UTC }), 2);
  assert.deepEqual(withPending.rows.map((row) => row.type), ["day", "message", "pending"]);
});

test("unread is counted as the server counts it: typed messages and photos from others, after the last one read", () => {
  const mine = { mine: true, author: { id: 1, name: "Olive Owner" } };
  const all = [
    message(1),
    message(2, mine),
    message(3, { kind: "system", body: "Olive Owner moved the job to Thu, Dec 10 at 9:00 AM." }),
    photoMessage(4),
    message(5, { deleted: true, body: null }),
    message(6),
  ];
  assert.deepEqual(unreadMessages(all, 0).map((item) => item.id), [1, 4, 6]);
  assert.deepEqual(unreadMessages(all, 1).map((item) => item.id), [4, 6]);
  assert.deepEqual(unreadMessages(all, 6), []);
  // Someone who has read nothing here starts from when the conversation was made: notes
  // moved over from before job conversations existed keep their old times and are not unread.
  const moved = [message(1, { created_at: "2026-11-01T09:00:00+00:00" }), message(2, { created_at: "2026-12-06T14:00:00+00:00" })];
  assert.deepEqual(unreadMessages(moved, 0, { since: "2026-12-01T10:00:00+00:00" }).map((item) => item.id), [2]);
});

test("on a phone the card never marks read what it does not draw: 8 unread with 5 drawn leaves 3 above", () => {
  // The owner left 8 notes overnight; Sam has read nothing on this job yet.
  const notes = [1, 2, 3, 4, 5, 6, 7, 8].map((id) => message(id, { author: { id: 1, name: "Olive Owner" }, created_at: `2026-12-06T08:0${id}:00+00:00` }));
  const draw = (messages, count = JOB_CARD_TAIL) => tailRows(threadRows(messages, [], { now: NOW, ...UTC }), count).rows;
  const since = "2026-12-01T10:00:00+00:00";
  assert.deepEqual(unreadAbove(notes, draw(notes), 0, { since }), { count: 3, more: false });
  assert.equal(earlierUnreadWords({ count: 3, more: false }), "3 earlier unread messages.");
  assert.equal(earlierUnreadWords({ count: 1, more: false }), "1 earlier unread message.");
  // He had read the first three: everything unread is drawn, so the card may mark it read.
  assert.deepEqual(unreadAbove(notes, draw(notes), 3, { since }), { count: 0, more: false });
  assert.equal(earlierUnreadWords({ count: 0, more: false }), "");
  // His own messages and event lines above the cut are not unread.
  const mixed = [message(1, { mine: true }), message(2, { kind: "system" }), ...notes.slice(2)];
  assert.deepEqual(unreadAbove(mixed, draw(mixed), 0, { since }), { count: 1, more: false });
  // Few enough to draw them all.
  assert.deepEqual(unreadAbove(notes.slice(0, 4), draw(notes.slice(0, 4)), 0, { since }), { count: 0, more: false });
  // The unread ones go back past what is loaded: say so without a number.
  const page = notes.map((item) => ({ ...item, id: item.id + 100 }));
  assert.equal(unreadAbove(page, draw(page), 50, { since, hasMore: true }).more, true);
  assert.equal(unreadAbove(page, draw(page), 100, { since, hasMore: true }).more, false);
  assert.equal(unreadAbove(page, draw(page), 0, { since, hasMore: true }).more, true);
  assert.equal(earlierUnreadWords({ count: 3, more: true }), "Earlier unread messages.");
  // Old notes moved over, with more of them not loaded: not unread for someone new to the job.
  const old = notes.map((item) => ({ ...item, created_at: "2026-11-01T09:00:00+00:00" }));
  assert.deepEqual(unreadAbove(old, draw(old), 0, { since, hasMore: true }), { count: 0, more: false });
});

test("over the newest few messages: a 44px link to the full chat when unread ones are above, a quiet line otherwise", async () => {
  const unread = await draw(h(EarlierNote, { conversationId: 44, earlier: true, above: { count: 3, more: false } }));
  const link = part(unread, "a", "Open full chat");
  assert.equal(words(link), "3 earlier unread messages. Open full chat");
  assert.equal(attr(openTag(link), "href"), "/chat/44");
  assert.ok(classes(link).includes("min-h-11"));
  assert.doesNotMatch(words(unread), /Earlier messages are in the full chat/);
  const read = await draw(h(EarlierNote, { conversationId: 44, earlier: true, above: { count: 0, more: false } }));
  assert.equal(words(read), "Earlier messages are in the full chat.");
  assert.doesNotMatch(read, /<a\b/);
  assert.equal(await draw(h(EarlierNote, { conversationId: 44, earlier: false, above: { count: 0, more: false } })), "");
});

// ---- The Jobs list ---------------------------------------------------------------------

const at = (minute) => `2026-12-06T10:${String(minute).padStart(2, "0")}:00+00:00`;
const listed = (id, minute, extra = {}) => jobChat(id, { last_message_at: at(minute), ...extra });

test("a new first page goes over the Jobs list; older pages stay under it, and a job that left is dropped", () => {
  const held = [listed(5, 50), listed(4, 40), listed(3, 30), listed(2, 20), listed(1, 10)];
  // The whole list fits in one answer: it is the list.
  assert.deepEqual(mergeJobPage(held, { conversations: [listed(5, 50)], next_cursor: null }).map((item) => item.id), [5]);
  // A first page of three, with more behind it. Job 4 is not in it though it belongs between
  // 5 and 3: it is gone. Jobs 2 and 1 are older than the page and stay. Job 1 has moved up.
  const page = { conversations: [listed(1, 55), listed(5, 50), listed(3, 30)], next_cursor: "c" };
  assert.deepEqual(mergeJobPage(held, page).map((item) => item.id), [1, 5, 3, 2]);
  assert.deepEqual(mergeJobPage([], { conversations: [], next_cursor: null }), []);
  assert.deepEqual(mergeJobPage(held, null), []);
  // An older page goes under, each job once, the newer copy kept.
  const more = addJobPage([listed(5, 50), listed(4, 40)], { conversations: [listed(4, 40, { unread: 2 }), listed(3, 30)], next_cursor: null });
  assert.deepEqual(more.map((item) => [item.id, item.unread]), [[5, 0], [4, 2], [3, 0]]);
});

function jobsStore() {
  const browser = fakeBrowser();
  const asks = [];
  const store = createChatListStore({
    paged: true,
    load: (cursor) => new Promise((resolve, reject) => asks.push({ cursor, resolve, reject })),
    makePoller: (given) => createPoller({ ...given, ...browser.poller }),
  });
  return { browser, asks, store };
}

test("the Jobs list asks for its newest page again and again, and for older pages only when told to", async () => {
  const { browser, asks, store } = jobsStore();
  store.setIdentity("3");
  const stop = store.watch();
  await settle();
  assert.deepEqual(asks.map((ask) => ask.cursor), [null]);
  // Nothing to show more of before the first answer.
  store.more();
  assert.equal(asks.length, 1);
  asks[0].resolve({ conversations: [listed(5, 50), listed(4, 40)], next_cursor: "after-4" });
  await settle();
  assert.deepEqual(store.getSnapshot().conversations.map((item) => item.id), [5, 4]);
  assert.equal(store.getSnapshot().hasMore, true);
  // Show more: the page after the cursor, put under the list. Pressing twice asks once.
  store.more();
  store.more();
  await settle();
  assert.deepEqual(asks.map((ask) => ask.cursor), [null, "after-4"]);
  assert.equal(store.getSnapshot().loadingMore, true);
  asks[1].resolve({ conversations: [listed(3, 30), listed(2, 20)], next_cursor: null });
  await settle();
  assert.deepEqual(store.getSnapshot().conversations.map((item) => item.id), [5, 4, 3, 2]);
  assert.deepEqual([store.getSnapshot().hasMore, store.getSnapshot().loadingMore], [false, false]);
  // The next poll is the newest page again: the older page stays where it is.
  browser.timers.tick();
  await settle();
  assert.equal(asks[2].cursor, null);
  asks[2].resolve({ conversations: [listed(6, 55), listed(5, 50)], next_cursor: "after-5" });
  await settle();
  assert.deepEqual(store.getSnapshot().conversations.map((item) => item.id), [6, 5, 4, 3, 2]);
  assert.equal(store.getSnapshot().hasMore, false, "the older pages already shown reached the end");
  stop();
  assert.equal(browser.timers.running(), 0);
});

test("Show more never sticks on Loading when a poll moves where the next page starts while it is on its way", async () => {
  const { browser, asks, store } = jobsStore();
  store.setIdentity("3");
  const stop = store.watch();
  await settle();
  asks[0].resolve({ conversations: [listed(5, 50), listed(4, 40)], next_cursor: "after-4" });
  await settle();
  store.more();
  await settle();
  assert.equal(asks[1].cursor, "after-4");
  // The 20 second poll goes out and comes back first: job 9, from a later page, has a new
  // message, so the newest page now ends one job earlier.
  browser.timers.tick();
  await settle();
  assert.equal(asks[2].cursor, null);
  asks[2].resolve({ conversations: [listed(9, 55), listed(5, 50)], next_cursor: "after-5" });
  await settle();
  // The late page starts in the wrong place: it is not used, and the right one is asked for.
  asks[1].resolve({ conversations: [listed(3, 30)], next_cursor: null });
  await settle();
  assert.deepEqual(store.getSnapshot().conversations.map((item) => item.id), [9, 5, 4], "job 3 from the late page is not there");
  assert.equal(asks.length, 4);
  assert.equal(asks[3].cursor, "after-5");
  assert.equal(store.getSnapshot().loadingMore, true);
  asks[3].resolve({ conversations: [listed(4, 40), listed(3, 30)], next_cursor: null });
  await settle();
  assert.deepEqual(store.getSnapshot().conversations.map((item) => item.id), [9, 5, 4, 3]);
  assert.deepEqual([store.getSnapshot().hasMore, store.getSnapshot().loadingMore], [false, false]);
  stop();
});

test("when the poll finds the whole list now fits one page, a late older page just stops loading", async () => {
  const { browser, asks, store } = jobsStore();
  store.setIdentity("3");
  const stop = store.watch();
  await settle();
  asks[0].resolve({ conversations: [listed(5, 50), listed(4, 40)], next_cursor: "after-4" });
  await settle();
  store.more();
  await settle();
  browser.timers.tick();
  await settle();
  asks[2].resolve({ conversations: [listed(5, 50)], next_cursor: null });
  await settle();
  asks[1].resolve({ conversations: [listed(3, 30)], next_cursor: null });
  await settle();
  assert.equal(asks.length, 3, "nothing more to ask for");
  assert.deepEqual(store.getSnapshot().conversations.map((item) => item.id), [5]);
  assert.deepEqual([store.getSnapshot().hasMore, store.getSnapshot().loadingMore], [false, false]);
  stop();
});

test("an older page that fails says why and can be asked for again; signing out forgets it all", async () => {
  const { asks, store } = jobsStore();
  store.setIdentity("3");
  store.watch();
  await settle();
  asks[0].resolve({ conversations: [listed(5, 50)], next_cursor: "after-5" });
  await settle();
  store.more();
  await settle();
  asks[1].reject(Object.assign(new Error("busy"), { status: 500 }));
  await settle();
  assert.equal(store.getSnapshot().moreError.status, 500);
  assert.equal(store.getSnapshot().loadingMore, false);
  assert.equal(store.getSnapshot().hasMore, true);
  store.more();
  await settle();
  assert.equal(asks[2].cursor, "after-5");
  assert.equal(store.getSnapshot().moreError, null);
  // Someone else signs in while it is on its way: the late page is dropped.
  store.setIdentity("9");
  asks[2].resolve({ conversations: [listed(4, 40)], next_cursor: null });
  await settle();
  assert.deepEqual(store.getSnapshot().conversations, []);
  assert.equal(store.getSnapshot().hasMore, false);
  store.setIdentity(null);
});

test("a fresher copy of a job's conversation replaces its row, and never adds a row the server did not list", async () => {
  const { asks, store } = jobsStore();
  store.setIdentity("3");
  store.watch();
  await settle();
  asks[0].resolve({ conversations: [listed(5, 50, { unread: 2 })], next_cursor: null });
  await settle();
  store.update(listed(5, 50, { unread: 0 }));
  assert.equal(store.getSnapshot().conversations[0].unread, 0);
  // A job with nothing said yet, opened from its page: not in the Jobs list.
  store.update(jobChat(77));
  assert.deepEqual(store.getSnapshot().conversations.map((item) => item.id), [5]);
  store.setIdentity(null);
});

test("of two copies of a job's conversation the one further along is shown; the list's when neither is", () => {
  const visit = jobChat(44, { last_message: { id: 90 }, changes: 3, job: { ...JOB, date: "2026-12-08" } });
  // The owner moved the job: an event line (a newer last message) and a new day.
  const moved = jobChat(44, { last_message: { id: 91 }, changes: 3, job: { ...JOB, date: "2026-12-10" } });
  assert.equal(newerConversation(visit, moved), moved, "the Jobs list's fresh row beats the copy kept from an earlier visit");
  assert.equal(newerConversation(moved, visit), moved, "and a stale list row never beats a copy read since");
  // An edit or a delete moves `changes` on without a new message.
  const edited = jobChat(44, { last_message: { id: 90 }, changes: 4 });
  assert.equal(newerConversation(edited, visit), edited);
  assert.equal(newerConversation(visit, edited), edited);
  // Nothing to tell them apart: the second, which is where the list's copy is passed.
  const same = jobChat(44, { last_message: { id: 90 }, changes: 3, job: { ...JOB, date: "2026-12-09" } });
  assert.equal(newerConversation(visit, same), same);
  assert.equal(newerConversation(visit, undefined), visit);
  assert.equal(newerConversation(undefined, moved), moved);
  assert.equal(newerConversation(undefined, undefined), null);
});

test("a job's conversation kept from an earlier visit is read again when a thread opens on it", () => {
  const readAt = NOW;
  assert.equal(conversationStale(jobChat(44), readAt, readAt + CONVERSATION_FRESH_MS), false);
  assert.equal(conversationStale(jobChat(44), readAt, readAt + CONVERSATION_FRESH_MS + 1), true);
  assert.equal(conversationStale(jobChat(44), undefined, NOW), true, "never read by itself");
  assert.ok(CONVERSATION_FRESH_MS > LIST_POLL_MS, "a row the list has just brought is not read a second time");
  // The team's conversations come whole with their list.
  assert.equal(conversationStale(GROUP, undefined, NOW), false);
  assert.equal(conversationStale(null, undefined, NOW), false);
  const store = code("src/chat/chatStore.js");
  // A thread looks in the Jobs list too, so opening a row needs no request and shows its name at once.
  assert.match(store, /const listed = useSyncExternalStore\(jobChats\.subscribe, jobChats\.getSnapshot, jobChats\.getSnapshot\);/);
  assert.match(store, /newerConversation\(opened\.conversations\.find\(byId\), listed\.conversations\.find\(byId\)\)/);
  assert.match(store, /if \(conversationStale\(held\[0\] \|\| held\[1\], fetchedAt\.get\(id\)\)\) refreshConversation\(id\)/);
  // Every way a job's conversation arrives is timed: its page, a single ask, a list answer.
  assert.equal(store.match(/noteFetched\(conversation\);/g).length, 2);
  assert.match(store, /onAnswer: \(conversations\) => conversations\.forEach\(noteFetched\)/);
  // A copy read by the job's page also goes over its row in the Jobs list, so the two never disagree.
  assert.match(store, /openJobChats\.upsert\(conversation\);\s*jobChats\.update\(conversation\);\s*\}\s*setFound/);
});

test("a conversation the page shows is known to the corner window, for as long as the page shows it", () => {
  const onPage = createOnPageStore();
  let calls = 0;
  const stop = onPage.subscribe(() => {
    calls += 1;
  });
  assert.deepEqual(onPage.getSnapshot(), []);
  const hide = onPage.show(44);
  assert.deepEqual(onPage.getSnapshot(), [44]);
  assert.equal(calls, 1);
  // Shown twice (a page drawn again before the old one is gone): still there until both stop.
  const hideAgain = onPage.show(44);
  assert.equal(calls, 1);
  const same = onPage.getSnapshot();
  hide();
  hide();
  assert.equal(onPage.getSnapshot(), same);
  assert.equal(onPage.getSnapshot().includes(44), true);
  hideAgain();
  assert.deepEqual(onPage.getSnapshot(), []);
  assert.equal(calls, 2);
  stop();
});

test("the corner window never draws a second thread for the conversation on the job's page; it points to the card", async () => {
  const html = await draw(h(OnPageNotice, { onBack() {}, onShow() {} }), OWNER, "/jobs/12");
  assert.match(words(html), /This chat is open on the job page, under Job chat\./);
  assert.doesNotMatch(html, /role="log"|<textarea/);
  const show = part(html, "button", "Show it there");
  assert.ok(classes(show).includes("h-11"));
  assert.match(html, /<button\b[^>]*aria-label="Back to conversations"/);
  const dock = code("src/chat/ChatDock.jsx");
  assert.match(dock, /const onPage = usePageChats\(\)\.includes\(conversationId\);/);
  assert.match(dock, /\) : onPage \? \(\s*<OnPageNotice/);
  assert.equal(dock.match(/<ChatThread\b/g).length, 1);
  assert.match(dock, /document\.getElementById\(JOB_CHAT_CARD_ID\)\?\.scrollIntoView/);
  // The card says which conversation it shows, and is what the window scrolls to.
  const card = code("src/chat/JobChatCard.jsx");
  assert.match(card, /useEffect\(\(\) => \(id \? pageChats\.show\(id\) : undefined\), \[id\]\);/);
  assert.match(card, /id=\{JOB_CHAT_CARD_ID\}/);
  const owner = await draw(h(JobChatCardView, { conversation: jobChat(44) }), OWNER, "/jobs/12");
  assert.match(owner, /<section\b[^>]*id="job-chat"/);
});

test("the list remembers which part is showing, and goes back to Team for the next person", () => {
  const segment = createSegmentStore();
  let calls = 0;
  const stop = segment.subscribe(() => {
    calls += 1;
  });
  assert.equal(segment.getSnapshot(), "team");
  segment.set("jobs");
  segment.set("jobs");
  assert.equal(segment.getSnapshot(), "jobs");
  assert.equal(calls, 1);
  segment.reset();
  assert.equal(segment.getSnapshot(), "team");
  stop();
  segment.set("jobs");
  assert.equal(calls, 2);
});

// ---- The Job chat card -----------------------------------------------------------------

test("the Job chat card is the conversation itself, for the owner and for the crew: messages, a box to type in, and a way to the full chat", async () => {
  for (const [user, path] of [[OWNER, "/jobs/12"], [SAM, "/my-jobs/12"], [LENA, "/my-jobs/12"]]) {
    const html = await draw(h(JobChatCardView, { conversation: jobChat(44) }), user, path);
    assert.match(html, /<h2[^>]*>Job chat<\/h2>/, user.name);
    assert.match(words(html), /Notes, photos and updates\. Everyone on this job sees them\./);
    // The same thread as the chat page: a log of messages (still loading here, nothing is fetched on the server).
    assert.match(html, /role="log"/);
    assert.match(words(html), /Loading messages/);
    // The box to type in is there at once: 16px text, a 44px Send button.
    const box = html.match(/<textarea\b[^>]*>/)?.[0] || "";
    assert.equal(attr(box, "aria-label"), "Message");
    assert.ok(attr(box, "class").split(" ").includes("text-base"));
    assert.ok(attr(box, "class").split(" ").includes("min-h-11"));
    assert.doesNotMatch(box, /autofocus/i, "the card never opens the keyboard by itself");
    const send = html.match(/<button\b[^>]*aria-label="Send"[^>]*>/)[0];
    for (const name of ["h-11", "w-11"]) assert.ok(attr(send, "class").split(" ").includes(name));
    // "Open full chat" goes to the conversation on the chat page, and is 44px tall.
    const link = part(html, "a", "Open full chat");
    assert.equal(attr(openTag(link), "href"), "/chat/44");
    assert.ok(classes(link).includes("h-11"));
    // No header of its own inside the card, and nothing about money.
    assert.doesNotMatch(html, /Back to conversations/);
    assert.doesNotMatch(words(html), /\$|price|invoice|paid/i);
  }
});

test("on a phone the card has no window of its own to scroll; on a computer it is a set height", async () => {
  const phone = await draw(h(JobChatCardView, { conversation: jobChat(44), wide: false }));
  const log = (html) => html.match(/<div\b[^>]*role="log"[^>]*>/)[0];
  assert.doesNotMatch(attr(log(phone), "class"), /overflow-y-auto/);
  assert.doesNotMatch(phone, /h-\[28rem\]/);
  const computer = await draw(h(JobChatCardView, { conversation: jobChat(44), wide: true }));
  assert.match(attr(log(computer), "class"), /h-full overflow-y-auto/);
  assert.match(computer, /h-\[28rem\]/);
  // Scrolling past either end of the window moves the page: it never holds the page still.
  assert.doesNotMatch(computer, /overscroll-contain/);
  assert.doesNotMatch(phone, /overscroll-contain/);
});

test("the card is a window only on a computer: a phone held sideways, or a tablet, keeps the phone's card", () => {
  // The same parts a browser checks, read out of the query the card uses.
  const needs = Object.fromEntries([...JOB_CARD_WINDOW.matchAll(/\(([a-z-]+): ([^)]+)\)/g)].map(([, name, value]) => [name, value]));
  assert.deepEqual(needs, { "min-width": "48rem", "min-height": "40rem", hover: "hover", pointer: "fine" });
  assert.equal(JOB_CARD_WINDOW.split(" and ").length, 4, "all four must hold");
  const windowed = ({ width, height, mouse }) => width >= 48 * 16 && height >= 40 * 16 && mouse;
  assert.equal(windowed({ width: 932, height: 430, mouse: false }), false, "an iPhone Pro Max held sideways");
  assert.equal(windowed({ width: 844, height: 390, mouse: false }), false);
  assert.equal(windowed({ width: 1024, height: 768, mouse: false }), false, "a tablet: the page scrolls, by touch");
  assert.equal(windowed({ width: 1280, height: 720, mouse: true }), true);
  assert.ok(40 * 16 > 28 * 16, "the 28rem window always fits the screen it is shown on");
  const card = code("src/chat/JobChatCard.jsx");
  assert.match(card, /const wide = useMediaQuery\(JOB_CARD_WINDOW\);/);
  assert.doesNotMatch(card, /min-width: 48rem/);
});

test("on a phone nothing cuts off a message's menu at the card's edge; the rounded corners are the thread's own", async () => {
  const wrapper = (html) => html.match(/<div class="([^"]*)">(?:<!--[^>]*-->)*<section aria-label="Conversation/)?.[1].split(" ") || [];
  const phone = await draw(h(JobChatCardView, { conversation: jobChat(44), wide: false }));
  assert.ok(wrapper(phone).length > 0);
  assert.ok(!wrapper(phone).some((name) => name.startsWith("overflow-")), "the menu and its confirm box open over what is under the card");
  const computer = await draw(h(JobChatCardView, { conversation: jobChat(44), wide: true }));
  assert.ok(wrapper(computer).includes("overflow-hidden"));
  // With nothing clipping them, the thread and the box to type in round their own bottom corners.
  const section = phone.match(/<section aria-label="Conversation[^>]*>/)[0];
  assert.ok(attr(section, "class").split(" ").includes("rounded-b-2xl"));
  assert.ok(attr(phone.match(/<form\b[^>]*>/)[0], "class").split(" ").includes("rounded-b-2xl"));
  const closed = await draw(h(JobChatCardView, { conversation: jobChat(44, { can_post: false, cannot_post_reason: "Nothing can be sent here." }), wide: false }));
  assert.match(closed, /<div class="[^"]*rounded-b-2xl[^"]*"><p role="note"/);
  // The full chat keeps its square, full-width box at the bottom of the screen.
  assert.doesNotMatch(code("src/chat/Composer.jsx").match(/embedded \? "rounded-b-2xl pb-2" : "([^"]*)"/)[1], /rounded/);
});

test("the card says so while it loads and when it fails (with Try again); a support view of a quiet job has nothing to open or send", async () => {
  const loading = await draw(h(JobChatCardView, { conversation: null }));
  assert.match(words(loading), /Job chat .*Loading job chat/);
  assert.doesNotMatch(loading, /Open full chat|<textarea/);
  const failed = await draw(h(JobChatCardView, { conversation: null, error: { status: 500, data: {} }, onRetry() {} }));
  assert.match(words(part(failed, "div", "did not load")), /The job chat did not load\. Something went wrong\. Try again\. Try again/);
  assert.ok(classes(part(failed, "button", "Try again")).includes("h-11"));
  const support = await draw(h(JobChatCardView, { conversation: jobChat(null, { can_post: false }) }), SUPPORT, "/jobs/12");
  assert.match(words(support), /Nothing here yet\. Notes, photos and updates on this job show here\./);
  assert.doesNotMatch(support, /Open full chat|<textarea|role="log"/);
});

test("where the server says nothing can be sent (a support view), the card shows the reason instead of a box", async () => {
  const html = await draw(h(JobChatCardView, { conversation: jobChat(44, { can_post: false }) }), SUPPORT, "/jobs/12");
  assert.doesNotMatch(html, /<textarea/);
  assert.match(words(html), /A support view is read only\. Nothing can be sent\./);
});

// ---- A job's thread ----------------------------------------------------------------------

const THREAD = [
  message(1, { created_at: "2026-12-06T14:00:00+00:00", body: "Gate code is 4471" }),
  message(2, { kind: "system", created_at: "2026-12-06T14:10:00+00:00", body: "Sam Ortiz is on the way, about 20 min." }),
  photoMessage(3, { created_at: "2026-12-06T14:30:00+00:00" }),
  photoMessage(4, {
    created_at: "2026-12-06T14:31:00+00:00",
    author: { id: 2, name: "Lena Park", color: "#2563eb" },
    mine: true,
    can_delete: true,
    photo: { ...PHOTO, id: 8, kind: "issue", caption: '<img src=x onerror="alert(1)"> cracked pane', thumb_url: "/api/jobs/12/photos/8/file?size=thumb" },
  }),
  photoMessage(5, { created_at: "2026-12-06T14:32:00+00:00", deleted: true, photo: null, body: null }),
  message(6, { kind: "system", created_at: "2026-12-06T14:40:00+00:00", body: "Sam Ortiz marked the job complete." }),
];

function drawThread(extra = {}, user = LENA) {
  const rows = threadRows(THREAD, [], { now: NOW });
  return draw(h(ThreadMessages, { rows, now: NOW, onEdit: async () => {}, onDelete: async () => {}, onOpenPhoto() {}, ...extra }), user);
}

test("a photo message is a picture to tap, with its label on it and its caption under it", async () => {
  const html = await drawThread();
  const buttons = [...html.matchAll(/<button\b[^>]*aria-label="Open [^"]*photo[^"]*"[^>]*>[\s\S]*?<\/button>/g)].map(([button]) => button);
  assert.equal(buttons.length, 2, "the deleted photo has no picture");
  assert.equal(attr(openTag(buttons[0]), "aria-label"), "Open before photo: Front windows");
  // The small picture, not the full-size file, and it loads only when scrolled to.
  const image = buttons[0].match(/<img\b[^>]*>/)[0];
  assert.match(attr(image, "src"), /\/api\/jobs\/12\/photos\/7\/file\?size=thumb$/);
  assert.equal(attr(image, "loading"), "lazy");
  assert.equal(attr(image, "alt"), "");
  // The label is a chip on the picture: one of Before, After, Progress, Issue.
  assert.match(words(buttons[0]), /^Before$/);
  assert.match(words(buttons[1]), /^Issue$/);
  // Big enough to tap.
  for (const name of ["h-40", "w-40"]) assert.ok(classes(buttons[0]).includes(name));
  // The caption sits under the picture, in 16px text.
  assert.match(html, /<p class="[^"]*\btext-base\b[^"]*">Front windows<\/p>/);
  // Who added it and when, as on any message.
  assert.match(words(html), /Sam Ortiz .*Before Front windows/);
});

test("a caption is only ever text: nothing typed into one is drawn as HTML", async () => {
  const html = await drawThread();
  assert.match(html, /&lt;img src=x onerror=&quot;alert\(1\)&quot;&gt; cracked pane/);
  assert.doesNotMatch(html, /<img src=x|onerror="alert/);
  // The only pictures are the two thumbnails.
  assert.equal((html.match(/<img\b/g) || []).length, 2);
});

test("event lines are centred and quiet, with no name, no bubble and no menu; a deleted photo says so", async () => {
  const html = await drawThread();
  for (const line of ["Sam Ortiz is on the way, about 20 min.", "Sam Ortiz marked the job complete."]) {
    const found = [...html.matchAll(/<div class="([^"]*)"><span[^>]*><span>([^<]*)<\/span><\/span><\/div>/g)].find(([, , text]) => text === line);
    assert.ok(found, line);
    for (const name of ["text-center", "text-xs", "text-muted"]) assert.ok(found[1].split(" ").includes(name), `${line}: ${name}`);
  }
  assert.match(html, /<span class="italic text-muted">Photo deleted<\/span>/);
  // In order, oldest first.
  const text = words(html);
  const order = ["Gate code is 4471", "is on the way", "Front windows", "cracked pane", "Photo deleted", "marked the job complete"];
  let from = 0;
  for (const piece of order) {
    const found = text.indexOf(piece, from);
    assert.ok(found >= from, piece);
    from = found;
  }
});

// What the server sends each person for the same three messages in a job's conversation:
// one from Sam a day ago, one from Lena a day ago, and an event line.
function asSeenBy(user) {
  const manager = user.role === "owner" || Boolean(user.can_manage_clients);
  const old = "2026-12-05T09:00:00+00:00";
  return [
    message(1, { created_at: old, mine: user.id === 3, can_delete: manager }),
    message(2, { created_at: old, author: { id: 2, name: "Lena Park", color: "#2563eb" }, mine: user.id === 2, can_delete: manager }),
    message(3, { kind: "system", created_at: old, body: "Sam Ortiz started work." }),
  ];
}

test("the owner and a manager get a menu on every typed message in a job's conversation; a plain employee gets none", async () => {
  const menus = async (user, conversation) => {
    const rows = threadRows(asSeenBy(user), [], { now: NOW });
    const html = await draw(
      h(ThreadMessages, { rows, now: NOW, removeAny: canRemoveAny(conversation, user), onEdit: async () => {}, onDelete: async () => {} }),
      user,
    );
    return [...html.matchAll(/<button\b[^>]*aria-label="Message options"[^>]*>/g)].map(([tag]) => tag);
  };
  for (const user of [OWNER, LENA]) {
    const found = await menus(user, jobChat(44));
    assert.equal(found.length, 2, `${user.name}: both messages, never the event line`);
    for (const tag of found) for (const name of ["h-11", "w-11"]) assert.ok(attr(tag, "class").split(" ").includes(name));
  }
  assert.equal((await menus(SAM, jobChat(44))).length, 0, "an employee, a day later: nothing, not even on their own");
  // The same people in a team conversation have no such right.
  assert.equal((await menus(OWNER, GROUP)).length, 0);
  // A support view passes no way to delete at all.
  const rows = threadRows(asSeenBy(OWNER), [], { now: NOW });
  const readOnly = await draw(h(ThreadMessages, { rows, now: NOW, removeAny: false }), SUPPORT);
  assert.doesNotMatch(readOnly, /Message options/);
});

test("the menu says Remove (or Delete for the author's own fresh message) and asks before it does anything", () => {
  const bubble = code("src/chat/MessageBubble.jsx");
  // The words come from removalWords, by what deleteAction allows.
  assert.match(bubble, /const removal = onDelete \? deleteAction\(message, \{ now, removeAny \}\) : null;/);
  assert.match(bubble, /const words = removalWords\(message, removal\);/);
  // The menu line only opens the question; the question's own button does the removing.
  assert.match(bubble, /role="menuitem"[^>]*onClick=\{\(\) => setMenu\("confirm"\)\}>\s*\{words\.action\}/);
  assert.match(bubble, /role="alertdialog" aria-label=\{words\.title\}/);
  assert.match(bubble, /<Button variant="danger" className="h-11" autoFocus onClick=\{remove\} disabled=\{busy\}>/);
  assert.equal(bubble.match(/onDelete\(message\)/g).length, 1, "one place deletes, behind the question");
  // The thread decides who may from the conversation and the person signed in.
  assert.match(code("src/chat/ChatThread.jsx"), /removeAny=\{canRemoveAny\(conversation, user\)\}/);
  assert.match(code("src/chat/ChatThread.jsx"), /onDelete=\{readOnly \? undefined : remove\}/);
});

test("a photo message opens the same full-size viewer the Photos card uses", () => {
  const thread = code("src/chat/ChatThread.jsx");
  assert.match(thread, /import PhotoLightbox from "\.\.\/components\/photos\/PhotoLightbox";/);
  assert.match(code("src/components/JobPhotos.jsx"), /import PhotoLightbox from "\.\/photos\/PhotoLightbox";/);
  assert.match(thread, /onOpenPhoto=\{setOpenPhoto\}/);
  assert.match(thread, /<PhotoLightbox\s+photos=\{photos\}/);
  // A support view cannot change or delete a photo from there.
  assert.match(thread, /canEdit=\{readOnly \? \(\) => false : undefined\}/);
});

// ---- The header and the list ---------------------------------------------------------------

test("a job conversation's header names the job and its day, and is a link back to the right job page", async () => {
  for (const [user, href] of [[OWNER, "/jobs/12"], [LENA, "/my-jobs/12"], [SAM, "/my-jobs/12"]]) {
    const html = await draw(h(ThreadHeader, { conversation: jobChat(44), me: user, back: { to: "/chat" } }), user, "/chat/44");
    const link = part(part(html, "h2"), "a", "Open job");
    assert.equal(attr(openTag(link), "href"), href, user.name);
    assert.ok(classes(link).includes("min-h-11"), "44px tall");
    assert.match(words(link), /^Window cleaning · Pat Client , Tue, Dec 8 · \. Open job$/);
  }
  const visit = jobChat(45, { job: { ...JOB, kind: "estimate" } });
  assert.match(words(await draw(h(ThreadHeader, { conversation: visit, me: SAM }), SAM, "/chat/45")), /Open visit/);
});

test("the list has two parts, Team and Jobs, each with its own unread count in words", async () => {
  const html = await draw(h(SegmentTabs, { segment: "team", counts: { team: 3, jobs: 1 }, onChange() {} }), LENA, "/chat");
  const buttons = [...html.matchAll(/<button\b[^>]*>[\s\S]*?<\/button>/g)].map(([button]) => button);
  assert.deepEqual(buttons.map((button) => words(button)), ["Team 3 , 3 unread messages", "Jobs 1 , 1 unread message"]);
  assert.deepEqual(buttons.map((button) => attr(openTag(button), "aria-pressed")), ["true", "false"]);
  for (const button of buttons) {
    assert.ok(classes(button).includes("h-11"), "44px tall");
    assert.ok(classes(button).includes("text-base"), "16px text");
  }
  // The one showing is bolder too, not only a different colour.
  assert.ok(classes(buttons[0]).includes("font-semibold"));
  assert.ok(!classes(buttons[1]).includes("font-semibold"));
  // Nothing unread: no number.
  const quiet = await draw(h(SegmentTabs, { segment: "jobs", counts: { team: 0, jobs: 0 }, onChange() {} }), LENA, "/chat");
  assert.equal(words(quiet), "Team Jobs");
  assert.doesNotMatch(quiet, /unread/);
});

test("a job's row shows the job, its day, the last thing that happened and its unread count, and links to /chat/<id>", async () => {
  const busy = jobChat(44, {
    last_message: { id: 91, kind: "photo", author_name: "Sam Ortiz", body: "Front windows", deleted: false },
    last_message_at: "2026-12-06T14:30:00+00:00",
    unread: 2,
  });
  const quiet = jobChat(45, {
    name: "Gutters · Ann Lee",
    job: { ...JOB, id: 13, label: "Gutters · Ann Lee", date: "2026-12-10" },
    last_message: { id: 80, kind: "system", author_name: null, body: "Lena Park moved the job to Thu, Dec 10 at 2:30 PM.", deleted: false },
    last_message_at: "2026-12-05T10:00:00+00:00",
  });
  const list = { who: "2", loaded: true, loading: false, error: null, conversations: [busy, quiet], hasMore: true, loadingMore: false, moreError: null };
  const html = await draw(h(ChatListView, { jobs: true, list, me: LENA, now: NOW, linkTo: (id) => `/chat/${id}`, onMore() {} }), LENA, "/chat");
  assert.match(html, /<ul aria-label="Job conversations"/);
  const rows = [...html.matchAll(/<li>[\s\S]*?<\/li>/g)].map(([row]) => row);
  assert.equal(rows.length, 2);
  assert.match(words(rows[0]), /^Window cleaning · Pat Client Tue, Dec 8 .*Sam: Front windows 2 2 unread messages$/);
  assert.match(words(rows[1]), /^Gutters · Ann Lee Thu, Dec 10 .*Lena Park moved the job to Thu, Dec 10 at 2:30 PM\.$/);
  assert.deepEqual([...html.matchAll(/<a\b[^>]*href="(\/chat\/\d+)"/g)].map(([, href]) => href), ["/chat/44", "/chat/45"]);
  for (const row of rows) assert.ok(classes(part(row, "a")).includes("min-h-16"));
  // More jobs on the server: a 44px button asks for them.
  assert.ok(classes(part(html, "button", "Show more jobs")).includes("h-11"));
  // No line about direct messages or passwords here; that belongs to Team.
  const owned = await draw(h(ChatListView, { jobs: true, list, me: { ...LENA, needs_own_password: true }, now: NOW, linkTo: (id) => `/chat/${id}` }), LENA, "/chat");
  assert.doesNotMatch(words(owned), /password|Direct messages/);
  // Nothing about money in a row.
  assert.doesNotMatch(words(html), /\$|price|invoice|paid/i);
});

test("the Jobs part says so when it is empty, and has no Show more at the end", async () => {
  const empty = { who: "2", loaded: true, loading: false, error: null, conversations: [], hasMore: false, loadingMore: false, moreError: null };
  const html = await draw(h(ChatListView, { jobs: true, list: empty, me: LENA, now: NOW }), LENA, "/chat");
  assert.match(words(html), /^No job chats yet\. Notes, photos and updates on your jobs show here\.$/);
  assert.doesNotMatch(html, /Show more jobs/);
});

test("/chat shows both parts, on Team first, for the owner and for an employee", async () => {
  for (const user of [OWNER, SAM]) {
    const html = await app.render(h(App), { path: "/chat", auth: signedIn(user) });
    const group = part(html, "div", "Team Jobs");
    assert.match(html, /role="group" aria-label="Show conversations for"/, user.name);
    assert.equal(attr(openTag(part(group, "button", "Team")), "aria-pressed"), "true");
    assert.equal(attr(openTag(part(group, "button", "Jobs")), "aria-pressed"), "false");
  }
});

// ---- How it is put together ----------------------------------------------------------------

test("the job pages show the Job chat card in place of the notes log, and keep the Photos card", () => {
  assert.equal(existsSync(new URL("../src/components/JobNotes.jsx", import.meta.url)), false, "the old notes card is gone");
  for (const [path, cards] of [["src/pages/JobDetail.jsx", 2], ["src/pages/MyJobDetail.jsx", 2]]) {
    const page = code(path);
    assert.doesNotMatch(page, /JobNotes|\/notes/, path);
    assert.match(page, /import JobChatCard from "\.\.\/chat\/JobChatCard";/, path);
    // Once for a job and once for an estimate visit.
    assert.equal(page.match(/<JobChatCard jobId=\{job\.id\} pokeKey=\{chatPoke\} onPhotosChanged=\{\(\) => setPhotosKey\(\(key\) => key \+ 1\)\} \/>/g).length, cards, path);
    assert.equal(page.match(/<JobPhotos\b/g).length, 2, path);
    // A photo added in the Photos card is asked for in the chat at once, with no reload.
    assert.equal(page.match(/onPhotosChanged=\{\(\) => setChatKey\(\(key\) => key \+ 1\)\}/g).length, 2, path);
    assert.match(page, /const chatPoke = `\$\{chatKey\}-\$\{job\.status\}/, path);
  }
  // Nothing else in the app still asks for the old notes.
  for (const path of ["src/components/JobPhotos.jsx", "src/components/OnMyWayCard.jsx", "src/components/SignatureCard.jsx"]) {
    assert.doesNotMatch(code(path), /\/notes/, path);
  }
});

test("the card loads through the job's own address, and the thread inside it is the chat page's thread", () => {
  const store = code("src/chat/chatStore.js");
  assert.match(store, /api\(jobConversationPath\(jobId\)\)/);
  // A support view's empty conversation (id null) is never kept or opened.
  assert.match(store, /if \(conversation\?\.id\) \{\s*openJobChats\.upsert\(conversation\);/);
  const card = code("src/chat/JobChatCard.jsx");
  assert.match(card, /const ChatThread = lazy\(\(\) => import\("\.\/ChatThread"\)\)/);
  assert.match(card, /useJobConversation\(jobId\)/);
  assert.match(card, /tail=\{wide \? 0 : JOB_CARD_TAIL\}/);
  assert.match(card, /to=\{`\/chat\/\$\{id\}`\}/);
  // One thread component, not a copy: the card passes it "embedded".
  assert.match(card, /<ChatThread\s+key=\{id\}\s+conversationId=\{id\}\s+conversation=\{conversation\}\s+embedded/);
  // The job pages load with the app, so they must not pull the chat screens in with them.
  for (const path of ["src/pages/JobDetail.jsx", "src/pages/MyJobDetail.jsx"]) {
    assert.doesNotMatch(code(path), /from "[^"]*\/(ChatThread|ChatList|Composer|MessageBubble|ChatPage)"/, path);
  }
  assert.doesNotMatch(card, /^import [^;]*from "\.\/(ChatThread|Composer|MessageBubble)"/m);
});

test("inside the card the thread sends through the outbox, polls, and marks read only once it is on screen", () => {
  const thread = code("src/chat/ChatThread.jsx");
  // The very same send, poll and read code as the chat page: there is one of each.
  assert.equal(thread.match(/getOutbox\(\)\.add\("chat"/g).length, 1);
  assert.equal(thread.match(/markRead\(conversationId, newest\)/g).length, 1);
  // "On screen" means the mark under the newest message, not any edge of the card.
  assert.match(thread, /const inView = useInView\(end, embedded\);/);
  assert.match(thread, /<ThreadMessages[\s\S]*?\/>\s*<span ref=\{setEnd\} aria-hidden="true" className="block h-px" \/>/);
  // And never while an unread message is among those the phone's card does not draw.
  assert.match(thread, /const unseen = above\.count > 0 \|\| above\.more;/);
  assert.match(thread, /if \(!inView \|\| unseen\) return;/);
  assert.match(thread, /\{tail > 0 && <EarlierNote conversationId=\{conversationId\} earlier=\{cut > 0 \|\| state\.hasMore\} above=\{above\} \/>\}/);
  const hook = code("src/chat/useThread.js");
  assert.match(hook, /observer\.observe\(element\);/);
  assert.match(hook, /\{ rootMargin: `0px 0px -\$\{COVERED_BOTTOM_PX\}px 0px` \}/);
  assert.match(hook, /return !watched \|\| \(element !== null && seen === element\);/);
  // It never takes focus or opens the keyboard on the job page, and has no header there.
  assert.match(thread, /if \(!embedded && !window\.matchMedia\(COMPUTER\)\.matches\) title\.current\?\.focus\(\);/);
  assert.match(thread, /autoFocus=\{enterSends && !embedded\}/);
  assert.match(thread, /\{!embedded && \(\s*<ThreadHeader/);
  // Something else on the page wrote into the conversation: ask at once.
  assert.match(thread, /poked\.current = pokeKey;\s*pollNow\(\);/);
  assert.match(code("src/chat/useThread.js"), /const pollNow = usePolling\(poll, THREAD_POLL_MS/);
});

test("the Chat tab and the top bar show team and jobs together; each part of the list shows its own", () => {
  const store = code("src/chat/chatStore.js");
  assert.match(store, /export function useChatUnread\(key\) \{\s*return useChatCounts\(key\)\.total;/);
  assert.match(code("src/components/BottomTabs.jsx"), /const chatUnread = useChatUnread\(pathname\);/);
  assert.match(code("src/components/NavBar.jsx"), /const chatUnread = useChatUnread\(pathname\);/);
  const list = code("src/chat/ChatList.jsx");
  assert.match(list, /const counts = useChatCounts\(\);/);
  assert.match(list, /<SegmentTabs segment=\{segment\} counts=\{counts\} onChange=\{chatSegment\.set\} \/>/);
  // The Jobs part asks with the server's scope, and only while it is the part showing.
  assert.match(store, /paged: true,\s*load: \(cursor\) => api\(jobsListPath\(\{ cursor \}\)\)/);
  assert.match(list, /const Part = jobs \? JobChats : TeamChats;/);
  // Setting one count right away never wipes the other.
  assert.match(store, /whatsNewStore\.set\("chat", \{ \.\.\.shown, \.\.\.change \}\)/);
  // A job's conversation never lands in the team's list.
  assert.match(store, /if \(!isJobChat\(conversation\)\) \{\s*chatList\.upsert\(conversation\);\s*return;\s*\}/);
  // A new conversation can only be started in Team.
  assert.match(list, /\{canStart && !jobs && \(/);
});

test("message words and captions are drawn as text only, in every file that draws a job's conversation", () => {
  for (const path of ["src/chat/MessageBubble.jsx", "src/chat/JobChatCard.jsx", "src/chat/ChatThread.jsx", "src/chat/ChatList.jsx", "src/components/photos/PhotoLightbox.jsx"]) {
    assert.doesNotMatch(code(path), /dangerouslySetInnerHTML|innerHTML|insertAdjacentHTML|document\.write/, path);
  }
  const bubble = code("src/chat/MessageBubble.jsx");
  // A caption is a text child of a paragraph; a body goes through MessageBody (text and safe links).
  assert.match(bubble, /<p className="[^"]*">\{photo\.caption\}<\/p>/);
  assert.equal(bubble.match(/photo\.caption/g).length, 4, "the picture's spoken name and the text under it: nowhere else");
  // Every other use of a message's words is the edit box's starting text or a comparison.
  assert.doesNotMatch(bubble.replace(/<MessageBody body=\{[^}]*\}[^>]*\/>/g, "").replace(/useState\(message\.body \|\| ""\)|body === message\.body/g, ""), /message\.body|payload\?\.body/);
  // The picture's address comes from the photo the server sent, never from typed words.
  assert.match(bubble, /<img src=\{photoSrc\(photo, "thumb"\)\} alt="" loading="lazy"/);
  assert.doesNotMatch(code("src/chat/ChatDock.jsx"), /dangerouslySetInnerHTML|innerHTML/);
  // No timers of its own, and no em dashes in what people read.
  for (const path of ["src/chat/JobChatCard.jsx", "src/utils/deleteJob.js"]) {
    assert.doesNotMatch(code(path), /setInterval|—/, path);
  }
});

test("nothing in a job's conversation screens reads a price", () => {
  for (const path of ["src/chat/JobChatCard.jsx", "src/chat/MessageBubble.jsx", "src/chat/ChatThread.jsx", "src/chat/ChatList.jsx"]) {
    assert.doesNotMatch(code(path), /\bprice|\bamount|\btotal_|invoice|\.paid\b|formatMoney|DollarIcon/i, path);
  }
});
