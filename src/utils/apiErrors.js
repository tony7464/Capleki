// The words a person reads when the server refuses something or cannot be reached.
// Used by api.js for every request, so every form and screen gets the same wording.

// Shown when the request never got an answer (no signal, or the server is down).
// The browser's own words for this are "Load failed" or "Failed to fetch".
export const NO_CONNECTION = "No connection. Check your signal and try again.";

const FORBIDDEN = "You do not have access to this. Ask the business owner if you need it.";

// Field names that do not read well once the underscores are taken out.
const LABELS = {
  postal_code: "ZIP code",
  q: "Search",
  price_cents: "Price",
  unit_price_cents: "Unit price",
  tax_rate_bp: "Tax rate",
  _schema: "",
};

// "clock_out" -> "Clock out", "client_id" -> "Client".
export function fieldLabel(field) {
  const key = String(field);
  if (Object.hasOwn(LABELS, key)) return LABELS[key];
  // A row number in a list (such as the second line of a quote) is not a name.
  if (/^\d+$/.test(key)) return "";
  const words = key.replace(/_ids?$/, "").replace(/_/g, " ").trim();
  return words ? words[0].toUpperCase() + words.slice(1) : "";
}

// Short messages that do not say what they are about ("Must be after clock in.").
// These are the only ones that still get the field's name in front.
const REQUIRED = /^(Missing data for required field|Field may not be null)\.?$/;
const CONTINUES = /^(Must|Is|Cannot be|Can not be|May not be|Should be) /;
const NEEDS_NAME = /^(Not a valid|Shorter than|Longer than|Length must|Invalid|Unknown field|Required|Give a|Between)/;

function sentence(label, message) {
  if (!label) return message;
  if (REQUIRED.test(message)) return `${label} is required.`;
  // "Price" + "Must be 0 or more." reads as one sentence: "Price must be 0 or more."
  if (CONTINUES.test(message)) return `${label} ${message[0].toLowerCase()}${message.slice(1)}`;
  if (NEEDS_NAME.test(message)) return `${label}: ${message}`;
  // A full sentence ("This client is archived.") stands on its own.
  return message;
}

// Every message in the server's errors, in order. Errors can be nested one level per
// list or group ({ lines: { 0: { description: ["..."] } } }); the nearest real name is used.
function sentences(errors, label = "") {
  if (typeof errors === "string") return [sentence(label, errors)];
  if (Array.isArray(errors)) return errors.flatMap((item) => sentences(item, label));
  if (errors && typeof errors === "object") {
    return Object.entries(errors).flatMap(([field, inner]) => sentences(inner, fieldLabel(field) || label));
  }
  return [];
}

// The server's errors as plain sentences, without its field names.
// Each ends with a full stop, so two refusals at once do not run together
// ("Email already taken. Username already taken.").
export function errorText(errors) {
  const all = sentences(errors).map((text) => String(text).trim()).filter(Boolean);
  if (all.length < 2) return all.join("");
  return all.map((text) => (/[.!?…:]$/.test(text) ? text : `${text}.`)).join(" ");
}

// The message for a refused request. data is the parsed answer, status its HTTP status.
export function messageFrom(data, status, retryAfter) {
  // 429: too many attempts (logins, forms, reminders, "on my way"). Show the server's message as written.
  if (status === 429) {
    const limited = data.errors && Object.values(data.errors).flat();
    if (limited?.length) return limited.join(" ");
    return retryAfter
      ? `Too many attempts. Try again in ${retryAfter} ${retryAfter === 1 ? "second" : "seconds"}.`
      : "Too many attempts. Wait a minute and try again.";
  }
  // The owner has not verified their email yet: only the server's sentence about that.
  if (status === 403 && data.code === "email_unverified" && data.errors?.email) {
    return [].concat(data.errors.email).join(" ");
  }
  // A bare 403 has no useful detail; specific 403s (such as the job status rule) keep theirs.
  const auth = data.errors?.auth;
  if (status === 403 && (!auth || (auth.length === 1 && auth[0] === "Forbidden"))) return FORBIDDEN;
  if (data.errors) {
    const text = errorText(data.errors);
    if (text) return text;
  }
  return data.error || "Something went wrong";
}

// A request that got no answer at all. The error keeps no status, which is how the rest of
// the app tells "offline" from "the server said no". A request stopped on purpose
// (an upload given up on) is passed through as it is.
export function noAnswer(error) {
  if (error?.name === "AbortError") return error;
  return new Error(NO_CONNECTION, { cause: error });
}
