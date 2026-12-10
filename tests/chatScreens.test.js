// Run with: npm test. Team chat's screens, drawn by the real app on the server: the list, a
// thread with every kind of message, the composer, the people picker, the Chat button and
// tab, and the settings wording. Plus checks of how the chat code is put together.
import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import { after, before, test } from "node:test";
import { createElement as h } from "react";
import { FROM_LIST, threadRows } from "../src/utils/chat.js";
import { code, part, startVite, words } from "./ssr.js";

let app;
let App;
let NavBar;
let ChatButton;
let ChatListView;
let ConversationRow;
let ThreadMessages;
let ThreadHeader;
let DetailsNotLoaded;
let Composer;
let PeopleList;
let GroupMembers;
let SettingsChatCard;

before(async () => {
  app = await startVite();
  ({ default: App } = await app.load("/src/App.jsx"));
  ({ default: NavBar, ChatButton } = await app.load("/src/components/NavBar.jsx"));
  ({ ChatListView, ConversationRow } = await app.load("/src/chat/ChatList.jsx"));
  ({ ThreadMessages } = await app.load("/src/chat/MessageBubble.jsx"));
  ({ ThreadHeader, DetailsNotLoaded } = await app.load("/src/chat/ChatThread.jsx"));
  ({ Composer } = await app.load("/src/chat/Composer.jsx"));
  ({ PeopleList } = await app.load("/src/chat/NewConversation.jsx"));
  ({ GroupMembers } = await app.load("/src/chat/GroupDetails.jsx"));
  ({ default: SettingsChatCard } = await app.load("/src/pages/SettingsChatCard.jsx"));
});

after(async () => {
  await app?.close();
});

const OWNER = { id: 1, name: "Olive Owner", role: "owner", business_name: "Test Co", companies: [] };
const LENA = { id: 2, name: "Lena Park", role: "employee", can_manage_clients: true, business_name: "Test Co", companies: [] };
const ELI = { id: 3, name: "Eli Moore", role: "employee", business_name: "Test Co", companies: [] };
const signedIn = (user) => ({ user, loading: false, logout: async () => {} });
const draw = (element, user = LENA, path = "/chat") => app.render(element, { path, auth: signedIn(user) });

const NOW = Date.parse("2026-12-06T15:00:00Z");
const attr = (tag, name) => tag.match(new RegExp(`\\b${name}="([^"]*)"`))?.[1];
const openTag = (element) => element.match(/^<[^>]+>/)?.[0] || "";
const classes = (element) => (attr(openTag(element), "class") || "").split(" ");
// Whether a control is switched off (the attribute itself, not a "disabled:" class name).
const isDisabled = (element) => / disabled(=""|[ >])/.test(openTag(element));

const PERSON_ELI = { id: 3, name: "Eli Moore", role: "employee", color: "#16a34a", active: true };
const PERSON_LENA = { id: 2, name: "Lena Park", role: "manager", color: "#2563eb", active: true };

function conversation(id, extra = {}) {
  return {
    id,
    kind: "group",
    name: `Group ${id}`,
    members: [PERSON_LENA, PERSON_ELI],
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

const EVERYONE = conversation(1, {
  kind: "everyone",
  name: "Everyone",
  members: null,
  last_message: { id: 9, kind: "text", author_name: "Eli Moore", body: "Truck 2 is back", deleted: false },
  last_message_at: "2026-12-06T14:00:00+00:00",
  unread: 3,
});
const GROUP = conversation(2, {
  name: "Gutter crew",
  last_message: { id: 8, kind: "text", author_name: "Lena Park", body: "Bring the long ladder", deleted: false },
  last_message_at: "2026-12-05T10:00:00+00:00",
});
const DIRECT = conversation(3, {
  kind: "direct",
  name: "Eli Moore",
  other: PERSON_ELI,
  last_message: { id: 7, kind: "text", author_name: "Eli Moore", body: "Message deleted", deleted: true },
  last_message_at: "2026-11-20T10:00:00+00:00",
});

function list(conversations, extra = {}) {
  return { who: "2", loaded: true, loading: false, error: null, conversations, ...extra };
}

function message(id, extra = {}) {
  return {
    id,
    conversation_id: 2,
    kind: "text",
    body: `message ${id}`,
    deleted: false,
    author: { id: 3, name: "Eli Moore", color: "#16a34a" },
    mine: false,
    can_edit: false,
    client_key: null,
    created_at: "2026-12-06T14:50:00+00:00",
    edited_at: null,
    deleted_at: null,
    ...extra,
  };
}

const MINE = { author: { id: 2, name: "Lena Park", color: "#2563eb" }, mine: true };

// ---- The list -------------------------------------------------------------------

test("the list shows each conversation's name, last words, and unread count in words", async () => {
  const html = await draw(h(ChatListView, { list: list([EVERYONE, GROUP, DIRECT]), me: LENA, now: NOW, linkTo: (id) => `/chat/${id}` }));
  const rows = [...html.matchAll(/<li>[\s\S]*?<\/li>/g)].map(([row]) => row);
  assert.equal(rows.length, 3);
  assert.match(words(rows[0]), /^Everyone .*Eli: Truck 2 is back 3 3 unread messages$/);
  assert.match(words(rows[1]), /^Gutter crew .*You: Bring the long ladder$/);
  assert.match(words(rows[2]), /^EM Eli Moore .*Message deleted$/);
  // Rows are links to the conversation, tall enough for a thumb.
  assert.deepEqual([...html.matchAll(/<a\b[^>]*href="(\/chat\/\d+)"/g)].map(([, href]) => href), ["/chat/1", "/chat/2", "/chat/3"]);
  for (const row of rows) assert.ok(classes(part(row, "a")).includes("min-h-16"));
  // The count is a number with words for a screen reader, and unread rows are bold: not colour alone.
  assert.match(rows[0], /<span aria-hidden="true">3<\/span><span class="sr-only">3 unread messages<\/span>/);
  assert.match(rows[0], /font-bold[^"]*">Everyone</);
  assert.doesNotMatch(rows[1], /unread/);
  // A group has a people picture, a person their initials on their own colour.
  assert.match(rows[1], /<svg/);
  assert.match(rows[2], /background-color:#16a34a[^>]*>EM</);
  // A deleted last message is in italics.
  assert.match(rows[2], /italic[^"]*">Message deleted</);
});

test("Everyone and a group are told apart in the list in words, even when a group is named Everyone", async () => {
  const lookalike = conversation(4, { name: "Everyone", members: [PERSON_LENA, PERSON_ELI, { ...PERSON_ELI, id: 5, name: "Sam Roe" }] });
  const html = await draw(h(ChatListView, { list: list([EVERYONE, lookalike, DIRECT]), me: LENA, now: NOW, linkTo: (id) => `/chat/${id}` }));
  const rows = [...html.matchAll(/<li>[\s\S]*?<\/li>/g)].map(([row]) => row);
  assert.match(words(rows[0]), /^Everyone Whole team /);
  assert.match(words(rows[1]), /^Everyone Group of 3 /);
  assert.doesNotMatch(words(rows[2]), /Whole team|Group/);
  // The picture differs too: filled in for the whole team, soft for a group.
  const face = (row) => attr(row.match(/<span aria-hidden="true"[^>]*>/)[0], "class").split(" ");
  assert.ok(face(rows[0]).includes("bg-primary"));
  assert.ok(!face(rows[1]).includes("bg-primary") && face(rows[1]).includes("bg-primary-soft"));
});

test("a direct conversation whose earlier messages were hidden says so, not that nothing was said", async () => {
  const hidden = conversation(3, { kind: "direct", name: "Eli Moore", other: PERSON_ELI, last_message: null, last_message_at: "2026-12-01T10:00:00+00:00" });
  const html = await draw(h("ul", null, h(ConversationRow, { conversation: hidden, me: LENA, now: NOW, to: "/chat/3" })));
  assert.match(words(html), /Earlier messages are hidden$/);
  assert.doesNotMatch(words(html), /No messages yet/);
  const thread = code("src/chat/ChatThread.jsx");
  assert.match(thread, /\{emptyThreadWords\(conversation\)\}/);
  assert.doesNotMatch(thread, /No messages yet/);
});

test("on a phone the list's rows say they were opened from the list, so the back arrow can go back", async () => {
  const page = code("src/chat/ChatPage.jsx");
  assert.match(page, /<ChatList linkTo=\{linkTo\} linkState=\{FROM_LIST\} onOpen=\{open\} floating \/>/);
  assert.match(page, /back=\{threadBack\(location\.state, \(\) => navigate\(-1\)\)\}/);
  assert.match(page, /navigate\(linkTo\(next\), wide \? undefined : \{ state: FROM_LIST \}\)/);
  assert.match(code("src/chat/ChatList.jsx"), /\{ to, state: linkState \}/);
  assert.equal(FROM_LIST.fromList, true);
});

test("in the corner window rows are buttons, and the open conversation is marked", async () => {
  const html = await draw(h("ul", null, h(ConversationRow, { conversation: GROUP, me: LENA, now: NOW, active: true, onOpen() {} })));
  const row = part(html, "button", "Gutter crew");
  assert.equal(attr(openTag(row), "type"), "button");
  assert.equal(attr(openTag(row), "aria-current"), "true");
  assert.doesNotMatch(html, /<a\b/);
});

test("the list says so while it loads, when it fails (with Try again), and when it is empty", async () => {
  const loading = await draw(h(ChatListView, { list: list([], { loaded: false, loading: true }), me: LENA, now: NOW }));
  assert.match(loading, /role="status"/);
  assert.match(words(loading), /Loading conversations/);
  assert.match(loading, /animate-pulse/);

  const error = Object.assign(new Error("x"), { status: 500, data: {} });
  const failed = await draw(h(ChatListView, { list: list([], { loaded: false, error }), me: LENA, now: NOW }));
  assert.match(failed, /role="alert"/);
  assert.match(words(failed), /Chat did not load\. Something went wrong\. Try again\. Try again$/);
  assert.equal(words(part(failed, "button", "Try again")), "Try again");

  const empty = await draw(h(ChatListView, { list: list([]), me: LENA, now: NOW }));
  assert.equal(words(empty), "No conversations yet. Start one with New message.");
});

test("someone with the password their owner chose is asked, calmly, to choose their own", async () => {
  const user = { ...ELI, needs_own_password: true };
  const html = await draw(h(ChatListView, { list: list([EVERYONE]), me: user, now: NOW }), user);
  const link = part(html, "a", "Choose your own password");
  assert.equal(words(link), "Choose your own password to use direct messages");
  assert.equal(attr(openTag(link), "href"), "/account#change-password");
  // Calm: a note, not an alarm.
  assert.match(html, /role="status"[^>]*bg-primary-soft/);
  assert.doesNotMatch(html, /role="alert"/);
  // Nobody else sees it.
  assert.doesNotMatch(await draw(h(ChatListView, { list: list([EVERYONE]), me: ELI, now: NOW }), ELI), /Choose your own password/);
});

test("a support view says direct messages are never shown", async () => {
  const user = { ...OWNER, support_view: { until: "2026-12-07T00:00:00+00:00" }, needs_own_password: true };
  const html = await draw(h(ChatListView, { list: list([EVERYONE]), me: user, now: NOW }), user);
  assert.match(words(html), /^Direct messages are never shown in a support view\./);
  assert.doesNotMatch(html, /Choose your own password/);
  assert.doesNotMatch(await draw(h(ChatListView, { list: list([EVERYONE]), me: OWNER, now: NOW }), OWNER), /support view/);
});

// ---- A thread ----------------------------------------------------------------------

const THREAD = [
  message(1, { created_at: "2026-12-05T09:00:00+00:00", body: "Morning all" }),
  message(2, { created_at: "2026-12-05T09:01:00+00:00", body: "Truck 2 is back" }),
  message(3, { created_at: "2026-12-05T09:02:00+00:00", kind: "system", body: "Lena Park added Eli Moore.", author: MINE.author }),
  message(4, { ...MINE, created_at: "2026-12-06T14:40:00+00:00", body: "On my way", edited_at: "2026-12-06T14:41:00+00:00" }),
  message(5, { created_at: "2026-12-06T14:42:00+00:00", body: null, deleted: true, deleted_at: "2026-12-06T14:43:00+00:00" }),
  message(6, { ...MINE, created_at: "2026-12-06T14:55:00+00:00", body: "Map: https://maps.example.com/a?b=1.", can_edit: true, client_key: "key-6" }),
  message(7, { created_at: "2026-12-06T14:56:00+00:00", body: '<b>bold</b> <img src=x onerror="alert(1)"> <script>alert(1)</script> javascript:alert(1)' }),
  message(8, { created_at: "2026-12-06T14:57:00+00:00", author: null, body: "From someone who left" }),
];
const WAITING = { id: "key-w", payload: { body: "Almost there 👍" }, state: "sending", tries: 0, createdAt: NOW - 2000, saved: true };
const FAILED = {
  id: "key-f",
  payload: { body: "Are you there?" },
  state: "failed",
  tries: 1,
  createdAt: NOW - 1000,
  saved: true,
  error: "Direct messages are turned off for Eli Moore.",
};

function drawThread(extra = {}) {
  const rows = threadRows(THREAD, [WAITING, FAILED], { now: NOW });
  return draw(h(ThreadMessages, { rows, now: NOW, onEdit: async () => {}, onDelete: async () => {}, onRetry() {}, onDiscard() {}, ...extra }));
}

test("a thread shows days, names once per run, system lines, deleted and edited messages", async () => {
  const html = await drawThread();
  const text = words(html);
  // Oldest at the top, newest at the bottom.
  const order = ["Morning all", "Truck 2 is back", "Lena Park added Eli Moore.", "On my way", "Message deleted", "Map:", "From someone who left", "Almost there", "Are you there?"];
  let from = 0;
  for (const piece of order) {
    const at = text.indexOf(piece, from);
    assert.ok(at >= from, piece);
    from = at;
  }
  // Two day dividers.
  assert.equal((html.match(/role="separator"/g) || []).length, 2);
  assert.match(html, /role="separator" aria-label="Today"/);
  // Eli's first two messages are one run: his name shows once there, and is read out on the second.
  const firstDay = html.slice(0, html.indexOf("Lena Park added"));
  assert.equal((firstDay.match(/font-semibold text-fg">Eli Moore</g) || []).length, 1);
  assert.match(firstDay, /<span class="sr-only">Eli Moore: <\/span>/);
  // A system line is centred and muted.
  assert.match(html, /text-center text-xs text-muted[^>]*>.*Lena Park added Eli Moore\./);
  // Deleted: muted italics, and no words of the message.
  assert.match(html, /<span class="italic text-muted">Message deleted<\/span>/);
  // Edited mark, on the edited message only.
  assert.equal((text.match(/\(edited\)/g) || []).length, 1);
  assert.match(text, /On my way \(edited\)/);
  // Times are there, quietly, as real <time> elements.
  assert.match(html, /<time dateTime="2026-12-06T14:40:00\+00:00">/i);
  // An account that is gone still has a name to show.
  assert.match(text, /Former teammate/);
});

test("own messages are on the right in the accent colour, others on the left", async () => {
  const html = await drawThread();
  const bubble = (text) => html.match(new RegExp(`<div[^>]*class="([^"]*rounded-2xl[^"]*)"[^>]*>(?:(?!</div>)[\\s\\S])*${text}`))?.[1] || "";
  assert.match(bubble("On my way"), /bg-primary text-primary-fg/);
  assert.match(bubble("On my way"), /rounded-br-md/);
  assert.match(bubble("Morning all"), /bg-surface-2/);
  assert.match(bubble("Morning all"), /rounded-bl-md/);
  // Every bubble's text is 16px.
  for (const text of ["On my way", "Morning all", "Almost there", "Are you there"]) assert.match(bubble(text), /\btext-base\b/, text);
  // The side is not the only signal: a screen reader hears "You".
  assert.match(html, /<span class="sr-only">You, <\/span>/);
});

test("message words are only ever text: no HTML from a message is drawn, and only web links are links", async () => {
  const html = await drawThread();
  // The tags someone typed arrive as text, escaped.
  assert.match(html, /&lt;b&gt;bold&lt;\/b&gt;/);
  assert.match(html, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
  assert.doesNotMatch(html, /<script|<img|<b>|onerror="alert/);
  // Exactly one link in the whole thread: the http(s) address, without the full stop after it.
  const links = [...html.matchAll(/<a\b[^>]*>[\s\S]*?<\/a>/g)].map(([link]) => link);
  assert.equal(links.length, 1);
  assert.equal(attr(openTag(links[0]), "href"), "https://maps.example.com/a?b=1");
  assert.equal(attr(openTag(links[0]), "target"), "_blank");
  assert.equal(attr(openTag(links[0]), "rel"), "noopener noreferrer");
  assert.equal(words(links[0]), "https://maps.example.com/a?b=1");
  assert.doesNotMatch(html, /href="javascript:/i);
  // Long words wrap instead of pushing the screen sideways, and line breaks are kept.
  assert.match(html, /whitespace-pre-wrap \[overflow-wrap:anywhere\]/);
});

test("a message still being sent says so; a refused one says why, with Retry and Delete", async () => {
  const html = await drawThread();
  assert.match(words(html), /Almost there 👍 Sending/);
  assert.match(words(html), /Are you there\? Not sent\. Direct messages are turned off for Eli Moore\. Retry Delete$/);
  const retry = part(html, "button", "Retry");
  const discard = html.slice(html.indexOf("Are you there")).match(/<button\b[^>]*>Delete<\/button>/)[0];
  for (const button of [retry, discard]) assert.ok(classes(button).includes("h-11"), "44px tall");
  // The failure is an alert with an icon, not only red text.
  assert.match(html, /<p role="alert"[^>]*>\s*<svg[\s\S]*?Not sent\./);
});

test("a message behind a refused one says it is waiting for it, with no spinner and no 'Sending'", async () => {
  const items = [
    { id: "a", payload: { body: "First" }, state: "failed", error: "Direct messages are turned off for you.", tries: 1, createdAt: NOW - 3000 },
    { id: "b", payload: { body: "Second" }, state: "waiting", tries: 0, createdAt: NOW - 2000 },
    { id: "c", payload: { body: "Third" }, state: "waiting", tries: 0, createdAt: NOW - 1000 },
  ];
  const html = await draw(h(ThreadMessages, { rows: threadRows([], items, { now: NOW }), now: NOW, onRetry() {}, onDiscard() {} }));
  const said = words(html);
  assert.match(said, /First Not sent\. Direct messages are turned off for you\. Retry Delete Second Waiting for the message above\. Retry or delete that one first\. Third Waiting for the message above\./);
  assert.doesNotMatch(said, /Sending/);
  assert.doesNotMatch(html, /animate-spin/);
  // Without the refused one in front, the same two are simply being sent.
  const free = await draw(h(ThreadMessages, { rows: threadRows([], items.slice(1), { now: NOW }), now: NOW, onRetry() {}, onDiscard() {} }));
  assert.match(words(free), /Second Sending Third Sending$/);
});

test("only a message that can still be changed has a menu button, 44px, with a name", async () => {
  const html = await drawThread();
  const menus = [...html.matchAll(/<button\b[^>]*aria-label="Message options"[^>]*>/g)].map(([tag]) => tag);
  assert.equal(menus.length, 1, "message 6 only: message 4 is past can_edit");
  assert.equal(attr(menus[0], "aria-haspopup"), "menu");
  assert.equal(attr(menus[0], "aria-expanded"), "false");
  for (const name of ["h-11", "w-11"]) assert.ok(attr(menus[0], "class").split(" ").includes(name));
  // 15 minutes after it was sent the button is gone, without asking the server.
  const later = await draw(h(ThreadMessages, { rows: threadRows(THREAD, [], { now: NOW }), now: Date.parse("2026-12-06T15:10:01Z"), onEdit: async () => {}, onDelete: async () => {} }));
  assert.doesNotMatch(later, /Message options/);
  // A support view (no onEdit) has none either.
  const readOnly = await draw(h(ThreadMessages, { rows: threadRows(THREAD, [], { now: NOW }), now: NOW }));
  assert.doesNotMatch(readOnly, /Message options/);
});

test("the header names the conversation: a group's people open its details, a direct one says it is private", async () => {
  const group = await draw(h(ThreadHeader, { conversation: GROUP, back: { to: "/chat" } }));
  assert.match(words(part(group, "h2")), /^Gutter crew , 2 people \. Group details$/);
  // The name and the count are one button, 44px tall: it is the only way into the details.
  const count = part(group, "button", "2 people");
  assert.equal(attr(openTag(count), "aria-haspopup"), "dialog");
  assert.match(words(count), /^Gutter crew /);
  assert.ok(classes(count).includes("min-h-11"), "44px tall");
  assert.ok(!classes(count).some((name) => /^min-h-(6|8|9|10)$/.test(name)));
  const back = part(group, "a");
  assert.equal(attr(openTag(back), "href"), "/chat");
  assert.equal(attr(openTag(back), "aria-label"), "Back to conversations");
  for (const name of ["h-11", "w-11"]) assert.ok(classes(back).includes(name));

  const direct = await draw(h(ThreadHeader, { conversation: DIRECT, back: { onClick() {} } }));
  assert.match(words(direct), /Eli Moore Private: a direct message between you and Eli Moore\.$/);
  // No promise that nobody else can ever read it: the server cannot keep that yet.
  assert.doesNotMatch(words(direct), /only you|can read/);
  assert.equal(attr(openTag(part(direct, "button")), "aria-label"), "Back to conversations");
  assert.doesNotMatch(direct, /people/);

  const everyone = await draw(h(ThreadHeader, { conversation: EVERYONE }));
  assert.match(words(everyone), /^Everyone Everyone on the team$/);
  assert.doesNotMatch(everyone, /Back to conversations/);
});

test("when a conversation's details did not load, it says so with Try again, not that it was removed", async () => {
  const offline = await draw(h(DetailsNotLoaded, { error: new Error("Failed to fetch"), onRetry() {} }));
  assert.match(openTag(offline), /role="alert"/);
  assert.match(words(offline), /^This conversation did not finish loading\. No connection\. Check your signal and try again\. Try again$/);
  assert.ok(classes(part(offline, "button", "Try again")).includes("h-11"));
  assert.doesNotMatch(words(offline), /not here any more|removed/);
  const busy = Object.assign(new Error("x"), { status: 429, data: { errors: { chat: ["Too many tries. Try again in 20 seconds."] } } });
  assert.match(words(await draw(h(DetailsNotLoaded, { error: busy, onRetry() {} }))), /Too many tries\. Try again in 20 seconds\./);
  // Only "not found" is taken to mean gone; anything else is asked for again.
  const store = code("src/chat/chatStore.js");
  assert.match(store, /if \(isGone\(error\)\) setMissing\(\{ id, error \}\);/);
  assert.match(store, /usePolling\(/);
  assert.match(code("src/chat/ChatThread.jsx"), /!conversation && !missing && detailsError && <DetailsNotLoaded/);
});

// ---- The composer --------------------------------------------------------------------

test("the composer is a 16px box with a 44px Send button", async () => {
  const html = await draw(h(Composer, { conversationId: 2, onSend: async () => ({ error: null }) }));
  const box = html.match(/<textarea\b[^>]*>/)[0];
  const names = attr(box, "class").split(" ");
  assert.ok(names.includes("text-base"));
  assert.ok(!names.some((name) => /^(sm:|md:)?text-(sm|xs)$/.test(name)), "never smaller than 16px");
  assert.ok(names.includes("min-h-11"));
  assert.equal(attr(box, "aria-label"), "Message");
  assert.equal(attr(box, "rows"), "1");
  // A phone: Enter makes a new line. A computer: Enter sends.
  assert.equal(attr(box, "enterKeyHint") || attr(box, "enterkeyhint"), "enter");
  const computer = await draw(h(Composer, { conversationId: 2, enterSends: true, onSend: async () => ({ error: null }) }));
  assert.match(computer.match(/<textarea\b[^>]*>/)[0], /enterkeyhint="send"/i);
  const send = part(html, "button");
  assert.equal(attr(openTag(send), "aria-label"), "Send");
  assert.equal(attr(openTag(send), "type"), "submit");
  for (const name of ["h-11", "w-11"]) assert.ok(classes(send).includes(name));
  // Nothing typed yet: Send waits.
  assert.equal(isDisabled(send), true);
  // It clears the phone's home bar.
  assert.match(html, /env\(safe-area-inset-bottom\)/);
});

test("where nothing can be sent the composer shows the server's reason instead of a box", async () => {
  const reason = "Direct messages are turned off for this company.";
  const html = await draw(h(Composer, { conversationId: 3, canPost: false, reason, onSend: async () => ({}) }));
  assert.doesNotMatch(html, /<textarea|<button/);
  assert.equal(words(html), reason);
  assert.match(html, /role="note"/);
  const bare = await draw(h(Composer, { conversationId: 3, canPost: false, onSend: async () => ({}) }));
  assert.equal(words(bare), "You cannot send messages here.");
});

// ---- People --------------------------------------------------------------------------

test("the picker lists people; one who cannot be messaged is disabled, with the reason in words", async () => {
  const people = [
    { ...PERSON_ELI, can_direct: true, cannot_direct_reason: null, conversation_id: null },
    { id: 4, name: "Mo Parker", role: "manager", color: "#d97706", active: true, can_direct: false, cannot_direct_reason: "Direct messages are turned off for Mo Parker.", conversation_id: null },
    { id: 5, name: "Ann Old", role: "employee", color: "#dc2626", active: true, can_direct: false, cannot_direct_reason: "Ann Old needs to choose their own password first.", conversation_id: 12 },
  ];
  const html = await draw(h(PeopleList, { people, onPick() {} }));
  const eli = part(html, "button", "Eli Moore");
  const mo = part(html, "button", "Mo Parker");
  const ann = part(html, "button", "Ann Old");
  assert.equal(words(eli), "EM Eli Moore Employee");
  assert.equal(isDisabled(eli), false);
  assert.equal(words(mo), "MP Mo Parker Direct messages are turned off for Mo Parker.");
  assert.equal(isDisabled(mo), true);
  // There is already a conversation with Ann: it can be opened to read, and says why sending is off.
  assert.equal(isDisabled(ann), false);
  assert.match(words(ann), /needs to choose their own password first\.$/);
  for (const button of [eli, mo, ann]) assert.ok(classes(button).includes("min-h-14"));
  assert.equal(words(await draw(h(PeopleList, { people: [], onPick() {} }))), "Nobody by that name.");
});

test("a group's people are listed with their role; whoever manages it can remove others, never themselves", async () => {
  const members = [PERSON_LENA, PERSON_ELI, { id: 6, name: "Gone Guy", role: "employee", color: null, active: false }];
  const managing = await draw(h(GroupMembers, { members, me: LENA, onRemove() {} }));
  assert.match(words(managing), /Lena Park \(you\) Manager/);
  assert.match(words(managing), /Gone Guy Employee · No longer on the team/);
  const removes = [...managing.matchAll(/<button\b[^>]*aria-label="(Remove [^"]*)"/g)].map(([, label]) => label);
  assert.deepEqual(removes, ["Remove Eli Moore", "Remove Gone Guy"]);
  const reading = await draw(h(GroupMembers, { members, me: ELI }), ELI);
  assert.doesNotMatch(reading, /<button/);
});

// ---- The Chat button, the tab, and the routes --------------------------------------------

test("the top bar's Chat button shows the unread count, in its spoken name too", async () => {
  const quiet = await draw(h(ChatButton, {}));
  const tag = openTag(part(quiet, "button"));
  assert.equal(attr(tag, "aria-label"), "Chat");
  assert.equal(attr(tag, "aria-haspopup"), "dialog");
  assert.equal(attr(tag, "aria-expanded"), "false");
  assert.equal(attr(tag, "id"), "chat-button");
  // Computers only: on a phone the tab bar has Chat.
  for (const name of ["hidden", "md:inline-flex"]) assert.ok(attr(tag, "class").split(" ").includes(name));
  assert.doesNotMatch(quiet, /rounded-full bg-primary/);

  const busy = await draw(h(ChatButton, { unread: 4, open: true }));
  assert.equal(attr(openTag(part(busy, "button")), "aria-label"), "Chat, 4 unread messages");
  assert.equal(attr(openTag(part(busy, "button")), "aria-expanded"), "true");
  assert.match(busy, /<span aria-hidden="true" class="[^"]*rounded-full bg-primary [^"]*">4<\/span>/);
  assert.match(await draw(h(ChatButton, { unread: 120 })), />99\+<\/span>/);

  // On the chat page itself it marks the page and opens nothing.
  const here = openTag(part(await draw(h(ChatButton, { current: true })), "button"));
  assert.equal(attr(here, "aria-current"), "page");
  assert.equal(attr(here, "aria-expanded"), undefined);
});

test("everyone signed in gets the Chat button in the top bar; nobody signed out does", async () => {
  for (const user of [OWNER, LENA, ELI]) {
    const html = await app.render(h(NavBar), { path: "/account", auth: signedIn(user) });
    assert.match(html, /<button[^>]*id="chat-button"/, user.name);
  }
  for (const auth of [{ user: null, loading: false }, { user: OWNER, loading: true }]) {
    assert.doesNotMatch(await app.render(h(NavBar), { path: "/login", auth }), /chat-button/);
  }
});

test("/chat opens for the owner and for an employee, with the Chat tab lit and no corner window", async () => {
  for (const user of [OWNER, ELI]) {
    const html = await app.render(h(App), { path: "/chat", auth: signedIn(user) });
    assert.match(html, /<h1[^>]*>Chat<\/h1>/, user.name);
    // Still loading here (nothing is fetched on the server): the list says so.
    assert.match(words(html), /Loading conversations/);
    assert.match(words(html), /New message/);
    assert.match(html, /<a[^>]*aria-current="page"[^>]*href="\/chat"|<a[^>]*href="\/chat"[^>]*aria-current="page"/);
    assert.doesNotMatch(html, /role="dialog"/);
  }
});

test("/chat/:id opens one conversation over the whole phone screen, with a way back", async () => {
  const html = await app.render(h(App), { path: "/chat/7", auth: signedIn(ELI) });
  const cover = html.match(/<div class="([^"]*fixed inset-x-0 top-0[^"]*)"/)?.[1] || "";
  for (const name of ["z-40", "h-dvh"]) assert.ok(cover.split(" ").includes(name), name);
  // Opened by its address (not from the list), the arrow is a link to the list in place of this page.
  assert.match(html, /<a[^>]*aria-label="Back to conversations"[^>]*href="\/chat"|<a[^>]*href="\/chat"[^>]*aria-label="Back to conversations"/);
  // The thread is a log, and new messages are announced politely beside it.
  assert.match(html, /role="log"[^>]*aria-label="Messages"|aria-label="Messages"[^>]*role="log"/);
  assert.match(html, /<p role="status" aria-live="polite" class="sr-only">/);
  assert.match(words(html), /Loading messages/);
  // Nonsense in the address goes back to the list.
  const bad = await app.render(h(App), { path: "/chat/abc", auth: signedIn(ELI) });
  assert.doesNotMatch(bad, /role="log"/);
});

test("someone signed out is sent to log in, not shown chat", async () => {
  const html = await app.render(h(App), { path: "/chat", auth: { user: null, loading: false } });
  assert.doesNotMatch(html, /Loading conversations|New message/);
});

// ---- Settings and privacy wording ------------------------------------------------------

test("the owner's settings have a Team chat card that says what the switch does and does not do", async () => {
  // The Settings page loads /api/business once and hands it to the card.
  const business = { data: null, setData() {}, error: null, retry() {}, retrying: false };
  const html = await app.render(h(SettingsChatCard, { business }), { path: "/settings", auth: signedIn(OWNER) });
  assert.match(html, /<h2[^>]*>Team chat<\/h2>/);
  assert.match(words(html), /Clients are never in chat\./);
  const card = code("src/pages/SettingsChatCard.jsx");
  assert.match(card, /label="Direct messages"/);
  assert.match(card, /api\("\/api\/business", \{ method: "PATCH", body: \{ direct_messages: value \} \}\)/);
  const said = words(card);
  assert.match(said, /It does not show in your account or in a support view\. Someone who can log in as one of the two people can read it\./);
  assert.match(said, /Turning this off stops new direct messages for everyone\. It does not show you old ones\./);
  assert.match(said, /A group with only two people in it counts as a direct message, so it stops too\./);
  // Nothing the server cannot keep is promised, here or on the employees page.
  for (const file of ["src/pages/SettingsChatCard.jsx", "src/pages/EmployeesPage.jsx", "src/chat/ChatThread.jsx"]) {
    assert.doesNotMatch(code(file), /cannot read them|only you and|privately/i, file);
  }
  assert.match(code("src/pages/SettingsPage.jsx"), /<SettingsChatCard business=\{business\} \/>/);
});

test("the employees page has a per-person switch and honest notes about passwords the owner sets", () => {
  const page = code("src/pages/EmployeesPage.jsx");
  assert.match(page, /label="Direct messages"/);
  assert.match(page, /patch\(\{ direct_messages: value \}\)/);
  // Off for the whole company: the per-person switch is disabled and says why.
  assert.match(page, /disabled=\{busy \|\| companyDirectMessages === false\}/);
  assert.match(page, /turned off for the whole company in Settings/);
  assert.match(page, /They will be asked to choose their own password before they can use direct messages\./);
  // Both where a person is added with a password and where one is reset.
  assert.equal(page.match(/\{OWN_PASSWORD_NOTE\}/g).length, 2);
  // A reset removes their direct messages for good: said plainly, and before the button.
  assert.match(page, /Their earlier direct messages will be removed from their account for good\. The other person keeps their copy\./);
  assert.match(page, /they can use \\"Forgot your password\?\\" on the login page instead and keep their messages\./);
  assert.doesNotMatch(page, /hides their earlier/);
  const form = page.slice(page.indexOf("function ResetPasswordForm"));
  assert.ok(form.indexOf("{RESET_REMOVES_NOTE}") > 0 && form.indexOf("{RESET_REMOVES_NOTE}") < form.indexOf("Set password"), "before the button");
  assert.ok(form.indexOf("{RESET_INSTEAD_NOTE}") < form.indexOf("Set password"));
  // The per-person switch says a two-person group stops too.
  assert.match(page, /A group with only two people in it counts as a direct message, so it stops too\./);
});

test("the account page shows the server's refusal of the given password in its own words", () => {
  const page = code("src/pages/AccountPage.jsx");
  assert.match(page, /err\?\.data\?\.errors\?\.new_password/);
  assert.match(page, /id="change-password"/);
  assert.match(page, /user\.needs_own_password/);
  // After choosing a password the session is read again, so direct messages open up.
  assert.match(page, /setDone\(true\);\s*await refresh\(\);/);
});

// ---- How the chat code is put together -----------------------------------------------------

const CHAT_FILES = [
  ...readdirSync(new URL("../src/chat/", import.meta.url)).map((name) => `src/chat/${name}`),
  "src/utils/chat.js",
  "src/utils/chatList.js",
  "src/pages/SettingsChatCard.jsx",
];

test("chat draws message words only as text, and sets no timers of its own", () => {
  assert.ok(CHAT_FILES.length >= 12, `found ${CHAT_FILES.length} chat files`);
  for (const path of CHAT_FILES) {
    const source = code(path);
    assert.doesNotMatch(source, /dangerouslySetInnerHTML|innerHTML|insertAdjacentHTML|document\.write/, path);
    assert.doesNotMatch(source, /setInterval/, path);
    assert.doesNotMatch(source, /localStorage|sessionStorage/, path);
  }
  // Polling goes through the app's pollers, which stop while the page is hidden.
  assert.match(code("src/chat/useThread.js"), /usePolling\(poll, THREAD_POLL_MS/);
  assert.match(code("src/utils/chatList.js"), /makePoller = createPoller/);
  // Links from messages open safely.
  assert.match(code("src/chat/MessageBubble.jsx"), /target="_blank" rel="noopener noreferrer"/);
});

test("a .jsx chat file exports only components, and the helpers touch no browser object when loaded", () => {
  for (const path of CHAT_FILES.filter((name) => name.endsWith(".jsx"))) {
    const exported = [...code(path).matchAll(/^export (?:default )?(?:function|const) (\w+)/gm)].map(([, name]) => name);
    for (const name of exported) assert.match(name, /^[A-Z][A-Za-z]+$/, `${path} exports ${name}`);
    assert.doesNotMatch(code(path), /^export const [A-Z_]+ =/m, path);
  }
  for (const path of ["src/utils/chat.js", "src/utils/chatList.js"]) {
    assert.doesNotMatch(code(path), /\b(window|document|navigator)\b/, path);
  }
});

test("the chat screens load on first use; only the small shared part loads with the app", () => {
  const appCode = code("src/AppShell.jsx");
  assert.match(appCode, /const ChatPage = lazy\(\(\) => import\("\.\/chat\/ChatPage"\)\)/);
  assert.match(appCode, /\["\/chat", ChatPage, undefined\]/);
  assert.match(appCode, /\["\/chat\/:id", ChatPage, undefined\]/);
  assert.match(code("src/chat/ChatShell.jsx"), /const ChatDock = lazy\(\(\) => import\("\.\/ChatDock"\)\)/);
  // Nothing loaded with the app pulls the screens in.
  for (const path of ["src/App.jsx", "src/AppShell.jsx", "src/components/NavBar.jsx", "src/components/BottomTabs.jsx", "src/chat/ChatShell.jsx", "src/chat/chatStore.js"]) {
    assert.doesNotMatch(code(path), /from "[^"]*\/(ChatPage|ChatDock|ChatThread|ChatList|Composer|MessageBubble|NewConversation|GroupDetails)"/, path);
  }
});

test("the corner window is part of the layout, so it stays open from page to page", () => {
  const appCode = code("src/AppShell.jsx");
  // Beside the pages, not inside one.
  assert.match(appCode, /<\/main>\s*<QuickAddButton \/>\s*<BottomTabs \/>\s*<ChatShell \/>/);
  const shell = code("src/chat/ChatShell.jsx");
  assert.match(shell, /useChatShell\(\);/);
  // Computers only, and not on the chat pages, which show the same thing.
  assert.match(shell, /!dock\.open \|\| !wide \|\| isUnder\(pathname, "\/chat"\)/);
  const dock = code("src/chat/ChatDock.jsx");
  assert.match(dock, /w-\[380px\]/);
  assert.match(dock, /h-\[560px\]/);
  assert.match(dock, /fixed bottom-4 right-4/);
  // The window's buttons are the shared IconButton (R-155), which takes label as its aria-label.
  for (const label of ["Open full page", "Minimise chat", "Close chat"]) assert.match(dock, new RegExp(`(aria-label|label)="${label}"`));
  // Closing gives focus back to the button that opened it.
  assert.match(dock, /document\.getElementById\(CHAT_BUTTON_ID\)\?\.focus\(\)/);
});

test("leftover messages are sent at app start: the sender is registered with the app, the outbox started in the layout", () => {
  const store = code("src/chat/chatStore.js");
  // At the top level of a file the app always loads, not inside a component or the lazy screens.
  assert.match(store, /^registerSender\("chat", \(item\) =>/m);
  assert.match(store, /body: \{ body: item\.payload\.body, client_key: item\.id \}/);
  assert.match(store, /export function useChatShell\(\) \{\s*useOutboxOwner\(\);/);
  assert.match(code("src/components/NavBar.jsx"), /from "\.\.\/chat\/chatStore"/);
  // Sending goes through the outbox, scoped to the conversation.
  const thread = code("src/chat/ChatThread.jsx");
  assert.match(thread, /getOutbox\(\)\.add\("chat", \{ conversationId, body \}, \{ scope \}\)/);
  assert.match(thread, /useOutboxItems\(scope\)/);
  assert.match(thread, /\{NOT_KEPT_NOTE\}/);
  assert.doesNotMatch(thread, /method: "POST", body: \{ body/, "no direct send that could skip the outbox");
});

test("a support view never writes: no read marks, no message menus, no composer", () => {
  const thread = code("src/chat/ChatThread.jsx");
  assert.match(thread, /if \(!ready \|\| readOnly \|\| !visible \|\| !nearBottom \|\| !newest\) return;/);
  assert.match(thread, /onEdit=\{readOnly \? undefined : edit\}/);
  assert.match(thread, /canPost=\{conversation\.can_post !== false && !readOnly\}/);
  assert.match(code("src/chat/ChatList.jsx"), /const canStart = !inSupportView\(user\);/);
});

test("user-facing chat wording has no em dashes", () => {
  for (const path of [...CHAT_FILES, "src/components/NavBar.jsx", "src/components/BottomTabs.jsx"]) {
    assert.doesNotMatch(code(path), /—/, path);
  }
});
