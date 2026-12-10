// Run with: npm test. The shared pieces every screen uses: the words for a refused or
// unanswered request, the 44px place to tap, 16px text in boxes on phones, and the
// contrast of the faintest text colour.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { createElement as h } from "react";
import { buttonClass } from "../src/components/ui/styles.js";
import { NO_CONNECTION, errorText, fieldLabel, messageFrom, noAnswer } from "../src/utils/apiErrors.js";
import { serverWords } from "../src/utils/chat.js";
import { sessionCheckFailure } from "../src/utils/online.js";
import { code, part, startVite, words } from "./ssr.js";

let app;
let api;
let apiUpload;
let ErrorMessage;
let Toast;
let PageHeader;

before(async () => {
  app = await startVite();
  ({ api, apiUpload } = await app.load("/src/api.js"));
  ({ default: ErrorMessage } = await app.load("/src/components/ErrorMessage.jsx"));
  ({ Toast } = await app.load("/src/components/ui/Feedback.jsx"));
  ({ PageHeader } = await app.load("/src/components/ui/PageHeader.jsx"));
});

after(async () => {
  await app?.close();
});

// ---- R-144: no server field names in front of an error ----

test("a full sentence from the server is shown as written, with no field name in front", () => {
  const cases = [
    [401, { auth: ["Wrong email or password"] }, "Wrong email or password"],
    [409, { email: ["This email already has an account. Log in instead."] }, "This email already has an account. Log in instead."],
    [400, { client_id: ["This client is archived. Unarchive the client to add jobs for them."] }, "This client is archived. Unarchive the client to add jobs for them."],
    [409, { paid: ["This job is billed by invoice INV-12. Record the payment on the invoice."] }, "This job is billed by invoice INV-12. Record the payment on the invoice."],
    [409, { quote: ["Someone else changed this quote since you opened it. Reload to see their changes."] }, "Someone else changed this quote since you opened it. Reload to see their changes."],
    [400, { postal_code: ["A ZIP code is five digits."] }, "A ZIP code is five digits."],
    [403, { auth: ["Employees can only mark a scheduled job as completed"] }, "Employees can only mark a scheduled job as completed"],
  ];
  for (const [status, errors, said] of cases) assert.equal(messageFrom({ errors }, status), said);
  // Two refusals at once: both sentences, still no names.
  assert.equal(
    messageFrom({ errors: { email: ["Email already taken"], username: ["Username already taken"] } }, 400),
    "Email already taken. Username already taken.",
  );
});

test("a short message that does not say what it is about keeps a plain name for the box", () => {
  const said = (errors) => messageFrom({ errors }, 400);
  // One message is shown as the server wrote it; a full stop is only added between two.
  assert.equal(said({ auth: ["Wrong email or password"] }), "Wrong email or password");
  assert.equal(said({ start: ["Give a date, as YYYY-MM-DD."] }), "Start: Give a date, as YYYY-MM-DD.");
  assert.equal(said({ lines: ["Between 1 and 50 lines at a time."] }), "Lines: Between 1 and 50 lines at a time.");
  assert.equal(said({ price_cents: ["Must be between 0 and 10000000."] }), "Price must be between 0 and 10000000.");
  assert.equal(said({ tax_rate_bp: ["Must be 0 or more."] }), "Tax rate must be 0 or more.");
  assert.equal(said({ name: ["Missing data for required field."] }), "Name is required.");
  assert.equal(said({ client_id: ["Field may not be null."] }), "Client is required.");
  assert.equal(said({ clock_out: ["Must be after clock in."] }), "Clock out must be after clock in.");
  assert.equal(said({ clock_in: ["Is too far in the past."] }), "Clock in is too far in the past.");
  assert.equal(said({ price: ["Must be greater than or equal to 0."] }), "Price must be greater than or equal to 0.");
  assert.equal(said({ email: ["Not a valid email address."] }), "Email: Not a valid email address.");
  assert.equal(said({ postal_code: ["Shorter than minimum length 5."] }), "ZIP code: Shorter than minimum length 5.");
  // Never the server's own spelling of the name.
  for (const key of ["client_id", "clock_out", "postal_code", "employee_ids"]) {
    assert.ok(!said({ [key]: ["Missing data for required field."] }).includes("_"), key);
  }
  assert.equal(fieldLabel("employee_ids"), "Employee");
  assert.equal(fieldLabel("business_name"), "Business name");
});

test("errors inside a list (a quote's lines) are read out, not shown as [object Object]", () => {
  const errors = { lines: { 1: { description: ["Missing data for required field."], unit_price: ["Not a valid number."] } } };
  assert.equal(errorText(errors), "Description is required. Unit price: Not a valid number.");
  assert.equal(messageFrom({ errors: { lines: { 0: ["Type at least one item."] } } }, 400), "Type at least one item.");
});

test("the special cases keep working: too many attempts, a bare 403, an unverified email, no detail", () => {
  assert.equal(messageFrom({ errors: { auth: ["Too many login attempts. Try again in a minute."] } }, 429), "Too many login attempts. Try again in a minute.");
  assert.equal(messageFrom({}, 429, 1), "Too many attempts. Try again in 1 second.");
  assert.equal(messageFrom({}, 429, null), "Too many attempts. Wait a minute and try again.");
  const forbidden = "You do not have access to this. Ask the business owner if you need it.";
  assert.equal(messageFrom({ errors: { auth: ["Forbidden"] } }, 403), forbidden);
  assert.equal(messageFrom({}, 403), forbidden);
  assert.equal(
    messageFrom({ code: "email_unverified", errors: { email: ["Verify your email first."] } }, 403),
    "Verify your email first.",
  );
  assert.equal(messageFrom({ errors: { auth: ["This business is turned off."] } }, 403), "This business is turned off.");
  assert.equal(messageFrom({}, 500), "Something went wrong");
  assert.equal(messageFrom({ error: "Not found" }, 404), "Not found");
  assert.equal(messageFrom({ errors: {} }, 400), "Something went wrong");
});

// ---- R-143: no signal reads the same everywhere, never the browser's own words ----

// api() with the browser's fetch swapped for one that fails or answers as given.
async function withFetch(fake, run) {
  const real = globalThis.fetch;
  globalThis.fetch = fake;
  try {
    return await run();
  } finally {
    globalThis.fetch = real;
  }
}

test("a request with no answer says so in plain words and still has no status", async () => {
  for (const browserWords of ["Failed to fetch", "Load failed", "NetworkError when attempting to fetch resource."]) {
    for (const call of [() => api("/api/jobs", { method: "POST", body: { a: 1 } }), () => apiUpload("/api/photos", {})]) {
      const error = await withFetch(async () => { throw new TypeError(browserWords); }, () => call().then(() => null, (e) => e));
      assert.equal(error.message, NO_CONNECTION);
      assert.equal(error.message, "No connection. Check your signal and try again.");
      // No status: this is how the outbox, saved copies and the session check tell "offline".
      assert.equal(error.status, undefined);
      assert.equal(sessionCheckFailure(error, true), "offline");
      assert.equal(error.cause.message, browserWords);
    }
  }
});

test("a request stopped on purpose is passed through, and a refusal keeps the server's words", async () => {
  const stopped = Object.assign(new Error("The operation was aborted."), { name: "AbortError" });
  assert.equal(noAnswer(stopped), stopped);
  const thrown = await withFetch(async () => { throw stopped; }, () => api("/api/jobs").then(() => null, (e) => e));
  assert.equal(thrown, stopped);

  const answer = { status: 401, ok: false, headers: { get: () => null }, json: async () => ({ errors: { auth: ["Wrong email or password"] } }) };
  const refused = await withFetch(async () => answer, () => api("/api/login", { method: "POST", body: {}, skipAuth: true }).then(() => null, (e) => e));
  assert.equal(refused.message, "Wrong email or password");
  assert.equal(refused.status, 401);
  assert.deepEqual(refused.data, { errors: { auth: ["Wrong email or password"] } });
});

test("the red box on a form, chat and the public pages all use the one sentence", async () => {
  const lost = await withFetch(async () => { throw new TypeError("Load failed"); }, () => api("/api/me").then(() => null, (e) => e));
  const box = words(await app.render(h(ErrorMessage, { error: lost })));
  assert.match(box, /No connection\. Check your signal and try again\./);
  assert.doesNotMatch(box, /Load failed|Failed to fetch/);
  assert.equal(serverWords(lost), NO_CONNECTION);
  for (const page of ["PublicQuotePage", "PublicInvoicePage", "MockCheckoutPage"]) {
    const source = code(`src/pages/${page}.jsx`);
    assert.match(source, /err\.status \? err\.message : NO_CONNECTION/, page);
    assert.doesNotMatch(source, /Could not reach the server/, page);
  }
});

// ---- R-145: a 44px place to tap on touch screens ----

test("every Button size has the 44px tap area, and keeps its compact look", () => {
  for (const size of ["sm", "md", "lg", "icon"]) {
    assert.ok(buttonClass({ size }).split(" ").includes("tap-target"), size);
  }
  // The look is unchanged, so desktop layouts and tightly packed rows do not move.
  assert.ok(buttonClass({ size: "sm" }).split(" ").includes("h-8"));
  assert.ok(buttonClass({ size: "md" }).split(" ").includes("h-10"));
  assert.ok(buttonClass({ size: "icon" }).split(" ").includes("h-9"));
  // A screen that asks for a taller button (chat) still gets it.
  assert.ok(buttonClass({ size: "sm", className: "h-11" }).split(" ").includes("h-11"));
});

test("the tap area is 44px each way, only on touch screens, and never moves a placed control", () => {
  const css = code("src/index.css");
  const rule = css.slice(css.indexOf("@layer components {"), css.indexOf("/* Inline text links. */"));
  assert.match(rule, /@media \(pointer: coarse\) \{\s*\.tap-target \{\s*position: relative;/);
  const area = rule.slice(rule.indexOf(".tap-target::before"));
  for (const line of ['content: "";', "position: absolute;", "top: 50%;", "left: 50%;", "width: 100%;", "height: 100%;", "min-width: 2.75rem;", "min-height: 2.75rem;", "transform: translate(-50%, -50%);"]) {
    assert.ok(area.includes(line), line);
  }
  // 2.75rem is 44px. A control already 44px or more (chat's h-11) gets no extra area.
  assert.equal(2.75 * 16, 44);
  // Nothing about it applies outside the touch-screen rule.
  assert.equal(css.split(".tap-target").length - 1, 2);
});

test("the pop-up's X, a toast's Dismiss and the back link above a title have the tap area too", async () => {
  assert.match(code("src/components/ui/Modal.jsx"), /aria-label="Close"\s+className="tap-target /);
  const toast = await app.render(h(Toast, { onClose() {} }, "Saved"));
  assert.ok(/class="[^"]*\btap-target\b/.test(part(toast, "button", "")), "toast dismiss");
  const header = await app.render(h(PageHeader, { title: "Job", back: { to: "/jobs", label: "Jobs" } }));
  assert.ok(/class="[^"]*\btap-target\b/.test(part(header, "a", "Jobs")), "back link");
});

// ---- R-146: 16px text in boxes on phones, so an iPhone does not zoom in ----

test("field and field-sm are 16px below the md width, and the link boxes are no smaller", () => {
  const css = code("src/index.css");
  const rule = (name) => {
    const from = css.indexOf(`@utility ${name} {`);
    return css.slice(from, css.indexOf("\n}", from));
  };
  for (const name of ["field", "field-sm"]) {
    const classes = rule(name).split(/[\s;]+/);
    assert.ok(classes.includes("text-base"), name);
    assert.ok(classes.includes("md:text-sm"), name);
    // Nothing makes it smaller before md (sm: is 640px, narrower than a phone held sideways).
    assert.ok(!classes.some((c) => /^(sm:)?text-(xs|sm)$/.test(c)), name);
  }
  for (const file of ["src/components/CopyLink.jsx", "src/components/CalendarLinks.jsx"]) {
    assert.match(code(file), /className="field font-mono md:text-xs"/, file);
  }
  // Settings shows its form link in the shared CopyLink box (R-037).
  assert.match(code("src/pages/SettingsPage.jsx"), /<CopyLink url=\{settings\.url\}/);
});

// ---- R-148: the faintest text colour can be read ----

function luminance(hex) {
  const [r, g, b] = [1, 3, 5]
    .map((at) => parseInt(hex.slice(at, at + 2), 16) / 255)
    .map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
function contrast(a, b) {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (light + 0.05) / (dark + 0.05);
}

test("subtle text is 4.5:1 or better on the page, on cards and on the second surface, light and dark", () => {
  const css = code("src/index.css");
  const themes = { light: css.slice(css.indexOf(":root {"), css.indexOf(".dark {")), dark: css.slice(css.indexOf(".dark {")) };
  for (const [name, block] of Object.entries(themes)) {
    const token = (key) => block.match(new RegExp(`--${key}: (#[0-9a-f]{6});`))[1];
    const subtle = token("subtle");
    for (const behind of ["bg", "surface", "surface-2"]) {
      const ratio = contrast(subtle, token(behind));
      assert.ok(ratio >= 4.5, `${name}: subtle ${subtle} on ${behind} is ${ratio.toFixed(2)}:1`);
    }
    // Still fainter than muted text, so the two levels stay apart.
    assert.ok(contrast(subtle, token("surface")) < contrast(token("muted"), token("surface")), name);
  }
});

test("nothing uses the subtle text colour as a background", () => {
  assert.doesNotMatch(code("src/pages/SignupPage.jsx"), /bg-subtle/);
});
