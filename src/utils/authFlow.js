// The small rules of signing up, logging in and logging out, as plain functions the
// pages share, so every page says the same thing and the rules can be tested.

// --- Where to go after logging in -------------------------------------------

// Pages that are themselves about logging in: never a place to come back to.
const AUTH_PAGES = ["/login", "/signup", "/forgot-password", "/reset-password"];

// A page of this app, written as a path ("/jobs/12?tab=notes"), and not an auth page.
// Anything else (another site, "//host", a missing value) is not followed.
export function isReturnPath(path) {
  if (typeof path !== "string" || !path.startsWith("/") || path.startsWith("//") || path.includes("\\")) return false;
  const page = path.split(/[?#]/)[0];
  return !AUTH_PAGES.some((auth) => page === auth || page.startsWith(`${auth}/`));
}

// What a signed-in page hands to /login when nobody is signed in.
// - location: the page that was asked for. signedOut: why nobody is signed in, when known:
//   "ended" (the server ended the session) or "chose" (they tapped Log out).
// Someone who logged out on purpose gets a plain login page: no "you were logged out",
// and the next person to log in here starts at their own home page.
export function loginState(location, signedOut) {
  if (signedOut === "chose") return {};
  const from = `${location?.pathname || ""}${location?.search || ""}${location?.hash || ""}`;
  const state = isReturnPath(from) ? { from } : {};
  if (signedOut === "ended") state.ended = true;
  return state;
}

// Where a person lands once logged in: the page they were after, else their home page.
export function pathAfterLogin(state, home) {
  return isReturnPath(state?.from) ? state.from : home;
}

export const SESSION_ENDED = "You were logged out. Log in again to continue.";

// The login page's notice for someone whose session the server ended.
export function sessionEndedNotice(state) {
  return state?.ended ? SESSION_ENDED : "";
}

// Account, Join another company, with the company code filled in: where a join link
// takes someone who already has an account.
export function joinWithCodePath(code) {
  return `/account?code=${encodeURIComponent(String(code || "").trim())}#companies`;
}

// --- Passwords ---------------------------------------------------------------

// One sentence wherever a password is typed twice (sign-up, invite, reset, Account).
export const PASSWORD_MISMATCH = "The passwords do not match.";

export function passwordsMatch(password, again) {
  return String(password ?? "") === String(again ?? "");
}

// --- The Request sent page ---------------------------------------------------

// What to say about the "confirm your email" link after asking to join. result is the
// server's send result ({ email, email_delivery }); only "queued" through Resend is a
// real email, so anything else does not claim one was sent.
export function confirmEmailLine(result, email) {
  if (result?.email === "queued" && result?.email_delivery === "resend") {
    return `We also emailed ${email || "you"} a link to confirm your email address.`;
  }
  return "We could not email you a link to confirm your address. You can send it again from your Account page once you are approved.";
}

// --- The Email verified page -------------------------------------------------

// Only an owner is told about adding work: crew never see quotes or invoices, and a
// reader who is not logged in may be either.
export function verifiedText(user, email) {
  const confirmed = email ? `${email} is confirmed.` : "Thanks for confirming.";
  return user?.role === "owner" ? `${confirmed} You can now add clients, jobs, quotes, and invoices.` : confirmed;
}

// Anyone signed in with an unverified email can send themselves a new link right there.
export function canResendHere(user) {
  return Boolean(user && user.email && !user.email_verified);
}

export const EXPIRED_LINK_HELP = "Log in to send yourself a new one. Resend is on your Account page.";

// --- Changing the email on the Account page -----------------------------------

function ownsACompany(user) {
  return user?.role === "owner" || (user?.companies || []).some((company) => company.role === "owner");
}

// What to say under the Email field before saving, and whether saving is held back.
// - user: who is signed in. typed: what is in the field now.
// Gives null when there is nothing to warn about, else { tone, text, blocked }.
export function emailChangeNote(user, typed) {
  const next = String(typed || "").trim().toLowerCase();
  const current = String(user?.email || "").toLowerCase();
  if (next === current) return null;
  const owner = ownsACompany(user);
  if (!next) {
    if (owner) {
      return {
        tone: "warning",
        blocked: true,
        text: "An owner needs an email to log in and to reset a password. Type a new one to change it.",
      };
    }
    return {
      tone: "warning",
      blocked: false,
      text: `Without an email you log in with your username${user?.username ? `, ${user.username}` : ""}, and you cannot reset your password yourself. Your employer would have to set a new one.`,
    };
  }
  if (owner && current) {
    return {
      tone: "info",
      blocked: false,
      text: "The new email becomes your login right away. Adding clients, jobs, quotes, and invoices is paused until you open the link we send to it, so check the spelling.",
    };
  }
  return null;
}

// --- Logging out ---------------------------------------------------------------

// Logging out needs the server. When it could not be reached the person is still signed
// in, and has to be told: on a shared phone they would walk away thinking they were not.
export function logoutProblem(error) {
  if (!error) return "";
  return error.status
    ? "Could not log out. You are still logged in. Try again."
    : "No connection. You are still logged in. Try again when you have signal.";
}

// One press of Log out, for useLogout (components/useLogout.js). The button is made to work
// again on every way out: the top bar stays on screen across a log out and the next log in,
// so a button left busy would stay disabled for the next person.
// - logout: the session's logout; it throws when the server could not be reached.
// - mayLeave: asks "Leave without saving?" when an editor holds unsaved edits.
// Answers whether the person is now logged out.
export async function runLogout({ logout, mayLeave, setBusy, setProblem, navigate }) {
  if (!(await mayLeave())) return false;
  setBusy(true);
  setProblem("");
  try {
    await logout();
  } catch (error) {
    setProblem(logoutProblem(error));
    return false;
  } finally {
    setBusy(false);
  }
  navigate("/login");
  return true;
}

// --- An invite for an account that cannot log in yet ---------------------------

// Added after the server's own sentence when the invited account is still waiting for
// another company to approve it, so the person knows what to do next.
export function pendingInviteHelp(business) {
  return `You cannot accept this invite until then. Ask ${business || "the business"} to invite a different email of yours, or wait to be approved.`;
}
