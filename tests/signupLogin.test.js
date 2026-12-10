// Run with: npm test. The sign-up and login review findings (R-002 to R-018, R-150): each
// rule as a plain function, and the screens that show it drawn by the real app on the server.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { createElement as h } from "react";
import {
  EXPIRED_LINK_HELP,
  PASSWORD_MISMATCH,
  SESSION_ENDED,
  canResendHere,
  confirmEmailLine,
  emailChangeNote,
  isReturnPath,
  joinWithCodePath,
  loginState,
  logoutProblem,
  runLogout,
  passwordsMatch,
  pathAfterLogin,
  pendingInviteHelp,
  sessionEndedNotice,
  verifiedText,
} from "../src/utils/authFlow.js";
import { code, startVite, words } from "./ssr.js";

let app;
let LoginPage;
let SignupPage;
let ForgotCurrentPassword;
let CompanyItem;
let JoinError;
let MoreList;

before(async () => {
  app = await startVite();
  ({ default: LoginPage } = await app.load("/src/pages/LoginPage.jsx"));
  ({ default: SignupPage } = await app.load("/src/pages/SignupPage.jsx"));
  ({ ForgotCurrentPassword } = await app.load("/src/pages/AccountPage.jsx"));
  ({ CompanyItem } = await app.load("/src/pages/AccountCompanies.jsx"));
  ({ JoinError } = await app.load("/src/pages/AcceptInvitePage.jsx"));
  ({ MoreList } = await app.load("/src/components/BottomTabs.jsx"));
});

after(async () => {
  await app?.close();
});

const loggedOut = { user: null, loading: false, login: async () => {}, signup: async () => {} };
const OWNER = { id: 1, name: "Ann", role: "owner", email: "ann@example.com", username: "ann", companies: [{ id: 1, role: "owner" }] };
const CREW = { id: 2, name: "Eli", role: "employee", email: "eli@example.com", username: "eli7", companies: [{ id: 1, role: "employee" }] };

// --- R-002 and R-003 -----------------------------------------------------------

test("R-002: logging in goes on to the page that was asked for, and only to a page of this app", () => {
  const wanted = { pathname: "/requests/12", search: "?tab=notes", hash: "#top" };
  assert.deepEqual(loginState(wanted, null), { from: "/requests/12?tab=notes#top" });
  assert.equal(pathAfterLogin({ from: "/requests/12?tab=notes#top" }, "/dashboard"), "/requests/12?tab=notes#top");
  // Nothing to go back to: home.
  assert.equal(pathAfterLogin(null, "/dashboard"), "/dashboard");
  assert.equal(pathAfterLogin({}, "/today"), "/today");
  // Never another site, and never back to a login page.
  for (const bad of ["https://evil.example/x", "//evil.example", "/\\evil.example", "jobs", "", null, 7, "/login", "/login?x=1", "/signup", "/forgot-password", "/reset-password?token=a"]) {
    assert.equal(isReturnPath(bad), false, String(bad));
    assert.equal(pathAfterLogin({ from: bad }, "/dashboard"), "/dashboard", String(bad));
  }
  assert.equal(isReturnPath("/loginhelp"), true);
  // The pages use it: the guard hands the address over, the login screen follows it.
  assert.match(code("src/components/ProtectedRoute.jsx"), /<Navigate to="\/login" replace state=\{loginState\(location, signedOut\)\} \/>/);
  assert.match(code("src/components/AuthScreen.jsx"), /signedInTo \|\| pathAfterLogin\(location\.state, homePath\(user\)\)/);
});

test("R-003: a session the server ended is explained on the login page; a chosen log out is not", async () => {
  const wanted = { pathname: "/jobs/4", search: "", hash: "" };
  assert.deepEqual(loginState(wanted, "ended"), { from: "/jobs/4", ended: true });
  // Logged out on purpose: a plain login page, and the next person starts at their own home.
  assert.deepEqual(loginState(wanted, "chose"), {});
  assert.equal(sessionEndedNotice({ ended: true }), SESSION_ENDED);
  assert.equal(sessionEndedNotice({ from: "/jobs/4" }), "");
  assert.equal(sessionEndedNotice(null), "");

  const told = await app.render(h(LoginPage), { path: { pathname: "/login", state: { from: "/jobs/4", ended: true } }, auth: loggedOut });
  assert.match(words(told), /You were logged out\. Log in again to continue\./);
  const plain = await app.render(h(LoginPage), { path: "/login", auth: loggedOut });
  assert.doesNotMatch(words(plain), /You were logged out/);

  // The session remembers why nobody is signed in: the server ending it, or Log out.
  const context = code("src/context/AuthContext.jsx");
  assert.match(context, /if \(current\.current\) setSignedOut\("ended"\);/);
  assert.match(context, /setSignedOut\("chose"\);\s*setUser\(null\);/);
});

// --- R-013 ---------------------------------------------------------------------

test("R-013: the login Email field asks for the email keyboard and is not autocorrected", async () => {
  const html = await app.render(h(LoginPage), { path: "/login", auth: loggedOut });
  const field = html.match(/<input[^>]*name="username"[^>]*>/)[0];
  assert.match(field, /inputMode="email"/i);
  assert.match(field, /autoCorrect="off"/i);
  assert.match(field, /spellCheck="false"/i);
  assert.match(field, /autoCapitalize="none"/i);
  // Still not type="email": an older account logs in with a username.
  assert.doesNotMatch(field, /type="email"/);
});

// --- R-006 ---------------------------------------------------------------------

test("R-006: a join link for someone who already has an account leads to Join another company with the code", () => {
  assert.equal(joinWithCodePath("ABCD-EFGH"), "/account?code=ABCD-EFGH#companies");
  assert.equal(joinWithCodePath(" ab cd "), "/account?code=ab%20cd#companies");
  // It survives logging in.
  assert.equal(pathAfterLogin({ from: joinWithCodePath("ABCD-EFGH") }, "/today"), "/account?code=ABCD-EFGH#companies");
  const signup = code("src/pages/SignupPage.jsx");
  // Logged in already: straight there. Logged out with an account: a link through log in.
  assert.match(signup, /signedInTo=\{sharedCode && !signingUp \? joinWithCodePath\(sharedCode\) : undefined\}/);
  assert.match(signup, /err\.data\?\.code === "has_account"/);
  assert.match(signup, /<Link to="\/login" state=\{\{ from: joinWithCodePath\(hasAccountCode\) \}\}/);
  // The Account page fills the code in and brings the card into view.
  assert.match(code("src/pages/AccountCompanies.jsx"), /useState\(\(\) => params\.get\("code"\) \|\| ""\)/);
  assert.match(code("src/pages/AccountPage.jsx"), /hash === "#companies"/);
});

// --- R-014, R-015, R-017, R-150 --------------------------------------------------

test("R-014: sign-up asks for the password twice, and every page says the same sentence", async () => {
  assert.equal(PASSWORD_MISMATCH, "The passwords do not match.");
  assert.equal(passwordsMatch("abc12345", "abc12345"), true);
  assert.equal(passwordsMatch("abc12345", "abc12346"), false);
  assert.equal(passwordsMatch("abc12345", null), false);
  const html = await app.render(h(SignupPage), { path: "/signup", auth: loggedOut });
  assert.match(words(html), /Password At least 8 characters\. Confirm password/);
  assert.match(html, /<input[^>]*name="confirm"[^>]*>/);
  for (const page of ["SignupPage", "AcceptInvitePage", "ResetPasswordPage", "AccountPage"]) {
    const source = code(`src/pages/${page}.jsx`);
    assert.match(source, /passwordsMatch\(/, page);
    assert.match(source, /PASSWORD_MISMATCH/, page);
    assert.doesNotMatch(source, /passwords do not match/, page);
  }
});

test("R-015: Request sent only claims an email that was really sent, and uses the shared screen", () => {
  const real = { email: "queued", email_delivery: "resend" };
  assert.equal(confirmEmailLine(real, "sam@example.com"), "We also emailed sam@example.com a link to confirm your email address.");
  for (const result of [{ email: "failed", email_delivery: "resend" }, { email: "queued", email_delivery: "log" }, null, undefined]) {
    const line = confirmEmailLine(result, "sam@example.com");
    assert.doesNotMatch(line, /We also emailed/);
    assert.match(line, /We could not email you a link/);
  }
  const signup = code("src/pages/SignupPage.jsx");
  assert.match(signup, /done=\{sent && <RequestSent result=\{sent\} \/>\}/);
  assert.doesNotMatch(signup, /if \(sent\) return/);
  // R-007: they are told an answer will come by email.
  assert.match(signup, /We will email you when they answer\./);
});

test("R-017: sign-up links the Terms and Privacy pages under the button", async () => {
  for (const path of ["/signup", "/signup?role=employee"]) {
    const html = await app.render(h(SignupPage), { path, auth: loggedOut });
    assert.match(words(html), /By signing up you agree to our Terms and Privacy Policy \./);
    assert.match(html, /<a[^>]*href="\/terms"[^>]*target="_blank"/);
    assert.match(html, /<a[^>]*href="\/privacy"[^>]*target="_blank"/);
    // After the button, inside the form.
    assert.ok(html.indexOf('type="submit"') < html.indexOf('href="/terms"'));
    assert.ok(html.indexOf('href="/terms"') < html.indexOf("</form>"));
  }
});

test("R-150: role cards show keyboard focus, and the sign-up hints are 12px", async () => {
  const html = await app.render(h(SignupPage), { path: "/signup", auth: loggedOut });
  const cards = html.match(/<label[^>]*>\s*<input[^>]*type="radio"[^>]*name="role"/g);
  assert.equal(cards.length, 3);
  for (const card of cards) {
    assert.match(card, /has-focus-visible:ring-4/);
    assert.match(card, /has-focus-visible:ring-ring/);
  }
  assert.doesNotMatch(html, /text-\[11px\]/);
  assert.doesNotMatch(html, /hover:bg-subtle/);
  // "Approve as" on a join request.
  assert.match(code("src/pages/EmployeeJoinRequests.jsx"), /rounded-lg border px-3 py-2 has-focus-visible:ring-4 has-focus-visible:ring-ring/);
});

// --- R-004 and R-005 -------------------------------------------------------------

test("R-004: an owner cannot remove their email; crew are warned and shown their username first", () => {
  const owner = emailChangeNote(OWNER, "  ");
  assert.equal(owner.blocked, true);
  assert.match(owner.text, /An owner needs an email to log in/);
  // Owning any company on the login counts, whichever one they are working in.
  const alsoOwner = { ...CREW, companies: [{ id: 1, role: "employee" }, { id: 9, role: "owner" }] };
  assert.equal(emailChangeNote(alsoOwner, "").blocked, true);

  const crew = emailChangeNote(CREW, "");
  assert.equal(crew.blocked, false);
  assert.equal(crew.tone, "warning");
  assert.match(crew.text, /you log in with your username, eli7, and you cannot reset your password yourself/);
  // Nothing typed differently: nothing to say.
  assert.equal(emailChangeNote(OWNER, " Ann@Example.com "), null);
  assert.equal(emailChangeNote({ ...CREW, email: null }, ""), null);

  const page = code("src/pages/AccountPage.jsx");
  assert.match(page, /disabled=\{submitting \|\| unchanged \|\| Boolean\(note\?\.blocked\)\}/);
  assert.match(page, /\{note && <Alert tone=\{note\.tone\}/);
});

test("R-005: an owner is told what changing the email does before saving", () => {
  const note = emailChangeNote(OWNER, "ann@newplace.example");
  assert.equal(note.blocked, false);
  assert.match(note.text, /becomes your login right away/);
  assert.match(note.text, /paused until you open the link we send to it, so check the spelling/);
  // Crew pause nothing, and a first email replaces nothing.
  assert.equal(emailChangeNote(CREW, "eli@newplace.example"), null);
  assert.equal(emailChangeNote({ ...OWNER, email: null }, "ann@example.com"), null);
});

// --- R-008 -----------------------------------------------------------------------

test("R-008: only an owner is told they can now add work, and anyone unverified can resend", () => {
  assert.equal(verifiedText(OWNER, "ann@example.com"), "ann@example.com is confirmed. You can now add clients, jobs, quotes, and invoices.");
  for (const reader of [CREW, { ...CREW, can_manage_clients: true }, null]) {
    const text = verifiedText(reader, "eli@example.com");
    assert.equal(text, "eli@example.com is confirmed.");
    assert.doesNotMatch(text, /quotes|invoices|clients/);
  }
  assert.equal(verifiedText(null, ""), "Thanks for confirming.");
  assert.equal(canResendHere({ ...CREW, email_verified: false }), true);
  assert.equal(canResendHere({ ...OWNER, email_verified: false }), true);
  assert.equal(canResendHere({ ...CREW, email_verified: true }), false);
  assert.equal(canResendHere({ ...CREW, email: null, email_verified: false }), false);
  assert.equal(canResendHere(null), false);
  // The expired-link help no longer points at a banner only owners have.
  assert.doesNotMatch(EXPIRED_LINK_HELP, /banner/);
  const page = code("src/pages/VerifyEmailPage.jsx");
  assert.doesNotMatch(page, /banner/);
  assert.match(page, /verifiedText\(user, result\.email\)/);
  assert.match(page, /canResendHere\(user\) \?/);
});

// --- R-009 -----------------------------------------------------------------------

test("R-009: the invite page has a Forgot password link and says what to do when the account is still pending", async () => {
  const pending = Object.assign(new Error("Ann Co has not approved your account yet. You can log in once they do."), {
    status: 401,
    data: { code: "pending_approval" },
  });
  const html = await app.render(h(JoinError, { error: pending, business: "Bo Co" }), { path: "/invite/abc" });
  assert.equal(
    words(html),
    `Ann Co has not approved your account yet. You can log in once they do. ${pendingInviteHelp("Bo Co")}`,
  );
  assert.match(pendingInviteHelp("Bo Co"), /Ask Bo Co to invite a different email of yours, or wait to be approved\./);
  // A wrong password is only its own sentence.
  const wrong = Object.assign(new Error("Wrong email or password"), { status: 401, data: {} });
  assert.equal(words(await app.render(h(JoinError, { error: wrong, business: "Bo Co" }), { path: "/invite/abc" })), "Wrong email or password");
  const page = code("src/pages/AcceptInvitePage.jsx");
  assert.match(page, /autoComplete="current-password"\s*required\s*\/>\s*<p className="text-right text-sm">\s*<Link to="\/forgot-password"/);
});

// --- R-010 -----------------------------------------------------------------------

test("R-010: the Change password card can email a reset link to the account's own email", async () => {
  const html = await app.render(h(ForgotCurrentPassword, { email: "ann@example.com" }), { path: "/account" });
  assert.equal(words(html), "Forgot your current password? Email me a reset link");
  // A button that does not submit the Change password form around it.
  assert.match(html, /<button[^>]*type="button"[^>]*>Email me a reset link<\/button>/);
  // No email on the account: nowhere to send a link.
  assert.equal(await app.render(h(ForgotCurrentPassword, { email: null }), { path: "/account" }), "");
  const page = code("src/pages/AccountPage.jsx");
  assert.match(page, /api\("\/api\/password\/forgot", \{ method: "POST", body: \{ email \}, skipAuth: true \}\)/);
  assert.match(page, /<ForgotCurrentPassword email=\{user\.email\} \/>/);
  // Not pulled up under the password field: on a phone its tap area would lie over the field.
  assert.doesNotMatch(html, /-mt-/);
});

// --- R-011 -----------------------------------------------------------------------

test("R-011: a log out that did not reach the server says the person is still logged in", async () => {
  assert.equal(logoutProblem(new Error("No connection. Check your signal and try again.")), "No connection. You are still logged in. Try again when you have signal.");
  assert.equal(logoutProblem(Object.assign(new Error("x"), { status: 500 })), "Could not log out. You are still logged in. Try again.");
  assert.equal(logoutProblem(null), "");

  const idle = await app.render(h(MoreList, { user: OWNER, unread: 0 }), { auth: { user: OWNER, loading: false } });
  assert.match(idle, /<button[^>]*>(?:(?!<\/button>)[\s\S])*Log out<\/button>/);
  assert.doesNotMatch(idle, /Logging out/);
  const busy = await app.render(h(MoreList, { user: OWNER, unread: 0, loggingOut: true }), { auth: { user: OWNER, loading: false } });
  assert.match(busy, /<button[^>]*disabled=""[^>]*>(?:(?!<\/button>)[\s\S])*Logging out…<\/button>/);

  // Both menus go through the same hook, which catches the failure and keeps them signed in.
  assert.match(code("src/components/useLogout.js"), /return runLogout\(\{ logout, mayLeave: \(\) => leaveDesk\.mayLeave\(\), setBusy, setProblem, navigate \}\);/);
  for (const file of ["src/components/NavBar.jsx", "src/components/BottomTabs.jsx"]) {
    const source = code(file);
    assert.match(source, /useLogout\(logout\)/, file);
    assert.match(source, /\{loggingOut\.problem && <Toast onClose=\{loggingOut\.dismiss\}>\{loggingOut\.problem\}<\/Toast>\}/, file);
    assert.doesNotMatch(source, /await logout\(\);/, file);
  }
});

test("R-011: the Log out button works again after a log out, whether it worked or not", async () => {
  function press({ logout, mayLeave = async () => true }) {
    const seen = { busy: [], problems: [], went: [] };
    const done = runLogout({
      logout,
      mayLeave,
      setBusy: (value) => seen.busy.push(value),
      setProblem: (value) => seen.problems.push(value),
      navigate: (to) => seen.went.push(to),
    });
    return done.then((ok) => ({ ok, ...seen }));
  }
  // It worked: on to the login page, and the button is not left on "Logging out…" for the
  // next person who logs in on this tab (the top bar is never redrawn from scratch).
  const worked = await press({ logout: async () => {} });
  assert.equal(worked.ok, true);
  assert.deepEqual(worked.busy, [true, false]);
  assert.deepEqual(worked.went, ["/login"]);
  assert.deepEqual(worked.problems, [""]);
  // It failed: still here, told so, and the button works again.
  const failed = await press({ logout: async () => { throw Object.assign(new Error("x"), { status: 500 }); } });
  assert.equal(failed.ok, false);
  assert.deepEqual(failed.busy, [true, false]);
  assert.deepEqual(failed.went, []);
  assert.equal(failed.problems.at(-1), "Could not log out. You are still logged in. Try again.");
  // "Keep editing" on unsaved work: nothing starts.
  let called = false;
  const kept = await press({ logout: async () => { called = true; }, mayLeave: async () => false });
  assert.equal(kept.ok, false);
  assert.equal(called, false);
  assert.deepEqual(kept.busy, []);
});

// --- R-012 -----------------------------------------------------------------------

test("R-012: Cancel request asks first, and the stand-alone auth links have a 44px place to tap", async () => {
  const company = { id: 3, business_name: "Bo Co", role: "employee", current: false, pending: true, usable: false };
  let cancelled = 0;
  const html = await app.render(h("ul", null, h(CompanyItem, { company, busy: false, onSwitch() {}, onCancel: () => (cancelled += 1) })), { path: "/account" });
  assert.match(words(html), /Bo Co Waiting for approval Employee Cancel request/);
  // The first tap only opens the question; nothing is cancelled by drawing or by one tap.
  assert.equal(cancelled, 0);
  const source = code("src/pages/AccountCompanies.jsx");
  assert.match(source, /<div className="ml-3">\s*<ConfirmButton\s+label="Cancel request"\s+confirmLabel="Withdraw request"/);
  assert.match(code("src/pages/SignupPage.jsx"), /joinWithCodePath\(hasAccountCode\) \}\} className="link tap-target font-medium"/);
  assert.match(source, /Withdraw your request to join \$\{company\.business_name\}\?/);

  const login = await app.render(h(LoginPage), { path: "/login", auth: loggedOut });
  for (const href of ["/forgot-password", "/signup", "/signup?role=employee"]) {
    const link = login.match(new RegExp(`<a[^>]*href="${href.replace(/[?]/g, "\\?")}"[^>]*>`))[0];
    assert.match(link, /class="link tap-target"/, href);
  }
  const signup = await app.render(h(SignupPage), { path: "/signup", auth: loggedOut });
  assert.match(signup.match(/<a[^>]*href="\/login"[^>]*>/)[0], /class="link tap-target"/);
});
