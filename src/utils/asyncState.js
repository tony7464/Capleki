// What useAsync (hooks.js) keeps for one page: the last answer, and the last failure, each
// with the path it was for. So a failure never outlives a later answer, and a page can tell
// an answer for the dates it shows now from the one before.

export const ASYNC_EMPTY = { key: null, data: null, error: null, errorKey: null, errorTry: 0 };

// An answer came in for path. It replaces what was there and clears any earlier failure.
export function asyncLoaded(path, data) {
  return { key: path, data, error: null, errorKey: null, errorTry: 0 };
}

// Asking for path failed. The last answer is kept (a page may still show it).
// attempt: the hook's reloadKey for this try, so a "Try again" in flight can be told from
// the failure still on screen.
export function asyncFailed(state, path, error, attempt = 0) {
  return { ...state, error, errorKey: path, errorTry: attempt };
}

// The page changed the data itself (the reply to a save, say): it is now the answer for path.
// update is the new value, or a function of the old one.
export function asyncEdited(state, path, update) {
  const data = typeof update === "function" ? update(state.data) : update;
  return { ...state, key: path, data };
}

// What the page gets while it wants path.
// - data: the last answer, also while another path loads, so a page can keep it on screen.
// - current: data is the answer for this path, not for an earlier one.
// - error: only a failure for this path. One from an earlier path is not shown.
// - loading: this path has no answer and no failure yet.
// - retrying: the failure shown is from an earlier try and a new one (attempt) is on its
//   way, so a "Try again" button can say so and wait.
export function asyncView(state, path, attempt = 0) {
  const current = state.key === path;
  const error = state.errorKey === path ? state.error : null;
  const retrying = error !== null && (state.errorTry || 0) !== attempt;
  return { data: state.data, current, error, loading: !current && error === null, retrying };
}
