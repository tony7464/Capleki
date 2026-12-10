import assert from "node:assert/strict";
import { test } from "node:test";
import { readdirSync, readFileSync } from "node:fs";
import { addressNote, editedAddress, movedTo, proofLabel, publicationLine, publishedWhen, siteAddress, siteBase, waitingAddress } from "../src/site/siteHistory.js";

const moved = (redirect, status = 301) => ({ status, data: { error: "This website has moved.", redirect } });

test("a site that has moved sends the visitor to the same page at its new address", () => {
  assert.equal(movedTo(moved({ slug: "ann-windows", page: "", url: "https://example.com/site/ann-windows" })), "/site/ann-windows");
  assert.equal(movedTo(moved({ slug: "ann-windows", page: "about-us" })), "/site/ann-windows/about-us");
  // A page that could not be an address is left out, and the visitor lands on the home page.
  for (const page of ["../admin", "a/b", "About Us", "x".repeat(61), 5, null, undefined]) {
    assert.equal(movedTo(moved({ slug: "ann-windows", page })), "/site/ann-windows", String(page));
  }
});

test("any other failure, or an answer that names no site, is not a move", () => {
  assert.equal(movedTo({ status: 404, data: { error: "Not found" } }), null);
  assert.equal(movedTo(moved({ slug: "ann-windows", page: "" }, 404)), null);
  assert.equal(movedTo({ status: 301, data: {} }), null);
  assert.equal(movedTo({ status: 301 }), null);
  for (const slug of ["", "//evil.example.com", "https://evil.example.com", "Ann Co", "a/b", "-ann", null, 7]) {
    assert.equal(movedTo(moved({ slug, page: "" })), null, String(slug));
  }
  // The server could not be reached at all.
  assert.equal(movedTo(new Error("Failed to fetch")), null);
  assert.equal(movedTo(null), null);
});

test("an address waits for Publish only when it differs from the one the site has", () => {
  assert.equal(waitingAddress({ slug: "ann-co", draft_slug: "ann-windows" }), "ann-windows");
  assert.equal(waitingAddress({ slug: "ann-co", draft_slug: null }), null);
  assert.equal(waitingAddress({ slug: "ann-co" }), null);
  assert.equal(waitingAddress({ slug: "ann-co", draft_slug: "ann-co" }), null);
  assert.equal(waitingAddress(null), null);
  // The settings show the one that is waiting, so saving them again does not drop it.
  assert.equal(editedAddress({ slug: "ann-co", draft_slug: "ann-windows" }), "ann-windows");
  assert.equal(editedAddress({ slug: "ann-co", draft_slug: null }), "ann-co");
});

test("the note under the address says when a new one goes live", () => {
  const live = { slug: "ann-co", draft_slug: null, published: true };
  assert.equal(addressNote(live, "ann-co"), "");
  assert.match(addressNote(live, "ann-windows"), /goes live when you publish/);
  assert.match(addressNote(live, "ann-windows"), /\/site\/ann-co/);
  // Still waiting from an earlier save: the same note.
  const waiting = { ...live, draft_slug: "ann-windows" };
  assert.match(addressNote(waiting, "ann-windows"), /goes live when you publish/);
  // Typing the site's own address back drops the move.
  assert.match(addressNote(waiting, "ann-co"), /dropped/);
  // A site nobody has seen yet has no old address to speak of.
  assert.equal(addressNote({ ...live, published: false }, "ann-windows"), "The new address is used once you publish.");
});

test("a kept publish says how many pages it had, and who published it", () => {
  assert.equal(publicationLine({ page_count: 4, published_by: "Ann Owner" }), "4 pages · published by Ann Owner");
  assert.equal(publicationLine({ page_count: 1, published_by: "Ann Owner" }), "1 page · published by Ann Owner");
  // That person's account is gone.
  assert.equal(publicationLine({ page_count: 2, published_by: null }), "2 pages");
});

test("when a publish was made is shown in the reader's own words, or not at all", () => {
  const shown = publishedWhen("2026-12-01T15:30:00Z", "en-US");
  assert.match(shown, /2026/);
  assert.match(shown, /Dec/);
  assert.equal(publishedWhen("", "en-US"), "");
  assert.equal(publishedWhen(null, "en-US"), "");
  assert.equal(publishedWhen("not a date", "en-US"), "");
});

test("the address hint names the host the app is open on, never the old name", () => {
  assert.equal(siteAddress("capleki.com", "acme"), "capleki.com/site/acme");
  assert.equal(siteAddress("www.capleki.com", ""), "www.capleki.com/site/your-name");
  assert.equal(siteAddress("", "acme"), "capleki.com/site/acme");
  // The editor and its dialogs (moved to site/editor/).
  for (const file of ["../src/pages/WebsitePage.jsx", ...readdirSync(new URL("../src/site/editor/", import.meta.url)).map((name) => `../src/site/editor/${name}`)]) {
    assert.doesNotMatch(readFileSync(new URL(file, import.meta.url), "utf8"), /crewjobtrack/i, file);
  }
});

test("the DNS example uses the label the server's record has", () => {
  assert.equal(proofLabel("_capleki.www.acme.com", "www.acme.com"), "_capleki");
  assert.equal(proofLabel("_capleki.www.acme.co.uk", "www.acme.co.uk"), "_capleki");
  assert.equal(proofLabel("", ""), "_capleki");
});

test("Site settings shows the same app address as the rest of the editor (site.url)", () => {
  // Open on the old address, or on www, the hint still says where the site really is.
  assert.equal(siteBase({ url: "https://capleki.com/site/acme" }, "crewjobtrack.com"), "capleki.com");
  assert.equal(siteAddress(siteBase({ url: "https://capleki.com/site/acme" }, "www.capleki.com"), "acme-new"), "capleki.com/site/acme-new");
  assert.equal(siteBase({ url: "http://localhost:5173/site/acme" }, "x"), "localhost:5173");
  // Its own web address connected, or no address from the server: the one the app is on.
  assert.equal(siteBase({ url: "https://www.acme.com" }, "capleki.com"), "capleki.com");
  assert.equal(siteBase({}, "capleki.com"), "capleki.com");
  assert.equal(siteBase(null, "capleki.com"), "capleki.com");
  const page = readFileSync(new URL("../src/site/editor/SiteSettingsDialog.jsx", import.meta.url), "utf8");
  assert.match(page, /siteAddress\(siteBase\(site, window\.location\.host\), slug\)/);
});
