// Run with: npm test. The notification screens, drawn by the real app on the server: the
// Notifications card in every state, the offer on the Chat list, mute in the thread header
// and the list, quiet hours for the business and for a group, and switching company.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { createElement as h } from "react";
import { code, part, startVite, words } from "./ssr.js";

let app;
let NotificationsView;
let HomeScreenSteps;
let AccountPage;
let PushOfferView;
let ConversationRow;
let ChatListView;
let ThreadHeader;
let QuietHoursForm;
let GroupQuietHours;
let SwitchingCompany;

before(async () => {
  app = await startVite();
  ({ NotificationsView, HomeScreenSteps } = await app.load("/src/pages/AccountNotifications.jsx"));
  ({ default: AccountPage } = await app.load("/src/pages/AccountPage.jsx"));
  ({ PushOfferView } = await app.load("/src/chat/PushOffer.jsx"));
  ({ ConversationRow, ChatListView } = await app.load("/src/chat/ChatList.jsx"));
  ({ ThreadHeader } = await app.load("/src/chat/ChatThread.jsx"));
  ({ QuietHoursForm } = await app.load("/src/chat/QuietHoursForm.jsx"));
  ({ GroupQuietHours } = await app.load("/src/chat/GroupDetails.jsx"));
  ({ SwitchingCompany } = await app.load("/src/chat/ChatPage.jsx"));
});

after(async () => {
  await app?.close();
});

const OWNER = { id: 1, name: "Olive Owner", role: "owner", business_name: "Test Co", timezone: "America/Chicago", companies: [] };
const LENA = { id: 2, name: "Lena Park", role: "employee", business_name: "Test Co", timezone: "America/Chicago", companies: [] };
const signedIn = (user) => ({ user, loading: false, logout: async () => {} });
const draw = (element, user = LENA, path = "/account") => app.render(element, { path, auth: signedIn(user) });
const NOW = Date.parse("2026-12-06T15:00:00Z");

const attr = (tag, name) => tag.match(new RegExp(`\\b${name}="([^"]*)"`))?.[1];
const openTag = (element) => element.match(/^<[^>]+>/)?.[0] || "";
const classes = (element) => (attr(openTag(element), "class") || "").split(" ");
const isDisabled = (element) => / disabled(=""|[ >])/.test(openTag(element));
const all = (html, tag) => html.match(new RegExp(`<${tag}\\b[^>]*>[\\s\\S]*?</${tag}>`, "g")) || [];
// The switch with this label: its <button role="switch">.
function switchFor(html, label) {
  const id = html.match(new RegExp(`<p id="([^"]+)"[^>]*>${label}</p>`))?.[1];
  return all(html, "button").find((button) => attr(openTag(button), "aria-labelledby") === id) || "";
}

const SERVER = {
  enabled: true,
  public_key: "B".repeat(87),
  devices: 2,
  preferences: { messages: true },
  quiet_hours: { enabled: true, start: "20:00", end: "06:00", timezone: "America/Chicago" },
};

function push(state, extra = {}) {
  const support = { on: "granted", off: "default", blocked: "denied", unsupported: "unsupported", needs_home_screen: "needs_home_screen", unavailable: "default" }[state];
  return {
    who: "2",
    loaded: true,
    server: state === "unavailable" ? { ...SERVER, enabled: false, public_key: null, devices: 0 } : SERVER,
    loadError: null,
    support,
    subscribed: state === "on",
    endpoint: state === "on" ? "https://fcm.googleapis.com/fcm/send/abc" : null,
    dismissed: false,
    busy: false,
    error: "",
    state,
    ...extra,
  };
}

const card = (state, { me = LENA, result = null, extra = {} } = {}) =>
  draw(h(NotificationsView, { push: push(state, extra), me, result, onDevice() {}, onMessages() {}, onTest() {}, onRetry() {} }), me);

// ---- The Notifications card ----------------------------------------------------

test("on: the card says so, both switches are on, and the test button is 44px", async () => {
  const html = await card("on");
  const text = words(html);
  assert.match(text, /This device On /);
  assert.match(text, /shows a notification when a chat message arrives and you are not looking at it/);
  const device = switchFor(html, "Notifications on this device");
  assert.equal(attr(openTag(device), "aria-checked"), "true");
  assert.equal(isDisabled(device), false);
  const account = switchFor(html, "Chat messages");
  assert.equal(attr(openTag(account), "aria-checked"), "true");
  assert.match(text, /On for your account\. 2 devices are turned on\./);
  const test = part(html, "button", "Send me a test");
  assert.ok(classes(test).includes("h-11"));
  assert.equal(isDisabled(test), false);
  assert.doesNotMatch(text, /[—–]/);
});

test("off: the switch is off and can be turned on; the account switch off says nothing arrives anywhere", async () => {
  const html = await card("off", { extra: { server: { ...SERVER, devices: 1, preferences: { messages: false } } } });
  const text = words(html);
  assert.match(text, /This device Off /);
  assert.match(text, /Messages still arrive in Chat/);
  const device = switchFor(html, "Notifications on this device");
  assert.equal(attr(openTag(device), "aria-checked"), "false");
  assert.equal(isDisabled(device), false);
  assert.match(text, /Turning it on asks your browser for permission/);
  assert.equal(attr(openTag(switchFor(html, "Chat messages")), "aria-checked"), "false");
  assert.match(text, /Off for your account\. None of your devices get notifications until you turn this back on\./);
  assert.match(words(await card("off", { extra: { server: { ...SERVER, devices: 1 } } })), /1 device is turned on/);
});

test("blocked: says how to unblock, and the device switch cannot be used", async () => {
  const html = await card("blocked");
  const text = words(html);
  assert.match(text, /This device Blocked in this browser/);
  assert.match(text, /open your browser's site settings for Capleki/);
  assert.match(text, /set Notifications to Allow/);
  assert.equal(isDisabled(switchFor(html, "Notifications on this device")), true);
  // The account switch still works: it is for every device.
  assert.equal(isDisabled(switchFor(html, "Chat messages")), false);
});

test("not supported: says so plainly", async () => {
  const html = await card("unsupported");
  assert.match(words(html), /This device Not supported in this browser/);
  assert.equal(isDisabled(switchFor(html, "Notifications on this device")), true);
  assert.doesNotMatch(words(html), /Add to Home Screen/);
});

test("an iPhone not yet on the home screen gets the three steps", async () => {
  const html = await card("needs_home_screen");
  const text = words(html);
  assert.match(text, /Add Capleki to your Home Screen first/);
  const steps = all(html, "li").map(words);
  assert.deepEqual(steps.slice(0, 3), [
    "Tap the Share button in Safari.",
    "Tap Add to Home Screen.",
    "Open Capleki from its new icon and turn notifications on here.",
  ]);
  assert.equal(isDisabled(switchFor(html, "Notifications on this device")), true);
  assert.match(words(await draw(h(HomeScreenSteps))), /On an iPhone or iPad:/);
});

test("no keys on the server: not available yet, with nothing to switch and nothing to test", async () => {
  const html = await card("unavailable");
  const text = words(html);
  assert.match(text, /This device Not available yet/);
  assert.match(text, /Nothing to do here for now/);
  assert.equal(all(html, "button").length, 0);
  assert.doesNotMatch(text, /Send me a test|Quiet hours|Home Screen/);
});

test("the result of a test, a problem, and a busy card are shown", async () => {
  const sent = await card("on", { result: { tone: "success", words: "Sent. It should show on this device in a moment." } });
  assert.match(words(part(sent, "div", "Sent. It should show")), /Sent\. It should show on this device in a moment\./);
  const failed = await card("off", { extra: { error: "No choice was made. Tap Turn on again when you are ready." } });
  assert.match(words(part(failed, "p", "No choice was made")), /Tap Turn on again/);
  assert.match(part(failed, "p", "No choice was made"), /role="alert"/);
  const busy = await card("on", { extra: { busy: true } });
  assert.equal(isDisabled(part(busy, "button", "Working")), true);
  assert.equal(isDisabled(switchFor(busy, "Notifications on this device")), true);
});

test("quiet hours are shown to everyone; only the owner gets the link to change them", async () => {
  const crew = words(await card("on"));
  assert.match(crew, /Quiet hours: 8:00 PM to 6:00 AM the next day, America\/Chicago/);
  assert.match(crew, /No notifications during these hours\. Messages still arrive/);
  assert.match(crew, /Your business owner sets them\./);
  assert.match(crew, /open it in Chat and choose Mute notifications from its menu\. A job's conversation is under Jobs there\./);
  const owner = await card("on", { me: OWNER });
  assert.match(owner, /href="\/settings#quiet-hours"/);
  assert.doesNotMatch(words(owner), /Your business owner sets them/);
  const none = words(await card("on", { extra: { server: { ...SERVER, quiet_hours: { enabled: false, start: "20:00", end: "06:00", timezone: "America/Chicago" } } } }));
  assert.match(none, /Quiet hours: off/);
  assert.match(none, /Your business has no quiet hours\. A group can have its own\./);
  assert.doesNotMatch(none, /at any time/);
});

test("before the answer the card says it is checking; a failed load offers Try again", async () => {
  assert.match(words(await card("off", { extra: { loaded: false, server: null } })), /Checking notifications/);
  const failed = await card("off", { extra: { server: null, loadError: new TypeError("Failed to fetch") } });
  assert.match(words(failed), /Notifications did not load\. No connection/);
  assert.ok(classes(part(failed, "button", "Try again")).includes("h-11"));
});

test("the Account page has the card, and a support view does not", async () => {
  const html = await draw(h(AccountPage), LENA);
  assert.match(html, /id="notifications"/);
  assert.match(words(html), /Notifications Get a notification on this phone or computer when a chat message arrives/);
  const support = await draw(h(AccountPage), { ...OWNER, support_view: { until: "2026-12-07T00:00:00+00:00" } });
  assert.doesNotMatch(support, /id="notifications"/);
});

// ---- The offer on the Chat list --------------------------------------------------

test("the offer: one line, a 44px Turn on button and a way to close it", async () => {
  const html = await draw(h(PushOfferView, { state: "off", onTurnOn() {}, onDismiss() {} }), LENA, "/chat");
  assert.match(words(html), /Get a notification when a message arrives\. Turn on/);
  assert.ok(classes(part(html, "button", "Turn on")).includes("h-11"));
  const close = all(html, "button").find((button) => attr(openTag(button), "aria-label") === "Not now");
  assert.ok(close);
  assert.ok(classes(close).includes("h-11") && classes(close).includes("w-11"));
});

test("the offer on an iPhone in a browser tab points at the how-to; a problem is said in place of the offer", async () => {
  const iphone = await draw(h(PushOfferView, { state: "needs_home_screen", onTurnOn() {}, onDismiss() {} }), LENA, "/chat");
  assert.match(words(iphone), /add Capleki to your Home Screen\. Show me how/);
  assert.match(iphone, /href="\/account#notifications"/);
  assert.equal(part(iphone, "button", "Turn on"), "");
  const problem = await draw(h(PushOfferView, { state: "blocked", problem: "Notifications are blocked for Capleki in this browser.", onTurnOn() {}, onDismiss() {} }), LENA, "/chat");
  assert.match(words(problem), /Notifications are blocked for Capleki in this browser\./);
  assert.equal(part(problem, "button", "Turn on"), "");
  assert.equal(part(problem, "button", "Try again"), "");
});

test("the offer after the browser's question was closed, or turning on failed, keeps a 44px Try again button", async () => {
  // Before the fix the line showed the sentence with only the X, and the X closed the offer for good.
  const closed = await draw(
    h(PushOfferView, { state: "off", problem: "No choice was made. Tap Turn on again when you are ready.", retry: true, onTurnOn() {}, onDismiss() {} }),
    LENA,
    "/chat",
  );
  assert.match(words(closed), /No choice was made\. Tap Turn on again when you are ready\. Try again/);
  const again = part(closed, "button", "Try again");
  assert.ok(classes(again).includes("h-11"));
  assert.equal(isDisabled(again), false);
  const busy = await draw(h(PushOfferView, { state: "off", problem: "Notifications could not be turned on. Try again.", retry: true, busy: true, onTurnOn() {}, onDismiss() {} }), LENA, "/chat");
  assert.equal(isDisabled(part(busy, "button", "Turning on")), true);
  // The line passes on whether trying again can help.
  const offer = code("src/chat/PushOffer.jsx");
  assert.match(offer, /retry=\{canRetryTurnOn\(failure\)\}/);
  assert.match(offer, /const problem = turnOnWords\(failure\);/);
});

test("every switch has a 44px place to tap, though it looks 24px tall", async () => {
  const html = await card("off");
  for (const label of ["Notifications on this device", "Chat messages"]) {
    const names = classes(switchFor(html, label));
    // 24px tall (h-6) plus 10px above and 10px below (-inset-y-2.5), 44px wide (w-11).
    for (const name of ["relative", "h-6", "w-11", "before:absolute", "before:inset-x-0", "before:-inset-y-2.5"]) assert.ok(names.includes(name), `${label}: ${name}`);
  }
  const quiet = await draw(h(QuietHoursForm, { saved: { enabled: false, start: null, end: null }, timezone: "America/Chicago", onSave: async () => {} }), OWNER, "/settings");
  assert.ok(classes(switchFor(quiet, "Quiet hours")).includes("before:-inset-y-2.5"));
});

test("the offer is drawn at the top of the list, only for someone who has not decided", () => {
  const list = code("src/chat/ChatList.jsx");
  assert.match(list, /<PushOffer \/>\s+<SegmentTabs/);
  const offer = code("src/chat/PushOffer.jsx");
  assert.match(offer, /if \(inSupportView\(user\) \|\| !push\.loaded\) return null;/);
  assert.match(offer, /const offered = shouldOffer\(\{ state: push\.state, dismissed: push\.dismissed \}\);/);
  assert.match(offer, /if \(!offered && !problem\) return null;/);
});

// ---- Mute ------------------------------------------------------------------------

function conversation(id, extra = {}) {
  return {
    id,
    kind: "group",
    name: `Group ${id}`,
    members: [{ id: 2, name: "Lena Park", role: "manager" }, { id: 3, name: "Eli Moore", role: "employee" }],
    other: null,
    last_message: { id: 8, kind: "text", author_name: "Eli Moore", body: "Bring the long ladder", deleted: false },
    last_message_at: "2026-12-06T14:00:00+00:00",
    last_read_message_id: null,
    unread: 0,
    muted: false,
    can_post: true,
    can_manage: false,
    can_leave: true,
    quiet_hours: { enabled: false, start: null, end: null },
    changes: 0,
    created_at: "2026-11-01T10:00:00+00:00",
    ...extra,
  };
}

test("a muted conversation is marked in the list, in words too, and its count is drawn quiet", async () => {
  const row = (extra) => draw(h("ul", null, h(ConversationRow, { conversation: conversation(2, extra), me: LENA, now: NOW, to: "/chat/2" })), LENA, "/chat");
  const muted = await row({ muted: true, unread: 3 });
  assert.match(words(muted), /Group 2 Muted /);
  assert.match(muted, /title="Muted"/);
  // The round count: the box around the number.
  const countClasses = (html) => (html.match(/<span class="([^"]*)"><span aria-hidden="true">3<\/span>/)?.[1] || "").split(" ");
  assert.ok(countClasses(muted).includes("bg-surface-3"));
  assert.ok(!countClasses(muted).includes("bg-primary"));
  assert.match(words(muted), /3 unread messages/);

  const loud = await row({ unread: 3 });
  assert.doesNotMatch(words(loud), /Muted/);
  assert.ok(countClasses(loud).includes("bg-primary"));
});

test("the list still shows a muted conversation with the others", async () => {
  const list = { who: "2", loaded: true, loading: false, error: null, conversations: [conversation(1, { muted: true, unread: 2 }), conversation(2, { unread: 1 })] };
  const html = await draw(h(ChatListView, { list, me: LENA, now: NOW, linkTo: (id) => `/chat/${id}` }), LENA, "/chat");
  assert.equal(all(html, "li").length, 2);
  assert.equal((words(html).match(/Muted/g) || []).length, 1);
});

test("the thread header has a 44px menu button for the conversation, and says when it is muted", async () => {
  for (const kind of ["group", "direct", "everyone", "job"]) {
    const extra = kind === "job" ? { job: { id: 4, date: "2026-12-07", kind: "job" } } : {};
    const header = (muted, onMute) => draw(h(ThreadHeader, { conversation: conversation(2, { kind, muted, ...extra }), me: LENA, onMute }), LENA, "/chat/2");
    const html = await header(false, async () => {});
    const menu = all(html, "button").find((button) => attr(openTag(button), "aria-label") === "Conversation options");
    assert.ok(menu, kind);
    assert.ok(classes(menu).includes("h-11") && classes(menu).includes("w-11"), kind);
    assert.equal(attr(openTag(menu), "aria-haspopup"), "menu");
    assert.equal(attr(openTag(menu), "aria-expanded"), "false");
    assert.doesNotMatch(words(html), /Muted/, kind);
    assert.match(words(await header(true, async () => {})), /Muted/, kind);
    // A support view is read only: no menu, but the mark still shows.
    const readOnly = await header(true, undefined);
    assert.equal(all(readOnly, "button").find((button) => attr(openTag(button), "aria-label") === "Conversation options"), undefined, kind);
    assert.match(words(readOnly), /Muted/, kind);
  }
});

test("the same header, with its menu, is the page's and the corner window's; the menu's words are plain", () => {
  const thread = code("src/chat/ChatThread.jsx");
  assert.match(thread, /onMute=\{readOnly \? undefined : \(muted\) => setMuted\(conversationId, muted\)\}/);
  assert.match(thread, /\{conversation && onMute && <ConversationMenu conversation=\{conversation\} onMute=\{onMute\} \/>\}/);
  assert.match(thread, /\{muteWords\(conversation\)\}/);
  assert.match(thread, /Only for you\. No notifications, and it is left out of your unread count\./);
  assert.match(thread, /role="menuitem"/);
  // Both places draw ChatThread, so both get it.
  assert.match(code("src/chat/ChatDock.jsx"), /<ChatThread/);
  assert.match(code("src/chat/ChatPage.jsx"), /<ChatThread/);
});

// ---- Quiet hours -------------------------------------------------------------------

test("quiet hours, off: a switch, what it does, and nothing to save yet", async () => {
  const html = await draw(h(QuietHoursForm, { saved: { enabled: false, start: null, end: null }, timezone: "America/Chicago", onSave: async () => {} }), OWNER, "/settings");
  const text = words(html);
  assert.equal(attr(openTag(switchFor(html, "Quiet hours")), "aria-checked"), "false");
  assert.match(text, /Off for your business\. Notifications can come at any time\./);
  assert.match(text, /No notifications during these hours\. Messages still arrive and are there when you open the app\./);
  assert.equal(all(html, "input").length + (html.match(/<input\b/g) || []).length, 0);
  const save = part(html, "button", "Save quiet hours");
  assert.ok(classes(save).includes("h-11"));
  assert.equal(isDisabled(save), true);
  assert.doesNotMatch(text, /[—–]/);
});

test("quiet hours, on: two time boxes with 16px text, and the time zone named", async () => {
  const html = await draw(h(QuietHoursForm, { saved: { enabled: true, start: "20:00", end: "06:00" }, timezone: "America/Chicago", onSave: async () => {} }), OWNER, "/settings");
  const text = words(html);
  assert.equal(attr(openTag(switchFor(html, "Quiet hours")), "aria-checked"), "true");
  assert.match(text, /On for your business: 8:00 PM to 6:00 AM the next day\./);
  const inputs = html.match(/<input\b[^>]*>/g) || [];
  assert.equal(inputs.length, 2);
  assert.deepEqual(inputs.map((input) => [attr(input, "type"), attr(input, "value")]), [["time", "20:00"], ["time", "06:00"]]);
  for (const input of inputs) {
    const names = (attr(input, "class") || "").split(" ");
    assert.ok(names.includes("text-base"), "16px text, so an iPhone does not zoom");
    assert.ok(names.includes("py-2.5"));
  }
  assert.match(text, /From/);
  assert.match(text, /Until/);
  assert.match(text, /Times are in America\/Chicago\. An end time earlier than the start runs into the next day\./);
});

test("business settings: the owner's quiet hours sit in the Team chat card and save through PATCH /api/business", () => {
  const card = code("src/pages/SettingsChatCard.jsx");
  assert.match(card, /<QuietHoursForm/);
  assert.match(card, /saved=\{data\.quiet_hours\}/);
  assert.match(card, /timezone=\{prettyTimeZone\(data\.timezone \|\| user\?\.timezone\)\}/);
  assert.match(card, /api\("\/api\/business", \{ method: "PATCH", body: \{ quiet_hours: body \} \}\)/);
  assert.match(card, /Whoever runs a group can add more quiet hours for\s+that group\. Anyone can mute a conversation for themselves\./);
  assert.match(card, /id="quiet-hours"/);
});

test("a group: whoever runs it gets the form; everyone else is told the hours while they are on", async () => {
  const group = (quiet) => conversation(2, { quiet_hours: quiet });
  const manage = await draw(h(GroupQuietHours, { conversation: group({ enabled: true, start: "08:00", end: "16:00" }), canManage: true, timezone: "America/Chicago", onSave: async () => {} }), LENA, "/chat/2");
  assert.match(words(manage), /On for this group: 8:00 AM to 4:00 PM\./);
  assert.match(words(manage), /These add to your business's quiet hours\. They never shorten them\./);
  assert.ok(part(manage, "button", "Save quiet hours"));

  const member = await draw(h(GroupQuietHours, { conversation: group({ enabled: true, start: "08:00", end: "16:00" }), canManage: false, timezone: "America/Chicago" }), LENA, "/chat/2");
  assert.match(words(member), /Quiet hours 8:00 AM to 4:00 PM, America\/Chicago\. No notifications during these hours\./);
  assert.equal(all(member, "button").length, 0);
  // Off, a member sees nothing about them.
  assert.equal(await draw(h(GroupQuietHours, { conversation: group({ enabled: false, start: null, end: null }), canManage: false, timezone: "America/Chicago" }), LENA, "/chat/2"), "");

  // Off for a group does not mean "any time": the business's own hours still hold.
  const off = words(await draw(h(GroupQuietHours, { conversation: group({ enabled: false, start: null, end: null }), canManage: true, timezone: "America/Chicago", onSave: async () => {} }), LENA, "/chat/2"));
  assert.match(off, /Off for this group\. Your business's quiet hours still apply\./);
  assert.doesNotMatch(off, /at any time/);

  // The switch does not save by itself, unlike the ones around it: the form says so until Save is pressed.
  const form = code("src/chat/QuietHoursForm.jsx");
  assert.match(form, /\{changed && !busy && <p role="status" className="text-sm font-medium text-warning">Not saved yet\.<\/p>\}/);
  assert.doesNotMatch(words(await draw(h(GroupQuietHours, { conversation: group({ enabled: false, start: null, end: null }), canManage: true, timezone: "America/Chicago", onSave: async () => {} }), LENA, "/chat/2")), /Not saved yet/);

  const details = code("src/chat/GroupDetails.jsx");
  assert.match(details, /api\(path, \{ method: "PATCH", body: \{ quiet_hours: body \} \}\)/);
  assert.match(details, /canManage=\{canManage\}/);
});

// ---- Switching company ---------------------------------------------------------------

test("while the app changes company for a notification it says so; a failure offers a way to stay", async () => {
  assert.match(words(await draw(h(SwitchingCompany, { error: null, onStay() {} }), LENA, "/chat/7")), /Switching company/);
  const error = Object.assign(new Error("x"), { status: 403, data: { errors: { company: ["You are no longer in that company."] } } });
  const failed = await draw(h(SwitchingCompany, { error, onStay() {} }), LENA, "/chat/7");
  assert.match(words(failed), /That conversation is in another of your companies, and switching did not work\. You are no longer in that company\./);
  assert.ok(classes(part(failed, "button", "Stay in this company")).includes("h-11"));
});

// ---- Nothing about money ---------------------------------------------------------------

test("no notification screen reads a price", () => {
  for (const path of ["src/pages/AccountNotifications.jsx", "src/chat/PushOffer.jsx", "src/chat/QuietHoursForm.jsx", "src/chat/pushStore.js", "src/utils/push.js", "src/utils/quietHours.js"]) {
    assert.doesNotMatch(code(path), /price|cents|formatMoney|amount|invoice/i, path);
  }
});
