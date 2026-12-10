import assert from "node:assert/strict";
import { test } from "node:test";
import { linksFor } from "../src/utils/navLinks.js";
import { activeTab, moreLinksFor, tabsFor } from "../src/utils/tabs.js";

// The phone tab bar: which tabs each person gets, which one lights up, and what More lists.

const OWNER = { role: "owner" };
const MANAGER = { role: "employee", can_manage_clients: true };
const EMPLOYEE = { role: "employee" };
const ADMIN_OWNER = { role: "owner", platform_admin: true };
const ADMIN_EMPLOYEE = { role: "employee", platform_admin: true };

const summary = (user) => tabsFor(user).map((tab) => [tab.label, tab.to]);
const paths = (links) => links.map(([to]) => to);
const lit = (user, pathname) => activeTab(pathname, tabsFor(user));

test("the owner gets Today (dashboard), Schedule (team schedule), Chat, then More", () => {
  assert.deepEqual(summary(OWNER), [["Today", "/dashboard"], ["Schedule", "/schedule"], ["Chat", "/chat"], ["More", undefined]]);
});

test("an employee and a manager get Today (my jobs), Schedule (their calendar), Chat, then More", () => {
  const tabs = [["Today", "/my-jobs"], ["Schedule", "/calendar"], ["Chat", "/chat"], ["More", undefined]];
  assert.deepEqual(summary(EMPLOYEE), tabs);
  assert.deepEqual(summary(MANAGER), tabs);
});

test("a platform admin gets the tabs of their own role", () => {
  assert.deepEqual(summary(ADMIN_OWNER), summary(OWNER));
  assert.deepEqual(summary(ADMIN_EMPLOYEE), summary(EMPLOYEE));
});

test("nobody signed in gets no tabs, no More links, and nothing lit", () => {
  for (const user of [null, undefined]) {
    assert.deepEqual(tabsFor(user), []);
    assert.deepEqual(moreLinksFor(user), []);
    assert.equal(lit(user, "/login"), null);
  }
});

test("every tab has a key, a short label, and an icon, and More is last", () => {
  for (const user of [OWNER, MANAGER, EMPLOYEE]) {
    const tabs = tabsFor(user);
    assert.equal(tabs.at(-1).key, "more");
    assert.equal(new Set(tabs.map((tab) => tab.key)).size, tabs.length);
    for (const tab of tabs) {
      assert.ok(tab.icon, tab.key);
      assert.ok(tab.label.length <= 8, tab.label);
    }
  }
});

test("a tab lights on its own page and on pages under it", () => {
  assert.equal(lit(OWNER, "/dashboard"), "today");
  assert.equal(lit(OWNER, "/schedule"), "schedule");
  assert.equal(lit(EMPLOYEE, "/my-jobs"), "today");
  assert.equal(lit(EMPLOYEE, "/my-jobs/12"), "today");
  assert.equal(lit(MANAGER, "/my-jobs/12"), "today");
  assert.equal(lit(EMPLOYEE, "/calendar"), "schedule");
});

test("Chat sits between Schedule and More for everyone, and lights on the list and in a conversation", () => {
  for (const user of [OWNER, MANAGER, EMPLOYEE, ADMIN_OWNER]) {
    const keys = tabsFor(user).map((tab) => tab.key);
    assert.deepEqual(keys, ["today", "schedule", "chat", "more"]);
    assert.equal(lit(user, "/chat"), "chat");
    assert.equal(lit(user, "/chat/12"), "chat");
    assert.equal(lit(user, "/chats"), "more");
    // Chat is a tab, so More does not list it again.
    assert.ok(!paths(moreLinksFor(user)).includes("/chat"));
  }
});

test("More lights for every other signed-in page", () => {
  for (const path of ["/jobs", "/jobs/12", "/clients/3", "/requests", "/settings", "/account", "/visits/new", "/admin"]) {
    assert.equal(lit(OWNER, path), "more", path);
  }
  // A manager's team schedule is a link under More, not their Schedule tab.
  assert.equal(lit(MANAGER, "/schedule"), "more");
  for (const path of ["/shopping", "/my-hours", "/account"]) {
    assert.equal(lit(EMPLOYEE, path), "more", path);
  }
});

test("a path that only starts with the same letters does not light a tab", () => {
  assert.equal(lit(OWNER, "/schedules"), "more");
  assert.equal(lit(EMPLOYEE, "/my-jobsite"), "more");
});

test("More lists every menu link that is not a tab, then Settings and Admin for those who have them", () => {
  assert.deepEqual(paths(moreLinksFor(OWNER)), [
    "/jobs", "/clients", "/requests", "/quotes", "/invoices", "/price-book",
    "/employees", "/timesheets", "/reports", "/stats", "/website", "/settings",
  ]);
  assert.deepEqual(paths(moreLinksFor(EMPLOYEE)), ["/shopping", "/my-hours"]);
  assert.deepEqual(paths(moreLinksFor(MANAGER)), ["/shopping", "/my-hours", "/schedule", "/clients", "/requests"]);
  assert.equal(paths(moreLinksFor(ADMIN_OWNER)).at(-1), "/admin");
  assert.deepEqual(paths(moreLinksFor(ADMIN_EMPLOYEE)), ["/shopping", "/my-hours", "/admin"]);
});

test("tabs and More together reach every menu link, with none listed twice", () => {
  for (const user of [OWNER, MANAGER, EMPLOYEE, ADMIN_OWNER]) {
    const reached = [...tabsFor(user).map((tab) => tab.to).filter(Boolean), ...paths(moreLinksFor(user))];
    assert.equal(new Set(reached).size, reached.length);
    for (const to of paths(linksFor(user))) assert.ok(reached.includes(to), to);
  }
});
