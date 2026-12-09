// Run with: npm test. Team chat's rules with no screen: order and duplicates, edits and
// deletes, grouping, the list's words and times, safe links, drafts, and the shared stores.
import assert from "node:assert/strict";
import { test } from "node:test";
import { code } from "./ssr.js";
import {
  CHAT_COUNTER_FROM,
  CHAT_MAX,
  CONVERSATION_RETRY_MS,
  FROM_LIST,
  EDIT_WINDOW_MS,
  LIST_POLL_MS,
  THREAD_POLL_MS,
  applyChanged,
  arrivalWords,
  FAILURE_WAIT_MS,
  askAgainAt,
  badgeText,
  canEditNow,
  chatScope,
  clockTime,
  counterText,
  createDraftStore,
  dayKey,
  dayLabel,
  emptyThreadWords,
  filterPeople,
  historyHidden,
  isGone,
  kindLabel,
  linkify,
  listTime,
  markConversationRead,
  memberWords,
  mergeMessages,
  messagesPath,
  newThread,
  newestId,
  nextCursor,
  noteOwnMessage,
  pendingItems,
  previewText,
  removeConversation,
  restoreDraft,
  safeHref,
  serverWords,
  sortConversations,
  threadBack,
  threadReducer,
  threadRows,
  totalUnread,
  unreadWords,
  unsavedItems,
  upsertConversation,
  withServerWords,
} from "../src/utils/chat.js";
import { createChatListStore, createDockStore } from "../src/utils/chatList.js";
import { createPoller } from "../src/utils/polling.js";
import { fakeBrowser } from "./pollingFakes.js";

const UTC = { locale: "en-US", timeZone: "UTC" };
const NOW = Date.parse("2026-12-06T15:00:00Z"); // a Sunday

// Let every queued promise step run.
async function settle() {
  for (let turn = 0; turn < 10; turn += 1) await Promise.resolve();
}

const ELI = { id: 3, name: "Eli Moore", color: "#16a34a" };
const LENA = { id: 2, name: "Lena Park", color: "#2563eb" };

function message(id, extra = {}) {
  return {
    id,
    conversation_id: 7,
    kind: "text",
    body: `message ${id}`,
    deleted: false,
    author: ELI,
    mine: false,
    can_edit: false,
    client_key: null,
    created_at: "2026-12-06T14:00:00+00:00",
    edited_at: null,
    deleted_at: null,
    ...extra,
  };
}

function conversation(id, extra = {}) {
  return {
    id,
    kind: "group",
    name: `Group ${id}`,
    members: [],
    other: null,
    last_message: null,
    last_message_at: null,
    last_read_message_id: null,
    unread: 0,
    muted: false,
    can_post: true,
    cannot_post_reason: null,
    can_manage: false,
    can_leave: true,
    changes: 0,
    created_at: "2026-11-01T10:00:00+00:00",
    ...extra,
  };
}

// ---- The list -------------------------------------------------------------------

test("the list shows Everyone first, then the latest activity", () => {
  const list = [
    conversation(1, { last_message_at: "2026-12-05T10:00:00+00:00" }),
    conversation(2, { kind: "everyone", name: "Everyone", last_message_at: "2026-12-01T10:00:00+00:00" }),
    conversation(3, { last_message_at: "2026-12-06T10:00:00+00:00" }),
    conversation(4), // no messages yet: goes by when it was made
  ];
  assert.deepEqual(sortConversations(list).map((item) => item.id), [2, 3, 1, 4]);
  // The list handed in is not reordered in place.
  assert.deepEqual(list.map((item) => item.id), [1, 2, 3, 4]);
  // A brand-new empty group made just now goes above older talk.
  const fresh = conversation(9, { created_at: "2026-12-06T14:59:00+00:00" });
  assert.deepEqual(upsertConversation(list, fresh).map((item) => item.id), [2, 9, 3, 1, 4]);
});

test("a conversation is added or replaced, never listed twice, and can be taken out", () => {
  const list = [conversation(1), conversation(2)];
  const renamed = upsertConversation(list, conversation(2, { name: "Trucks" }));
  assert.equal(renamed.length, 2);
  assert.equal(renamed.find((item) => item.id === 2).name, "Trucks");
  assert.deepEqual(removeConversation(renamed, 2).map((item) => item.id), [1]);
});

test("reading a conversation clears its count, forward only, and changes nothing when already read", () => {
  const list = [conversation(1, { unread: 3, last_read_message_id: 10 }), conversation(2, { unread: 2 })];
  const read = markConversationRead(list, 1, 14);
  assert.deepEqual(read.map((item) => [item.id, item.unread, item.last_read_message_id]), [[1, 0, 14], [2, 2, null]]);
  // An older id never moves the marker back.
  assert.equal(markConversationRead(read, 1, 9)[0].last_read_message_id, 14);
  assert.equal(markConversationRead(read, 1, 14), read, "the same list when nothing changes");
  assert.equal(markConversationRead(read, 99, 5), read);
});

test("unread adds up across the list with muted conversations left out", () => {
  assert.equal(totalUnread([conversation(1, { unread: 3 }), conversation(2, { unread: 2, muted: true }), conversation(3, { unread: 1 })]), 4);
  assert.equal(totalUnread([]), 0);
  assert.equal(totalUnread(null), 0);
});

test("a badge shows the count, nothing at zero, and 99+ past 99", () => {
  assert.equal(badgeText(0), "");
  assert.equal(badgeText(undefined), "");
  assert.equal(badgeText(-2), "");
  assert.equal(badgeText(7), "7");
  assert.equal(badgeText(99), "99");
  assert.equal(badgeText(100), "99+");
  assert.equal(unreadWords(1), "1 unread message");
  assert.equal(unreadWords(4), "4 unread messages");
  assert.equal(memberWords(1), "1 person");
  assert.equal(memberWords(3), "3 people");
});

test("the preview says who spoke last: You, a first name, the bare words in a direct one", () => {
  const me = { id: 2, name: "Lena Park" };
  const last = (extra) => ({ id: 41, kind: "text", author_name: "Eli Moore", body: "On my way", deleted: false, ...extra });
  assert.equal(previewText(conversation(1, { last_message: last() }), me), "Eli: On my way");
  assert.equal(previewText(conversation(1, { last_message: last({ author_name: "Lena Park" }) }), me), "You: On my way");
  assert.equal(previewText(conversation(1, { kind: "direct", last_message: last() }), me), "On my way");
  assert.equal(previewText(conversation(1, { kind: "direct", last_message: last({ author_name: "Lena Park" }) }), me), "You: On my way");
  assert.equal(previewText(conversation(1, { last_message: last({ deleted: true, body: "Message deleted" }) }), me), "Message deleted");
  // A line the app wrote has no author name and already says who did what.
  assert.equal(
    previewText(conversation(1, { last_message: last({ kind: "system", author_name: null, body: "Lena Park named the group Trucks." }) }), me),
    "Lena Park named the group Trucks.",
  );
  assert.equal(previewText(conversation(1), me), "No messages yet");
  assert.equal(previewText(null, me), "No messages yet");
});

test("a direct conversation with a last time but no last message has hidden history, and says so", () => {
  const me = { id: 2, name: "Lena Park" };
  const hidden = conversation(1, { kind: "direct", last_message: null, last_message_at: "2026-12-01T10:00:00+00:00" });
  assert.equal(historyHidden(hidden), true);
  assert.equal(previewText(hidden, me), "Earlier messages are hidden");
  assert.equal(emptyThreadWords(hidden), "Messages from before your password was reset are hidden on your account.");
  // Really empty, or not a direct conversation: nothing is hidden.
  const fresh = conversation(1, { kind: "direct", last_message: null, last_message_at: null });
  assert.equal(historyHidden(fresh), false);
  assert.equal(previewText(fresh, me), "No messages yet");
  assert.equal(emptyThreadWords(fresh), "No messages yet. Say hello.");
  assert.equal(emptyThreadWords({ ...fresh, can_post: false }), "No messages yet.");
  assert.equal(emptyThreadWords(null), "No messages yet. Say hello.");
  assert.equal(historyHidden(conversation(1, { kind: "group", last_message: null, last_message_at: "2026-12-01T10:00:00+00:00" })), false);
  assert.equal(historyHidden(null), false);
  // New messages since: the preview is the new message again.
  const since = { ...hidden, last_message: { id: 5, kind: "text", author_name: "Eli Moore", body: "Hi", deleted: false } };
  assert.equal(historyHidden(since), false);
  assert.equal(previewText(since, me), "Hi");
});

test("the list's label tells Everyone and a group apart whatever they are named", () => {
  assert.equal(kindLabel(conversation(1, { kind: "everyone", name: "Everyone", members: null })), "Whole team");
  assert.equal(kindLabel(conversation(2, { kind: "group", name: "Everyone", members: [{ id: 1 }, { id: 2 }, { id: 3 }] })), "Group of 3");
  assert.equal(kindLabel(conversation(2, { kind: "group", members: null })), "Group");
  assert.equal(kindLabel(conversation(3, { kind: "direct" })), "");
  assert.equal(kindLabel(null), "");
});

test("only 'not found' means a conversation is gone; anything else is worth asking again", () => {
  assert.equal(isGone({ status: 404 }), true);
  for (const error of [new Error("Failed to fetch"), { status: 500 }, { status: 429, retryAfter: 20 }, { status: 403 }, null, undefined]) {
    assert.equal(isGone(error), false);
  }
  assert.ok(CONVERSATION_RETRY_MS >= 4000, "not a burst of asks");
});

test("the phone's back arrow goes back one page when the list opened the thread, else to the list in place", () => {
  let went = 0;
  const fromList = threadBack(FROM_LIST, () => {
    went += 1;
  });
  assert.equal(fromList.to, undefined);
  fromList.onClick();
  assert.equal(went, 1);
  // A link, a reload in a new tab, the corner window's "Open full page": no list behind it.
  for (const state of [null, undefined, {}, { fromList: false }]) {
    assert.deepEqual(threadBack(state, () => {}), { to: "/chat", replace: true });
  }
});

test("a message this person sent becomes its conversation's latest and moves it up", () => {
  const list = sortConversations([
    conversation(1, { last_message_at: "2026-12-06T10:00:00+00:00", last_message: { id: 30, body: "old" } }),
    conversation(2, { last_message_at: "2026-12-06T12:00:00+00:00" }),
  ]);
  const sent = message(45, { conversation_id: 1, mine: true, author: LENA, body: "x".repeat(200), created_at: "2026-12-06T14:30:00+00:00" });
  const next = noteOwnMessage(list, sent);
  assert.deepEqual(next.map((item) => item.id), [1, 2]);
  assert.equal(next[0].last_message.id, 45);
  assert.equal(next[0].last_message.author_name, "Lena Park");
  assert.equal(next[0].last_message.body.length, 140);
  assert.equal(next[0].last_read_message_id, 45);
  // An answer that arrives after the list already has something newer changes nothing.
  assert.equal(noteOwnMessage(next, message(40, { conversation_id: 1 })), next);
  assert.equal(noteOwnMessage(next, message(50, { conversation_id: 99 })), next);
});

test("people are searched by any part of the name, any case", () => {
  const people = [{ name: "Eli Moore" }, { name: "Lena Park" }, { name: "Mo Parker" }];
  assert.deepEqual(filterPeople(people, "park").map((person) => person.name), ["Lena Park", "Mo Parker"]);
  assert.deepEqual(filterPeople(people, "  ELI "), [people[0]]);
  assert.equal(filterPeople(people, ""), people);
  assert.deepEqual(filterPeople(people, "zed"), []);
});

// ---- Times ----------------------------------------------------------------------

test("the list shows the time for today, the weekday this week, the date before that", () => {
  const at = (iso) => listTime(iso, { now: NOW, ...UTC });
  assert.equal(at("2026-12-06T09:05:00+00:00"), "9:05 AM");
  assert.equal(at("2026-12-05T23:59:00+00:00"), "Sat");
  assert.equal(at("2026-11-30T12:00:00+00:00"), "Mon");
  assert.equal(at("2026-11-29T12:00:00+00:00"), "Nov 29");
  assert.equal(at("2025-12-31T12:00:00+00:00"), "Dec 31, 2025");
  assert.equal(at(null), "");
  assert.equal(at("not a date"), "");
});

test("days are the reader's own days, not UTC's", () => {
  // 03:30 UTC on the 6th is still the evening of the 5th in Los Angeles.
  const late = Date.parse("2026-12-06T03:30:00Z");
  assert.equal(dayKey(late, { timeZone: "UTC" }), "2026-12-06");
  assert.equal(dayKey(late, { timeZone: "America/Los_Angeles" }), "2026-12-05");
  const pacific = { locale: "en-US", timeZone: "America/Los_Angeles", now: NOW };
  assert.equal(dayLabel(late, pacific), "Yesterday");
  assert.equal(listTime("2026-12-06T03:30:00+00:00", pacific), "Sat");
  assert.equal(clockTime("2026-12-06T03:30:00+00:00", pacific), "7:30 PM");
});

test("a day divider says Today, Yesterday, or the date", () => {
  const label = (iso) => dayLabel(Date.parse(iso), { now: NOW, ...UTC });
  assert.equal(label("2026-12-06T00:00:00Z"), "Today");
  assert.equal(label("2026-12-05T23:59:59Z"), "Yesterday");
  assert.equal(label("2026-12-01T12:00:00Z"), "Tuesday, Dec 1");
  assert.equal(label("2025-07-04T12:00:00Z"), "Jul 4, 2025");
});

// ---- Messages -------------------------------------------------------------------

test("messages merge by id, oldest first, and nothing shows twice", () => {
  const shown = [message(1), message(2)];
  const merged = mergeMessages(shown, [message(2), message(4), message(3)]);
  assert.deepEqual(merged.map((item) => item.id), [1, 2, 3, 4]);
  // The copies already held are kept as they are, so nothing is redrawn for no reason.
  assert.equal(merged[0], shown[0]);
  assert.equal(merged[1], shown[1]);
  assert.equal(mergeMessages(shown, [message(1), message(2)]), shown);
  assert.equal(mergeMessages(shown, []), shown);
  assert.equal(mergeMessages(shown, undefined), shown);
  assert.deepEqual(mergeMessages(shown, [null, { id: "x" }]).map((item) => item.id), [1, 2]);
});

test("a message sent here and then polled shows once (same id), whichever arrives first", () => {
  const sent = message(5, { mine: true, client_key: "key-5", can_edit: true });
  const polled = message(5, { mine: true, client_key: "key-5", can_edit: true });
  assert.equal(mergeMessages(mergeMessages([], [sent]), [polled]).length, 1);
  assert.equal(mergeMessages(mergeMessages([], [polled]), [sent]).length, 1);
});

test("an edit or delete replaces the message, and a late older copy never undoes it", () => {
  const first = message(3, { body: "On my wy" });
  const edited = message(3, { body: "On my way", edited_at: "2026-12-06T14:05:00+00:00" });
  const editedAgain = message(3, { body: "On my way!", edited_at: "2026-12-06T14:06:00+00:00" });
  const deleted = message(3, { body: null, deleted: true, deleted_at: "2026-12-06T14:07:00+00:00" });

  assert.equal(mergeMessages([first], [edited])[0].body, "On my way");
  assert.equal(mergeMessages([editedAgain], [edited])[0].body, "On my way!", "an older edit arriving late");
  assert.equal(mergeMessages([edited], [first])[0].body, "On my way", "the unedited copy arriving late");
  assert.equal(mergeMessages([edited], [deleted])[0].deleted, true);
  assert.equal(mergeMessages([deleted], [editedAgain])[0].deleted, true, "a deleted message stays deleted");
  assert.equal(mergeMessages([deleted], [first])[0].body, null);
});

test("changes apply only to messages that are shown", () => {
  const shown = [message(10), message(11)];
  const changed = [
    message(11, { body: "edited", edited_at: "2026-12-06T14:05:00+00:00" }),
    message(4, { body: "an old one, not loaded", edited_at: "2026-12-06T14:05:00+00:00" }),
  ];
  const next = applyChanged(shown, changed);
  assert.deepEqual(next.map((item) => [item.id, item.body]), [[10, "message 10"], [11, "edited"]]);
  assert.equal(applyChanged(shown, []), shown);
  assert.equal(applyChanged(shown, [message(4, { body: "x", edited_at: "2026-12-06T14:05:00+00:00" })]), shown);
});

test("the poll starts after the newest message the server handed over in order", () => {
  assert.equal(newestId([]), 0);
  assert.equal(newestId([message(3), message(9)]), 9);
  assert.equal(nextCursor(0, { messages: [message(3), message(9)] }), 9);
  assert.equal(nextCursor(9, { messages: [] }), 9);
  assert.equal(nextCursor(9, {}), 9);
  assert.equal(nextCursor(12, { messages: [message(10)] }), 12, "never backwards");
  assert.equal(messagesPath(7), "/api/chat/conversations/7/messages");
  assert.equal(messagesPath(7, { after: 9, changesSince: 3 }), "/api/chat/conversations/7/messages?after=9&changes_since=3");
  assert.equal(messagesPath(7, { after: 0, changesSince: 0 }), "/api/chat/conversations/7/messages?after=0&changes_since=0");
  assert.equal(messagesPath(7, { before: 40 }), "/api/chat/conversations/7/messages?before=40");
  assert.equal(chatScope(7), "chat:7");
  assert.equal(THREAD_POLL_MS, 4000);
  assert.equal(LIST_POLL_MS, 20000);
});

test("a message can be changed only while the server said so and the 15 minutes last", () => {
  const sentAt = Date.parse("2026-12-06T14:00:00Z");
  const mine = message(5, { mine: true, can_edit: true });
  assert.equal(canEditNow(mine, sentAt + 60000), true);
  assert.equal(canEditNow(mine, sentAt + EDIT_WINDOW_MS - 1), true);
  assert.equal(canEditNow(mine, sentAt + EDIT_WINDOW_MS), false);
  assert.equal(canEditNow({ ...mine, can_edit: false }, sentAt), false);
  assert.equal(canEditNow({ ...mine, deleted: true }, sentAt), false);
  assert.equal(canEditNow({ ...mine, kind: "system" }, sentAt), false);
  assert.equal(canEditNow(null, sentAt), false);
});

test("an unsent bubble goes away once its message is here (matched by client key)", () => {
  const items = [{ id: "key-a" }, { id: "key-b" }];
  assert.deepEqual(pendingItems(items, [message(1), message(2, { mine: true, client_key: "key-a" })]), [items[1]]);
  assert.deepEqual(pendingItems(items, []), items);
  assert.deepEqual(pendingItems([], [message(1)]), []);
  assert.deepEqual(pendingItems(undefined, []), []);
});

test("\"not saved on this phone\" counts only items the phone really could not keep", () => {
  const item = (extra) => ({ id: "a", state: "waiting", tries: 0, saved: false, ...extra });
  const none = new Set();
  // Just added: it is unsaved for a moment while it is being kept. Not counted yet.
  assert.deepEqual(unsavedItems([item()], none), []);
  // Keeping it has finished and it still is not saved.
  assert.equal(unsavedItems([item()], new Set(["a"])).length, 1);
  assert.equal(unsavedItems([item({ state: "sending" })], none).length, 1);
  assert.equal(unsavedItems([item({ tries: 2 })], none).length, 1);
  assert.equal(unsavedItems([item({ state: "failed" })], none).length, 1);
  assert.deepEqual(unsavedItems([item({ saved: true, state: "sending" })], new Set(["a"])), []);
});

test("new messages from other people are put into words for a screen reader", () => {
  assert.equal(arrivalWords([message(1, { body: "Bring the ladder" })]), "Eli Moore says: Bring the ladder");
  assert.equal(arrivalWords([message(1), message(2)]), "2 new messages");
  assert.equal(arrivalWords([message(1, { author: null })]), "Former teammate says: message 1");
  // Own messages, deleted ones and lines the app wrote are not announced.
  assert.equal(arrivalWords([message(1, { mine: true }), message(2, { kind: "system" }), message(3, { deleted: true, body: null })]), "");
  assert.equal(arrivalWords([]), "");
});

test("a thread is grouped by day and by person, with system lines on their own", () => {
  const rows = threadRows(
    [
      message(1, { created_at: "2026-12-05T09:00:00+00:00" }),
      message(2, { created_at: "2026-12-05T09:02:00+00:00" }), // same person, 2 minutes later
      message(3, { created_at: "2026-12-05T09:20:00+00:00" }), // same person after a gap
      message(4, { created_at: "2026-12-05T09:21:00+00:00", author: LENA, mine: true, client_key: "key-4" }),
      message(5, { created_at: "2026-12-05T09:22:00+00:00", kind: "system", body: "Lena Park added Eli Moore.", author: LENA }),
      message(6, { created_at: "2026-12-05T09:23:00+00:00", author: LENA, mine: true }),
      message(7, { created_at: "2026-12-06T08:00:00+00:00", author: LENA, mine: true }), // next day
      message(8, { created_at: "2026-12-06T08:01:00+00:00", author: null }), // an account that is gone
      message(9, { created_at: "2026-12-06T08:02:00+00:00", author: null }),
    ],
    [],
    { now: NOW, ...UTC },
  );
  assert.deepEqual(
    rows.map((row) => [row.type, row.type === "day" ? row.label : row.message.id, row.first]),
    [
      ["day", "Yesterday", undefined],
      ["message", 1, true],
      ["message", 2, false],
      ["message", 3, true],
      ["message", 4, true],
      ["system", 5, undefined],
      ["message", 6, true],
      ["day", "Today", undefined],
      ["message", 7, true],
      ["message", 8, true],
      ["message", 9, false],
    ],
  );
  assert.equal(new Set(rows.map((row) => row.key)).size, rows.length, "every row has its own key");
});

test("unsent messages come last, and a sent one keeps the key its bubble had", () => {
  const item = { id: "key-9", payload: { body: "hi" }, state: "waiting", createdAt: NOW - 1000 };
  const before = threadRows([message(1, { created_at: "2026-12-05T09:00:00+00:00" })], [item], { now: NOW, ...UTC });
  assert.deepEqual(before.map((row) => row.type), ["day", "message", "day", "pending"]);
  assert.equal(before[2].label, "Today");
  assert.equal(before[3].first, true);
  // The server answers: the message carries the item's id as its client key.
  const sent = message(2, { mine: true, client_key: "key-9", created_at: "2026-12-06T14:59:59+00:00" });
  const after = threadRows([message(1, { created_at: "2026-12-05T09:00:00+00:00" }), sent], pendingItems([item], [sent]), { now: NOW, ...UTC });
  assert.deepEqual(after.map((row) => row.type), ["day", "message", "day", "message"]);
  assert.equal(after[3].key, before[3].key);
  // Two unsent in a row are one group.
  const two = threadRows([], [item, { ...item, id: "key-10", createdAt: NOW }], { now: NOW, ...UTC });
  assert.deepEqual(two.map((row) => [row.type, row.first]), [["day", undefined], ["pending", true], ["pending", false]]);
  assert.deepEqual(two.slice(1).map((row) => row.held), [false, false]);
});

test("unsent messages behind a refused one are marked as held; the refused one is not", () => {
  const item = (id, state) => ({ id, payload: { body: id }, state, tries: state === "failed" ? 1 : 0, createdAt: NOW });
  const held = (items) => threadRows([], items, { now: NOW, ...UTC }).filter((row) => row.type === "pending").map((row) => row.held);
  assert.deepEqual(held([item("a", "failed"), item("b", "waiting"), item("c", "waiting")]), [false, true, true]);
  // One being sent in front holds nothing up; a second refused one is itself refused, not held.
  assert.deepEqual(held([item("a", "sending"), item("b", "waiting")]), [false, false]);
  assert.deepEqual(held([item("a", "failed"), item("b", "failed"), item("c", "waiting")]), [false, false, true]);
  assert.deepEqual(held([]), []);
});

// ---- One open conversation ---------------------------------------------------------

test("opening a conversation: loading, then the newest page, or an error with a way to retry", () => {
  const fresh = newThread(7);
  assert.equal(fresh.status, "loading");
  const loaded = threadReducer(fresh, {
    type: "loaded",
    id: 7,
    answer: { messages: [message(1), message(2)], has_more: true, last_read_message_id: 1 },
  });
  assert.equal(loaded.status, "ready");
  assert.equal(loaded.hasMore, true);
  assert.equal(loaded.lastReadId, 1);
  assert.deepEqual(loaded.messages.map((item) => item.id), [1, 2]);

  const failed = threadReducer(fresh, { type: "failed", id: 7, error: new Error("offline") });
  assert.equal(failed.status, "error");
  assert.equal(threadReducer(failed, { type: "retry", id: 7 }).status, "loading");
  // A failure after messages are on screen does not take them away.
  assert.equal(threadReducer(loaded, { type: "failed", id: 7, error: new Error("x") }), loaded);
});

test("an answer for another conversation changes nothing", () => {
  const open = threadReducer(newThread(7), { type: "loaded", id: 7, answer: { messages: [message(1)] } });
  for (const action of [
    { type: "loaded", id: 8, answer: { messages: [message(50)] } },
    { type: "polled", id: 8, answer: { messages: [message(51)], changed: [message(1, { deleted: true, body: null })] } },
    { type: "earlier", id: 8, answer: { messages: [message(0)] } },
    { type: "sent", id: 8, message: message(52) },
    { type: "failed", id: 8, error: new Error("x") },
    { type: "read", id: 8, messageId: 99 },
    { type: "polled", answer: { messages: [message(53)] } },
    null,
  ]) {
    assert.equal(threadReducer(open, action), open);
  }
});

test("a poll adds what is new and applies edits and deletes; an empty one changes nothing", () => {
  const open = threadReducer(newThread(7), { type: "loaded", id: 7, answer: { messages: [message(1), message(2)] } });
  assert.equal(threadReducer(open, { type: "polled", id: 7, answer: { messages: [], changed: [], changes: 0 } }), open);
  const next = threadReducer(open, {
    type: "polled",
    id: 7,
    answer: {
      messages: [message(3)],
      changed: [message(1, { body: null, deleted: true }), message(2, { body: "fixed", edited_at: "2026-12-06T14:05:00+00:00" })],
      last_read_message_id: 2,
    },
  });
  assert.deepEqual(next.messages.map((item) => [item.id, item.body, item.deleted]), [[1, null, true], [2, "fixed", false], [3, "message 3", false]]);
  assert.equal(next.lastReadId, 2);
  // A poll that comes back before the first page is ignored.
  assert.equal(threadReducer(newThread(7), { type: "polled", id: 7, answer: { messages: [message(3)] } }).messages.length, 0);
});

test("a late poll never puts back an older copy or drops a message that was just sent", () => {
  let state = threadReducer(newThread(7), { type: "loaded", id: 7, answer: { messages: [message(1)] } });
  const mine = message(5, { mine: true, client_key: "key-5", author: LENA, can_edit: true });
  state = threadReducer(state, { type: "sent", id: 7, message: mine });
  assert.equal(state.lastReadId, 5, "sending marks the sender's place");
  const edited = { ...mine, body: "edited", edited_at: "2026-12-06T14:05:00+00:00" };
  state = threadReducer(state, { type: "sent", id: 7, message: edited });
  // A poll asked before the edit comes back with messages 2 to 5 as they were.
  state = threadReducer(state, { type: "polled", id: 7, answer: { messages: [message(2), message(3), message(4), mine], changed: [] } });
  assert.deepEqual(state.messages.map((item) => item.id), [1, 2, 3, 4, 5]);
  assert.equal(state.messages[4].body, "edited");
});

test("an older page goes on top and says whether there is more", () => {
  let state = threadReducer(newThread(7), { type: "loaded", id: 7, answer: { messages: [message(51), message(52)], has_more: true } });
  state = threadReducer(state, { type: "earlier-start", id: 7 });
  assert.equal(state.loadingEarlier, true);
  const failed = threadReducer(state, { type: "earlier-failed", id: 7 });
  assert.equal(failed.loadingEarlier, false);
  assert.equal(failed.hasMore, true);
  state = threadReducer(state, { type: "earlier", id: 7, answer: { messages: [message(49), message(50)], has_more: false } });
  assert.deepEqual(state.messages.map((item) => item.id), [49, 50, 51, 52]);
  assert.equal(state.hasMore, false);
  assert.equal(state.loadingEarlier, false);
});

test("the read marker only moves forward", () => {
  let state = threadReducer(newThread(7), { type: "loaded", id: 7, answer: { messages: [message(1)], last_read_message_id: 4 } });
  assert.equal(threadReducer(state, { type: "read", id: 7, messageId: 2 }), state);
  state = threadReducer(state, { type: "read", id: 7, messageId: 9 });
  assert.equal(state.lastReadId, 9);
  // Someone else's message arriving does not count as read.
  assert.equal(threadReducer(state, { type: "sent", id: 7, message: message(12) }).lastReadId, 9);
});

// ---- Links ------------------------------------------------------------------------

test("web addresses become links; everything else stays plain text", () => {
  assert.deepEqual(linkify("See https://example.com/a?b=1#c now"), [
    { type: "text", text: "See " },
    { type: "link", text: "https://example.com/a?b=1#c", href: "https://example.com/a?b=1#c" },
    { type: "text", text: " now" },
  ]);
  assert.deepEqual(linkify("plain words"), [{ type: "text", text: "plain words" }]);
  assert.deepEqual(linkify(""), []);
  assert.deepEqual(linkify(null), []);
  assert.deepEqual(linkify(undefined), []);
});

test("punctuation after an address is not part of the link", () => {
  const link = (text) => linkify(text).find((part) => part.type === "link")?.text;
  assert.equal(link("Go to http://example.com."), "http://example.com");
  assert.equal(link("Is it https://example.com/x?"), "https://example.com/x");
  assert.equal(link("(see https://example.com/x)"), "https://example.com/x");
  assert.equal(link("https://en.wikipedia.org/wiki/Gutter_(roof), ok"), "https://en.wikipedia.org/wiki/Gutter_(roof)");
  assert.equal(link("\"https://example.com\""), "https://example.com");
  assert.equal(link("<https://example.com>"), "https://example.com");
});

test("joining the parts gives the message back exactly, so nothing typed is changed", () => {
  for (const text of [
    "See https://example.com, then http://b.test/x.\nNew line 👍",
    "<b>bold</b> <script>alert(1)</script> https://example.com/<x>",
    "javascript:alert(1) and data:text/html,<p>x</p>",
    "https://",
    "emoji 🚚🪜 only",
  ]) {
    assert.equal(linkify(text).map((part) => part.text).join(""), text, text);
  }
});

test("only http and https addresses are ever links", () => {
  const links = (text) => linkify(text).filter((part) => part.type === "link");
  for (const text of [
    "javascript:alert(1)",
    "JAVASCRIPT:alert(1)",
    "data:text/html,<script>alert(1)</script>",
    "vbscript:msgbox(1)",
    "file:///etc/passwd",
    "ftp://example.com/file",
    "mailto:a@example.com",
    "www.example.com",
    "example.com/path",
    "https://",
    "http://",
  ]) {
    assert.deepEqual(links(text), [], text);
  }
  for (const part of links("x https://a.test y HTTP://B.test/z z http://localhost:5173/q")) {
    assert.match(part.href, /^https?:\/\//);
  }
  assert.equal(links("x https://a.test y HTTP://B.test/z").length, 2);
  // An address that hides a login in front of the real host is left as text.
  assert.deepEqual(links("https://bank.example@evil.test/login"), []);
  assert.equal(safeHref("https://example.com/a b"), "https://example.com/a%20b");
  assert.equal(safeHref("javascript:alert(1)"), null);
  assert.equal(safeHref("not an address"), null);
});

// ---- Drafts and the composer ---------------------------------------------------------

test("a draft is kept per conversation and forgotten when someone else signs in", () => {
  const drafts = createDraftStore();
  drafts.setOwner("1");
  assert.equal(drafts.get(7), "");
  drafts.set(7, "half a thought");
  drafts.set(8, "another");
  assert.equal(drafts.get(7), "half a thought");
  assert.equal(drafts.get("7"), "half a thought");
  assert.equal(drafts.get(8), "another");
  drafts.set(8, "");
  assert.equal(drafts.size(), 1);
  // The same person again (a re-render) keeps them.
  drafts.setOwner("1");
  assert.equal(drafts.get(7), "half a thought");
  // Another person, a support view of the same business, or nobody: gone.
  drafts.setOwner("1:support");
  assert.equal(drafts.get(7), "");
  drafts.set(7, "x");
  drafts.setOwner(null);
  assert.equal(drafts.size(), 0);
});

test("text that could not be kept for sending comes back, in front of anything typed since", () => {
  assert.equal(restoreDraft("first try", ""), "first try");
  assert.equal(restoreDraft("first try", "and more"), "first try\nand more");
});

test("the counter shows only near the limit", () => {
  assert.equal(CHAT_MAX, 4000);
  assert.equal(counterText(0), "");
  assert.equal(counterText(CHAT_COUNTER_FROM - 1), "");
  assert.equal(counterText(CHAT_COUNTER_FROM, { locale: "en-US" }), "3,800 / 4,000");
  assert.equal(counterText(4012, { locale: "en-US" }), "4,012 / 4,000");
});

// ---- Errors -----------------------------------------------------------------------

function apiError(status, errors, retryAfter) {
  const error = new Error("as api.js words it");
  error.status = status;
  error.data = errors ? { errors } : {};
  if (retryAfter) error.retryAfter = retryAfter;
  return error;
}

test("an error is shown in the server's own words, without field names, whatever the status", () => {
  assert.equal(serverWords(apiError(403, { direct: ["Direct messages are turned off for you."] })), "Direct messages are turned off for you.");
  assert.equal(
    serverWords(apiError(403, { message: ["A message can be changed for 15 minutes after it is sent."] })),
    "A message can be changed for 15 minutes after it is sent.",
  );
  assert.equal(serverWords(apiError(429, { chat: ["Too many messages. Try again in 12 seconds."] })), "Too many messages. Try again in 12 seconds.");
  assert.equal(serverWords(apiError(400, { name: ["Give the group a name of up to 80 characters."] })), "Give the group a name of up to 80 characters.");
  assert.equal(serverWords(apiError(500)), "Something went wrong. Try again.");
  assert.equal(serverWords(apiError(403, { auth: ["Forbidden"] }), "Not allowed."), "Not allowed.");
  assert.equal(serverWords(new TypeError("Failed to fetch")), "No connection. Check your signal and try again.");
});

test("a refused send keeps its status and the server's words for the outbox to show", () => {
  const refused = withServerWords(apiError(403, { direct: ["Direct messages are turned off for this company."] }));
  assert.equal(refused.message, "Direct messages are turned off for this company.");
  assert.equal(refused.status, 403);
  assert.deepEqual(refused.data.errors.direct, ["Direct messages are turned off for this company."]);
  const limited = withServerWords(apiError(429, { chat: ["Too many messages. Try again in 9 seconds."] }, 9));
  assert.equal(limited.retryAfter, 9);
  assert.equal(limited.status, 429);
  // No answer at all still has no status, so the outbox tries again.
  assert.equal(withServerWords(new TypeError("Failed to fetch")).status, undefined);
  assert.equal(withServerWords(apiError(401)).status, 401);
});

test("after \"too many tries\" the server is left alone for as long as it asked", () => {
  assert.equal(askAgainAt(apiError(429, null, 12), 1000), 13000);
  assert.equal(askAgainAt(apiError(429), 1000), 31000);
  assert.equal(askAgainAt(apiError(500), 1000), 1000);
  assert.equal(askAgainAt(new TypeError("Failed to fetch"), 1000), 1000);
});

test("a server that cannot be reached is asked less and less often, up to once a minute", () => {
  const lost = new TypeError("Failed to fetch");
  // The first failure adds nothing (the next poll is seconds away); then 8, 15, 30, 60 s.
  assert.deepEqual([1, 2, 3, 4, 5, 6, 40].map((failures) => askAgainAt(lost, 1000, failures) - 1000), [0, 8000, 15000, 30000, 60000, 60000, 60000]);
  // A server error or a gateway error counts the same.
  assert.equal(askAgainAt(apiError(502), 1000, 3), 16000);
  // "Too many tries" keeps the server's own wait, and a refusal is not a reason to wait.
  assert.equal(askAgainAt(apiError(429, null, 12), 1000, 5), 13000);
  assert.equal(askAgainAt(apiError(404), 1000, 5), 1000);
  assert.equal(askAgainAt(apiError(403), 1000, 5), 1000);
  assert.deepEqual([...FAILURE_WAIT_MS], [0, 8000, 15000, 30000, 60000]);

  // The open thread counts its failures, starts over on an answer, and does not sit out a
  // long wait once the connection or the app is back. Off screen it asks nothing.
  const thread = code("src/chat/useThread.js");
  assert.match(thread, /failures\.current \+= 1;\s*quietUntil\.current = askAgainAt\(error, Date\.now\(\), failures\.current\);/);
  assert.match(thread, /dispatch\(\{ type: "polled", id, answer \}\);[\s\S]{0,200}failures\.current = 0;/);
  assert.match(thread, /window\.addEventListener\("online", again\);\s*document\.addEventListener\("visibilitychange", again\);/);
  assert.match(thread, /usePolling\(poll, THREAD_POLL_MS, \{ enabled: enabled && state\.status === "ready" && !gone \}\)/);
  const view = code("src/chat/ChatThread.jsx");
  assert.match(view, /const onScreen = useInView\(root, embedded\);\s*const thread = useThread\(conversationId, \{\s*enabled: onScreen,/);
  assert.match(view, /<section\s+ref=\{setRoot\}/);
});

// ---- The shared conversation list ------------------------------------------------------

// What a list store holds with nobody signed in. The last three are for a list that comes
// a page at a time (the Jobs list); a whole list never has more.
const NOBODY_LIST = { who: null, loaded: false, loading: false, error: null, conversations: [], hasMore: false, loadingMore: false, moreError: null };

// A list store on a pretend page. Each request waits in `asks` until the test answers it.
function setup(options = {}) {
  const browser = fakeBrowser(options);
  const asks = [];
  const answers = [];
  const clock = { now: 0 };
  const store = createChatListStore({
    load: () => new Promise((resolve, reject) => asks.push({ resolve, reject })),
    makePoller: (given) => createPoller({ ...given, ...browser.poller }),
    now: () => clock.now,
    onAnswer: (conversations) => answers.push(conversations.map((item) => item.id)),
  });
  const seen = [];
  store.subscribe(() => seen.push(store.getSnapshot()));
  return { browser, asks, answers, clock, store, seen };
}

test("the list is asked for only while someone is signed in and a list is on screen", async () => {
  const { browser, asks, store } = setup();
  assert.deepEqual(store.getSnapshot(), NOBODY_LIST);
  // Signed in, and something only reading the snapshot (a badge, an open thread): no request.
  store.setIdentity("1");
  await settle();
  assert.equal(asks.length, 0);
  assert.equal(browser.timers.running(), 0);
  // A list comes on screen: one request at once, then every 20 seconds.
  const stop = store.watch();
  await settle();
  assert.equal(asks.length, 1);
  assert.equal(store.getSnapshot().loading, true);
  assert.deepEqual(browser.timers.waits(), [20000]);
  asks[0].resolve([conversation(1), conversation(2, { kind: "everyone", name: "Everyone" })]);
  await settle();
  assert.equal(store.getSnapshot().loaded, true);
  assert.equal(store.getSnapshot().loading, false);
  assert.deepEqual(store.getSnapshot().conversations.map((item) => item.id), [2, 1]);
  browser.timers.tick();
  await settle();
  assert.equal(asks.length, 2);
  // The list leaves the screen: no timer, no listeners on the page. Stopping twice is safe.
  stop();
  stop();
  assert.equal(browser.timers.running(), 0);
  assert.equal(browser.doc.count() + browser.win.count(), 0);
});

test("two lists on screen share one request and one timer", async () => {
  const { browser, asks, store } = setup();
  store.setIdentity("1");
  const first = store.watch();
  const second = store.watch();
  store.refresh();
  await settle();
  assert.equal(asks.length, 1);
  assert.equal(browser.timers.running(), 1);
  first();
  assert.equal(browser.timers.running(), 1);
  second();
  assert.equal(browser.timers.running(), 0);
});

test("nothing is asked while the page is hidden, and it catches up when it shows again", async () => {
  const { browser, asks, store } = setup({ hidden: true });
  store.setIdentity("1");
  store.watch();
  await settle();
  assert.equal(asks.length, 0);
  assert.equal(browser.timers.running(), 0);
  store.refresh();
  await settle();
  assert.equal(asks.length, 0);
  browser.show();
  await settle();
  assert.equal(asks.length, 1);
  browser.hide();
  assert.equal(browser.timers.running(), 0);
});

test("the same answer again tells no one; a different one does", async () => {
  const { browser, asks, answers, store, seen } = setup();
  store.setIdentity("1");
  store.watch();
  await settle();
  asks[0].resolve([conversation(1)]);
  await settle();
  const count = seen.length;
  browser.timers.tick();
  await settle();
  asks[1].resolve([conversation(1)]);
  await settle();
  assert.equal(seen.length, count);
  browser.timers.tick();
  await settle();
  asks[2].resolve([conversation(1, { unread: 2 })]);
  await settle();
  assert.equal(seen.length, count + 1);
  assert.equal(store.getSnapshot().conversations[0].unread, 2);
  // Every whole list that was used is reported, for the badges.
  assert.deepEqual(answers, [[1], [1], [1]]);
});

test("a late answer never replaces a newer one", async () => {
  const { asks, store } = setup();
  store.setIdentity("1");
  store.watch();
  await settle();
  store.refresh();
  await settle();
  assert.equal(asks.length, 2);
  asks[1].resolve([conversation(1, { unread: 5 })]);
  await settle();
  asks[0].resolve([conversation(1, { unread: 1 })]);
  await settle();
  assert.equal(store.getSnapshot().conversations[0].unread, 5);
});

test("a change made here is shown at once, and an answer asked for before it is dropped and asked again", async () => {
  const { asks, store } = setup();
  store.setIdentity("1");
  store.watch();
  await settle();
  asks[0].resolve([conversation(1, { unread: 3, last_message_at: "2026-12-06T10:00:00+00:00" }), conversation(2)]);
  await settle();
  // A poll is on its way when this person reads conversation 1.
  store.refresh();
  await settle();
  assert.equal(asks.length, 2);
  store.markRead(1, 40);
  assert.equal(store.getSnapshot().conversations.find((item) => item.id === 1).unread, 0);
  await settle();
  assert.equal(asks.length, 3, "asked again, since the answer on its way is from before");
  asks[1].resolve([conversation(1, { unread: 3 }), conversation(2)]);
  await settle();
  assert.equal(store.getSnapshot().conversations.find((item) => item.id === 1).unread, 0, "the old answer is not used");
  asks[2].resolve([conversation(1, { unread: 0, last_read_message_id: 40 }), conversation(2)]);
  await settle();
  assert.equal(store.getSnapshot().conversations.find((item) => item.id === 1).last_read_message_id, 40);
});

test("a first load that a change interrupts still finishes loading", async () => {
  const { asks, store } = setup();
  store.setIdentity("1");
  store.watch();
  await settle();
  // An open thread fetched its own conversation while the list was loading.
  store.upsert(conversation(5, { name: "Trucks" }));
  assert.deepEqual(store.getSnapshot().conversations.map((item) => item.id), [5]);
  assert.equal(store.getSnapshot().loaded, false);
  await settle();
  assert.equal(asks.length, 2);
  asks[0].resolve([conversation(1)]);
  asks[1].resolve([conversation(1), conversation(5, { name: "Trucks" })]);
  await settle();
  assert.equal(store.getSnapshot().loaded, true);
  assert.deepEqual(store.getSnapshot().conversations.map((item) => item.id).sort(), [1, 5]);
});

test("conversations are added, replaced, removed and moved up without waiting for the server", async () => {
  const { asks, store } = setup();
  store.setIdentity("1");
  // With no list on screen (a thread opened on its own) a conversation can still be kept.
  store.upsert(conversation(7, { name: "Gutter crew" }));
  await settle();
  assert.equal(asks.length, 0, "keeping one conversation does not make the list poll");
  assert.equal(store.getSnapshot().conversations[0].name, "Gutter crew");
  store.upsert(conversation(7, { name: "Trucks" }));
  store.upsert(conversation(8, { last_message_at: "2026-12-06T12:00:00+00:00" }));
  assert.deepEqual(store.getSnapshot().conversations.map((item) => [item.id, item.name]), [[8, "Group 8"], [7, "Trucks"]]);
  store.noteSent(message(90, { conversation_id: 7, mine: true, author: LENA, created_at: "2026-12-06T14:00:00+00:00" }));
  assert.deepEqual(store.getSnapshot().conversations.map((item) => item.id), [7, 8]);
  const before = store.getSnapshot();
  store.remove(99);
  assert.equal(store.getSnapshot(), before, "taking out one that is not there tells no one");
  store.remove(8);
  assert.deepEqual(store.getSnapshot().conversations.map((item) => item.id), [7]);
});

test("signing out or changing company clears the list and drops answers on their way", async () => {
  const { browser, asks, store } = setup();
  store.setIdentity("1");
  store.watch();
  await settle();
  store.setIdentity("2");
  await settle();
  assert.equal(asks.length, 2);
  asks[0].resolve([conversation(1, { name: "The other company's" })]);
  await settle();
  assert.deepEqual(store.getSnapshot().conversations, []);
  assert.equal(store.getSnapshot().who, "2");
  asks[1].resolve([conversation(4)]);
  await settle();
  assert.deepEqual(store.getSnapshot().conversations.map((item) => item.id), [4]);
  store.setIdentity(null);
  assert.deepEqual(store.getSnapshot(), NOBODY_LIST);
  assert.equal(browser.timers.running(), 0);
  // Nothing is kept for nobody.
  store.upsert(conversation(9));
  assert.deepEqual(store.getSnapshot().conversations, []);
});

test("a failed first load shows an error and can be tried again; a later failure keeps the list", async () => {
  const { browser, asks, store } = setup();
  store.setIdentity("1");
  store.watch();
  await settle();
  asks[0].reject(apiError(500));
  await settle();
  assert.equal(store.getSnapshot().error.status, 500);
  assert.equal(store.getSnapshot().loading, false);
  store.refresh();
  await settle();
  assert.equal(store.getSnapshot().loading, true);
  assert.equal(store.getSnapshot().error, null);
  asks[1].resolve([conversation(1)]);
  await settle();
  assert.equal(store.getSnapshot().loaded, true);
  browser.timers.tick();
  await settle();
  asks[2].reject(new TypeError("Failed to fetch"));
  await settle();
  assert.equal(store.getSnapshot().error, null);
  assert.deepEqual(store.getSnapshot().conversations.map((item) => item.id), [1]);
});

test("after \"too many tries\" the list waits as long as the server said", async () => {
  const { browser, asks, clock, store } = setup();
  store.setIdentity("1");
  store.watch();
  await settle();
  asks[0].resolve([conversation(1)]);
  await settle();
  browser.timers.tick();
  await settle();
  asks[1].reject(apiError(429, { chat: ["Too many tries. Try again in 45 seconds."] }, 45));
  await settle();
  // 20 and 40 seconds later: still inside the wait, nothing is asked.
  clock.now = 20000;
  browser.timers.tick();
  await settle();
  clock.now = 40000;
  browser.timers.tick();
  store.refresh();
  await settle();
  assert.equal(asks.length, 2);
  clock.now = 60000;
  browser.timers.tick();
  await settle();
  assert.equal(asks.length, 3);
});

// ---- The corner window --------------------------------------------------------------

test("the chat window opens, folds down, shows a conversation, and closes", () => {
  const dock = createDockStore();
  let told = 0;
  const stop = dock.subscribe(() => {
    told += 1;
  });
  assert.deepEqual(dock.getSnapshot(), { open: false, minimized: false, conversationId: null });
  dock.toggle();
  assert.equal(dock.getSnapshot().open, true);
  dock.show(7);
  assert.equal(dock.getSnapshot().conversationId, 7);
  dock.minimize();
  assert.deepEqual(dock.getSnapshot(), { open: true, minimized: true, conversationId: 7 });
  dock.restore();
  assert.equal(dock.getSnapshot().minimized, false);
  // Closing keeps the place, so opening again comes back to the same conversation.
  dock.toggle();
  assert.deepEqual(dock.getSnapshot(), { open: false, minimized: false, conversationId: 7 });
  dock.toggle();
  assert.equal(dock.getSnapshot().conversationId, 7);
  dock.show(null);
  assert.equal(dock.getSnapshot().conversationId, null);
  // Opening a conversation from the folded window unfolds it.
  dock.minimize();
  dock.show(9);
  assert.deepEqual(dock.getSnapshot(), { open: true, minimized: false, conversationId: 9 });
  const count = told;
  dock.show(9);
  dock.restore();
  assert.equal(told, count, "nothing is told when nothing changes");
  dock.reset();
  assert.deepEqual(dock.getSnapshot(), { open: false, minimized: false, conversationId: null });
  stop();
  dock.toggle();
  assert.equal(told, count + 1);
});
