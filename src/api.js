import { apiOriginForHost, joinApiBase, pageHostname } from "./utils/apiBase";
import { messageFrom, noAnswer } from "./utils/apiErrors";
import { siteHost } from "./utils/siteHost";

// VITE_API_BASE is baked in at build time (https://api.crewjobtrack.com in
// production). At runtime, capleki.com and www.capleki.com call
// https://api.capleki.com instead, so the Lax session cookie stays same-site.
// Empty VITE_API_BASE keeps relative /api paths, for the Vite proxy and the
// Flask-served app. On a business's own web address the API is on that same
// address (see utils/siteHost.js).
export function currentApiBase() {
  if (siteHost()) return "";
  return apiOriginForHost(pageHostname(), import.meta.env.VITE_API_BASE || "");
}

// The URL for an API path ("/api/..."), on the current API origin when it is set.
// Use it for API URLs the browser loads directly, such as <img src>.
export function apiUrl(path) {
  return joinApiBase(currentApiBase(), path);
}

function retryAfterSeconds(response) {
  const seconds = Number.parseInt(response.headers.get("Retry-After") || "", 10);
  return Number.isFinite(seconds) && seconds > 0 ? seconds : null;
}

let onUnauthorized = () => {};
let onForbidden = () => {};

// 401: the session ended (logged out, deactivated, or password changed elsewhere).
export function setOnUnauthorized(handler) {
  onUnauthorized = handler;
}

// 403: still logged in but not allowed, often because the owner just changed this
// person's access. The handler re-checks the session so the menu catches up.
export function setOnForbidden(handler) {
  onForbidden = handler;
}

// A request that got no answer says so in plain words, not the browser's "Load failed"
// or "Failed to fetch". The error still has no status (see noAnswer).
function unanswered(error) {
  throw noAnswer(error);
}

// headers: extra request headers, such as the If-Match of a website save.
// signal: an AbortSignal, to stop the request (a photo upload given up on, say).
export async function api(path, { method = "GET", body, skipAuth = false, headers, signal } = {}) {
  // Every write says it is JSON, even with no body: the API refuses other writes
  // with 415 (a CSRF guard; see server/app.py).
  const write = method !== "GET" && method !== "HEAD";
  const response = await fetch(apiUrl(path), {
    method,
    credentials: "include",
    headers: write || body ? { "Content-Type": "application/json", ...headers } : headers,
    body: body ? JSON.stringify(body) : undefined,
    signal,
  }).catch(unanswered);
  return handleResponse(response, skipAuth);
}

// POST a FormData body as multipart/form-data, such as one job photo. The browser
// sets the Content-Type (with its boundary); the API accepts multipart writes.
export async function apiUpload(path, formData, { method = "POST", signal } = {}) {
  const response = await fetch(apiUrl(path), { method, credentials: "include", body: formData, signal }).catch(unanswered);
  return handleResponse(response, false);
}

// GET a file the API sends as a download (a CSV export): { blob, filename }. A refusal (an
// expired session, say) throws like api() does, so the page can say so and stay where it is.
export async function apiDownload(path) {
  const response = await fetch(apiUrl(path), { credentials: "include" }).catch(unanswered);
  if (!response.ok) return handleResponse(response, false);
  return { blob: await response.blob(), filename: response.headers.get("Content-Disposition") || "" };
}

async function handleResponse(response, skipAuth) {
  if (response.status === 204) return null;

  const data = await response.json().catch(() => ({}));
  if (response.status === 401 && !skipAuth) onUnauthorized();
  if (response.status === 403 && !skipAuth) onForbidden();
  if (!response.ok) {
    const retryAfter = response.status === 429 ? retryAfterSeconds(response) : null;
    const error = new Error(messageFrom(data, response.status, retryAfter));
    error.status = response.status;
    // The parsed body, so forms can show each field's errors next to the field.
    error.data = data;
    // Seconds until another attempt is allowed (429 only).
    if (retryAfter) error.retryAfter = retryAfter;
    throw error;
  }
  return data;
}

// per_page 50 is the API maximum, so a short list is one request.
export async function fetchAll(path) {
  const first = await api(`${path}?per_page=50`);
  const items = [...first.items];
  for (let page = 2; page <= first.pages; page += 1) {
    const next = await api(`${path}?per_page=50&page=${page}`);
    items.push(...next.items);
  }
  return items;
}
