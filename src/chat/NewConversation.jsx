import { useState } from "react";
import { api } from "../api";
import { Avatar } from "../components/ui/Avatar";
import { Button } from "../components/ui/Button";
import { Spinner } from "../components/ui/Feedback";
import { SearchIcon, UsersIcon } from "../components/ui/Icons";
import { Modal } from "../components/ui/Modal";
import { useAsync } from "../hooks";
import { PEOPLE_SEARCH_FROM, filterPeople, serverWords } from "../utils/chat";
import { companyRoleName, hasClientAccess, inSupportView } from "../utils/roles";
import { chatList } from "./chatStore";
import { chatField } from "./chatStyles";

const MAX_NAME = 80;

// The people this person could message, as buttons. Someone who cannot be messaged is
// shown greyed out, with the reason in words under their name. A person there is already
// a conversation with can always be opened, to read what was said.
export function PeopleList({ people, busyId = null, onPick }) {
  if (!people.length) return <p className="py-6 text-center text-sm text-muted">Nobody by that name.</p>;
  return (
    <ul>
      {people.map((person) => {
        const blocked = !person.can_direct && !person.conversation_id;
        return (
          <li key={person.id}>
            <button
              type="button"
              disabled={blocked || busyId !== null}
              onClick={() => onPick(person)}
              className="flex min-h-14 w-full items-center gap-3 rounded-lg px-2 py-1.5 text-left hover:bg-surface-2 disabled:hover:bg-transparent"
            >
              <Avatar person={person} size="md" className={blocked ? "opacity-50" : undefined} />
              <span className="min-w-0 flex-1">
                <span className={blocked ? "block truncate text-base font-medium text-muted" : "block truncate text-base font-medium text-fg"}>
                  {person.name}
                </span>
                <span className="block text-xs text-muted">
                  {blocked || !person.can_direct
                    ? person.cannot_direct_reason || "Cannot be messaged right now."
                    : companyRoleName(person.role)}
                </span>
              </span>
              {busyId === person.id && <Spinner className="h-4 w-4 motion-reduce:animate-none" />}
            </button>
          </li>
        );
      })}
    </ul>
  );
}

// Name a new group and pick who is in it.
function GroupForm({ people, onCreated, onBack }) {
  const [name, setName] = useState("");
  const [picked, setPicked] = useState(() => new Set());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const trimmed = name.trim();

  function toggle(id) {
    setPicked((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  async function create(event) {
    event.preventDefault();
    if (!trimmed) return;
    setBusy(true);
    setError("");
    try {
      const made = await api("/api/chat/groups", { method: "POST", body: { name: trimmed, member_ids: [...picked] } });
      chatList.upsert(made);
      onCreated(made.id);
    } catch (err) {
      setError(serverWords(err));
      setBusy(false);
    }
  }

  return (
    <form onSubmit={create} className="space-y-4">
      <label className="block">
        <span className="mb-1.5 block text-sm font-medium text-fg">Group name</span>
        <input value={name} maxLength={MAX_NAME} required autoFocus onChange={(event) => setName(event.target.value)} placeholder="Gutter crew" className={chatField} />
      </label>
      <fieldset>
        <legend className="text-sm font-medium text-fg">Who is in it</legend>
        <p className="text-xs text-muted">You are always in it. People can be added or removed later.</p>
        <ul className="mt-1 max-h-64 overflow-y-auto">
          {people.map((person) => (
            <li key={person.id}>
              <label className="flex min-h-11 cursor-pointer items-center gap-3 rounded-lg px-1 hover:bg-surface-2">
                <input type="checkbox" className="h-5 w-5 shrink-0" checked={picked.has(person.id)} onChange={() => toggle(person.id)} />
                <Avatar person={person} size="sm" />
                <span className="truncate text-base text-fg">{person.name}</span>
              </label>
            </li>
          ))}
        </ul>
      </fieldset>
      {error && <p role="alert" className="text-sm font-medium text-danger">{error}</p>}
      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <Button variant="ghost" className="h-11" onClick={onBack} disabled={busy}>Back</Button>
        <Button type="submit" className="h-11" disabled={busy || !trimmed}>{busy ? "Creating…" : "Create group"}</Button>
      </div>
    </form>
  );
}

// "New message": pick a person to message privately, or (owners and managers) start a
// group. onOpen(conversationId) is called with the conversation to show.
export default function NewConversation({ me, onClose, onOpen }) {
  const { data: people, error: loadError } = useAsync(api, "/api/chat/people");
  const [query, setQuery] = useState("");
  const [group, setGroup] = useState(false);
  const [busyId, setBusyId] = useState(null);
  const [error, setError] = useState("");
  const canGroup = hasClientAccess(me) && !inSupportView(me);

  async function pick(person) {
    if (person.conversation_id) {
      onOpen(person.conversation_id);
      return;
    }
    setBusyId(person.id);
    setError("");
    try {
      const conversation = await api("/api/chat/direct", { method: "POST", body: { user_id: person.id } });
      chatList.upsert(conversation);
      onOpen(conversation.id);
    } catch (err) {
      setError(serverWords(err));
      setBusyId(null);
    }
  }

  return (
    <Modal title={group ? "New group" : "New message"} onClose={onClose}>
      {loadError ? (
        <p role="alert" className="text-sm font-medium text-danger">{serverWords(loadError, "The team list did not load. Close this and try again.")}</p>
      ) : !people ? (
        <div role="status" className="flex items-center justify-center gap-3 py-10 text-sm text-muted">
          <Spinner className="h-5 w-5 motion-reduce:animate-none" />
          Loading your team…
        </div>
      ) : group ? (
        <GroupForm people={people} onCreated={onOpen} onBack={() => setGroup(false)} />
      ) : (
        <div className="space-y-3">
          {canGroup && (
            <Button variant="soft" block className="h-11" onClick={() => setGroup(true)}>
              <UsersIcon />
              New group
            </Button>
          )}
          {people.length === 0 ? (
            <p className="py-6 text-center text-sm text-muted">
              Nobody else is on your team yet. When they join, you can message them here.
            </p>
          ) : (
            <>
              {people.length > PEOPLE_SEARCH_FROM && (
                <label className="relative block">
                  <span className="sr-only">Search people</span>
                  <SearchIcon className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-subtle" />
                  <input type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search people" className={`${chatField} pl-9`} />
                </label>
              )}
              {error && <p role="alert" className="text-sm font-medium text-danger">{error}</p>}
              <PeopleList people={filterPeople(people, query)} busyId={busyId} onPick={pick} />
            </>
          )}
        </div>
      )}
    </Modal>
  );
}
