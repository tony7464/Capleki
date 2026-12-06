import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../api";
import { Avatar } from "../components/ui/Avatar";
import { Button } from "../components/ui/Button";
import { Spinner } from "../components/ui/Feedback";
import { ChevronDownIcon, ChevronLeftIcon, UsersIcon } from "../components/ui/Icons";
import { cx } from "../components/ui/styles";
import { useAuth } from "../context/useAuth";
import { getOutbox, useMediaQuery, useMinuteClock, useOutboxItems } from "../hooks";
import {
  arrivalWords,
  chatScope,
  emptyThreadWords,
  memberWords,
  newestId,
  pendingItems,
  serverWords,
  threadRows,
  unsavedItems,
} from "../utils/chat";
import { inSupportView } from "../utils/roles";
import { Composer } from "./Composer";
import GroupDetails from "./GroupDetails";
import { ThreadMessages } from "./MessageBubble";
import { chatIconButton } from "./chatStyles";
import { chatList, markRead, refreshConversation, useConversation } from "./chatStore";
import { currentTime, usePageVisible, useThread } from "./useThread";

// A mouse and a keyboard, as on a computer: Enter sends there.
const COMPUTER = "(hover: hover) and (pointer: fine)";
// This close to the bottom counts as reading the newest message.
const NEAR_BOTTOM_PX = 80;

// The round picture beside a conversation's name: the person, or people for a shared one
// (filled in for Everyone, soft for a group; the list also says which in words).
export function ConversationFace({ conversation, size = "md" }) {
  if (conversation.kind === "direct") return <Avatar person={conversation.other || { name: conversation.name }} size={size} />;
  return (
    <span
      aria-hidden="true"
      className={cx(
        "inline-flex shrink-0 items-center justify-center rounded-full",
        conversation.kind === "everyone" ? "bg-primary text-primary-fg" : "bg-primary-soft text-primary-soft-fg",
        size === "lg" ? "h-11 w-11" : "h-8 w-8",
      )}
    >
      <UsersIcon className={size === "lg" ? "h-5 w-5" : "h-4 w-4"} />
    </span>
  );
}

// The top of a thread: a way back (a link to `back.to`, in place of this page with
// `back.replace`; or a button calling `back.onClick`), the name, and one quiet line under
// it. For a group the name and its member count are one 44px button that opens the
// details; for a direct conversation the line says who it is between.
export function ThreadHeader({ conversation, back, onDetails, titleRef, actions }) {
  const BackTag = back?.to ? Link : "button";
  const group = conversation?.kind === "group";
  const name = conversation ? conversation.name : "Conversation";
  return (
    <header className="flex items-center gap-1 border-b border-border bg-surface px-1.5 py-1.5 pt-[max(0.375rem,env(safe-area-inset-top))] md:pt-1.5">
      {back && (
        <BackTag
          {...(back.to ? { to: back.to, replace: Boolean(back.replace) } : { type: "button", onClick: back.onClick })}
          aria-label="Back to conversations"
          className={chatIconButton}
        >
          <ChevronLeftIcon className="h-5 w-5" />
        </BackTag>
      )}
      <span className={cx("flex min-w-0 flex-1 items-center gap-2.5", !back && "pl-2.5")}>
        {conversation && <ConversationFace conversation={conversation} />}
        {group ? (
          <h2 ref={titleRef} tabIndex={-1} className="min-w-0 flex-1 outline-none">
            <button
              type="button"
              onClick={onDetails}
              aria-haspopup="dialog"
              className="-mx-1.5 flex min-h-11 w-full min-w-0 flex-col justify-center rounded-lg px-1.5 text-left hover:bg-surface-2"
            >
              <span className="block max-w-full truncate text-base font-semibold leading-tight text-fg">{name}</span>
              <span className="flex items-center gap-0.5 text-xs font-medium text-muted">
                <span className="sr-only">, </span>
                {memberWords(conversation.members?.length || 0)}
                <span className="sr-only">. Group details</span>
                <ChevronDownIcon className="h-3 w-3" />
              </span>
            </button>
          </h2>
        ) : (
          <span className="min-w-0 flex-1">
            <h2 ref={titleRef} tabIndex={-1} className="truncate text-base font-semibold leading-tight text-fg outline-none">
              {name}
            </h2>
            {conversation?.kind === "direct" && (
              <p className="truncate text-xs text-muted">Private: a direct message between you and {conversation.name}.</p>
            )}
            {conversation?.kind === "everyone" && <p className="truncate text-xs text-muted">Everyone on the team</p>}
          </span>
        )}
      </span>
      {actions}
    </header>
  );
}

// Shown in place of the box to type in when the conversation's own details (its name, who
// is in it, whether this person may write) could not be loaded. The messages may well be
// showing above it. It is asked for again by itself; Try again asks now.
export function DetailsNotLoaded({ error, onRetry }) {
  return (
    <div role="alert" className="flex items-center gap-3 border-t border-border bg-surface px-3 py-2 pb-[max(0.5rem,env(safe-area-inset-bottom))]">
      <p className="min-w-0 flex-1 text-sm text-muted">
        This conversation did not finish loading. {serverWords(error)}
      </p>
      <Button variant="secondary" className="h-11 shrink-0" onClick={onRetry}>Try again</Button>
    </div>
  );
}

// Why nothing can be typed here, in the server's words when it gave any.
function cannotPostReason(conversation, user) {
  if (conversation.cannot_post_reason) return conversation.cannot_post_reason;
  if (inSupportView(user)) return "A support view is read only. Nothing can be sent.";
  return "You cannot send messages here.";
}

// One conversation: its messages and the box to type in. Give it the conversation id as
// its key. It fills whatever holds it, which must be a flex column with a set height.
// - back: { to } or { onClick } for a back arrow (a phone, the corner window); none beside a list.
// - headerActions: extra buttons for the header (the corner window's own).
// - onLeft(): called after this person leaves the group, or it is no longer there.
export default function ChatThread({ conversationId, back, headerActions, onLeft }) {
  const { user } = useAuth();
  const readOnly = inSupportView(user);
  const { conversation, error: conversationError, loadError: detailsError, retry: retryDetails } = useConversation(conversationId);
  const [announcement, setAnnouncement] = useState("");
  const thread = useThread(conversationId, {
    onArrive(messages) {
      const words = arrivalWords(messages);
      if (words) setAnnouncement(words);
      // A line the app wrote means the name or the people changed.
      if (messages.some((message) => message.kind === "system")) refreshConversation(conversationId).catch(() => {});
    },
  });
  const { state, gone, dispatch } = thread;
  const scope = chatScope(conversationId);
  const items = useOutboxItems(scope);
  const pending = useMemo(() => pendingItems(items, state.messages), [items, state.messages]);
  // To the minute, so the rows are only worked out again when a label could change.
  const now = Math.floor(useMinuteClock(currentTime) / 60000) * 60000;
  const rows = useMemo(() => threadRows(state.messages, pending, { now }), [state.messages, pending, now]);
  const [settled, setSettled] = useState(() => new Set());
  const notKept = unsavedItems(pending, settled).length > 0;
  const enterSends = useMediaQuery(COMPUTER);
  const visible = usePageVisible();
  const [details, setDetails] = useState(false);

  // ---- Where the reader is in the thread ----
  const scroller = useRef(null);
  const title = useRef(null);
  const atBottom = useRef(true);
  const anchor = useRef(null);
  const newest = newestId(state.messages);
  const newestSeen = useRef(0);
  const [nearBottom, setNearBottom] = useState(true);
  const [seen, setSeen] = useState(0);
  useEffect(() => {
    newestSeen.current = newest;
  }, [newest]);

  function toBottom() {
    const box = scroller.current;
    if (box) box.scrollTop = box.scrollHeight;
  }

  function onScroll() {
    const box = scroller.current;
    const near = box.scrollHeight - box.scrollTop - box.clientHeight < NEAR_BOTTOM_PX;
    atBottom.current = near;
    setNearBottom(near);
    if (near) setSeen(newestSeen.current);
  }

  const ready = state.status === "ready";
  const lastRow = rows.length ? rows[rows.length - 1] : null;
  const lastKey = lastRow?.key || "";
  const lastType = lastRow?.type || "";
  const lastMine = lastRow?.type === "pending" || Boolean(lastRow?.message?.mine);
  const firstId = state.messages.length ? state.messages[0].id : 0;

  // Open at the newest message; stay there as more arrive, unless the reader has scrolled
  // up to read: then nothing moves and the "New messages" pill shows instead. A message
  // this person sends always scrolls down to it.
  useLayoutEffect(() => {
    if (ready && (atBottom.current || lastMine)) toBottom();
    // lastType and the count are here because a message changes height when it goes from
    // "Sending" to sent (its time appears) without changing its key.
  }, [ready, lastKey, lastMine, lastType, rows.length]);

  // After an older page is put on top, keep the same messages under the reader's eyes.
  useLayoutEffect(() => {
    const box = scroller.current;
    if (!box || anchor.current === null) return;
    box.scrollTop = box.scrollHeight - anchor.current;
    anchor.current = null;
  }, [firstId]);

  // When the room changes (the keyboard opens, the box grows), stay at the newest message.
  useEffect(() => {
    const box = scroller.current;
    if (!box || typeof ResizeObserver !== "function") return undefined;
    const observer = new ResizeObserver(() => {
      if (atBottom.current) box.scrollTop = box.scrollHeight;
    });
    observer.observe(box);
    return () => observer.disconnect();
  }, []);

  // Opening a thread on a phone: put focus on its name, so a screen reader starts there
  // (the box is not focused, which would open the keyboard over the messages).
  useEffect(() => {
    if (!window.matchMedia(COMPUTER).matches) title.current?.focus();
  }, []);

  // Read: the newest message is on screen and the page is showing.
  const asked = useRef(0);
  const { lastReadId } = state;
  useEffect(() => {
    if (!ready || readOnly || !visible || !nearBottom || !newest) return;
    if (newest <= lastReadId || newest <= asked.current) return;
    asked.current = newest;
    markRead(conversationId, newest).then(
      () => dispatch({ type: "read", id: conversationId, messageId: newest }),
      () => {
        asked.current = 0;
      },
    );
  }, [ready, readOnly, visible, nearBottom, newest, lastReadId, conversationId, dispatch]);

  // Not here any more: take it off the list.
  useEffect(() => {
    if (gone) chatList.remove(conversationId);
  }, [gone, conversationId]);

  // A send the server refused may mean sending was turned off here: read the conversation
  // again, so the box to type in says so.
  const refused = pending.filter((item) => item.state === "failed").length;
  useEffect(() => {
    if (refused) refreshConversation(conversationId).catch(() => {});
  }, [refused, conversationId]);

  function loadEarlier() {
    const box = scroller.current;
    if (box) anchor.current = box.scrollHeight - box.scrollTop;
    thread.loadEarlier();
  }

  async function send(body) {
    const { item, error } = await getOutbox().add("chat", { conversationId, body }, { scope });
    if (item) setSettled((current) => new Set(current).add(item.id));
    return { error };
  }

  async function edit(message, body) {
    try {
      const changed = await api(`/api/chat/messages/${message.id}`, { method: "PATCH", body: { body } });
      dispatch({ type: "sent", id: conversationId, message: changed });
    } catch (error) {
      // Refused because sending is off: the conversation says so too.
      if (error?.status === 403) refreshConversation(conversationId).catch(() => {});
      throw error;
    }
  }

  async function remove(message) {
    const changed = await api(`/api/chat/messages/${message.id}`, { method: "DELETE" });
    dispatch({ type: "sent", id: conversationId, message: changed });
  }

  function retry(id) {
    getOutbox().retry(id);
    // A refusal may have been lifted since (direct messages turned back on).
    refreshConversation(conversationId).catch(() => {});
  }

  const missing = gone || (conversationError && !conversation);
  const showPill = ready && !nearBottom && newest > seen;

  return (
    <section aria-label={conversation ? `Conversation: ${conversation.name}` : "Conversation"} className="flex min-h-0 flex-1 flex-col bg-bg">
      <ThreadHeader conversation={conversation} back={back} titleRef={title} onDetails={() => setDetails(true)} actions={headerActions} />
      <div className="relative min-h-0 flex-1">
        <div
          ref={scroller}
          onScroll={onScroll}
          role="log"
          aria-label="Messages"
          aria-live="off"
          tabIndex={0}
          className="h-full overflow-y-auto overscroll-contain pt-2"
        >
          {missing ? (
            <div className="px-6 py-12 text-center">
              <p className="font-medium text-fg">This conversation is not here any more.</p>
              <p className="mt-1 text-sm text-muted">It may have been removed, or you are no longer in it.</p>
              {onLeft && (
                <Button variant="secondary" className="mt-4 h-11" onClick={onLeft}>Back to conversations</Button>
              )}
            </div>
          ) : state.status === "loading" ? (
            <div role="status" className="flex items-center justify-center gap-3 py-16 text-sm text-muted">
              <Spinner className="h-5 w-5 motion-reduce:animate-none" />
              Loading messages…
            </div>
          ) : state.status === "error" ? (
            <div role="alert" className="px-6 py-12 text-center">
              <p className="font-medium text-fg">The messages did not load.</p>
              <p className="mt-1 text-sm text-muted">{serverWords(state.error)}</p>
              <Button variant="secondary" className="mt-4 h-11" onClick={thread.retry}>Try again</Button>
            </div>
          ) : (
            <>
              {state.hasMore && (
                <div className="flex flex-col items-center gap-1 px-3 pb-2">
                  <Button variant="soft" className="h-11" onClick={loadEarlier} disabled={state.loadingEarlier}>
                    {state.loadingEarlier ? "Loading…" : "Load earlier messages"}
                  </Button>
                  {thread.earlierError && <p role="alert" className="text-xs font-medium text-danger">{thread.earlierError}</p>}
                </div>
              )}
              {rows.length === 0 && (
                <p className="px-6 py-12 text-center text-sm text-muted">{emptyThreadWords(conversation)}</p>
              )}
              <ThreadMessages
                rows={rows}
                now={now}
                showNames={conversation?.kind !== "direct"}
                onEdit={readOnly ? undefined : edit}
                onDelete={readOnly ? undefined : remove}
                onRetry={retry}
                onDiscard={(id) => getOutbox().discard(id)}
              />
            </>
          )}
        </div>
        {showPill && (
          <button
            type="button"
            onClick={toBottom}
            className="absolute bottom-3 left-1/2 flex h-11 -translate-x-1/2 items-center gap-1.5 rounded-full bg-primary px-4 text-sm font-semibold text-primary-fg shadow-pop"
          >
            New messages
            <ChevronDownIcon className="h-4 w-4" />
          </button>
        )}
      </div>
      {/* New messages from other people, said politely to a screen reader. */}
      <p role="status" aria-live="polite" className="sr-only">{announcement}</p>
      {notKept && (
        <p role="status" className="border-t border-border bg-warning-soft px-3 py-1.5 text-xs text-warning-soft-fg">
          Not saved on this phone. Keep the app open until it sends.
        </p>
      )}
      {!conversation && !missing && detailsError && <DetailsNotLoaded error={detailsError} onRetry={retryDetails} />}
      {conversation && !missing && (
        <Composer
          key={conversationId}
          conversationId={conversationId}
          canPost={conversation.can_post !== false && !readOnly}
          reason={cannotPostReason(conversation, user)}
          enterSends={enterSends}
          autoFocus={enterSends}
          onSend={send}
        />
      )}
      {details && conversation?.kind === "group" && (
        <GroupDetails
          conversation={conversation}
          me={user}
          onClose={() => setDetails(false)}
          onLeft={() => {
            setDetails(false);
            if (onLeft) onLeft();
          }}
        />
      )}
    </section>
  );
}
