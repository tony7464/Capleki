import { useEffect, useState } from "react";
import { api } from "../api";
import { useAsync } from "../hooks";
import { DURATION_PRESETS, formatDuration, inputTime } from "../utils/format";
import { fieldErrors } from "../utils/requests";
import { deliveryBadge } from "../utils/texting";
import { cancelQuestion, cancelVisitBody, cancelledNotice, tellWays } from "../utils/visits";
import ErrorMessage from "./ErrorMessage";
import { Checkbox, Input, Select, TextArea } from "./Field";
import { Avatar } from "./ui/Avatar";
import { Badge } from "./ui/Badge";
import { Button, ButtonLink } from "./ui/Button";
import { Card } from "./ui/Card";
import { Alert } from "./ui/Feedback";
import { CheckIcon } from "./ui/Icons";
import { cx } from "./ui/styles";

const QUOTE_LABELS = {
  draft: ["Draft: not sent yet", "warning"],
  sent: ["Sent to the customer", "primary"],
  accepted: ["Accepted", "success"],
  declined: ["Declined", "danger"],
};

function QuoteStatus({ quote }) {
  const [label, tone] = QUOTE_LABELS[quote.status] || [quote.status, "neutral"];
  return <Badge tone={tone}>{label}</Badge>;
}

// The second step of "Cancel visit": cancelling tells the customer, so it is never one tap.
// onConfirm(tell): tell is whether the customer gets the cancellation text and email.
// channels: how this customer can be reached ({ sms, email }), so the words only promise
// what can be sent. With no way to reach them there is nothing to tick.
export function CancelVisitConfirm({ busy, channels, onKeep, onConfirm }) {
  const [ticked, setTicked] = useState(true);
  const reachable = tellWays(channels) !== null;
  const tell = ticked && reachable;
  return (
    <div role="group" aria-label="Cancel this visit?" className="w-full space-y-3 rounded-lg border border-danger/30 p-3">
      <div>
        <p className="font-medium text-fg">Cancel this visit?</p>
        <p className="mt-0.5 text-sm text-muted">
          {cancelQuestion(channels, tell)}
        </p>
      </div>
      {reachable && (
        <Checkbox label="Tell the customer" checked={ticked} disabled={busy} onChange={(event) => setTicked(event.target.checked)} />
      )}
      <div className="flex flex-wrap gap-2">
        <Button variant="ghost" className="min-h-11" onClick={onKeep} disabled={busy}>
          Keep the visit
        </Button>
        <Button variant="danger" className="min-h-11" onClick={() => onConfirm(tell)} disabled={busy}>
          {busy ? "Cancelling…" : tell ? "Cancel and tell the customer" : "Cancel the visit"}
        </Button>
      </div>
    </div>
  );
}

// An estimate visit: its quote, and (for the owner and leads, canEdit) rescheduling,
// changing who goes, and cancelling. canOpenQuote: the owner, who prices the work.
// quotingHere: the quote is priced on this page (VisitQuoteCard), so no "the office prices it" note.
export default function VisitCard({ job, onChanged, canEdit, canOpenQuote, quotingHere = false }) {
  const [messagesKey, setMessagesKey] = useState(0);
  const [editing, setEditing] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [saved, setSaved] = useState(null);
  // How the customer can be reached, as the messages list below last loaded it.
  const [channels, setChannels] = useState(null);
  const quote = job.visit_quote;

  async function patch(body) {
    setBusy(true);
    setError(null);
    try {
      const result = await api(`/api/visits/${job.id}`, { method: "PATCH", body });
      onChanged(result.visit);
      setSaved({ ...result.confirmation, messages: result.messages });
      setEditing(false);
      setCancelling(false);
      setMessagesKey((key) => key + 1);
      return true;
    } catch (err) {
      setError(err);
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function startQuote() {
    setBusy(true);
    setError(null);
    try {
      const result = await api(`/api/visits/${job.id}/quote`, { method: "POST" });
      onChanged(result.visit);
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card title="Visit details">
      <div className="space-y-4">
        {!quotingHere && (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <span className="flex items-center gap-2 text-sm">
              <span className="font-medium text-fg">Quote</span>
              {quote ? <QuoteStatus quote={quote} /> : <span className="text-muted">None yet</span>}
              {quote?.total && quote.status !== "draft" && <span className="tabular-nums text-muted">${quote.total}</span>}
            </span>
            {canOpenQuote &&
              (quote ? (
                <ButtonLink to={`/quotes/${quote.id}`} size="sm" variant={quote.status === "draft" ? "primary" : "secondary"}>
                  {quote.status === "draft" ? "Write the quote" : "Open the quote"}
                </ButtonLink>
              ) : (
                <Button size="sm" onClick={startQuote} disabled={busy}>
                  Start a quote
                </Button>
              ))}
          </div>
        )}
        {!canOpenQuote && !quotingHere && quote?.status === "draft" && (
          <p className="text-sm text-muted">The office prices the work from your photos, notes, and materials.</p>
        )}
        {saved && (
          <Alert tone="success">
            {saved.cancelled ? cancelledNotice(saved.messages) : saved.headline}
          </Alert>
        )}
        {canEdit && !editing && (
          <div className={cx("flex flex-wrap gap-2", !quotingHere && "border-t border-border pt-3")}>
            {job.status === "scheduled" && !cancelling && (
              <Button variant="secondary" size="sm" onClick={() => setEditing(true)}>
                Reschedule or change crew
              </Button>
            )}
            {job.status === "scheduled" && !cancelling && (
              <Button variant="danger-outline" size="sm" disabled={busy} onClick={() => setCancelling(true)}>
                Cancel visit
              </Button>
            )}
            {job.status === "scheduled" && cancelling && (
              <CancelVisitConfirm
                busy={busy}
                channels={channels}
                onKeep={() => setCancelling(false)}
                onConfirm={(tell) => patch(cancelVisitBody(tell))}
              />
            )}
            {job.status === "cancelled" && (
              <Button variant="secondary" size="sm" disabled={busy} onClick={() => patch({ status: "scheduled" })}>
                Book it again
              </Button>
            )}
          </div>
        )}
        {canEdit && editing && (
          <VisitForm job={job} busy={busy} error={error} onCancel={() => setEditing(false)} onSave={patch} />
        )}
        {!editing && <ErrorMessage error={error} />}
        <VisitMessages jobId={job.id} canSend={canEdit} reloadKey={`${messagesKey}-${job.status}`} onChannels={setChannels} />
      </div>
    </Card>
  );
}

const MESSAGE_LABELS = {
  visit_confirmation: "Confirmation",
  visit_rescheduled: "New time",
  visit_cancelled: "Cancellation",
  visit_reminder: "Day-before reminder",
  quote_link: "Quote link",
};

function when(iso) {
  return new Date(iso).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
}

// What the customer was sent about this visit, and (canSend) sending the details again.
function VisitMessages({ jobId, canSend, reloadKey, onChannels }) {
  const [resent, setResent] = useState(0);
  const [looks, setLooks] = useState(0);
  const { data, error } = useAsync(api, `/api/visits/${jobId}/messages`, `${reloadKey}-${resent}-${looks}`);
  // Twilio says what became of a text a moment after it goes: while a text sent from this page
  // (or one Twilio has not answered for yet) is on its way, look again a few times.
  const [firstKey] = useState(reloadKey);
  const sentHere = resent > 0 || reloadKey !== firstKey;
  const onItsWay = Boolean(
    data?.messages.some(
      (message) => message.channel === "sms" && (message.delivery?.state === "sending" || (sentHere && !message.delivery)),
    ),
  );
  useEffect(() => {
    if (!onItsWay || looks >= 4) return undefined;
    const timer = setTimeout(() => setLooks((count) => count + 1), 6000);
    return () => clearTimeout(timer);
  }, [onItsWay, looks]);
  const [busy, setBusy] = useState(false);
  const [sendError, setSendError] = useState(null);
  // The card's "Cancel visit" question words itself by how the customer can be reached.
  const channels = data?.channels;
  useEffect(() => {
    if (channels) onChannels?.(channels);
  }, [channels, onChannels]);

  async function resend() {
    setBusy(true);
    setSendError(null);
    try {
      await api(`/api/visits/${jobId}/confirmation`, { method: "POST", body: {} });
      setResent((count) => count + 1);
    } catch (err) {
      setSendError(err);
    } finally {
      setBusy(false);
    }
  }

  if (error) return <ErrorMessage error={error} />;
  if (!data) return null;
  const reachable = data.channels.sms === "ok" || data.channels.email === "ok";
  const notSetUp = data.delivery.sms === "log" && data.delivery.email === "log";
  // Texts that were only logged (texting was off then): by each text, or, for a text from
  // before statuses were kept, by how texts go now.
  const textsOnlyLogged =
    !notSetUp &&
    data.messages.some(
      (message) =>
        message.channel === "sms" && (message.delivery?.state === "logged" || (!message.delivery && data.delivery.sms === "log")),
    );

  return (
    <div className="border-t border-border pt-3">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm font-medium text-fg">Sent to the customer</p>
        {canSend && data.can_send && reachable && (
          <Button size="sm" variant="ghost" disabled={busy} onClick={resend}>
            {busy ? "Sending…" : "Send the details again"}
          </Button>
        )}
      </div>
      {data.messages.length === 0 ? (
        <p className="text-sm text-muted">
          {reachable
            ? "Nothing yet."
            : data.channels.sms === "no_phone"
              ? "Nothing: there's no phone number or email for them."
              : "Nothing: they can't be texted, and there's no email for them."}
        </p>
      ) : (
        <ul className="space-y-1.5 text-sm">
          {data.messages.slice(0, 6).map((message) => {
            const badge = deliveryBadge(message.delivery);
            return (
              <li key={message.id}>
                <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                  <span className="text-fg">
                    {MESSAGE_LABELS[message.kind] || message.kind}{" "}
                    <span className="text-muted">
                      · {message.channel === "sms" ? "text to" : "email to"} {message.sent_to}
                    </span>{" "}
                    {badge && <Badge tone={badge.tone}>{badge.label}</Badge>}
                  </span>
                  <span className="text-xs text-muted">
                    {message.automatic ? "Automatic · " : ""}
                    {when(message.sent_at)}
                  </span>
                </div>
                {badge?.reason && (
                  <p className={cx("mt-0.5 text-xs", badge.tone === "danger" ? "text-danger" : "text-muted")}>{badge.reason}</p>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {notSetUp && data.messages.length > 0 && (
        <p className="mt-2 text-xs text-muted">Texting and email aren't set up yet, so these were only logged, not delivered.</p>
      )}
      {textsOnlyLogged && (
        <p className="mt-2 text-xs text-muted">Some texts here were only logged, not delivered, because texting was not set up.</p>
      )}
      {data.channels.sms === "opted_out" && <p className="mt-2 text-xs text-muted">They are marked not to be texted.</p>}
      {data.channels.sms === "no_consent" && (
        <p className="mt-2 text-xs text-muted">
          They have not agreed to job texts, so they are not texted.{data.channels.email === "ok" && " Email still goes."}
        </p>
      )}
      <ErrorMessage error={sendError} />
    </div>
  );
}

function VisitForm({ job, busy, error, onCancel, onSave }) {
  const [form, setForm] = useState({
    date: job.date,
    time: inputTime(job.time),
    duration_minutes: job.duration_minutes,
    service_type: job.service_type,
    notes: job.notes || "",
    crew: job.assignees.map((person) => person.id),
    notify: true,
  });
  const { data } = useAsync(api, `/api/schedule/team?start=${form.date}&end=${form.date}`);
  const crewIds = new Set(form.crew);
  // Keep people already on the visit even if they were deactivated since.
  const people = [
    ...(data?.employees || []).filter((person) => person.is_active || crewIds.has(person.id)),
  ];
  const errors = fieldErrors(error);
  const set = (key) => (event) => setForm((current) => ({ ...current, [key]: event.target.value }));
  const presets = DURATION_PRESETS.includes(Number(form.duration_minutes))
    ? DURATION_PRESETS
    : [...DURATION_PRESETS, Number(form.duration_minutes)].sort((a, b) => a - b);

  function toggle(id) {
    setForm((current) => ({
      ...current,
      crew: current.crew.includes(id) ? current.crew.filter((other) => other !== id) : [...current.crew, id],
    }));
  }

  function submit(event) {
    event.preventDefault();
    onSave({
      date: form.date,
      time: form.time,
      duration_minutes: Number(form.duration_minutes),
      service_type: form.service_type.trim() || job.service_type,
      notes: form.notes.trim() || null,
      employee_ids: form.crew,
      notify: form.notify,
    });
  }

  return (
    <form onSubmit={submit} className="space-y-4 border-t border-border pt-3">
      <div className="grid gap-4 sm:grid-cols-2">
        <Input label="Date" type="date" value={form.date} onChange={set("date")} error={errors.date} />
        <Input label="Time" type="time" step={900} value={form.time} onChange={set("time")} error={errors.time} />
        <Select label="How long" value={form.duration_minutes} onChange={set("duration_minutes")} error={errors.duration_minutes}>
          {presets.map((minutes) => (
            <option key={minutes} value={minutes}>
              {formatDuration(minutes)}
            </option>
          ))}
        </Select>
        <Input label="Service" value={form.service_type} onChange={set("service_type")} error={errors.service_type} maxLength={120} />
      </div>
      {people.length > 0 && (
        <div>
          <p className="mb-1.5 text-sm font-medium text-fg">Who's going</p>
          <div className="flex flex-wrap gap-2" role="group" aria-label="Crew">
            {people.map((person) => {
              const on = crewIds.has(person.id);
              return (
                <button
                  key={person.id}
                  type="button"
                  aria-pressed={on}
                  onClick={() => toggle(person.id)}
                  className={cx(
                    "inline-flex min-h-10 items-center gap-2 rounded-full border px-2.5 py-1 text-sm font-medium",
                    on ? "border-primary bg-primary/10 text-fg" : "border-border text-muted hover:text-fg",
                  )}
                >
                  <Avatar person={person} size="sm" />
                  {person.name}
                  {on && <CheckIcon className="h-3.5 w-3.5 text-primary" />}
                </button>
              );
            })}
          </div>
          {errors.employee_ids && <p className="mt-1.5 text-sm text-danger">{errors.employee_ids}</p>}
        </div>
      )}
      <TextArea label="Notes for the crew" value={form.notes} onChange={set("notes")} error={errors.notes} maxLength={2000} />
      <Checkbox
        label="Tell the customer if the date or time changes"
        checked={form.notify}
        onChange={(event) => setForm((current) => ({ ...current, notify: event.target.checked }))}
      />
      <ErrorMessage error={Object.keys(errors).length ? null : error} />
      <div className="flex justify-end gap-2">
        <Button variant="ghost" onClick={onCancel}>
          Cancel
        </Button>
        <Button type="submit" disabled={busy}>
          {busy ? "Saving…" : "Save visit"}
        </Button>
      </div>
    </form>
  );
}
