import { useEffect, useRef, useState } from "react";
import { Avatar } from "../components/ui/Avatar";
import { Button } from "../components/ui/Button";
import { Spinner } from "../components/ui/Feedback";
import { AlertIcon, ClockIcon, MoreIcon } from "../components/ui/Icons";
import { cx } from "../components/ui/styles";
import { CHAT_MAX, canEditNow, clockTime, deleteAction, linkify, removalWords, serverWords } from "../utils/chat";
import { KIND_LABELS, photoSrc } from "../utils/jobPhotos";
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

// A line the app wrote: who joined, who left, a new name; on a job, what happened to it
// ("Sam is on the way", "Job marked complete"). Centred and quiet, with no name or menu.
function SystemLine({ message }) {
  return (
    <div className="px-4 py-1 text-center text-xs text-muted">
      <MessageBody body={message.body} />
    </div>
  );
}

// What stands where a deleted message was. Its words (or its photo) are never shown.
function Deleted({ message }) {
  return <span className="italic text-muted">{message.kind === "photo" ? "Photo deleted" : "Message deleted"}</span>;
}

function EditedMark({ message, className }) {
  if (!message.edited_at || message.deleted) return null;
  return <span className={cx("ml-1.5 text-xs", className)}>(edited)</span>;
}

// A photo added to the job: a small picture to tap, with its label (Before, After,
// Progress, Issue) on it and its caption under it. Tapping opens the same full-size viewer
// the job's Photos card uses. The caption is drawn as text only. onError(): the picture
// did not load (its address may have run out), so the thread can ask for a fresh one.
function PhotoBubble({ message, mine = false, onOpen, onError }) {
  const photo = message.photo;
  const label = KIND_LABELS[photo.kind] || "Photo";
  return (
    <div className={cx("flex min-w-0 max-w-full flex-col", mine ? "items-end" : "items-start")}>
      <button
        type="button"
        onClick={() => onOpen?.(photo.id)}
        aria-label={`Open ${label.toLowerCase()} photo${photo.caption ? `: ${photo.caption}` : ""}`}
        className="relative block h-40 w-40 max-w-full overflow-hidden rounded-2xl border border-border bg-surface-2 hover:opacity-90"
      >
        <img src={photoSrc(photo, "thumb")} alt="" loading="lazy" onError={onError} className="h-full w-full object-cover" />
        <span className="absolute bottom-1.5 left-1.5 rounded-full bg-black/70 px-2 py-0.5 text-xs font-medium text-white">
          {label}
        </span>
      </button>
      {photo.caption && (
        <p className="mt-1 max-w-64 whitespace-pre-wrap px-1 text-base text-fg [overflow-wrap:anywhere]">{photo.caption}</p>
      )}
    </div>
  );
}

// The box around a photo message: no bubble of its own, the picture is the bubble.
const PHOTO_BOX = "min-w-0 max-w-full";

const menuItem = "flex min-h-11 w-full items-center rounded-lg px-3 text-left text-base font-medium hover:bg-surface-2";

// A message with its small menu, when there is anything this person can do to it:
// - canEdit: "Edit" (onStartEdit opens the edit box).
// - removal: "delete" or "remove" (see deleteAction in utils/chat.js); either asks first.
// The menu opens from a 44px button beside the message, or by resting a finger on it.
// side: which side the message sits on ("right" for this person's own). The children are
// the message itself, drawn in a box with bubbleClass (and title, the time, on hover).
function MessageMenu({ message, canEdit = false, removal = null, side = "right", buttonRef, bubbleClass, title, onStartEdit, onDelete, children }) {
  const [menu, setMenu] = useState(null); // null | "menu" | "confirm"
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const wrap = useRef(null);
  const ownButton = useRef(null);
  const button = buttonRef || ownButton;
  const press = useRef(null);
  const pressAt = useRef(null);
  const has = canEdit || Boolean(removal);
  const words = removalWords(message, removal);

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
    if (!has || event.pointerType === "mouse") return;
    cancelPress();
    pressAt.current = { x: event.clientX, y: event.clientY };
    press.current = setTimeout(() => setMenu("menu"), LONG_PRESS_MS);
  }

  function movePress(event) {
    const from = pressAt.current;
    if (!press.current || !from) return;
    if (Math.hypot(event.clientX - from.x, event.clientY - from.y) > LONG_PRESS_DRIFT_PX) cancelPress();
  }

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

  const opener = has && (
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
  );
  const pop = cx("absolute top-full z-20 mt-1 rounded-xl border border-border bg-surface text-fg shadow-pop", side === "right" ? "right-0" : "left-0");

  return (
    <>
      <div ref={wrap} className="relative flex max-w-full items-center gap-0.5">
        {side === "right" && opener}
        <div
          title={title}
          onPointerDown={startPress}
          onPointerUp={cancelPress}
          onPointerMove={movePress}
          onPointerCancel={cancelPress}
          onPointerLeave={cancelPress}
          className={bubbleClass}
        >
          {children}
        </div>
        {side !== "right" && opener}
        {menu === "menu" && (
          <div role="menu" aria-label="Message options" className={cx(pop, "w-40 p-1")}>
            {canEdit && (
              <button
                type="button"
                role="menuitem"
                autoFocus
                className={menuItem}
                onClick={() => {
                  setMenu(null);
                  setError("");
                  onStartEdit();
                }}
              >
                Edit
              </button>
            )}
            {removal && (
              <button type="button" role="menuitem" autoFocus={!canEdit} className={cx(menuItem, "text-danger")} onClick={() => setMenu("confirm")}>
                {words.action}
              </button>
            )}
          </div>
        )}
        {menu === "confirm" && (
          <div role="alertdialog" aria-label={words.title} className={cx(pop, "w-64 p-3")}>
            <p className="text-sm font-medium">{words.title}</p>
            <p className="mt-0.5 text-xs text-muted">{words.detail}</p>
            <div className="mt-3 flex justify-end gap-2">
              <Button variant="ghost" className="h-11" onClick={closeMenu} disabled={busy}>Cancel</Button>
              <Button variant="danger" className="h-11" autoFocus onClick={remove} disabled={busy}>
                {busy ? words.busy : words.action}
              </Button>
            </div>
          </div>
        )}
      </div>
      {error && (
        <p role="alert" className={cx("mt-1 max-w-full text-xs font-medium text-danger", side === "right" && "text-right")}>{error}</p>
      )}
    </>
  );
}

// Someone else's message, on the left. first: the top of a run, where the name shows.
// It has a menu only where this person may remove it (see deleteAction).
function TheirMessage({ message, first, now, showNames, removeAny, onDelete, onOpenPhoto, onPhotoError }) {
  const person = message.author || { name: "Former teammate" };
  const removal = onDelete ? deleteAction(message, { now, removeAny }) : null;
  const photo = message.kind === "photo" && !message.deleted && message.photo;
  return (
    <div className={cx("flex items-end gap-2", removal ? "pr-2" : "pr-10", first ? "mt-3" : "mt-0.5")}>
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
        <MessageMenu
          message={message}
          removal={removal}
          side="left"
          title={clockTime(message.created_at)}
          bubbleClass={
            photo
              ? PHOTO_BOX
              : "inline-block min-w-0 max-w-full rounded-2xl rounded-bl-md border border-border bg-surface-2 px-3.5 py-2 text-base text-fg"
          }
          onDelete={onDelete}
        >
          {photo ? (
            <PhotoBubble message={message} onOpen={onOpenPhoto} onError={onPhotoError} />
          ) : (
            <>
              {message.deleted ? <Deleted message={message} /> : <MessageBody body={message.body} linkClass="link underline" />}
              <EditedMark message={message} className="text-muted" />
            </>
          )}
        </MessageMenu>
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

// This person's own message, on the right. While it can still be changed (15 minutes) it
// has a small menu, also opened by resting a finger on the message: Edit and Delete. A
// photo of theirs has Delete; in a job's conversation the owner and managers keep Remove
// on their own messages after the 15 minutes too.
function MyMessage({ message, first, now, removeAny, onEdit, onDelete, onOpenPhoto, onPhotoError }) {
  const [editing, setEditing] = useState(false);
  const button = useRef(null);
  const refocus = useRef(false);
  const editable = Boolean(onEdit) && canEditNow(message, now);
  const removal = onDelete ? deleteAction(message, { now, removeAny }) : null;
  const photo = message.kind === "photo" && !message.deleted && message.photo;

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
        <MessageMenu
          message={message}
          canEdit={editable}
          removal={removal}
          side="right"
          buttonRef={button}
          title={clockTime(message.created_at)}
          bubbleClass={
            photo
              ? PHOTO_BOX
              : cx(
                  "inline-block min-w-0 max-w-full rounded-2xl rounded-br-md px-3.5 py-2 text-base",
                  message.deleted ? "border border-border bg-surface-2" : "bg-primary text-primary-fg",
                )
          }
          onStartEdit={() => setEditing(true)}
          onDelete={onDelete}
        >
          {photo ? (
            <PhotoBubble message={message} mine onOpen={onOpenPhoto} onError={onPhotoError} />
          ) : (
            <>
              {message.deleted ? <Deleted message={message} /> : <MessageBody body={message.body} />}
              <EditedMark message={message} className="opacity-80" />
            </>
          )}
        </MessageMenu>
      )}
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
// reject with its error; without them (a support view) no message has a menu.
// removeAny: this person may remove anyone's message here (the owner and managers in a
// job's conversation), so those get a menu with Remove.
// onOpenPhoto(photoId): open a photo message's picture full size.
// onPhotoError(): a photo message's picture did not load.
export function ThreadMessages({ rows, now, showNames = true, removeAny = false, onEdit, onDelete, onRetry, onDiscard, onOpenPhoto, onPhotoError }) {
  return (
    <div className="flex flex-col px-3 pb-3">
      {rows.map((row) => {
        if (row.type === "day") return <DayDivider key={row.key} label={row.label} />;
        if (row.type === "system") return <SystemLine key={row.key} message={row.message} />;
        if (row.type === "pending") {
          return <PendingMessage key={row.key} item={row.item} first={row.first} held={row.held} onRetry={onRetry} onDiscard={onDiscard} />;
        }
        return row.message.mine ? (
          <MyMessage
            key={row.key}
            message={row.message}
            first={row.first}
            now={now}
            removeAny={removeAny}
            onEdit={onEdit}
            onDelete={onDelete}
            onOpenPhoto={onOpenPhoto}
            onPhotoError={onPhotoError}
          />
        ) : (
          <TheirMessage
            key={row.key}
            message={row.message}
            first={row.first}
            now={now}
            showNames={showNames}
            removeAny={removeAny}
            onDelete={onDelete}
            onOpenPhoto={onOpenPhoto}
            onPhotoError={onPhotoError}
          />
        );
      })}
    </div>
  );
}
