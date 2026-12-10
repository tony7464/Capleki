import { NO_CONNECTION } from "./apiErrors.js";
import { hasClientAccess, inSupportView, isOwner } from "./roles.js";

// Team chat, the parts with no screen: putting messages in order without showing one twice,
// applying edits and deletes, grouping a thread by day and by person, the words and times
// the list shows, turning web addresses into safe links, and unsent drafts.
// Nothing here touches the browser. Times take { now, locale, timeZone } so tests can fix them.

// The longest message the server takes, and where the counter starts to show.
export const CHAT_MAX = 4000;
export const CHAT_COUNTER_FROM = 3800;

// How often an open conversation asks for new messages, and how often the list is asked for.
export const THREAD_POLL_MS = 4000;
export const LIST_POLL_MS = 20000;

// Messages from one person this close together are shown as one group.
export const GROUP_GAP_MS = 5 * 60 * 1000;

// How long after sending a message can still be changed (the server's rule).
export const EDIT_WINDOW_MS = 15 * 60 * 1000;

// How long to leave the server alone after "too many tries" with no time given.
export const BACKOFF_FALLBACK_MS = 30000;

// How often a conversation whose details did not load is asked for again.
export const CONVERSATION_RETRY_MS = 8000;

// A search box shows in the people picker when there are more people than this.
export const PEOPLE_SEARCH_FROM = 8;

// How many jobs' conversations the Jobs list asks for at a time.
export const JOBS_PAGE = 30;

// How many messages the Job chat card shows on a phone (the full chat has them all).
export const JOB_CARD_TAIL = 5;

// The Job chat card is a window that scrolls inside only on a computer: a wide and tall
// enough screen with a mouse. A phone held sideways, or a tablet, gets the phone's card,
// where the page does all the scrolling.
export const JOB_CARD_WINDOW = "(min-width: 48rem) and (min-height: 40rem) and (hover: hover) and (pointer: fine)";

// A photo's addresses stop working an hour after the server hands them out. A thread that
// has been open this long asks for fresh ones; a picture that fails to load asks too, but
// not more often than the second number.
export const PHOTO_LINK_MS = 45 * 60 * 1000;
export const PHOTO_RETRY_MS = 60 * 1000;

// A job's conversation held longer than this is read again when a thread opens on it: the
// job may have moved to another day, or sending may have been turned off, since. A little
// longer than the list's own asking, so a row just opened from the list is never read twice.
export const CONVERSATION_FRESH_MS = 30000;

const DAY_MS = 86400000;

// The outbox scope for one conversation's unsent messages.
export function chatScope(conversationId) {
  return `chat:${conversationId}`;
}

// The address that lists a conversation's messages. after: newer than this id (the poll).
// before: the page older than this id. changesSince: also ask for edits and deletes.
export function messagesPath(conversationId, { after, before, changesSince, limit } = {}) {
  const params = new URLSearchParams();
  if (after !== undefined && after !== null) params.set("after", String(after));
  if (before !== undefined && before !== null) params.set("before", String(before));
  if (changesSince !== undefined && changesSince !== null) params.set("changes_since", String(changesSince));
  if (limit) params.set("limit", String(limit));
  const query = params.toString();
  return `/api/chat/conversations/${conversationId}/messages${query ? `?${query}` : ""}`;
}

// ---- A job's conversation ----------------------------------------------------------

// Where a job's page asks for the job's conversation.
export function jobConversationPath(jobId) {
  return `/api/jobs/${jobId}/conversation`;
}

// Where the Jobs list is asked for: the newest page, or the page after cursor.
export function jobsListPath({ cursor, limit = JOBS_PAGE } = {}) {
  const params = new URLSearchParams({ scope: "jobs", limit: String(limit) });
  if (cursor) params.set("cursor", String(cursor));
  return `/api/chat/conversations?${params}`;
}

// Whether this is a job's conversation (not Everyone, a group or a direct one).
export function isJobChat(conversation) {
  return conversation?.kind === "job";
}

// The job's page for this person: the owner's page for the owner, the crew's for anyone else.
export function jobPagePath(user, jobId) {
  return isOwner(user) ? `/jobs/${jobId}` : `/my-jobs/${jobId}`;
}

// The words on the link from a job's conversation back to its page.
export function jobPageWords(job) {
  return job?.kind === "estimate" ? "Open visit" : "Open job";
}

// Whether this person may remove anyone's message here at any time: the owner and managers,
// in a job's conversation only. (The server decides; this picks which messages get a menu.)
export function canRemoveAny(conversation, user) {
  return isJobChat(conversation) && hasClientAccess(user) && !inSupportView(user);
}

// The two parts of the chat list, and the unread counts the app's whats_new answer has for
// them: { team, jobs, total }. The Chat tab and the top bar show the total.
export const SEGMENTS = Object.freeze([
  ["team", "Team"],
  ["jobs", "Jobs"],
]);
export function chatCounts(chat) {
  const team = Math.max(0, Number(chat?.unread) || 0);
  const jobs = Math.max(0, Number(chat?.jobs_unread) || 0);
  return { team, jobs, total: team + jobs };
}

// The server's own words for an error, without field names ("Direct messages are turned off
// for you."), whatever the status. fallback when it sent none.
export function serverWords(error, fallback = "Something went wrong. Try again.") {
  const errors = error?.data?.errors;
  if (errors && typeof errors === "object") {
    const said = Object.values(errors)
      .flat()
      .filter((line) => typeof line === "string" && line && line !== "Forbidden");
    if (said.length) return said.join(" ");
  }
  if (typeof error?.status !== "number") return NO_CONNECTION;
  return fallback;
}

// The same error with the server's own words as its message, for the outbox to show.
export function withServerWords(error, fallback) {
  const next = new Error(serverWords(error, fallback));
  next.status = error?.status;
  next.data = error?.data;
  if (error?.retryAfter) next.retryAfter = error.retryAfter;
  return next;
}

// How long to hold off after the server could not be reached, or answered with a server
// error, several times in a row: nothing extra after the first (the next poll is seconds
// away anyway), then 8, 15, 30 and from then on 60 seconds. A phone with a weak signal
// would otherwise try every few seconds for as long as the screen is on, which is when
// its radio costs the most.
export const FAILURE_WAIT_MS = Object.freeze([0, 8000, 15000, 30000, 60000]);

// When (ms) the server may be asked again after this error: later for "too many tries"
// (its own number of seconds when it gave one). failures: how many asks in a row have
// now failed, this one included, for a caller that counts them (0 otherwise). With a
// count, no answer and server errors (500 to 599) wait longer each time (FAILURE_WAIT_MS);
// start the count over on the first answer. Now for anything else.
export function askAgainAt(error, now, failures = 0) {
  if (error?.status === 429) {
    const seconds = Number(error.retryAfter);
    return now + (Number.isFinite(seconds) && seconds > 0 ? seconds * 1000 : BACKOFF_FALLBACK_MS);
  }
  const status = error?.status;
  if (failures > 0 && (typeof status !== "number" || status >= 500)) {
    return now + FAILURE_WAIT_MS[Math.min(failures, FAILURE_WAIT_MS.length) - 1];
  }
  return now;
}

// Whether this error means the conversation is really not there for this person (deleted,
// or they were taken out of it). Anything else (no signal, a busy server, "too many
// tries") says nothing about the conversation, and is worth asking again.
export function isGone(error) {
  return error?.status === 404;
}

function timeOf(iso) {
  const time = Date.parse(iso || "");
  return Number.isFinite(time) ? time : 0;
}

// ---- The conversation list ---------------------------------------------------

function activityOf(conversation) {
  return timeOf(conversation.last_message_at) || timeOf(conversation.created_at);
}

// Conversations in list order: Everyone first, then the latest activity first.
export function sortConversations(list) {
  return [...list].sort((a, b) => {
    const pinned = Number(b.kind === "everyone") - Number(a.kind === "everyone");
    return pinned || activityOf(b) - activityOf(a) || b.id - a.id;
  });
}

// The list with this conversation added, or put in place of its older copy.
export function upsertConversation(list, conversation) {
  return sortConversations([...list.filter((item) => item.id !== conversation.id), conversation]);
}

// The list without this conversation.
export function removeConversation(list, conversationId) {
  return list.filter((item) => item.id !== conversationId);
}

// The list after this person read a conversation up to a message: nothing unread there.
// The same list when nothing changes.
export function markConversationRead(list, conversationId, messageId) {
  let changed = false;
  const next = list.map((item) => {
    if (item.id !== conversationId) return item;
    const read = Math.max(item.last_read_message_id || 0, messageId || 0);
    if (!item.unread && read === (item.last_read_message_id || 0)) return item;
    changed = true;
    return { ...item, unread: 0, last_read_message_id: read };
  });
  return changed ? next : list;
}

// The list after a message this person sent reached the server: it is that conversation's
// latest message, and the conversation moves up.
export function noteOwnMessage(list, message, myName) {
  const found = list.find((item) => item.id === message?.conversation_id);
  if (!found || (found.last_message && found.last_message.id >= message.id)) return list;
  return upsertConversation(list, {
    ...found,
    last_message: {
      id: message.id,
      kind: message.kind,
      author_name: myName || message.author?.name || null,
      body: (message.body || "").slice(0, 140),
      deleted: Boolean(message.deleted),
      created_at: message.created_at,
    },
    last_message_at: message.created_at,
    last_read_message_id: Math.max(found.last_read_message_id || 0, message.id),
  });
}

// The Jobs list after an answer for its newest page ({ conversations, next_cursor }). With
// no next_cursor the answer is the whole list. Otherwise older pages already shown stay
// under it; a job that should be inside the page and is not there has gone (deleted, or no
// longer this person's) and is dropped.
export function mergeJobPage(held, answer) {
  const page = Array.isArray(answer?.conversations) ? answer.conversations : [];
  if (!answer?.next_cursor || !page.length) return sortConversations(page);
  const ids = new Set(page.map((item) => item.id));
  const oldest = Math.min(...page.map(activityOf));
  const older = (held || []).filter((item) => !ids.has(item.id) && activityOf(item) < oldest);
  return sortConversations([...page, ...older]);
}

// The Jobs list with an older page put under it, each job once (the newer copy wins).
export function addJobPage(held, answer) {
  const page = Array.isArray(answer?.conversations) ? answer.conversations : [];
  const ids = new Set(page.map((item) => item.id));
  return sortConversations([...(held || []).filter((item) => !ids.has(item.id)), ...page]);
}

// Which of two copies of one conversation to show: the one further along (a newer last
// message, then more changes). When neither is, the second: pass the copy that was asked
// for most recently, or the list's, last. Either may be missing.
export function newerConversation(first, second) {
  if (!first || !second) return second || first || null;
  const reach = (conversation) => [conversation.last_message?.id || 0, conversation.changes || 0];
  const [a, b] = [reach(first), reach(second)];
  return a[0] > b[0] || (a[0] === b[0] && a[1] > b[1]) ? first : second;
}

// Whether a job's conversation held since fetchedAt should be read again before a thread
// is drawn from it. Only a job's: the team's conversations come with the list.
export function conversationStale(conversation, fetchedAt, now = Date.now()) {
  return isJobChat(conversation) && now - (fetchedAt || 0) > CONVERSATION_FRESH_MS;
}

// Unread messages across the list, muted conversations left out (as the server counts).
export function totalUnread(list) {
  return (list || []).reduce((sum, item) => sum + (item.muted ? 0 : item.unread || 0), 0);
}

// How much a total of unread messages moves when a conversation goes from one copy to the
// next (it was muted or unmuted): its unread count comes off when muted and goes back on
// when unmuted. 0 when there is no earlier copy to compare, or nothing changed.
export function mutedChange(before, after) {
  if (!before || !after || Boolean(before.muted) === Boolean(after.muted)) return 0;
  const unread = after.unread || 0;
  return after.muted ? 0 - unread : unread;
}

// What the conversation's menu offers: mute it, or unmute it.
export function muteWords(conversation) {
  return conversation?.muted ? "Unmute notifications" : "Mute notifications";
}

// A count for a badge: "" at zero, "99+" past 99.
export function badgeText(count) {
  if (!count || count < 0) return "";
  return count > 99 ? "99+" : String(count);
}

// "1 unread message", "4 unread messages".
export function unreadWords(count) {
  return `${count} unread ${count === 1 ? "message" : "messages"}`;
}

function firstName(name) {
  return (name || "").trim().split(/\s+/)[0] || "";
}

// Whether a direct conversation has messages this person can no longer see: something was
// said in it (it has a last time) yet the server shows no last message. That happens after
// the owner set a new password for them, which hides their direct messages so far.
export function historyHidden(conversation) {
  return Boolean(
    conversation && conversation.kind === "direct" && conversation.last_message_at && !conversation.last_message,
  );
}

// The words in the middle of a conversation with no messages to show.
export function emptyThreadWords(conversation) {
  if (historyHidden(conversation)) return "Messages from before your password was reset are hidden on your account.";
  if (isJobChat(conversation)) return "Nothing here yet. Notes, photos and updates on this job show here.";
  return conversation?.can_post === false ? "No messages yet." : "No messages yet. Say hello.";
}

// A few words that tell the shared conversations apart whatever they are named (a group can
// be called "Everyone" too): "Whole team" for Everyone, "Group of 3" for a group, "" for a
// direct conversation.
export function kindLabel(conversation) {
  if (conversation?.kind === "everyone") return "Whole team";
  if (conversation?.kind !== "group") return "";
  const count = conversation.members?.length || 0;
  return count ? `Group of ${count}` : "Group";
}

// The line under a conversation's name in the list: who said what last.
// "You: ..." for this person's own, a first name in front for others in a shared
// conversation, the bare words in a direct one, "Message deleted", "No messages yet", or
// "Earlier messages are hidden" (see historyHidden).
// The preview carries a name, not an id, so "mine" goes by name.
export function previewText(conversation, me) {
  const last = conversation?.last_message;
  if (!last && historyHidden(conversation)) return "Earlier messages are hidden";
  if (!last) return "No messages yet";
  if (last.deleted) return "Message deleted";
  if (last.kind === "system" || !last.author_name) return last.body || "";
  if (me?.name && last.author_name === me.name) return `You: ${last.body}`;
  if (conversation.kind === "direct") return last.body;
  return `${firstName(last.author_name)}: ${last.body}`;
}

// People matching what was typed (any part of the name, any case). Everyone for "".
export function filterPeople(people, query) {
  const words = (query || "").trim().toLowerCase();
  if (!words) return people;
  return people.filter((person) => (person.name || "").toLowerCase().includes(words));
}

// "1 person", "3 people".
export function memberWords(count) {
  return `${count} ${count === 1 ? "person" : "people"}`;
}

// ---- Times --------------------------------------------------------------------

const formatters = new Map();

function formatter(locale, timeZone, options) {
  const key = `${locale || ""}|${timeZone || ""}|${JSON.stringify(options)}`;
  if (!formatters.has(key)) formatters.set(key, new Intl.DateTimeFormat(locale, { ...options, timeZone }));
  return formatters.get(key);
}

// The calendar day of a moment where the reader is, as "YYYY-MM-DD".
export function dayKey(time, { timeZone } = {}) {
  const parts = formatter("en-CA", timeZone, { year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(
    new Date(time),
  );
  const get = (type) => parts.find((part) => part.type === type)?.value;
  return `${get("year")}-${get("month")}-${get("day")}`;
}

// Whole days from one day key back to an earlier one (0 for the same day).
function daysApart(earlier, later) {
  const utc = (key) => {
    const [year, month, day] = key.split("-").map(Number);
    return Date.UTC(year, month - 1, day);
  };
  return Math.round((utc(later) - utc(earlier)) / DAY_MS);
}

// "3:14 PM", in the reader's own style.
export function clockTime(iso, { locale, timeZone } = {}) {
  const time = timeOf(iso);
  if (!time) return "";
  return formatter(locale, timeZone, { hour: "numeric", minute: "2-digit" }).format(new Date(time));
}

// The time beside a conversation in the list: the time for today, the weekday within the
// last week, the date before that (with the year when it is not this year).
export function listTime(iso, { now = Date.now(), locale, timeZone } = {}) {
  const time = timeOf(iso);
  if (!time) return "";
  const today = dayKey(now, { timeZone });
  const day = dayKey(time, { timeZone });
  const apart = daysApart(day, today);
  if (apart <= 0) return clockTime(iso, { locale, timeZone });
  if (apart < 7) return formatter(locale, timeZone, { weekday: "short" }).format(new Date(time));
  const sameYear = day.slice(0, 4) === today.slice(0, 4);
  return formatter(locale, timeZone, sameYear ? { month: "short", day: "numeric" } : { month: "short", day: "numeric", year: "numeric" }).format(
    new Date(time),
  );
}

// A job's own day ("2026-12-08") as the list and the thread header show it: "Tue, Dec 8",
// with the year when it is not this year. "" when there is none.
export function jobDayText(job, { now = Date.now(), locale } = {}) {
  const [year, month, day] = String(job?.date || "").split("-").map(Number);
  if (!year || !month || !day) return "";
  const sameYear = year === new Date(now).getUTCFullYear();
  return formatter(
    locale,
    "UTC",
    sameYear ? { weekday: "short", month: "short", day: "numeric" } : { month: "short", day: "numeric", year: "numeric" },
  ).format(new Date(Date.UTC(year, month - 1, day)));
}

// The words on a day divider in a thread: "Today", "Yesterday", or the date.
export function dayLabel(time, { now = Date.now(), locale, timeZone } = {}) {
  const today = dayKey(now, { timeZone });
  const day = dayKey(time, { timeZone });
  const apart = daysApart(day, today);
  if (apart === 0) return "Today";
  if (apart === 1) return "Yesterday";
  const sameYear = day.slice(0, 4) === today.slice(0, 4);
  return formatter(
    locale,
    timeZone,
    sameYear ? { weekday: "long", month: "short", day: "numeric" } : { month: "short", day: "numeric", year: "numeric" },
  ).format(new Date(time));
}

// ---- Messages -----------------------------------------------------------------

// How far along a message is: a deleted one is final, otherwise its last edit.
function version(message) {
  if (message.deleted) return Infinity;
  return timeOf(message.edited_at);
}

// A photo's label and caption can change after it was added, and so can who may change it.
// Its addresses change too: each one the server hands out works for an hour, so a newer
// copy's addresses are always the ones to keep.
function samePhoto(a, b) {
  if (!a || !b) return !a && !b;
  return (
    a.id === b.id &&
    a.kind === b.kind &&
    a.caption === b.caption &&
    a.can_edit === b.can_edit &&
    a.url === b.url &&
    a.thumb_url === b.thumb_url
  );
}

function sameShown(a, b) {
  return (
    a.body === b.body &&
    a.deleted === b.deleted &&
    a.edited_at === b.edited_at &&
    a.can_edit === b.can_edit &&
    a.can_delete === b.can_delete &&
    samePhoto(a.photo, b.photo)
  );
}

// Which copy of one message to keep: the further along one, so a late answer never undoes a
// newer edit or delete. The copy already held when nothing differs.
function fresher(held, incoming) {
  if (version(incoming) < version(held)) return held;
  return sameShown(held, incoming) ? held : incoming;
}

// Messages already shown plus more from the server, each id once, oldest first. The very
// same array comes back when nothing was added or changed.
export function mergeMessages(current, incoming) {
  if (!incoming?.length) return current;
  const byId = new Map(current.map((message) => [message.id, message]));
  let changed = false;
  for (const message of incoming) {
    if (!message || typeof message.id !== "number") continue;
    const held = byId.get(message.id);
    const keep = held ? fresher(held, message) : message;
    if (keep !== held) {
      byId.set(message.id, keep);
      changed = true;
    }
  }
  if (!changed) return current;
  return [...byId.values()].sort((a, b) => a.id - b.id);
}

// Edits and deletes applied to the messages shown. A change to a message that is not shown
// (older than what is loaded) is left out. The same array when nothing changed.
export function applyChanged(current, changed) {
  if (!changed?.length) return current;
  const shown = new Set(current.map((message) => message.id));
  return mergeMessages(current, changed.filter((message) => message && shown.has(message.id)));
}

// The id of the newest message shown, or 0.
export function newestId(messages) {
  return messages.length ? messages[messages.length - 1].id : 0;
}

// Where the next poll starts after an answer: the newest id the server has handed over in
// order. Messages this person just sent are not counted (see the "sent" action), so
// nothing others wrote in between is skipped.
export function nextCursor(cursor, answer) {
  const list = answer?.messages || [];
  const last = list.length ? list[list.length - 1].id : 0;
  return Math.max(cursor || 0, last);
}

// Whether this person can still change their message at this moment: the server said so
// when it sent it, and the 15 minutes have not run out since.
export function canEditNow(message, now = Date.now()) {
  if (!message?.can_edit || message.deleted || message.kind !== "text") return false;
  return now - timeOf(message.created_at) < EDIT_WINDOW_MS;
}

// What this person can do to take a message away right now, or null for nothing:
// - "delete": their own typed message within 15 minutes, or a photo they added.
// - "remove": someone else's message or photo, or their own after the 15 minutes, where the
//   server lets them (removeAny: the owner and managers in a job's conversation; for a
//   photo, whoever may delete the photo itself).
// A line the app wrote and a message already deleted can never be taken away.
export function deleteAction(message, { now = Date.now(), removeAny = false } = {}) {
  if (!message || message.deleted || message.kind === "system") return null;
  // An answer from before the server sent can_delete: only the author's 15 minutes.
  if (!(message.can_delete ?? message.can_edit)) return null;
  if (message.kind === "photo") return message.mine ? "delete" : "remove";
  if (message.mine && now - timeOf(message.created_at) < EDIT_WINDOW_MS) return "delete";
  return removeAny ? "remove" : null;
}

// The words that go with deleteAction: the menu line, the question asked first, what it
// means for everyone else, and the button while it happens.
export function removalWords(message, action) {
  const verb = action === "remove" ? "Remove" : "Delete";
  const busy = action === "remove" ? "Removing…" : "Deleting…";
  if (message?.kind === "photo") {
    return {
      action: verb,
      title: `${verb} this photo?`,
      detail: "It is deleted from the job for everyone. This cannot be undone.",
      busy,
    };
  }
  return {
    action: verb,
    title: `${verb} this message?`,
    detail:
      action === "remove"
        ? "Everyone on the job will see that a message was removed."
        : "Everyone in the conversation will see that a message was deleted.",
    busy,
  };
}

// The photos in a thread, oldest first, for looking through them one at a time.
export function threadPhotos(messages) {
  return messages.filter((message) => message.kind === "photo" && !message.deleted && message.photo).map((message) => message.photo);
}

// Whether a thread's photo addresses are due to be asked for again: it shows a photo, and
// the addresses it has were handed out at freshAt, long enough ago to stop working soon.
export function photoLinksDue(messages, freshAt, now = Date.now()) {
  return now - (freshAt || 0) >= PHOTO_LINK_MS && threadPhotos(messages).length > 0;
}

// The id of the oldest message shown that still has its photo, or 0.
export function oldestPhotoMessageId(messages) {
  return messages.find((message) => message.kind === "photo" && !message.deleted && message.photo)?.id || 0;
}

// A photo message after its photo was changed here (a new label or caption), or the same
// message when it does not hold that photo.
export function withPhoto(message, photo) {
  if (message.kind !== "photo" || !message.photo || message.photo.id !== photo?.id) return message;
  return { ...message, photo };
}

// A photo message after its photo was deleted here: shown as deleted, as the server sends it.
export function withoutPhoto(message) {
  return { ...message, deleted: true, photo: null, body: null, can_edit: false, can_delete: false };
}

// Outbox items still to show as bubbles: those whose message has not come back yet (the
// server echoes an item's id as the message's client_key).
export function pendingItems(items, messages) {
  if (!items?.length) return [];
  const arrived = new Set(messages.map((message) => message.client_key).filter(Boolean));
  return items.filter((item) => !arrived.has(item.id));
}

// Unsent items the phone could not keep (item.saved false), so they are lost if the app is
// closed before they go. An item is unsaved for a moment while it is being kept, so one
// only counts once keeping it has finished (its id is in settled), or it has been tried.
// Said while a message is waiting to send and could not be kept on the device. "Device"
// and "page", because chat is also used on a computer.
export const NOT_KEPT_NOTE = "Not saved on this device. Keep this page open until it sends.";

export function unsavedItems(pending, settled) {
  return pending.filter(
    (item) => item.saved === false && (settled.has(item.id) || item.tries > 0 || item.state !== "waiting"),
  );
}

// What was said to a screen reader when messages arrive from other people.
export function arrivalWords(arrived) {
  const typed = arrived.filter((message) => (message.kind === "text" || message.kind === "photo") && !message.mine && !message.deleted);
  if (!typed.length) return "";
  if (typed.length > 1) return `${typed.length} new messages`;
  const [only] = typed;
  const name = only.author?.name || "Former teammate";
  if (only.kind === "photo") return `${name} added a photo${only.photo?.caption ? `: ${only.photo.caption}` : ""}`;
  return `${name} says: ${only.body}`;
}

// A thread as rows to draw, top to bottom:
// - { type: "day", key, label }: a divider where the day changes.
// - { type: "system", key, message }: a line the app wrote ("Lena added Eli.").
// - { type: "message", key, message, first }: first is true where the name and time show,
//   that is on a new person, a new day, after a system line, or after a gap.
// - { type: "pending", key, item, first, held }: something typed here that is not sent yet.
//   held is true when it waits behind one the server refused: messages go out in order, so
//   it is not being sent until that one is retried or deleted.
// A sent message keeps the key its pending bubble had, so the bubble turns into it in place.
export function threadRows(messages, pending = [], { now = Date.now(), locale, timeZone } = {}) {
  const rows = [];
  let day = null;
  let previous = null;

  function divider(time) {
    const key = dayKey(time, { timeZone });
    if (key === day) return;
    day = key;
    previous = null;
    rows.push({ type: "day", key: `day-${key}`, label: dayLabel(time, { now, locale, timeZone }) });
  }

  for (const message of messages) {
    const time = timeOf(message.created_at);
    divider(time);
    if (message.kind === "system") {
      rows.push({ type: "system", key: `m${message.id}`, message });
      previous = null;
      continue;
    }
    const author = message.mine ? "me" : message.author?.id ?? "gone";
    const first = !previous || previous.author !== author || time - previous.time > GROUP_GAP_MS;
    rows.push({
      type: "message",
      key: message.mine && message.client_key ? `k${message.client_key}` : `m${message.id}`,
      message,
      first,
    });
    previous = { author, time };
  }

  let refused = false;
  for (const item of pending) {
    const time = item.createdAt || now;
    divider(time);
    const first = !previous || previous.author !== "me" || time - previous.time > GROUP_GAP_MS;
    const failed = item.state === "failed";
    rows.push({ type: "pending", key: `k${item.id}`, item, first, held: refused && !failed });
    if (failed) refused = true;
    previous = { author: "me", time };
  }
  return rows;
}

// The last few rows of a thread, for the Job chat card on a phone: { rows, cut }. count is
// how many messages, lines and unsent messages to keep; the day they belong to stays above
// them, the first one always shows its name, and cut says how many were left out.
export function tailRows(rows, count) {
  const said = rows.filter((row) => row.type !== "day");
  if (said.length <= count) return { rows, cut: 0 };
  const from = rows.indexOf(said[said.length - count]);
  const kept = rows.slice(from).map((row, index) => (index === 0 && "first" in row ? { ...row, first: true } : row));
  const day = rows.slice(0, from).findLast((row) => row.type === "day");
  return { rows: kept[0].type === "day" || !day ? kept : [day, ...kept], cut: said.length - count };
}

// Messages from other people this person has not read yet, as the server counts them:
// typed messages and photos, not deleted, after the last one read. Someone who has read
// nothing here yet (lastReadId 0) starts from `since`, when the conversation was made, so
// notes moved over from before job conversations existed are not all unread.
export function unreadMessages(messages, lastReadId, { since } = {}) {
  const from = timeOf(since);
  return messages.filter((message) => {
    if (message.mine || message.deleted || (message.kind !== "text" && message.kind !== "photo")) return false;
    return lastReadId ? message.id > lastReadId : timeOf(message.created_at) >= from;
  });
}

// For the Job chat card on a phone, which draws only the newest few rows: the unread
// messages that are not drawn. { count, more }: count of those among the messages loaded;
// more is true when the unread ones may go back further than what is loaded. While there
// are any, nothing is marked read: the person has not been shown them.
export function unreadAbove(messages, rows, lastReadId, { since, hasMore = false } = {}) {
  const drawn = new Set(rows.filter((row) => row.message).map((row) => row.message.id));
  const count = unreadMessages(messages, lastReadId, { since }).filter((message) => !drawn.has(message.id)).length;
  const oldest = messages[0];
  const more =
    Boolean(hasMore && oldest) && (lastReadId ? oldest.id > lastReadId + 1 : timeOf(oldest.created_at) >= timeOf(since));
  return { count, more };
}

// The words for them, on the link to the full chat. "" when there are none.
export function earlierUnreadWords({ count = 0, more = false } = {}) {
  if (more) return "Earlier unread messages.";
  if (count <= 0) return "";
  return count === 1 ? "1 earlier unread message." : `${count} earlier unread messages.`;
}

// ---- One open conversation ------------------------------------------------------

// A conversation that has just been opened: nothing loaded yet.
export function newThread(id) {
  return { id, status: "loading", error: null, messages: [], hasMore: false, loadingEarlier: false, lastReadId: 0 };
}

function withMessages(state, messages, extra = {}) {
  const next = { ...state, ...extra, messages };
  const same = Object.keys(next).every((key) => next[key] === state[key]);
  return same ? state : next;
}

// How an open conversation changes. Every action names its conversation (action.id); one
// meant for another conversation changes nothing, so an answer that comes back after the
// person has moved on is ignored. Actions:
// - loaded { answer }: the newest page arrived.
// - failed { error }: the first load failed.  - retry: load again.
// - polled { answer }: new messages and edits or deletes.
// - earlier-start, earlier { answer }, earlier-failed: an older page.
// - sent { message }: one this person sent, edited or deleted came back from the server.
// - refreshed { messages }: fresh copies of messages already shown, for their photo addresses.
// - read { messageId }: the server was told this person has read up to here.
export function threadReducer(state, action) {
  if (!action || action.id !== state.id) return state;
  switch (action.type) {
    case "loaded": {
      const answer = action.answer || {};
      return {
        ...state,
        status: "ready",
        error: null,
        messages: mergeMessages(state.messages, answer.messages || []),
        hasMore: Boolean(answer.has_more),
        lastReadId: Math.max(state.lastReadId, answer.last_read_message_id || 0),
      };
    }
    case "failed":
      return state.status === "ready" ? state : { ...state, status: "error", error: action.error || null };
    case "retry":
      return state.status === "error" ? { ...state, status: "loading", error: null } : state;
    case "polled": {
      if (state.status !== "ready") return state;
      const answer = action.answer || {};
      const messages = applyChanged(mergeMessages(state.messages, answer.messages || []), answer.changed);
      return withMessages(state, messages, {
        lastReadId: Math.max(state.lastReadId, answer.last_read_message_id || 0),
      });
    }
    case "earlier-start":
      return { ...state, loadingEarlier: true };
    case "earlier-failed":
      return { ...state, loadingEarlier: false };
    case "earlier": {
      const answer = action.answer || {};
      return {
        ...state,
        loadingEarlier: false,
        hasMore: Boolean(answer.has_more),
        messages: mergeMessages(state.messages, answer.messages || []),
      };
    }
    case "sent": {
      const message = action.message;
      if (!message || typeof message.id !== "number") return state;
      // Sending marks the sender's own place on the server, so there is nothing to mark.
      const lastReadId = message.mine && !message.deleted ? Math.max(state.lastReadId, message.id) : state.lastReadId;
      return withMessages(state, mergeMessages(state.messages, [message]), { lastReadId });
    }
    case "refreshed":
      // Fresh copies of messages already shown (new photo addresses). Nothing is added.
      return state.status === "ready" ? withMessages(state, applyChanged(state.messages, action.messages)) : state;
    case "read":
      return withMessages(state, state.messages, { lastReadId: Math.max(state.lastReadId, action.messageId || 0) });
    default:
      return state;
  }
}

// The way back from a conversation that fills a phone screen. Opened from the list (the
// list put FROM_LIST in the page's state), the arrow goes back one page, so the phone's own
// back button then leaves chat instead of returning to the conversation. Opened any other
// way (a link, a reload in a new tab) it goes to the list in place of this page.
export const FROM_LIST = Object.freeze({ fromList: true });
export function threadBack(pageState, goBack) {
  if (pageState?.fromList) return { onClick: goBack };
  return { to: "/chat", replace: true };
}

// ---- Links --------------------------------------------------------------------

const URL_PATTERN = /https?:\/\/[^\s<>"']+/gi;
// Punctuation that ends a sentence, not an address.
const TRAILING = /[.,!?;:'"]+$/;

// An address as the browser would open it, or null unless it is plain http or https.
export function safeHref(text) {
  try {
    const url = new URL(text);
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    if (!url.hostname || url.username || url.password) return null;
    return url.href;
  } catch {
    return null;
  }
}

// A closing bracket at the end belongs to the sentence unless the address opened one.
function trimAddress(found) {
  let address = found.replace(TRAILING, "");
  while (/[)\]]$/.test(address)) {
    const close = address[address.length - 1];
    const open = close === ")" ? "(" : "[";
    if (address.split(close).length <= address.split(open).length) break;
    address = address.slice(0, -1).replace(TRAILING, "");
  }
  return address;
}

// A message's words as parts to draw: { type: "text", text } and { type: "link", text, href }.
// Only http and https addresses become links; everything else stays text, and nothing is
// ever treated as HTML. Joining every part's text gives the message back exactly.
export function linkify(body) {
  const text = typeof body === "string" ? body : "";
  const parts = [];
  let from = 0;
  for (const match of text.matchAll(URL_PATTERN)) {
    const address = trimAddress(match[0]);
    const href = safeHref(address);
    if (!href) continue;
    if (match.index > from) parts.push({ type: "text", text: text.slice(from, match.index) });
    parts.push({ type: "link", text: address, href });
    from = match.index + address.length;
  }
  if (from < text.length) parts.push({ type: "text", text: text.slice(from) });
  return parts;
}

// ---- Drafts -------------------------------------------------------------------

// What a person has typed and not sent, kept per conversation while the app is open.
// - get(id): the draft, "" when there is none.  - set(id, text): keep it ("" forgets it).
// - setOwner(who): whose drafts these are; a different person, or nobody, forgets them all.
export function createDraftStore() {
  let owner = null;
  let drafts = new Map();
  return {
    get(id) {
      return drafts.get(String(id)) || "";
    },
    set(id, text) {
      if (text) drafts.set(String(id), text);
      else drafts.delete(String(id));
    },
    setOwner(who) {
      const next = who ?? null;
      if (next === owner) return;
      owner = next;
      drafts = new Map();
    },
    size() {
      return drafts.size;
    },
  };
}

// What to type into the composer after a send was refused before it was kept: the text
// that was being sent, in front of anything typed since.
export function restoreDraft(sending, typedSince) {
  if (!typedSince) return sending;
  return `${sending}\n${typedSince}`;
}

// The counter under the composer, shown only near the limit: "3,950 / 4,000".
export function counterText(length, { locale } = {}) {
  if (length < CHAT_COUNTER_FROM) return "";
  const number = new Intl.NumberFormat(locale);
  return `${number.format(length)} / ${number.format(CHAT_MAX)}`;
}
