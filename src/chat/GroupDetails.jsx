import { useState } from "react";
import { api } from "../api";
import { Avatar } from "../components/ui/Avatar";
import { Button } from "../components/ui/Button";
import { Modal } from "../components/ui/Modal";
import { useAsync } from "../hooks";
import { serverWords } from "../utils/chat";
import { prettyTimeZone } from "../utils/format";
import { QUIET_HOURS_MEANING, quietHoursWords } from "../utils/quietHours";
import { companyRoleName } from "../utils/roles";
import { QuietHoursForm } from "./QuietHoursForm";
import { chatList } from "./chatStore";
import { Alert } from "../components/ui/Feedback";
import { TOUCH_FIELD } from "../components/ui/styles";

const MAX_NAME = 80;

// Stable, for useAsync when nothing is to be fetched.
function nothing() {
  return Promise.resolve(null);
}

// The people in a group. With onRemove (someone who manages the group), each other person
// has a Remove button.
export function GroupMembers({ members, me, busy, onRemove }) {
  return (
    <ul className="divide-y divide-border">
      {members.map((person) => (
        <li key={person.id} className="flex min-h-14 items-center gap-3 py-1.5">
          <Avatar person={person} size="md" />
          <span className="min-w-0 flex-1">
            <span className="block truncate text-base font-medium text-fg">
              {person.name}
              {person.id === me?.id && <span className="font-normal text-muted"> (you)</span>}
            </span>
            <span className="block text-xs text-muted">
              {companyRoleName(person.role)}
              {person.active === false && " · No longer on the team"}
            </span>
          </span>
          {onRemove && person.id !== me?.id && (
            <Button variant="ghost" className="h-11" disabled={busy} aria-label={`Remove ${person.name}`} onClick={() => onRemove(person)}>
              Remove
            </Button>
          )}
        </li>
      ))}
    </ul>
  );
}

// A group's own quiet hours, in its details. Whoever runs the group sets them; everyone
// else in it is told what they are while they are on.
export function GroupQuietHours({ conversation, canManage, timezone, onSave }) {
  const saved = conversation.quiet_hours;
  if (canManage) {
    return (
      <section className="border-t border-border pt-4">
        <QuietHoursForm saved={saved} timezone={timezone} what="this group" offWords="Your business's quiet hours still apply." onSave={onSave}>
          <p className="text-sm text-muted">These add to your business's quiet hours. They never shorten them.</p>
        </QuietHoursForm>
      </section>
    );
  }
  const words = quietHoursWords(saved);
  if (!words) return null;
  return (
    <section className="border-t border-border pt-4">
      <h3 className="text-sm font-semibold text-fg">Quiet hours</h3>
      <p className="mt-1 text-sm text-fg">
        {words}
        {timezone ? `, ${timezone}` : ""}.
      </p>
      <p className="mt-0.5 text-sm text-muted">{QUIET_HOURS_MEANING}</p>
    </section>
  );
}

// A group's details, in a sheet: who is in it. People who manage the group can rename it,
// add or remove people and set the group's quiet hours; members who may leave get Leave
// group, with a second step.
export default function GroupDetails({ conversation, me, onClose, onLeft }) {
  const canManage = Boolean(conversation.can_manage);
  const members = conversation.members || [];
  const { data: people } = useAsync(canManage ? api : nothing, canManage ? "/api/chat/people" : "");
  const [name, setName] = useState(conversation.name || "");
  const [picked, setPicked] = useState(() => new Set());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [leaving, setLeaving] = useState(false);
  const inGroup = new Set(members.map((person) => person.id));
  const canAdd = (people || []).filter((person) => !inGroup.has(person.id));
  const path = `/api/chat/conversations/${conversation.id}`;

  async function run(work) {
    setBusy(true);
    setError("");
    try {
      await work();
      return true;
    } catch (err) {
      setError(serverWords(err));
      return false;
    } finally {
      setBusy(false);
    }
  }

  function change(body) {
    return run(async () => {
      chatList.upsert(await api(path, { method: "PATCH", body }));
    });
  }

  function leave() {
    return run(async () => {
      await api(`${path}/members/me`, { method: "DELETE" });
      chatList.remove(conversation.id);
      onLeft();
    });
  }

  function toggle(id) {
    setPicked((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  const trimmed = name.trim();

  return (
    <Modal
      title={conversation.name}
      description="Group details"
      onClose={onClose}
      // This sheet stays open after a save, so it says for itself what is still unsaved.
      dirty={trimmed !== (conversation.name || "") || picked.size > 0}
    >
      <div className="space-y-6">
        {canManage && (
          <form
            onSubmit={(event) => {
              event.preventDefault();
              if (trimmed && trimmed !== conversation.name) change({ name: trimmed });
            }}
            className="flex items-end gap-2"
          >
            <label className="block min-w-0 flex-1">
              <span className="mb-1.5 block text-sm font-medium text-fg">Group name</span>
              <input value={name} maxLength={MAX_NAME} required onChange={(event) => setName(event.target.value)} className={TOUCH_FIELD} />
            </label>
            <Button type="submit" className="h-11" disabled={busy || !trimmed || trimmed === conversation.name}>Save</Button>
          </form>
        )}
        <section>
          <h3 className="text-sm font-semibold text-fg">{members.length === 1 ? "1 person" : `${members.length} people`}</h3>
          <GroupMembers
            members={members}
            me={me}
            busy={busy}
            onRemove={canManage ? (person) => change({ remove_member_ids: [person.id] }) : undefined}
          />
        </section>
        {canManage && canAdd.length > 0 && (
          <section>
            <h3 className="text-sm font-semibold text-fg">Add people</h3>
            <ul className="mt-1">
              {canAdd.map((person) => (
                <li key={person.id}>
                  <label className="flex min-h-11 cursor-pointer items-center gap-3 rounded-lg px-1 hover:bg-surface-2">
                    <input type="checkbox" className="h-5 w-5 shrink-0" checked={picked.has(person.id)} onChange={() => toggle(person.id)} />
                    <Avatar person={person} size="sm" />
                    <span className="truncate text-base text-fg">{person.name}</span>
                  </label>
                </li>
              ))}
            </ul>
            <Button
              variant="secondary"
              className="mt-2 h-11"
              disabled={busy || picked.size === 0}
              onClick={async () => {
                if (await change({ add_member_ids: [...picked] })) setPicked(new Set());
              }}
            >
              Add to group
            </Button>
          </section>
        )}
        {error && <Alert tone="danger" inline>{error}</Alert>}
        <GroupQuietHours
          conversation={conversation}
          canManage={canManage}
          timezone={prettyTimeZone(me?.timezone)}
          onSave={async (body) => chatList.upsert(await api(path, { method: "PATCH", body: { quiet_hours: body } }))}
        />
        {conversation.can_leave && (
          <section className="border-t border-border pt-4">
            {leaving ? (
              <div className="space-y-3">
                <p className="text-sm text-fg">Leave this group? You will stop getting its messages.</p>
                <div className="flex flex-wrap gap-2">
                  <Button variant="danger" className="h-11" onClick={leave} disabled={busy}>
                    {busy ? "Leaving…" : "Leave group"}
                  </Button>
                  <Button variant="ghost" className="h-11" onClick={() => setLeaving(false)} disabled={busy}>Cancel</Button>
                </div>
              </div>
            ) : (
              <Button variant="danger-outline" className="h-11" onClick={() => setLeaving(true)}>Leave group</Button>
            )}
          </section>
        )}
      </div>
    </Modal>
  );
}
