import { useState } from "react";
import { Link } from "react-router-dom";
import { Button } from "../components/ui/Button";
import { Alert, Skeleton } from "../components/ui/Feedback";
import { BellOffIcon, PlusIcon } from "../components/ui/Icons";
import { cx } from "../components/ui/styles";
import { useAuth } from "../context/useAuth";
import { useMinuteClock } from "../hooks";
import { SEGMENTS, badgeText, isJobChat, jobDayText, kindLabel, listTime, previewText, serverWords, unreadWords } from "../utils/chat";
import { inSupportView } from "../utils/roles";
import { ConversationFace } from "./ChatThread";
import NewConversation from "./NewConversation";
import PushOffer from "./PushOffer";
import { chatList, chatSegment, jobChats, useChatCounts, useChatList, useChatSegment, useJobChatList } from "./chatStore";
import { currentTime } from "./useThread";

// One conversation in the list: its picture, name, the last thing said, when, and how many
// messages are unread (as a number and in words, never by colour alone). Everyone says
// "Whole team" and a group says "Group of 3" beside the name, so the two are told apart
// even when a group has been named "Everyone". A job's conversation is named after its job
// and says the job's day there instead. A muted conversation has a crossed-out bell and
// the word "Muted" (for a screen reader), and its count is drawn quiet, because it is not
// part of the totals on the Chat badges. A link when `to` is given (the chat page, with
// linkState as the page's state), otherwise a button calling onOpen (the corner window).
export function ConversationRow({ conversation, me, now, active = false, to, linkState, onOpen }) {
  const unread = conversation.unread || 0;
  const kind = isJobChat(conversation) ? jobDayText(conversation.job, { now }) : kindLabel(conversation);
  const Tag = to ? Link : "button";
  const props = to ? { to, state: linkState } : { type: "button", onClick: () => onOpen(conversation.id) };
  return (
    <li>
      <Tag
        {...props}
        aria-current={active ? "true" : undefined}
        className={cx(
          "flex min-h-16 w-full items-center gap-3 rounded-xl px-2.5 py-2 text-left",
          active ? "bg-primary-soft" : "hover:bg-surface-2",
        )}
      >
        <ConversationFace conversation={conversation} size="lg" />
        <span className="min-w-0 flex-1">
          <span className="flex items-baseline gap-2">
            <span className={cx("min-w-0 flex-1 truncate text-base text-fg", unread ? "font-bold" : "font-medium")}>
              {conversation.name}
            </span>
            {conversation.muted && (
              <span title="Muted" className="shrink-0 self-center text-muted">
                <BellOffIcon className="h-3.5 w-3.5" />
                <span className="sr-only">Muted</span>
              </span>
            )}
            {kind && (
              <span className="shrink-0 rounded-full border border-border bg-surface-2 px-1.5 py-0.5 text-[11px] font-medium leading-none text-muted">
                {kind}
              </span>
            )}
            <span className="shrink-0 text-xs text-muted">{listTime(conversation.last_message_at, { now })}</span>
          </span>
          <span className="flex items-center gap-2">
            <span
              className={cx(
                "min-w-0 flex-1 truncate text-sm",
                conversation.last_message?.deleted && "italic",
                unread ? "font-medium text-fg" : "text-muted",
              )}
            >
              {previewText(conversation, me)}
            </span>
            {unread > 0 && (
              <span
                className={cx(
                  "inline-flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full px-1.5 text-[11px] font-semibold leading-none",
                  conversation.muted ? "bg-surface-3 text-muted" : "bg-primary text-primary-fg",
                )}
              >
                <span aria-hidden="true">{badgeText(unread)}</span>
                <span className="sr-only">{unreadWords(unread)}</span>
              </span>
            )}
          </span>
        </span>
      </Tag>
    </li>
  );
}

// The count on a list part's button, as a number and in words.
function CountBadge({ count }) {
  if (!count) return null;
  return (
    <span className="inline-flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full bg-primary px-1.5 text-[11px] font-semibold leading-none text-primary-fg">
      <span aria-hidden="true">{badgeText(count)}</span>
      <span className="sr-only">, {unreadWords(count)}</span>
    </span>
  );
}

// The two parts of the chat list, as two 44px buttons side by side: Team (Everyone, groups
// and direct messages) and Jobs (one conversation for each job), each with its own unread
// count. counts: { team, jobs }. The one showing is pressed, and bolder.
export function SegmentTabs({ segment, counts, onChange }) {
  return (
    <div role="group" aria-label="Show conversations for" className="mb-2 grid grid-cols-2 gap-1 rounded-xl bg-surface-2 p-1">
      {SEGMENTS.map(([value, label]) => (
        <button
          key={value}
          type="button"
          aria-pressed={segment === value}
          onClick={() => onChange(value)}
          className={cx(
            "flex h-11 items-center justify-center gap-2 rounded-lg px-3 text-base",
            segment === value ? "bg-surface font-semibold text-fg shadow-card" : "font-medium text-muted hover:text-fg",
          )}
        >
          {label}
          <CountBadge count={counts?.[value] || 0} />
        </button>
      ))}
    </div>
  );
}

function ListSkeleton() {
  return (
    <div role="status" className="space-y-3 px-2.5 py-2">
      <span className="sr-only">Loading conversations…</span>
      {[0, 1, 2, 3].map((row) => (
        <div key={row} className="flex items-center gap-3">
          <Skeleton className="h-11 w-11 rounded-full motion-reduce:animate-none" />
          <div className="flex-1 space-y-2">
            <Skeleton className="h-3.5 w-1/3 motion-reduce:animate-none" />
            <Skeleton className="h-3 w-2/3 motion-reduce:animate-none" />
          </div>
        </div>
      ))}
    </div>
  );
}

// The conversation list as it is drawn, from what it is given (no requests of its own):
// - list: { loaded, loading, error, conversations } as the shared store has it.
// - Everyone is first, then the latest activity (the store keeps that order).
// - linkTo(id): the address of a conversation, to draw rows as links (linkState: the state
//   the opened page gets); or onOpen(id).
// - A line at the top for someone who still has the password their owner chose, and for a
//   support view, which never shows direct messages.
// - jobs: this is the Jobs part. It has neither of those lines, its own words when empty,
//   and "Show more jobs" under it while the server has older ones (onMore asks for them).
export function ChatListView({ list, me, now, activeId = null, linkTo, linkState, onOpen, onRetry, jobs = false, onMore }) {
  return (
    <div className="space-y-2">
      {!jobs && inSupportView(me) && (
        <p role="note" className="rounded-lg bg-surface-2 px-3 py-2 text-sm text-muted">
          Direct messages are never shown in a support view.
        </p>
      )}
      {!jobs && me?.needs_own_password && !inSupportView(me) && (
        <Alert tone="info">
          <Link to="/account#change-password" className="font-medium underline underline-offset-2">
            Choose your own password to use direct messages
          </Link>
          . Until then only group conversations work.
        </Alert>
      )}
      {!list.loaded && list.error ? (
        <div role="alert" className="px-4 py-10 text-center">
          <p className="font-medium text-fg">Chat did not load.</p>
          <p className="mt-1 text-sm text-muted">{serverWords(list.error)}</p>
          <Button variant="secondary" className="mt-4 h-11" onClick={onRetry}>Try again</Button>
        </div>
      ) : !list.loaded ? (
        <ListSkeleton />
      ) : list.conversations.length === 0 ? (
        <p className="px-4 py-10 text-center text-sm text-muted">
          {jobs ? "No job chats yet. Notes, photos and updates on your jobs show here." : "No conversations yet. Start one with New message."}
        </p>
      ) : (
        <ul aria-label={jobs ? "Job conversations" : "Conversations"} className="space-y-0.5">
          {list.conversations.map((conversation) => (
            <ConversationRow
              key={conversation.id}
              conversation={conversation}
              me={me}
              now={now}
              active={conversation.id === activeId}
              to={linkTo ? linkTo(conversation.id) : undefined}
              linkState={linkState}
              onOpen={onOpen}
            />
          ))}
        </ul>
      )}
      {jobs && list.loaded && list.hasMore && (
        <div className="flex flex-col items-center gap-1 px-3 py-2">
          <Button variant="soft" className="h-11" onClick={onMore} disabled={list.loadingMore}>
            {list.loadingMore ? "Loading…" : "Show more jobs"}
          </Button>
          {list.moreError && <p role="alert" className="text-xs font-medium text-danger">{serverWords(list.moreError)}</p>}
        </div>
      )}
    </div>
  );
}

// The Team part, kept up to date while it is on screen.
function TeamChats(props) {
  const list = useChatList();
  return <ChatListView {...props} list={list} onRetry={chatList.refresh} />;
}

// The Jobs part, kept up to date while it is on screen.
function JobChats(props) {
  const list = useJobChatList();
  return <ChatListView {...props} jobs list={list} onRetry={jobChats.refresh} onMore={jobChats.more} />;
}

// The conversation list with its "New message" button, kept up to date while it is on
// screen. activeId lights the open conversation. onOpen(id) shows a conversation; with
// linkTo(id) the rows are links instead and onOpen is used only after starting a new one.
// floating: on a phone the button floats above the tab bar, within reach of a thumb.
// It has two parts, Team and Jobs (see SegmentTabs); only the one showing asks the server.
// A new conversation can only be started in Team: a job's conversation comes with the job.
// At the very top, once, is the offer to turn notifications on (see PushOffer).
export default function ChatList({ activeId = null, linkTo, linkState, onOpen, floating = false }) {
  const { user } = useAuth();
  const segment = useChatSegment();
  const counts = useChatCounts();
  const now = Math.floor(useMinuteClock(currentTime) / 60000) * 60000;
  const [picking, setPicking] = useState(false);
  const jobs = segment === "jobs";
  const canStart = !inSupportView(user);
  const Part = jobs ? JobChats : TeamChats;

  return (
    <div>
      <PushOffer />
      <SegmentTabs segment={segment} counts={counts} onChange={chatSegment.set} />
      {canStart && !jobs && (
        <div className={cx("mb-2 flex justify-end px-1", floating && "hidden md:flex")}>
          <Button className="h-11" onClick={() => setPicking(true)}>
            <PlusIcon />
            New message
          </Button>
        </div>
      )}
      <Part me={user} now={now} activeId={activeId} linkTo={linkTo} linkState={linkState} onOpen={onOpen} />
      {canStart && !jobs && floating && (
        <button
          type="button"
          onClick={() => setPicking(true)}
          className="fixed bottom-[calc(var(--tabbar-space)+1rem)] right-4 z-30 inline-flex h-14 items-center gap-2 rounded-full bg-brand px-5 text-base font-semibold text-primary-fg shadow-glow transition active:scale-95 motion-reduce:transition-none md:hidden"
        >
          <PlusIcon className="h-5 w-5" />
          New message
        </button>
      )}
      {picking && (
        <NewConversation
          me={user}
          onClose={() => setPicking(false)}
          onOpen={(id) => {
            setPicking(false);
            onOpen(id);
          }}
        />
      )}
    </div>
  );
}
