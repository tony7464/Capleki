import { useEffect, useState, useSyncExternalStore } from "react";
import { api } from "../api";
import { useAuth } from "../context/useAuth";
import { getOutbox, refreshWhatsNew, registerSender, useOutboxOwner, usePolling, useWhatsNew, whatsNewStore } from "../hooks";
import { CONVERSATION_RETRY_MS, askAgainAt, createDraftStore, isGone, totalUnread, withServerWords } from "../utils/chat";
import { createChatListStore, createDockStore } from "../utils/chatList";
import { whatsNewIdentity } from "../utils/whatsNew";

// Team chat's shared state. This small file is loaded with the app (the chat screens
// themselves load on first use): it holds the one conversation list, the corner window's
// state, unsent drafts, and how a chat message in the outbox is sent.

// The id of the Chat button in the top bar: focus goes back to it when the chat window closes.
export const CHAT_BUTTON_ID = "chat-button";

// The number on the Chat badges, set right away (the next whats_new answer confirms it).
function showUnread(total) {
  const news = whatsNewStore.getSnapshot();
  if (news.who === null || (news.data.chat?.unread || 0) === total) return;
  whatsNewStore.set("chat", { unread: total });
}

// The conversation list for the whole app (see createChatListStore in utils/chatList.js).
// A whole list from the server is the freshest count there is, so the badges follow it.
export const chatList = createChatListStore({
  load: () => api("/api/chat/conversations"),
  onAnswer: (conversations) => showUnread(totalUnread(conversations)),
});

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
    chatDrafts.setOwner(who);
    if (who !== lastWho) {
      lastWho = who;
      chatDock.reset();
    }
  }, [who]);
  return who;
}

// Unread chat messages for the badges, from the app's one whats_new request (so showing a
// badge asks the server nothing extra). key: a pathname, to ask again on a page change.
export function useChatUnread(key) {
  const data = useWhatsNew({ key });
  return data.chat?.unread || 0;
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
      if (item.kind === "chat") chatList.noteSent(message);
    });
  }, [who]);
}

// The conversation list, for a screen that shows it: { who, loaded, loading, error,
// conversations }. While this is on screen the list is asked for every 20 seconds (only
// while the page is showing), and again whenever whats_new reports a different unread count.
export function useChatList() {
  const who = useChatIdentity();
  const snapshot = useSyncExternalStore(chatList.subscribe, chatList.getSnapshot, chatList.getSnapshot);
  const unread = useChatUnread();
  useEffect(() => (who === null ? undefined : chatList.watch()), [who]);
  useEffect(() => {
    const list = chatList.getSnapshot();
    if (list.loaded && totalUnread(list.conversations) !== unread) chatList.refresh();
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
    if (conversationAsks.get(id) === number && chatList.getSnapshot().who === who) chatList.upsert(conversation);
    return conversation;
  });
}

// One conversation by id, from the shared list: { conversation, error, loadError, retry }.
// When the list does not have it (a thread opened on its own, or a link to one), it alone
// is asked for. It does not make the list poll.
// - error: the server says it is not there (404): deleted, or this person is not in it.
// - loadError: it could not be asked for (no signal, a busy server, "too many tries"). That
//   says nothing about the conversation, so it is asked for again every few seconds while
//   the page is showing (waiting as long as the server said after "too many tries"), and
//   at once with retry().
export function useConversation(id) {
  const who = useChatIdentity();
  const snapshot = useSyncExternalStore(chatList.subscribe, chatList.getSnapshot, chatList.getSnapshot);
  const conversation = snapshot.conversations.find((item) => item.id === id) || null;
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

// Tell the server this person has read a conversation up to a message, and show it at
// once: that conversation's count goes to zero in the list and comes off the Chat badges.
export async function markRead(conversationId, messageId) {
  const answer = await api(`/api/chat/conversations/${conversationId}/read`, {
    method: "POST",
    body: { message_id: messageId },
  });
  const before = chatList.getSnapshot().conversations.find((item) => item.id === conversationId);
  chatList.markRead(conversationId, answer?.last_read_message_id || messageId);
  if (before?.unread && !before.muted) {
    const shown = whatsNewStore.getSnapshot().data.chat?.unread || 0;
    showUnread(Math.max(0, shown - before.unread));
  }
  refreshWhatsNew();
  return answer;
}
