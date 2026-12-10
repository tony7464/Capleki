// A page that sent the person to another site (Stripe, QuickBooks) can be brought back by
// the Back button exactly as it was left: the button still disabled and reading
// "Opening…". The browser says so with a pageshow event whose persisted flag is set.
// onPageRestored calls fn each time that happens, so the page can make its buttons work
// again. Returns a function that stops listening. win: the window, passed in by tests.
export function onPageRestored(fn, win = window) {
  function onShow(event) {
    if (event.persisted) fn();
  }
  win.addEventListener("pageshow", onShow);
  return () => win.removeEventListener("pageshow", onShow);
}
