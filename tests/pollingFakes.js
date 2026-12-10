// For tests: a pretend page, window and timers for createPoller (src/utils/polling.js).

// Something that takes listeners, as a document or window does. fire(type) calls them.
function fakeTarget(extra = {}) {
  const listeners = {};
  return {
    ...extra,
    listeners,
    addEventListener(type, handler) {
      (listeners[type] ||= []).push(handler);
    },
    removeEventListener(type, handler) {
      listeners[type] = (listeners[type] || []).filter((item) => item !== handler);
    },
    fire(type) {
      for (const handler of [...(listeners[type] || [])]) handler({ type });
    },
    count() {
      return Object.values(listeners).reduce((sum, list) => sum + list.length, 0);
    },
  };
}

// A page (showing unless hidden is true), a window, and timers that only run when told to.
// - hide() / show(): change doc.hidden and fire visibilitychange.
// - timers.running(): the timers set and not cleared. timers.tick(): run each once.
// - poller: the pieces to spread into createPoller.
export function fakeBrowser({ hidden = false } = {}) {
  const doc = fakeTarget({ hidden });
  const win = fakeTarget();
  const live = new Map();
  let nextId = 1;
  const timers = {
    made: 0,
    running: () => live.size,
    waits: () => [...live.values()].map((timer) => timer.ms),
    tick() {
      for (const timer of [...live.values()]) timer.run();
    },
  };
  function setTimer(run, ms) {
    const id = nextId++;
    timers.made += 1;
    live.set(id, { run, ms });
    return id;
  }
  function clearTimer(id) {
    live.delete(id);
  }
  function hide() {
    doc.hidden = true;
    doc.fire("visibilitychange");
  }
  function show() {
    doc.hidden = false;
    doc.fire("visibilitychange");
  }
  return { doc, win, timers, hide, show, poller: { doc, win, setTimer, clearTimer } };
}
