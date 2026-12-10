import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { createElement as h } from "react";
import { code, part, startVite, words } from "./ssr.js";

// The phone tab bar, drawn by the real app. It is hidden by CSS from the md width up, so it
// is in the HTML whenever someone is signed in on an app page.

let app;
let App;
let BottomTabs;
let TabBar;
let MoreList;
let TabsGate;

before(async () => {
  app = await startVite();
  ({ default: App } = await app.load("/src/App.jsx"));
  ({ default: BottomTabs, TabBar, MoreList, TabsGate } = await app.load("/src/components/BottomTabs.jsx"));
});

after(async () => {
  await app?.close();
});

const OWNER = { id: 1, name: "Olive Owner", role: "owner", business_name: "Test Co", companies: [] };
const EMPLOYEE = { id: 2, name: "Eli Employee", role: "employee", business_name: "Test Co", companies: [] };
const signedIn = (user) => ({ user, loading: false, logout: async () => {} });
const LOGGED_OUT = { user: null, loading: false };

const renderApp = (path, auth) => app.render(h(App), { path, auth });
const renderBar = (path, auth) => app.render(h(BottomTabs), { path, auth });

// The tab bar in some HTML ("" when there is none), and its tabs as [words, href, aria-current].
const bar = (html) => html.match(/<nav\b[^>]*aria-label="Tabs"[\s\S]*?<\/nav>/)?.[0] || "";
const attr = (tag, name) => tag.match(new RegExp(`\\b${name}="([^"]*)"`))?.[1];
function tabs(html) {
  return [...bar(html).matchAll(/<(a|button)\b[^>]*>[\s\S]*?<\/\1>/g)].map(([element]) => {
    const open = element.match(/^<[^>]+>/)[0];
    return [words(element), attr(open, "href"), attr(open, "aria-current")];
  });
}

test("a signed-in owner gets Today, Schedule, Chat, and More, with Today lit on the dashboard", async () => {
  const html = await renderApp("/dashboard", signedIn(OWNER));
  assert.deepEqual(tabs(html), [
    ["Today", "/dashboard", "page"],
    ["Schedule", "/schedule", undefined],
    ["Chat", "/chat", undefined],
    ["More", undefined, undefined],
  ]);
});

test("a signed-in employee gets their own Today and Schedule", async () => {
  const html = await renderApp("/calendar", signedIn(EMPLOYEE));
  assert.deepEqual(tabs(html), [
    ["Today", "/my-jobs", undefined],
    ["Schedule", "/calendar", "page"],
    ["Chat", "/chat", undefined],
    ["More", undefined, undefined],
  ]);
});

test("the Chat tab is lit on the chat page, for the owner and for an employee", async () => {
  for (const user of [OWNER, EMPLOYEE]) {
    const lit = tabs(await renderBar("/chat", signedIn(user))).map(([label, , current]) => [label, current]);
    assert.deepEqual(lit, [["Today", undefined], ["Schedule", undefined], ["Chat", "page"], ["More", undefined]]);
    const inside = tabs(await renderBar("/chat/7", signedIn(user))).find(([label]) => label === "Chat");
    assert.equal(inside[2], "page");
  }
});

test("unread chat messages put a number on the Chat tab and the count in its spoken name", async () => {
  const chat = (html) => part(bar(html), "a", "Chat");
  for (const user of [OWNER, EMPLOYEE]) {
    const quiet = chat(await app.render(h(TabBar, { user, pathname: "/chat", chatUnread: 0 }), { auth: signedIn(user) }));
    assert.equal(attr(quiet.match(/^<[^>]+>/)[0], "aria-label"), undefined);
    assert.equal(words(quiet), "Chat");
    assert.doesNotMatch(quiet, /rounded-full bg-primary /);

    const busy = chat(await app.render(h(TabBar, { user, pathname: "/dashboard", chatUnread: 4 }), { auth: signedIn(user) }));
    const open = busy.match(/^<[^>]+>/)[0];
    assert.equal(attr(open, "href"), "/chat");
    assert.equal(attr(open, "aria-label"), "Chat, 4 unread messages");
    // The number is drawn (not only a colour), and hidden from the spoken name, which has it already.
    assert.match(busy, /<span aria-hidden="true" class="[^"]*rounded-full bg-primary [^"]*">4<\/span>/);

    const one = chat(await app.render(h(TabBar, { user, pathname: "/dashboard", chatUnread: 1 }), { auth: signedIn(user) }));
    assert.equal(attr(one.match(/^<[^>]+>/)[0], "aria-label"), "Chat, 1 unread message");
    const many = chat(await app.render(h(TabBar, { user, pathname: "/dashboard", chatUnread: 250 }), { auth: signedIn(user) }));
    assert.match(many, />99\+<\/span>/);
    // Chat's number does not light More's dot.
    const more = part(bar(await app.render(h(TabBar, { user, pathname: "/dashboard", chatUnread: 4 }), { auth: signedIn(user) })), "button", "More");
    assert.doesNotMatch(more, /rounded-full bg-primary /);
  }
});

test("a job's own page lights Today for an employee, and More for the owner", async () => {
  assert.deepEqual(
    tabs(await renderBar("/my-jobs/12", signedIn(EMPLOYEE))).map(([label, , current]) => [label, current]),
    [["Today", "page"], ["Schedule", undefined], ["Chat", undefined], ["More", undefined]],
  );
  assert.deepEqual(
    tabs(await renderBar("/jobs/12", signedIn(OWNER))).map(([label, , current]) => [label, current]),
    [["Today", undefined], ["Schedule", undefined], ["Chat", undefined], ["More", "true"]],
  );
});

test("the bar is fixed to the bottom, hidden from md up and in print, and clears the home bar", async () => {
  const nav = bar(await renderBar("/dashboard", signedIn(OWNER))).match(/^<nav[^>]*>/)[0];
  for (const name of ["fixed", "bottom-0", "z-30", "md:hidden", "print:hidden", "pb-[env(safe-area-inset-bottom)]"]) {
    assert.ok(attr(nav, "class").split(" ").includes(name), name);
  }
});

test("the login page shows no bar, logged out or while the session check runs", async () => {
  for (const auth of [LOGGED_OUT, { user: null, loading: true }, { user: OWNER, loading: true }]) {
    const html = await renderApp("/login", auth);
    assert.equal(bar(html), "");
    assert.doesNotMatch(html, /aria-label="Tabs"/);
  }
});

test("marketing pages show no bar, even to someone signed in", async () => {
  for (const [path, auth] of [["/pricing", LOGGED_OUT], ["/pricing", signedIn(OWNER)], ["/terms", signedIn(EMPLOYEE)]]) {
    assert.doesNotMatch(await renderApp(path, auth), /aria-label="Tabs"/, path);
  }
});

test("the top bar has no menu button on phones any more: More replaces it", async () => {
  const html = await renderApp("/dashboard", signedIn(OWNER));
  assert.doesNotMatch(html, /Open menu|id="mobile-menu"/);
});

test("unread requests put a dot on More and the count in its spoken name", async () => {
  const more = (html) => part(bar(html), "button", "More");
  const quiet = more(await app.render(h(TabBar, { user: OWNER, pathname: "/dashboard", unread: 0 }), { auth: signedIn(OWNER) }));
  assert.equal(attr(quiet.match(/^<[^>]+>/)[0], "aria-label"), undefined);
  assert.doesNotMatch(quiet, /rounded-full bg-primary /);

  const busy = more(await app.render(h(TabBar, { user: OWNER, pathname: "/dashboard", unread: 3 }), { auth: signedIn(OWNER) }));
  const open = busy.match(/^<[^>]+>/)[0];
  assert.equal(attr(open, "aria-label"), "More, 3 new requests");
  assert.equal(attr(open, "aria-haspopup"), "dialog");
  assert.equal(attr(open, "aria-expanded"), "false");
  assert.match(busy, /<span aria-hidden="true" class="[^"]*rounded-full bg-primary /);
});

test("the More sheet lists the other pages, the count beside Requests, the account, and Log out", async () => {
  const html = await app.render(h(MoreList, { user: OWNER, unread: 3 }), { path: "/jobs/12", auth: signedIn(OWNER) });
  const hrefs = [...html.matchAll(/<a\b[^>]*href="([^"]*)"/g)].map(([, href]) => href);
  for (const href of ["/jobs", "/requests", "/settings", "/account"]) assert.ok(hrefs.includes(href), href);
  // The two tabs are not repeated in the sheet.
  assert.ok(!hrefs.includes("/dashboard") && !hrefs.includes("/schedule"));
  assert.equal(words(part(html, "a", "Requests")), "Requests 3 , 3 new");
  for (const link of hrefs.filter((href) => href !== "/requests")) {
    assert.doesNotMatch(words(html.match(new RegExp(`<a\\b[^>]*href="${link}"[\\s\\S]*?</a>`))[0]), /\bnew\b/, link);
  }
  assert.match(words(part(html, "a", "Olive Owner")), /Olive Owner .*Test Co · Account$/);
  assert.equal(words(part(html, "button", "Log out")), "Log out");
  // One company: nothing to switch to.
  assert.doesNotMatch(html, /Switch company/);

  const calm = await app.render(h(MoreList, { user: OWNER, unread: 0 }), { auth: signedIn(OWNER) });
  assert.equal(words(part(calm, "a", "Requests")), "Requests");
});

test("the More sheet offers the company switcher to someone in two or more companies", async () => {
  const user = {
    ...EMPLOYEE,
    companies: [
      { id: 1, business_name: "Test Co", role: "employee", usable: true, current: true },
      { id: 2, business_name: "Second Test Co", role: "owner", usable: true, current: false },
      { id: 3, business_name: "Closed Test Co", role: "employee", usable: false, current: false },
    ],
  };
  const html = await app.render(h(MoreList, { user, unread: 0 }), { auth: signedIn(user) });
  assert.match(html, /Switch company/);
  assert.notEqual(part(html, "button", "Second Test Co"), "");
  assert.equal(part(html, "button", "Closed Test Co"), "");
  assert.equal(words(part(html, "button", "Log out")), "Log out");
  // A manager's own Team schedule link is in More, and an employee's sheet has no Requests.
  assert.doesNotMatch(html, /href="\/requests"/);
});

test("the open More sheet is forgotten when the session ends: the bar is keyed to the person", () => {
  const logout = async () => {};
  // No hooks in the gate, so it can be called as it is. Nobody signed in: nothing is drawn,
  // so the part that remembers the open sheet is thrown away with it.
  assert.equal(TabsGate({ user: null, loading: false, logout }), null);
  assert.equal(TabsGate({ user: OWNER, loading: true, logout }), null);
  const first = TabsGate({ user: OWNER, loading: false, logout });
  const second = TabsGate({ user: EMPLOYEE, loading: false, logout });
  assert.equal(first.key, String(OWNER.id));
  assert.equal(second.key, String(EMPLOYEE.id));
  assert.equal(first.type, second.type);
  // And the whole bar is nothing but that gate, so there is no state above it to outlive a session.
  assert.match(code("src/components/BottomTabs.jsx"), /export default function BottomTabs\(\) \{\s*const \{[^}]*\} = useAuth\(\);\s*return <TabsGate[^>]*\/>;\s*\}/);
});

test("the bar's height is set once, and the things near the bottom of the screen use it", () => {
  const css = code("src/index.css");
  assert.equal(css.match(/--tabbar-h:/g).length, 1);
  assert.match(code("src/AppShell.jsx"), /<QuickAddButton \/>\s*<BottomTabs \/>/);
  assert.match(code("src/AppShell.jsx"), /<main[^>]*var\(--tabbar-space\)[^>]*md:pb-16/);
  assert.match(code("src/components/QuickAddButton.jsx"), /var\(--tabbar-space\)[^"]*"?[^"]*md:hidden/);
  assert.match(code("src/components/ui/Feedback.jsx"), /var\(--tabbar-space\)/);
  assert.match(css, /\.capleki-team \{[^}]*var\(--tabbar-space\)/);
});
