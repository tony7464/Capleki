import { useEffect, useRef, useState } from "react";
import { Avatar } from "../components/ui/Avatar";
import { Button } from "../components/ui/Button";
import { Spinner } from "../components/ui/Feedback";
import { AlertIcon, ClockIcon, MoreIcon } from "../components/ui/Icons";
import { cx } from "../components/ui/styles";
import { CHAT_MAX, canEditNow, clockTime, linkify, serverWords } from "../utils/chat";
import { chatField } from "./chatStyles";
import { useDismiss } from "./useThread";

// How long a finger rests on a message before its menu opens, and how far it may drift
// meanwhile (further than that is a scroll, not a press).
const LONG_PRESS_MS = 500;
const LONG_PRESS_DRIFT_PX = 10;

// A message's words. They are only ever drawn as text: web addresses (http and https only)
// become links that open in a new tab, and nothing in a message is treated as HTML.
export function MessageBody({ body, linkClass = "underline underline-offset-2" }) {
  return (
    <span className="whitespace-pre-wrap [overflow-wrap:anywhere]">
      {linkify(body).map((part, index) =>
        part.type === "link" ? (
          <a key={index} href={part.href} target="_blank" rel="noopener noreferrer" className={linkClass}>
            {part.text}
          </a>
        ) : (
          <span key={index}>{part.text}</span>
        ),
      )}
    </span>
  );
}

// The line between two days.
function DayDivider({ label }) {
  return (
    <div className="flex items-center gap-3 py-2" role="separator" aria-label={label}>
      <span className="h-px flex-1 bg-border" />
      <span className="text-xs font-medium text-muted">{label}</span>
      <span className="h-px flex-1 bg-border" />
    </div>
  );
}

// A line the app wrote: who joined, who left, a new name.
function SystemLine({ message }) {
  return (
    <div className="px-4 py-1 text-center text-xs text-muted">
      <MessageBody body={message.body} />
    </div>
  );
}

const DELETED = <span className="italic text-muted">Message deleted</span>;

function EditedMark({ message, className }) {
  if (!message.edited_at || message.deleted) return null;
  return <span className={cx("ml-1.5 text-xs", className)}>(edited)</span>;
}

// Someone else's message, on the left. first: the top of a run, where the name shows.
function TheirMessage({ message, first, showNames }) {
  const person = message.author || { name: "Former teammate" };
  return (
    <div className={cx("flex items-end gap-2 pr-10", first ? "mt-3" : "mt-0.5")}>
      <span className="w-8 shrink-0 self-start">{first && <Avatar person={person} size="md" className="mt-5" />}</span>
      <div className="min-w-0 max-w-full">
        {first && (
          <p className="mb-0.5 px-1 text-xs text-muted">
            {showNames && <span className="font-semibold text-fg">{person.name}</span>}
            {showNames && " "}
            <time dateTime={message.created_at}>{clockTime(message.created_at)}</time>
          </p>
        )}
        {!first && <span className="sr-only">{`${person.name}: `}</span>}
        <div
          title={clockTime(message.created_at)}
          className="inline-block max-w-full rounded-2xl rounded-bl-md border border-border bg-surface-2 px-3.5 py-2 text-base text-fg"
        >
          {message.deleted ? DELETED : <MessageBody body={message.body} linkClass="link underline" />}
          <EditedMark message={message} className="text-muted" />
        </div>
      </div>
    </div>
  );
}

// Change the words of a message in place.
function EditForm({ message, onSave, onCancel }) {
  const [text, setText] = useState(message.body || "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const input = useRef(null);
  useEffect(() => {
    const field = input.current;
    field.focus();
    field.setSelectionRange(field.value.length, field.value.length);
  }, []);
  const body = text.trim();

  async function save(event) {
    event.preventDefault();
    if (!body || body.length > CHAT_MAX) return;
    if (body === message.body) {
      onCancel();
      return;
    }
    setBusy(true);
    setError("");
    try {
      await onSave(message, body);
      onCancel();
    } catch (err) {
      setError(serverWords(err));
      setBusy(false);
    }
  }

  return (
    <form onSubmit={save} className="w-full space-y-2 rounded-2xl border border-border-strong bg-surface p-2 shadow-card">
      <textarea
        ref={input}
        aria-label="Edit your message"
        value={text}
        rows={3}
        onChange={(event) => setText(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Escape") {
            event.stopPropagation();
            onCancel();
          }
        }}
        className={cx(chatField, "max-h-40 min-h-20 resize-none")}
      />
      {body.length > CHAT_MAX && <p className="text-xs font-medium text-danger">Too long by {body.length - CHAT_MAX}.</p>}
      {error && <p role="alert" className="text-sm font-medium text-danger">{error}</p>}
      <div className="flex justify-end gap-2">
        <Button variant="ghost" className="h-11" onClick={onCancel} disabled={busy}>Cancel</Button>
        <Button type="submit" className="h-11" disabled={busy || !body || body.length > CHAT_MAX}>
          {busy ? "Saving…" : "Save"}
        </Button>
      </div>
    </form>
  );
}

const menuItem = "flex min-h-11 w-full items-center rounded-lg px-3 text-left text-base font-medium hover:bg-surface-2";

// This person's own message, on the right. While it can still be changed (15 minutes) it
// has a small menu, also opened by resting a finger on the message: Edit and Delete.
function MyMessage({ message, first, now, onEdit, onDelete }) {
  const [menu, setMenu] = useState(null); // null | "menu" | "confirm"
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const wrap = useRef(null);
  const button = useRef(null);
  const press = useRef(null);
  const pressAt = useRef(null);
  const refocus = useRef(false);
  const editable = Boolean(onEdit) && canEditNow(message, now);

  function closeMenu() {
    setMenu(null);
    button.current?.focus();
  }
  useDismiss(menu !== null, wrap, closeMenu);

  function cancelPress() {
    clearTimeout(press.current);
    press.current = null;
  }

  function startPress(event) {
    if (!editable || event.pointerType === "mouse") return;
    cancelPress();
    pressAt.current = { x: event.clientX, y: event.clientY };
    press.current = setTimeout(() => setMenu("menu"), LONG_PRESS_MS);
  }

  function movePress(event) {
    const from = pressAt.current;
    if (!press.current || !from) return;
    if (Math.hypot(event.clientX - from.x, event.clientY - from.y) > LONG_PRESS_DRIFT_PX) cancelPress();
  }

  // When the edit box closes, focus goes back to the message's menu button.
  function closeEdit() {
    setEditing(false);
    refocus.current = true;
  }
  useEffect(() => {
    if (editing || !refocus.current) return;
    refocus.current = false;
    button.current?.focus();
  }, [editing]);

  async function remove() {
    setBusy(true);
    setError("");
    try {
      await onDelete(message);
      setMenu(null);
    } catch (err) {
      setError(serverWords(err));
      setMenu(null);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className={cx("flex flex-col items-end pl-10", first ? "mt-3" : "mt-0.5")}>
      {first && (
        <p className="mb-0.5 px-1 text-xs text-muted">
          <span className="sr-only">You, </span>
          <time dateTime={message.created_at}>{clockTime(message.created_at)}</time>
        </p>
      )}
      {editing ? (
        <EditForm message={message} onSave={onEdit} onCancel={closeEdit} />
      ) : (
        <div ref={wrap} className="relative flex max-w-full items-center gap-0.5">
          {editable && (
            <button
              ref={button}
              type="button"
              aria-label="Message options"
              aria-haspopup="menu"
              aria-expanded={menu !== null}
              onClick={() => setMenu(menu ? null : "menu")}
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-muted hover:bg-surface-2 hover:text-fg"
            >
              <MoreIcon className="h-5 w-5" />
            </button>
          )}
          <div
            title={clockTime(message.created_at)}
            onPointerDown={startPress}
            onPointerUp={cancelPress}
            onPointerMove={movePress}
            onPointerCancel={cancelPress}
            onPointerLeave={cancelPress}
            className={cx(
              "inline-block min-w-0 max-w-full rounded-2xl rounded-br-md px-3.5 py-2 text-base",
              message.deleted ? "border border-border bg-surface-2" : "bg-primary text-primary-fg",
            )}
          >
            {message.deleted ? DELETED : <MessageBody body={message.body} />}
            <EditedMark message={message} className="opacity-80" />
          </div>
          {menu === "menu" && (
            <div role="menu" aria-label="Message options" className="absolute right-0 top-full z-20 mt-1 w-40 rounded-xl border border-border bg-surface p-1 text-fg shadow-pop">
              <button
                type="button"
                role="menuitem"
                autoFocus
                className={menuItem}
                onClick={() => {
                  setMenu(null);
                  setError("");
                  setEditing(true);
                }}
              >
                Edit
              </button>
              <button type="button" role="menuitem" className={cx(menuItem, "text-danger")} onClick={() => setMenu("confirm")}>
                Delete
              </button>
            </div>
          )}
          {menu === "confirm" && (
            <div role="alertdialog" aria-label="Delete this message?" className="absolute right-0 top-full z-20 mt-1 w-64 rounded-xl border border-border bg-surface p-3 text-fg shadow-pop">
              <p className="text-sm font-medium">Delete this message?</p>
              <p className="mt-0.5 text-xs text-muted">Everyone in the conversation will see that a message was deleted.</p>
              <div className="mt-3 flex justify-end gap-2">
                <Button variant="ghost" className="h-11" onClick={closeMenu} disabled={busy}>Cancel</Button>
                <Button variant="danger" className="h-11" autoFocus onClick={remove} disabled={busy}>
                  {busy ? "Deleting…" : "Delete"}
                </Button>
              </div>
            </div>
          )}
        </div>
      )}
      {error && <p role="alert" className="mt-1 max-w-full text-right text-xs font-medium text-danger">{error}</p>}
    </div>
  );
}

// What an unsent message says about itself. held: it waits behind one that was refused.
function pendingWords(item, held) {
  if (item.state === "failed") return item.error || "This could not be sent.";
  if (held) return "Waiting for the message above. Retry or delete that one first.";
  if (item.state === "waiting" && item.tries > 0) return "Not sent yet. Trying again.";
  return "Sending";
}

// Something typed here that is not on the server yet: shown at once, with its state.
// A refused one says why, with Retry and Delete. Messages go out in order, so one behind a
// refused message (held) says it is waiting for that one, with no spinner: nothing is
// being sent.
function PendingMessage({ item, first, held = false, onRetry, onDiscard }) {
  const failed = item.state === "failed";
  return (
    <div className={cx("flex flex-col items-end pl-10", first ? "mt-3" : "mt-0.5")}>
      <div
        className={cx(
          "inline-block max-w-full rounded-2xl rounded-br-md px-3.5 py-2 text-base",
          failed ? "border border-danger/45 bg-danger-soft text-danger-soft-fg" : "bg-primary text-primary-fg opacity-70",
        )}
      >
        <MessageBody body={item.payload?.body} />
      </div>
      <p
        role={failed ? "alert" : undefined}
        className={cx("mt-1 flex max-w-full items-center gap-1.5 px-1 text-xs", failed ? "font-medium text-danger" : "text-muted")}
      >
        {failed ? (
          <AlertIcon className="h-3.5 w-3.5 shrink-0" />
        ) : held ? (
          <ClockIcon className="h-3.5 w-3.5 shrink-0" />
        ) : (
          <Spinner className="h-3 w-3 shrink-0 motion-reduce:animate-none" />
        )}
        <span>{failed ? `Not sent. ${pendingWords(item)}` : pendingWords(item, held)}</span>
      </p>
      {failed && (
        <div className="mt-1 flex gap-2">
          <Button variant="secondary" className="h-11" onClick={() => onRetry(item.id)}>Retry</Button>
          <Button variant="ghost" className="h-11" onClick={() => onDiscard(item.id)}>Delete</Button>
        </div>
      )}
    </div>
  );
}

// A thread's rows (see threadRows in utils/chat.js), drawn top to bottom.
// showNames: put each person's name over their messages (not needed in a direct conversation).
// onEdit(message, body) and onDelete(message) resolve when the server has done it and
// reject with its error; without them (a support view) own messages have no menu.
export function ThreadMessages({ rows, now, showNames = true, onEdit, onDelete, onRetry, onDiscard }) {
  return (
    <div className="flex flex-col px-3 pb-3">
      {rows.map((row) => {
        if (row.type === "day") return <DayDivider key={row.key} label={row.label} />;
        if (row.type === "system") return <SystemLine key={row.key} message={row.message} />;
        if (row.type === "pending") {
          return <PendingMessage key={row.key} item={row.item} first={row.first} held={row.held} onRetry={onRetry} onDiscard={onDiscard} />;
        }
        return row.message.mine ? (
          <MyMessage key={row.key} message={row.message} first={row.first} now={now} onEdit={onEdit} onDelete={onDelete} />
        ) : (
          <TheirMessage key={row.key} message={row.message} first={row.first} showNames={showNames} />
        );
      })}
    </div>
  );
}
