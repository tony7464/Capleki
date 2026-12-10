import { Suspense, lazy, useEffect } from "react";
import { Link } from "react-router-dom";
import { Button } from "../components/ui/Button";
import { Card } from "../components/ui/Card";
import { Spinner } from "../components/ui/Feedback";
import { buttonClass, cx } from "../components/ui/styles";
import { useMediaQuery } from "../hooks";
import { JOB_CARD_TAIL, JOB_CARD_WINDOW, emptyThreadWords, serverWords } from "../utils/chat";
import { JOB_CHAT_CARD_ID, pageChats, useJobConversation } from "./chatStore";

// The thread itself loads on first use, like the chat page, so the job pages stay small.
const ChatThread = lazy(() => import("./ChatThread"));

function Waiting({ label }) {
  return (
    <div role="status" className="flex items-center justify-center gap-3 px-4 py-10 text-sm text-muted">
      <Spinner className="h-5 w-5 motion-reduce:animate-none" />
      {label}
    </div>
  );
}

// The Job chat card as it is drawn, from what it is given (no requests of its own):
// - conversation: the job's conversation, null while it is on its way. One with id null is
//   a support view of a job nobody has written on: there is nothing to open or send.
// - error: why it did not load, with Try again (onRetry).
// - wide: a computer (a wide, tall enough screen with a mouse; see JOB_CARD_WINDOW). There
//   the card is a window of a set height that scrolls inside. On a phone, also one held
//   sideways, it shows the newest few messages and the box to type in, and the page does
//   the scrolling; "Open full chat" has the rest. Nothing is cut off at the card's edge
//   there, so a message's menu can open over what is under the card.
// - pokeKey, onPhotosChanged: see ChatThread.
// The card is the conversation itself: the same thread, sending, edits and read marks as
// on the chat page. Nothing in it carries a price.
export function JobChatCardView({ conversation, error, wide = false, onRetry, pokeKey, onPhotosChanged }) {
  const id = conversation?.id || null;
  return (
    <Card
      id={JOB_CHAT_CARD_ID}
      className="scroll-mt-24"
      title="Job chat"
      description="Notes, photos and updates. Everyone on this job sees them."
      flush
      actions={
        id && (
          <Link to={`/chat/${id}`} className={buttonClass({ variant: "secondary", className: "h-11 px-4 text-sm" })}>
            Open full chat
          </Link>
        )
      }
    >
      {error ? (
        <div role="alert" className="px-4 py-8 text-center">
          <p className="font-medium text-fg">The job chat did not load.</p>
          <p className="mt-1 text-sm text-muted">{serverWords(error)}</p>
          <Button variant="secondary" className="mt-4 h-11" onClick={onRetry}>Try again</Button>
        </div>
      ) : !conversation ? (
        <Waiting label="Loading job chat…" />
      ) : !id ? (
        <p className="px-4 py-8 text-center text-sm text-muted">{emptyThreadWords(conversation)}</p>
      ) : (
        <div className={cx("flex flex-col rounded-b-2xl", wide && "h-[28rem] overflow-hidden")}>
          <Suspense fallback={<Waiting label="Loading messages…" />}>
            <ChatThread
              key={id}
              conversationId={id}
              conversation={conversation}
              embedded
              tail={wide ? 0 : JOB_CARD_TAIL}
              pokeKey={pokeKey}
              onPhotosChanged={onPhotosChanged}
            />
          </Suspense>
        </div>
      )}
    </Card>
  );
}

// A job's conversation on the job's page, for the owner and the crew alike: what used to
// be the notes log. Whoever can open the job can open this (the server decides).
// pokeKey: change it when something else on the page wrote into the conversation (a photo
// was added, the job was marked complete), so it shows here at once.
// onPhotosChanged(): a photo was changed or deleted from here.
// While the card shows a conversation, the corner chat window does not open the same one
// a second time (see pageChats in chatStore.js).
export default function JobChatCard({ jobId, pokeKey, onPhotosChanged }) {
  const { conversation, error, retry } = useJobConversation(jobId);
  const wide = useMediaQuery(JOB_CARD_WINDOW);
  const id = conversation?.id || null;
  useEffect(() => (id ? pageChats.show(id) : undefined), [id]);
  return (
    <JobChatCardView
      conversation={conversation}
      error={error}
      wide={wide}
      onRetry={retry}
      pokeKey={pokeKey}
      onPhotosChanged={onPhotosChanged}
    />
  );
}
