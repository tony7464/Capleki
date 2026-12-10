// Whether someone was signed in on this device last time, so a returning user is not
// shown the landing page while their session is checked. Storage can be off (private
// browsing): then everyone is treated as a new visitor.
//
// Saved under the app's name. Devices that last signed in before the rename have it under
// the old name, which is still read, and moved to the new one the next time it is saved.
const KEY = "capleki:signedIn";
const OLD_KEY = "cjt:signedIn";

export function wasSignedIn(storage = globalThis.localStorage) {
  try {
    return storage.getItem(KEY) === "1" || storage.getItem(OLD_KEY) === "1";
  } catch {
    return false;
  }
}

export function rememberSignedIn(signedIn, storage = globalThis.localStorage) {
  try {
    if (signedIn) storage.setItem(KEY, "1");
    else storage.removeItem(KEY);
    storage.removeItem(OLD_KEY);
  } catch {
    // Not remembered; the landing page then shows for a moment before the redirect.
  }
}
