import { useLayoutEffect, useRef, useState } from "react";
import { InfoIcon, SendIcon } from "../components/ui/Icons";
import { cx } from "../components/ui/styles";
import { CHAT_MAX, counterText, restoreDraft } from "../utils/chat";
import { chatDrafts } from "./chatStore";

// Where a message is typed. Give it the conversation id as its key.
// - The box grows to about five lines, then scrolls. Its text is 16px so an iPhone does
//   not zoom in.
// - enterSends (a computer): Enter sends and Shift+Enter makes a new line. Otherwise (a
//   phone) Enter makes a new line and the button sends.
// - What is typed is kept per conversation while the app is open (chatDrafts), and comes
//   back if the message could not be kept for sending. Nothing is cut off at the limit:
//   past 4000 characters the counter says by how much and Send waits.
// - canPost false: no box, only the reason (the server's own words when it gave any).
// - embedded: inside a card on a longer page (the Job chat card), not at the bottom of
//   the screen, so no room is left under it for the phone's home bar, and its bottom
//   corners are rounded like the card's (nothing around it cuts them off).
// onSend(body) resolves to { error }: error is a sentence when the message was not kept.
export function Composer({ conversationId, canPost = true, reason, enterSends = false, autoFocus = false, embedded = false, onSend }) {
  const [text, setText] = useState(() => chatDrafts.get(conversationId));
  const [error, setError] = useState("");
  const input = useRef(null);
  const latest = useRef(text);

  function keep(next) {
    latest.current = next;
    chatDrafts.set(conversationId, next);
    setText(next);
  }

  // Grow with the words, up to the height the CSS allows.
  useLayoutEffect(() => {
    const field = input.current;
    if (!field) return;
    field.style.height = "auto";
    field.style.height = `${field.scrollHeight + 2}px`;
  }, [text, canPost]);

  if (!canPost) {
    return (
      <div className={cx("border-t border-border bg-surface px-3 py-3", embedded ? "rounded-b-2xl" : "pb-[max(0.75rem,env(safe-area-inset-bottom))]")}>
        <p role="note" className="flex items-start gap-2 rounded-xl bg-surface-2 px-3 py-2.5 text-sm text-muted">
          <InfoIcon className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{reason || "You cannot send messages here."}</span>
        </p>
      </div>
    );
  }

  const body = text.trim();
  const over = body.length - CHAT_MAX;
  const counter = counterText(body.length);

  async function submit() {
    if (!body || over > 0) return;
    keep("");
    setError("");
    input.current?.focus();
    const result = await onSend(body);
    if (result?.error) {
      setError(result.error);
      keep(restoreDraft(body, latest.current));
    }
  }

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
      className={cx("border-t border-border bg-surface px-3 pt-2", embedded ? "rounded-b-2xl pb-2" : "pb-[max(0.5rem,env(safe-area-inset-bottom))]")}
    >
      {error && <p role="alert" className="mb-1.5 text-sm font-medium text-danger">{error}</p>}
      <div className="flex items-end gap-2">
        <textarea
          ref={input}
          aria-label="Message"
          placeholder="Message"
          rows={1}
          value={text}
          autoFocus={autoFocus}
          enterKeyHint={enterSends ? "send" : "enter"}
          onChange={(event) => keep(event.target.value)}
          onKeyDown={(event) => {
            if (event.key !== "Enter" || event.shiftKey || !enterSends || event.nativeEvent.isComposing) return;
            event.preventDefault();
            submit();
          }}
          className={cx(
            "block max-h-[8.75rem] min-h-11 w-full flex-1 resize-none overflow-y-auto rounded-2xl border border-border-strong bg-surface px-3.5 py-2.5 text-base leading-6 text-fg placeholder:text-subtle",
            "focus:border-primary focus:ring-4 focus:ring-ring focus:outline-none",
          )}
        />
        <button
          type="submit"
          aria-label="Send"
          title="Send"
          disabled={!body || over > 0}
          // Keep the keyboard open: pressing the button must not take focus from the box.
          onMouseDown={(event) => event.preventDefault()}
          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-brand text-primary-fg shadow-glow transition active:scale-95 disabled:opacity-55 disabled:shadow-none motion-reduce:transition-none"
        >
          <SendIcon className="h-5 w-5" />
        </button>
      </div>
      {counter && (
        <p aria-live="polite" className={cx("mt-1 text-right text-xs", over > 0 ? "font-medium text-danger" : "text-muted")}>
          {over > 0 ? `Too long by ${over}. ` : ""}
          {counter}
        </p>
      )}
    </form>
  );
}
