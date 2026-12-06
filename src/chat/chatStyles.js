// Class names shared by the chat screens.

// A text box in chat. Like the app's "field", but its text is 16px at every width, so an
// iPhone never zooms in when it is tapped (also held sideways).
export const chatField =
  "block w-full rounded-lg border border-border-strong bg-surface px-3 py-2.5 text-base text-fg shadow-card " +
  "placeholder:text-subtle focus:border-primary focus:ring-4 focus:ring-ring focus:outline-none";

// A round button holding only an icon, 44px across.
export const chatIconButton =
  "flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-muted hover:bg-surface-2 hover:text-fg";
