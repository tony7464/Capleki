import { useEffect, useState, useSyncExternalStore } from "react";
import { api } from "../api";
import { useAuth } from "../context/useAuth";
import { getOutbox, refreshWhatsNew, registerSender, useOutboxOwner, usePolling, useWhatsNew, whatsNewStore } from "../hooks";
import {
  CONVERSATION_RETRY_MS,
  askAgainAt,
  chatCounts,
  conversationStale,
  createDraftStore,
  isGone,
  isJobChat,
  jobConversationPath,
  jobsListPath,
  mutedChange,
  newerConversation,
  totalUnread,
  withServerWords,
} from "../utils/chat";
import { createChatListStore, createDockStore, createOnPageStore, createSegmentStore } from "../utils/chatList";
import { whatsNewIdentity } from "../utils/whatsNew";

// Team chat's shared state. This small file is loaded with the app (the chat screens
// themselves load on first use): it holds the team's conversation list, the list of jobs'
// conversations, the corner window's state, unsent drafts, and how a chat message in the
// outbox is sent.

// The id of the Chat button in the top bar: focus goes back to it when the chat window closes.
export const CHAT_BUTTON_ID = "chat-button";
// The id of the Job chat card on a job's page, for scrolling to it.
export const JOB_CHAT_CARD_ID = "job-chat";

// When each job's conversation was last read from the server, by id (see conversationStale).
const fetchedAt = new Map();
function noteFetched(conversation) {
  if (isJobChat(conversation) && conversation.id) fetchedAt.set(conversation.id, Date.now());
}

// The numbers on the Chat badges, set right away (the next whats_new answer confirms them).
// change: { unread } for the team's conversations, { jobs_unread } for the jobs'. The other
// number is kept as it is.
function showUnread(change) {
  const news = whatsNewStore.getSnapshot();
  if (news.who === null) return;
  const shown = news.data.chat || {};
  if (Object.keys(change).every((key) => (shown[key] || 0) === change[key])) return;
  whatsNewStore.set("chat", { ...shown, ...change });
}

// The team's conversation list for the whole app (see createChatListStore in
// utils/chatList.js): Everyone, groups and direct messages. A whole list from the server is
// the freshest count there is, so the badges follow it.
export const chatList = createChatListStore({
  load: () => api("/api/chat/conversations"),
  onAnswer: (conversations) => showUnread({ unread: totalUnread(conversations) }),
});

// The Jobs part of the list: the conversations of this person's jobs, newest activity
// first, a page at a time. Its unread number comes from whats_new alone, because this list
// is only ever a part of what the server counts.
export const jobChats = createChatListStore({
  paged: true,
  load: (cursor) => api(jobsListPath({ cursor })),
  onAnswer: (conversations) => conversations.forEach(noteFetched),
});

// Job conversations that are open somewhere (a job's page, a thread), by id. A job's page
// can open one that the Jobs list does not show: a job with nothing said yet, or a visit a
// manager is not on. This store is never watched, so it asks the server nothing by itself.
export const openJobChats = createChatListStore({ load: async () => [] });

// Which part of the list is showing, "team" or "jobs" (see createSegmentStore).
export const chatSegment = createSegmentStore();

// The conversations a page is showing itself (a job's page, in its Job chat card). The
// corner window does not draw a second thread for one of these (see createOnPageStore).
export const pageChats = createOnPageStore();
export function usePageChats() {
  return useSyncExternalStore(pageChats.subscribe, pageChats.getSnapshot, pageChats.getSnapshot);
}

// Put a conversation the server just sent where it belongs: a job's among the open job
// conversations (and over its row in the Jobs list, when it has one), any other in the
// team's list.
function keepConversation(conversation) {
  noteFetched(conversation);
  if (!isJobChat(conversation)) {
    chatList.upsert(conversation);
    return;
  }
  openJobChats.upsert(conversation);
  jobChats.update(conversation);
}

// Take a conversation that is not there any more out of every list.
export function forgetConversation(id) {
  chatList.remove(id);
  jobChats.remove(id);
  openJobChats.remove(id);
}

// The chat window in the corner of a computer screen (see createDockStore).
export const chatDock = createDockStore();

// What each conversation's composer holds and has not sent, while the app is open.
export const chatDrafts = createDraftStore();

// How a chat message waiting in the outbox is sent. Registered here, when the app loads,
// so messages left over from before a reload go out at once, with no chat screen open.
// A refusal carries the server's own words, which the bubble then shows.
registerSender("chat", (item) =>
  api(`/api/chat/conversations/${item.payload.conversationId}/messages`, {
    method: "POST",
    body: { body: item.payload.body, client_key: item.id },
  }).catch((error) => {
    throw withServerWords(error, "This could not be sent.");
  }),
);

let lastWho = null;

// Keeps the chat state on the person signed in: a different person or company, or nobody,
// starts with an empty list, no drafts and a closed window. Returns who that is (null when
// logged out). Safe to call from many components at once.
export function useChatIdentity() {
  const auth = useAuth();
  const who = whatsNewIdentity(auth?.user);
  useEffect(() => {
    chatList.setIdentity(who);
    jobChats.setIdentity(who);
    openJobChats.setIdentity(who);
    chatDrafts.setOwner(who);
    if (who !== lastWho) {
      lastWho = who;
      fetchedAt.clear();
      chatDock.reset();
      chatSegment.reset();
    }
  }, [who]);
  return who;
}

// Unread chat messages, from the app's one whats_new request (so showing a badge asks the
// server nothing extra): { team, jobs, total }. key: a pathname, to ask again on a page change.
export function useChatCounts(key) {
  const data = useWhatsNew({ key });
  return chatCounts(data.chat);
}

// The number on the Chat tab and the top bar's Chat button: team and jobs together.
export function useChatUnread(key) {
  return useChatCounts(key).total;
}

// Which part of the list is showing: "team" or "jobs".
export function useChatSegment() {
  return useSyncExternalStore(chatSegment.subscribe, chatSegment.getSnapshot, chatSegment.getSnapshot);
}

// The corner window's state: { open, minimized, conversationId }.
export function useChatDock() {
  return useSyncExternalStore(chatDock.subscribe, chatDock.getSnapshot, chatDock.getSnapshot);
}

// For the signed-in layout, once: starts the outbox for the person signed in, so anything
// typed before a reload is sent at app start, and moves a conversation up the list when a
// message of theirs reaches the server.
export function useChatShell() {
  useOutboxOwner();
  const who = useChatIdentity();
  useEffect(() => {
    if (who === null) return undefined;
    return getOutbox().onSent((item, message) => {
      if (item.kind !== "chat") return;
      chatList.noteSent(message);
      jobChats.noteSent(message);
      openJobChats.noteSent(message);
    });
  }, [who]);
}

// The team's conversation list, for a screen that shows it: { who, loaded, loading, error,
// conversations }. While this is on screen the list is asked for every 20 seconds (only
// while the page is showing), and again whenever whats_new reports a different unread count.
export function useChatList() {
  const who = useChatIdentity();
  const snapshot = useSyncExternalStore(chatList.subscribe, chatList.getSnapshot, chatList.getSnapshot);
  const unread = useChatCounts().team;
  useEffect(() => (who === null ? undefined : chatList.watch()), [who]);
  useEffect(() => {
    const list = chatList.getSnapshot();
    if (list.loaded && totalUnread(list.conversations) !== unread) chatList.refresh();
  }, [unread]);
  return snapshot;
}

// The Jobs list, for a screen that shows it: the same shape, plus { hasMore, loadingMore,
// moreError } for its older pages (jobChats.more() asks for the next one). Asked for every
// 20 seconds while it is on screen, and again whenever whats_new reports a different
// number of unread job messages.
export function useJobChatList() {
  const who = useChatIdentity();
  const snapshot = useSyncExternalStore(jobChats.subscribe, jobChats.getSnapshot, jobChats.getSnapshot);
  const unread = useChatCounts().jobs;
  useEffect(() => (who === null ? undefined : jobChats.watch()), [who]);
  useEffect(() => {
    if (jobChats.getSnapshot().loaded) jobChats.refresh();
  }, [unread]);
  return snapshot;
}

const conversationAsks = new Map();

// Read one conversation again and put it in the list: after its people or name changed,
// or when sending was refused. A slower, older answer never replaces a newer one.
export function refreshConversation(id) {
  const number = (conversationAsks.get(id) || 0) + 1;
  conversationAsks.set(id, number);
  const who = chatList.getSnapshot().who;
  return api(`/api/chat/conversations/${id}`).then((conversation) => {
    if (conversationAsks.get(id) === number && chatList.getSnapshot().who === who) keepConversation(conversation);
    return conversation;
  });
}

// One conversation by id, from the shared lists: { conversation, error, loadError, retry }.
// When they do not have it (a thread opened on its own, or a link to one), it alone is
// asked for. It does not make a list poll. A job's conversation is looked for among the
// open job conversations, where its page or an earlier ask put it, and in the Jobs list;
// the copy that is further along is used (the list's when neither is). One that has not
// been read from the server for a while is read again when the thread opens, so the
// job's day and whether this person may write are never left as they were on an earlier visit.
// - error: the server says it is not there (404): deleted, or this person is not in it.
// - loadError: it could not be asked for (no signal, a busy server, "too many tries"). That
//   says nothing about the conversation, so it is asked for again every few seconds while
//   the page is showing (waiting as long as the server said after "too many tries"), and
//   at once with retry().
export function useConversation(id) {
  const who = useChatIdentity();
  const snapshot = useSyncExternalStore(chatList.subscribe, chatList.getSnapshot, chatList.getSnapshot);
  const opened = useSyncExternalStore(openJobChats.subscribe, openJobChats.getSnapshot, openJobChats.getSnapshot);
  const listed = useSyncExternalStore(jobChats.subscribe, jobChats.getSnapshot, jobChats.getSnapshot);
  const byId = (item) => item.id === id;
  const conversation =
    snapshot.conversations.find(byId) || newerConversation(opened.conversations.find(byId), listed.conversations.find(byId));
  const [missing, setMissing] = useState(null);
  const [failed, setFailed] = useState(null);
  const [attempt, setAttempt] = useState(0);
  const has = Boolean(conversation);
  const waiting = snapshot.loading;

  useEffect(() => {
    if (has || waiting || who === null || !Number.isInteger(id)) return undefined;
    // A list that started loading this very moment will bring it.
    if (chatList.getSnapshot().loading) return undefined;
    let cancelled = false;
    refreshConversation(id).catch((error) => {
      if (cancelled) return;
      if (isGone(error)) setMissing({ id, error });
      else {
        // Not before half a wait from now, so one failure is never answered by a burst of asks.
        const now = Date.now();
        setFailed({ id, error, askAgain: Math.max(askAgainAt(error, now), now + CONVERSATION_RETRY_MS / 2) });
      }
    });
    return () => {
      cancelled = true;
    };
  }, [id, has, waiting, who, attempt]);

  // A job's conversation kept from an earlier visit: read it again, once, as the thread opens.
  const job = isJobChat(conversation);
  useEffect(() => {
    if (!job || who === null) return;
    const held = [openJobChats, jobChats].map((store) => store.getSnapshot().conversations.find((item) => item.id === id));
    if (conversationStale(held[0] || held[1], fetchedAt.get(id))) refreshConversation(id).catch(() => {});
  }, [id, job, who]);

  const gone = !has && missing?.id === id;
  const stuck = !has && !gone && failed?.id === id;
  const [retry] = useState(() => () => setAttempt((count) => count + 1));
  usePolling(
    () => {
      if (failed && Date.now() >= failed.askAgain) retry();
    },
    CONVERSATION_RETRY_MS,
    { enabled: stuck },
  );

  return { conversation, error: gone ? missing.error : null, loadError: stuck ? failed.error : null, retry };
}

// A job's conversation, for the job's page: { conversation, error, retry }. Asked for once
// when the page opens (GET /api/jobs/<id>/conversation, which makes it when the job has
// none yet) and kept among the open job conversations, so the thread drawn from it asks
// for nothing twice. A support view of a job with no conversation gets one with id null:
// there is nothing to open, only "nothing here yet" to show.
export function useJobConversation(jobId) {
  const who = useChatIdentity();
  const [found, setFound] = useState(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (who === null) return undefined;
    let cancelled = false;
    api(jobConversationPath(jobId)).then(
      (conversation) => {
        if (cancelled) return;
        noteFetched(conversation);
        if (conversation?.id) {
          openJobChats.upsert(conversation);
          jobChats.update(conversation);
        }
        setFound({ jobId, conversation, error: null });
      },
      (error) => {
        if (!cancelled) setFound({ jobId, conversation: null, error });
      },
    );
    return () => {
      cancelled = true;
    };
  }, [jobId, who, attempt]);
  const [retry] = useState(() => () => {
    setFound(null);
    setAttempt((count) => count + 1);
  });
  const mine = found?.jobId === jobId ? found : null;
  return { conversation: mine?.conversation || null, error: mine?.error || null, retry };
}

// Tell the server this person has read a conversation up to a message, and show it at
// once: that conversation's count goes to zero in the lists and comes off the Chat badges
// (a job's comes off the Jobs count when the Jobs list has it; whats_new is asked again
// either way, and its answer is what stays).
export async function markRead(conversationId, messageId) {
  const answer = await api(`/api/chat/conversations/${conversationId}/read`, {
    method: "POST",
    body: { message_id: messageId },
  });
  const read = answer?.last_read_message_id || messageId;
  const held = (store) => store.getSnapshot().conversations.find((item) => item.id === conversationId);
  const team = held(chatList);
  const job = held(jobChats);
  chatList.markRead(conversationId, read);
  jobChats.markRead(conversationId, read);
  openJobChats.markRead(conversationId, read);
  const shown = chatCounts(whatsNewStore.getSnapshot().data.chat);
  if (team?.unread && !team.muted) showUnread({ unread: Math.max(0, shown.team - team.unread) });
  if (job?.unread && !job.muted) showUnread({ jobs_unread: Math.max(0, shown.jobs - job.unread) });
  refreshWhatsNew();
  return answer;
}

// Mute or unmute a conversation for this person only (PUT .../mute). A muted conversation
// sends them no notification and is left out of the Chat badges; its own unread count in
// the list stays as it is, nothing is marked read, and nobody else is affected. The lists
// and the badges show it at once; the next whats_new answer is what stays.
export async function setMuted(conversationId, muted) {
  const conversation = await api(`/api/chat/conversations/${conversationId}/mute`, { method: "PUT", body: { muted: Boolean(muted) } });
  const held = jobChats.getSnapshot().conversations.find((item) => item.id === conversationId);
  keepConversation(conversation);
  if (isJobChat(conversation)) {
    // The Jobs count is the server's; move it by this conversation's share until it answers.
    const change = mutedChange(held, conversation);
    if (change) showUnread({ jobs_unread: Math.max(0, chatCounts(whatsNewStore.getSnapshot().data.chat).jobs + change) });
  } else {
    const list = chatList.getSnapshot();
    if (list.loaded) showUnread({ unread: totalUnread(list.conversations) });
  }
  refreshWhatsNew();
  return conversation;
}
