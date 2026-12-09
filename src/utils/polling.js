// Repeating checks that stop while nobody is looking. Nothing here touches the browser until
// a poller is started, and the page, window and timers can be swapped for fakes in tests.

// A poller: calls fn now, then every ms, but only while the page is on screen.
// - start(): begins. If the page is showing, fn runs at once (unless leading is false) and
//   the timer starts. Calling start twice does nothing the second time.
// - While the tab or the installed app is hidden there is no timer at all.
// - When the page shows again, or the connection comes back, fn runs at once and the timer
//   starts over, so the next call is a full ms later. There is never more than one timer.
// - now(): call fn right away and start the wait over. Does nothing while hidden or stopped:
//   coming back on screen calls fn anyway.
// - stop(): clears the timer and removes every listener. start() may be called again.
// - network: fn asks the server something. Then a timed call is skipped while the browser
//   says there is no connection at all (a request would only fail, and trying keeps the
//   phone's radio awake). The "online" event calls fn at once, as above. isOnline: for tests.
export function createPoller({
  fn,
  ms,
  leading = true,
  doc = document,
  win = window,
  setTimer = setInterval,
  clearTimer = clearInterval,
  network = false,
  isOnline = () => win.navigator?.onLine !== false,
}) {
  let started = false;
  let timer = null;

  function clear() {
    if (timer !== null) clearTimer(timer);
    timer = null;
  }

  function showing() {
    return !doc.hidden;
  }

  function tick() {
    if (network && !isOnline()) return;
    fn();
  }

  // Start the wait over, with one timer and only while showing.
  function restart() {
    clear();
    if (showing()) timer = setTimer(tick, ms);
  }

  function wake() {
    if (!started) return;
    if (showing()) fn();
    restart();
  }

  function start() {
    if (started) return;
    started = true;
    doc.addEventListener("visibilitychange", wake);
    win.addEventListener("online", wake);
    if (leading) wake();
    else restart();
  }

  function stop() {
    if (!started) return;
    started = false;
    clear();
    doc.removeEventListener("visibilitychange", wake);
    win.removeEventListener("online", wake);
  }

  return { start, stop, now: wake };
}
