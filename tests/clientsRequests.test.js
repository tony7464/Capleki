// Run with: npm test. Clients and requests review findings (R-019 to R-037): each rule as a
// plain function, and the parts that can be drawn here drawn by the real app on the server.
// Pages that load their data first cannot be drawn here, so they are checked by their source.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { createElement as h } from "react";
import { clientMatches, phoneMatchParts, phoneSearchDigits } from "../src/utils/clientSearch.js";
import {
  COPY_FAILED,
  LIST_PAGE_SIZE,
  convertMatches,
  copyText,
  fileNameFrom,
  lastPageWithRows,
  pageFromParams,
  saveBlob,
  withPage,
} from "../src/utils/clients.js";
import { MAX_IMPORT_BYTES, fileProblem, importSummary } from "../src/utils/importFile.js";
import { code, startVite, words } from "./ssr.js";

let app;
let ClientList;
let ClientForm;
let requestForm;

const OWNER = { user: { id: 1, role: "owner", business_name: "Boss Co", timezone: "America/Chicago" }, loading: false };

before(async () => {
  app = await startVite();
  ({ default: ClientList } = await app.load("/src/components/ClientList.jsx"));
  ({ default: ClientForm } = await app.load("/src/components/ClientForm.jsx"));
  requestForm = await app.load("/src/utils/requestForm.js");
});

after(async () => {
  await app?.close();
});

test("R-019: the bot trap has a made-up name no autofill knows, and is still sent as website", () => {
  const { TRAP_FIELD, EMPTY_REQUEST, requestBody } = requestForm;
  for (const known of ["website", "url", "company", "organization", "email", "name", "address", "phone", "fax", "homepage"]) {
    assert.ok(!TRAP_FIELD.name.toLowerCase().includes(known), known);
    assert.ok(!TRAP_FIELD.label.toLowerCase().includes(known), known);
  }
  const page = code("src/pages/PublicRequestPage.jsx");
  assert.match(page, /name=\{TRAP_FIELD\.name\}/);
  assert.doesNotMatch(page, /name="website"/);
  assert.equal(requestBody({ ...EMPTY_REQUEST, name: "Q", address: "A", service_type: "S" }, { windows: [], photos: [], formToken: "t" }).website, "");
});

test("R-020: a form that cannot load because of a limit says the server's wait, not the connection", () => {
  const { loadFailedWords } = requestForm;
  const limited = Object.assign(new Error("This business is getting a lot of requests right now. Try again in 12 minutes."), { status: 429 });
  assert.equal(loadFailedWords(limited), limited.message);
  assert.equal(loadFailedWords(new Error("Load failed")), "Check your connection and try again.");
  assert.equal(loadFailedWords(Object.assign(new Error("x"), { status: 500 })), "Check your connection and try again.");
  assert.match(code("src/pages/PublicRequestPage.jsx"), /<p>\{loadError\}<\/p>/);
});

test("R-021: files up to 8 MB can be imported", () => {
  assert.equal(MAX_IMPORT_BYTES, 8_000_000);
  assert.equal(fileProblem({ name: "clients.csv", size: 3_000_000 }), null);
  assert.equal(
    fileProblem({ name: "clients.csv", size: MAX_IMPORT_BYTES + 1 }),
    "This file is too large (over 8 MB). Split it into smaller files and import each one.",
  );
  assert.doesNotMatch(code("src/pages/ImportPage.jsx"), /over 1 MB/);
});

test("R-022: a refused convert offers the clients already there; other failures are errors", () => {
  const matches = [{ id: 3, name: "Quinn Lee" }];
  assert.deepEqual(convertMatches(Object.assign(new Error("x"), { status: 409, data: { matches } })), matches);
  assert.equal(convertMatches(Object.assign(new Error("x"), { status: 409, data: { errors: {} } })), null);
  assert.equal(convertMatches(Object.assign(new Error("x"), { status: 400, data: { matches } })), null);
  assert.equal(convertMatches(new Error("offline")), null);
  const page = code("src/pages/RequestDetail.jsx");
  assert.match(page, /convert\(\{ client_id: picked\.id \}\)/);
  assert.match(page, /convert\(\{ allow_duplicate: true \}\)/);
  assert.match(page, /Use this client/);
  // The add-anyway button has a short fixed label so a long name cannot push it off a phone screen;
  // the name is in a sentence that wraps.
  assert.match(page, />\s*Add as a new client\s*<\/Button>/);
  assert.doesNotMatch(page, /<Button[^>]*>\s*No, add \{request\.name\}/);
  assert.match(page, /className="min-w-0 break-words text-sm"/);
});

test("R-022 leftover: booking a visit has the same short add-anyway button as the request page", () => {
  const page = code("src/pages/NewVisitPage.jsx");
  assert.match(page, />\s*Add as a new client\s*<\/Button>/);
  assert.doesNotMatch(page, /<Button[^>]*>\s*No, add \{customer/);
  // The name goes in a sentence that wraps, and a long name in a match wraps too.
  assert.match(page, /<p className="mt-3 break-words text-sm">Not the same person\? Add \{customer\.name\.trim\(\) \|\| "them"\} as a new client\.<\/p>/);
  assert.match(page, /<div className="min-w-0 break-words text-sm">/);
});

test("R-023: only a search typed as a phone number is matched against phones", () => {
  const phoneOnly = { id: 1, name: "Phone Match", address: "2 Elm St", phone: "512-555-1450" };
  assert.equal(phoneSearchDigits("1450 Oak"), "");
  assert.equal(phoneSearchDigits("(512) 555-1450"), "5125551450");
  assert.equal(phoneSearchDigits("14"), "");
  assert.equal(clientMatches(phoneOnly, "1450 Oak"), false);
  assert.equal(clientMatches(phoneOnly, "555-1450"), true);
  assert.equal(clientMatches(phoneOnly, "1450"), true);
  assert.deepEqual(phoneMatchParts("512-555-1450", "1450 Oak"), [{ text: "512-555-1450", match: false }]);
});

test("R-025: Add a client opens the add form over the picker and picks the new client", async () => {
  const picker = code("src/components/ClientSearchPicker.jsx");
  assert.doesNotMatch(picker, /to="\/clients"/);
  assert.match(picker, /<Modal title="Add a client"/);
  assert.match(picker, /choose\(client\)/);
  // The pop-up's submit and Escape stay inside it, so the outer form is not sent or closed.
  assert.match(picker, /onSubmit=\{stopHere\} onCancel=\{stopHere\}/);
  // What was typed in the search starts the name.
  const html = await app.render(h(ClientForm, { startName: "Pat Doe", onSubmit() {}, submitLabel: "Add client" }), { auth: OWNER });
  assert.match(html, /name="name"[^>]*value="Pat Doe"|value="Pat Doe"[^>]*name="name"/);
});

test("R-026: saving a client says Saved. under the form until the next change", () => {
  const form = code("src/components/ClientForm.jsx");
  assert.match(form, /if \(initial\) setSaved\(true\)/);
  assert.match(form, /onInput=\{\(\) => setSaved\(false\)\}/);
  assert.match(form, /<Alert tone="success">Saved\.<\/Alert>/);
});

test("R-027: on phones the whole client card opens the client", async () => {
  const pat = { id: 4, name: "Pat Doe", phone: "512-555-0101", address: "1 Oak St", email: null, notes: null, archived: false };
  const html = await app.render(h(ClientList, { clients: [pat] }));
  const cards = html.slice(html.indexOf('<ul class="divide-y divide-border md:hidden">'));
  const card = cards.slice(0, cards.indexOf("</ul>"));
  assert.match(card, /<a class="-mx-4 -my-3.5 block[^"]*" href="\/clients\/4"/);
  assert.equal(words(card), "Pat Doe 512-555-0101 1 Oak St");
  // No phone or Maps link inside the card to hit by mistake.
  assert.doesNotMatch(card, /tel:|maps/i);
});

test("R-028 and R-029: the small buttons get the 44px tap area on touch screens", () => {
  // 8px in from the tile's edges, so the tile's overflow-hidden does not clip the 44px area
  // (it reaches 8px past the 28px button on each side).
  assert.match(code("src/components/PhotoPicker.jsx"), /className="tap-target absolute right-2 top-2 inline-flex h-7 w-7/);
  assert.match(code("src/pages/SettingsPage.jsx"), /aria-label=\{`Remove \$\{name\}`\}\s*className="tap-target/);
  // The request filter pills are the shared StatusFilter now (R-153), which has both.
  assert.match(code("src/pages/RequestsPage.jsx"), /<StatusFilter name="request-status"/);
  const pills = code("src/components/ui/StatusFilter.jsx");
  assert.match(pills, /pointer-coarse:min-h-11 pointer-coarse:px-4/);
  assert.match(pills, /pointer-coarse:gap-2/);
});

test("R-030: a client's page lists their requests, and their quotes and invoices for the owner", () => {
  const page = code("src/pages/ClientDetail.jsx");
  assert.match(page, /<PaperList title="Requests"/);
  assert.match(page, /\{owner && <PaperList title="Quotes"/);
  assert.match(page, /\{owner && <PaperList title="Invoices"/);
});

test("R-031: the import preview names the columns it does not read", () => {
  const one = importSummary({ kind: "clients", dry_run: true, rows: 1, new: 1, existing: 0, skipped_count: 0, unused_columns: ["gate code"] });
  assert.ok(one.lines.includes("This column is not read: gate code. To keep what is in it, put it in a Notes column."));
  const two = importSummary({ kind: "clients", dry_run: true, rows: 1, new: 1, existing: 0, skipped_count: 0, unused_columns: ["a", "b"] });
  assert.ok(two.lines.includes("These columns are not read: a, b. To keep what is in them, put it in a Notes column."));
  const none = importSummary({ kind: "clients", dry_run: true, rows: 1, new: 1, existing: 0, skipped_count: 0, unused_columns: [] });
  assert.ok(!none.lines.some((line) => line.includes("not read")));
});

test("R-032: one photo still has Open full size; Previous and Next only come with more", () => {
  const page = code("src/pages/RequestDetail.jsx");
  assert.match(page, /\{many && \(\s*<Button variant="secondary" onClick=\{\(\) => go\(-1\)\}>[\s\S]*?<\/Button>\s*\)\}\s*<a href=\{apiUrl\(photo\.url\)\}[^>]*>\s*Open full size/);
});

test("R-033: Clients and Requests ask for 50 a page and keep the page in the address", () => {
  assert.equal(LIST_PAGE_SIZE, 50);
  assert.equal(pageFromParams(new URLSearchParams("page=3&q=x")), 3);
  for (const bad of ["", "page=0", "page=-2", "page=two", "page=1.5"]) assert.equal(pageFromParams(new URLSearchParams(bad)), 1, bad);
  assert.equal(withPage(new URLSearchParams("q=oak"), 2).toString(), "q=oak&page=2");
  assert.equal(withPage(new URLSearchParams("q=oak&page=4"), 1).toString(), "q=oak");
  for (const path of ["src/pages/ClientsPage.jsx", "src/pages/RequestsPage.jsx"]) {
    const page = code(path);
    assert.match(page, /per_page: String\(LIST_PAGE_SIZE\)/, path);
    assert.match(page, /useUrlPage\(searchParams, setSearchParams\)/, path);
    // A new search or filter starts again at page 1.
    assert.match(page, /next\.delete\("page"\)/, path);
  }
});

test("R-033: a page past the end goes to the last page with rows in one step", () => {
  // ?page=40 of a 2-page list: straight to 2, not 39, 38, ...
  assert.equal(lastPageWithRows(40, 2), 2);
  // The last row on page 3 was deleted: back to 2.
  assert.equal(lastPageWithRows(3, 2), 2);
  // The list is now empty.
  assert.equal(lastPageWithRows(5, 0), 1);
  // No count from the server: one page back, as before.
  assert.equal(lastPageWithRows(4, undefined), 3);
  assert.match(code("src/hooks.js"), /stepBack\.current\(lastPageWithRows\(page, data\.pages\), \{ replace: true \}\)/);
});

test("R-034: a converted request no longer shows a greyed-out Convert button", () => {
  const page = code("src/pages/RequestDetail.jsx");
  assert.doesNotMatch(page, /This request already has a client/);
  assert.equal(page.match(/Convert to client/g).length, 1);
});

test("R-035: the optional fields on the request form say so", () => {
  const page = code("src/pages/PublicRequestPage.jsx");
  assert.match(page, /label=\{<Optional label="Other timing" \/>\}/);
  assert.match(page, /label=\{<Optional label="Notes" \/>\}/);
  assert.match(page, /\(optional\)/);
});

test("R-036: exports are fetched and saved, never opened as a page", () => {
  assert.equal(fileNameFrom('attachment; filename="clients.csv"', "x.csv"), "clients.csv");
  assert.equal(fileNameFrom("", "price_book.csv"), "price_book.csv");
  const made = [];
  let revoked = null;
  let later = null;
  const link = { click() { made.push("click"); }, remove() { made.push("remove"); } };
  const browser = {
    URL: { createObjectURL: () => "blob:1", revokeObjectURL: (url) => { revoked = url; } },
    document: { createElement: () => link, body: { appendChild: () => made.push("add") } },
    setTimeout: (fn) => { later = fn; },
  };
  saveBlob(new Blob(["a"]), "clients.csv", browser);
  assert.deepEqual(made, ["add", "click", "remove"]);
  assert.equal(link.href, "blob:1");
  assert.equal(link.download, "clients.csv");
  assert.equal(revoked, null);
  later();
  assert.equal(revoked, "blob:1");
  const page = code("src/pages/ImportPage.jsx");
  assert.doesNotMatch(page, /href=\{apiUrl\("\/api\/export/);
  assert.match(page, /<DownloadIcon \/>/);
});

test("R-037: a blocked clipboard says so, and Settings uses the shared link box", async () => {
  assert.equal(await copyText({ writeText: async () => {} }, "x"), "copied");
  assert.equal(await copyText({ writeText: async () => { throw new Error("blocked"); } }, "x"), "failed");
  assert.equal(await copyText(undefined, "x"), "failed");
  assert.equal(COPY_FAILED, "Could not copy. Select the link and copy it.");
  const settings = code("src/pages/SettingsPage.jsx");
  assert.match(settings, /<CopyLink url=\{settings\.url\} label="Request form link" openLabel="Open form" \/>/);
  assert.doesNotMatch(settings, /navigator\.clipboard/);
});
