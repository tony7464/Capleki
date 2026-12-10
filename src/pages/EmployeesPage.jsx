import { useState } from "react";
import { api } from "../api";
import CalendarLinks from "../components/CalendarLinks";
import ColorPicker from "../components/ColorPicker";
import ConfirmButton from "../components/ConfirmButton";
import ErrorMessage from "../components/ErrorMessage";
import { Checkbox, FormActions, Input } from "../components/Field";
import Loading from "../components/Loading";
import { Avatar } from "../components/ui/Avatar";
import { Badge } from "../components/ui/Badge";
import { Button } from "../components/ui/Button";
import { Card } from "../components/ui/Card";
import { Alert, EmptyState } from "../components/ui/Feedback";
import { ChevronRightIcon, PlusIcon, UsersIcon } from "../components/ui/Icons";
import { Modal } from "../components/ui/Modal";
import { PageHeader, SectionHeader } from "../components/ui/PageHeader";
import { Switch } from "../components/ui/Switch";
import { useAsync, useSubmit } from "../hooks";
import { ROLE_RULE, byName, deactivateWarning, deactivatedNotice, roleChange } from "../utils/team";
import EmployeeInvites, { InviteButton } from "./EmployeeInvites";
import { JoinCodeCard, JoinRequests } from "./EmployeeJoinRequests";

const MIN_PASSWORD = 8;

// What a password the owner picks means for that person's direct messages.
const OWN_PASSWORD_NOTE = "They will be asked to choose their own password before they can use direct messages.";
// Said before the button, because it cannot be undone.
const RESET_REMOVES_NOTE =
  "Their earlier direct messages will be removed from their account for good. The other person keeps their copy.";
const RESET_INSTEAD_NOTE =
  "If they only forgot their password and have an email here, they can use \"Forgot your password?\" on the login page instead and keep their messages.";

function timeZoneOptions() {
  return typeof Intl.supportedValuesOf === "function" ? Intl.supportedValuesOf("timeZone") : [];
}

export default function EmployeesPage() {
  const { data: employees, setData, error } = useAsync(api, "/api/employees");
  // The business, for its time zone and the company's direct messages switch.
  const { data: business, setData: setBusiness, error: businessError } = useAsync(api, "/api/business");
  const [adding, setAdding] = useState(false);
  const [inviting, setInviting] = useState(false);

  function replace(updated) {
    setData((current) => current.map((employee) => (employee.id === updated.id ? updated : employee)));
  }

  function add(created) {
    // The same order the server lists them in, so nothing moves on the next reload.
    setData((current) => byName([...current, created]));
  }

  async function createEmployee(body) {
    add(await api("/api/employees", { method: "POST", body }));
    setAdding(false);
  }

  if (error) return <ErrorMessage error={error} />;
  if (!employees) return <Loading />;

  const addButton = (
    <Button onClick={() => setAdding(true)}>
      <PlusIcon />
      Add employee
    </Button>
  );
  const actions = (
    <div className="flex flex-wrap gap-2">
      <InviteButton onClick={() => setInviting(true)} />
      {addButton}
    </div>
  );

  return (
    <div className="space-y-6 sm:space-y-8">
      <PageHeader
        title="Employees"
        description="Your team logs in on the same page you do. Employees see only the jobs you assign them, never prices. Managers also handle clients, estimate visits, and quotes. Share your company code, invite people by email, or add them yourself."
        actions={actions}
      />
      <JoinRequests onApproved={add} />
      <section>
        <SectionHeader
          title="Your crew"
          description="Each person's color marks their jobs and lunch breaks on the schedule."
        />
        {employees.length ? (
          <ul className="grid gap-4 lg:grid-cols-2">
            {employees.map((employee) => (
              <EmployeeCard
                key={employee.id}
                employee={employee}
                onChange={replace}
                companyDirectMessages={business ? business.direct_messages !== false : null}
              />
            ))}
          </ul>
        ) : (
          <EmptyState
            icon={UsersIcon}
            title="No employees yet"
            description="Invite your crew by email, or add them yourself, so you can assign them to jobs."
            action={actions}
          />
        )}
      </section>
      <JoinCodeCard />
      <EmployeeInvites inviting={inviting} setInviting={setInviting} />
      <BusinessSettings business={business} setData={setBusiness} loadError={businessError} />
      {adding && (
        <Modal title="Add an employee" onClose={() => setAdding(false)}>
          <CreateEmployeeForm onSubmit={createEmployee} onCancel={() => setAdding(false)} />
        </Modal>
      )}
    </div>
  );
}

function CreateEmployeeForm({ onSubmit, onCancel }) {
  const { error, submitting, handleSubmit } = useSubmit(onSubmit, true);
  const [manager, setManager] = useState(false);
  // null: quoting follows the role (managers quote, employees do not) until the owner picks.
  const [quoteChoice, setQuoteChoice] = useState(null);
  const canQuote = quoteChoice ?? manager;

  function onSubmitForm(event) {
    const form = new FormData(event.target);
    handleSubmit(event, {
      first_name: form.get("first_name") || undefined,
      last_name: form.get("last_name") || undefined,
      username: form.get("username"),
      password: form.get("password"),
      email: form.get("email") || null,
      can_manage_clients: form.get("can_manage_clients") === "on",
      can_quote: form.get("can_quote") === "on",
    });
  }

  return (
    <form onSubmit={onSubmitForm} className="space-y-4">
      <div className="grid grid-cols-2 gap-4">
        <Input label="First name" name="first_name" autoComplete="off" maxLength={60} required />
        <Input label="Last name" name="last_name" autoComplete="off" maxLength={60} required />
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <Input
          label="Username"
          name="username"
          autoComplete="off"
          autoCapitalize="none"
          required
          hint="They log in with this, or their email."
        />
        <Input
          label="Temporary password"
          name="password"
          type="text"
          autoComplete="off"
          minLength={MIN_PASSWORD}
          required
        />
      </div>
      <Input label="Email (optional)" name="email" type="email" autoComplete="off" />
      <Checkbox
        name="can_manage_clients"
        label="Manager"
        description="Can view, add, and edit clients, book estimate visits, and see the team schedule. Never sees job prices. Managers can quote on site unless you untick it below."
        checked={manager}
        onChange={(event) => setManager(event.target.checked)}
      />
      <Checkbox
        name="can_quote"
        label="Can quote on site"
        description="Prices and sends the quote for estimate visits they go on (any visit, with client access)."
        checked={canQuote}
        onChange={(event) => setQuoteChoice(event.target.checked)}
      />
      <Alert tone="info">
        Share the username and temporary password with them. They can also log in with their email. They can change the password from Account.
        A calendar color is picked for them; you can change it after.
        <span className="mt-1.5 block">{OWN_PASSWORD_NOTE}</span>
      </Alert>
      <ErrorMessage error={error} />
      <FormActions>
        <Button variant="ghost" onClick={onCancel}>
          Cancel
        </Button>
        <Button type="submit" disabled={submitting}>
          {submitting ? "Adding…" : "Add employee"}
        </Button>
      </FormActions>
    </form>
  );
}

// The note under the per-person direct messages switch.
function directMessagesNote(employee, companyOn) {
  if (companyOn === false) return "Direct messages are turned off for the whole company in Settings, so this has no effect now.";
  if (employee.direct_messages === false) return "Off. They cannot send or get direct messages. Everyone and groups of three or more still work. A group with only two people in it counts as a direct message, so it stops too.";
  if (employee.needs_own_password) return "On. They need to choose their own password before direct messages work for them.";
  return "On. Their direct messages do not show in your account.";
}

function EmployeeCard({ employee, onChange, companyDirectMessages }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [resetting, setResetting] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const [notice, setNotice] = useState(null);

  async function run(request, message) {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const answer = await request();
      onChange(answer);
      // A message can depend on what the server said it did.
      if (message) setNotice(typeof message === "function" ? message(answer) : message);
    } catch (err) {
      setError(err);
      throw err;
    } finally {
      setBusy(false);
    }
  }

  function patch(body, message) {
    return run(() => api(`/api/employees/${employee.id}`, { method: "PATCH", body }), message);
  }

  return (
    <li className="space-y-4 rounded-xl border border-border bg-surface p-4 shadow-card sm:p-5">
      <div className="flex items-start gap-3">
        <Avatar person={employee} size="lg" />
        <div className="min-w-0 flex-1">
          <p className="flex flex-wrap items-center gap-2 font-semibold">
            <span className="truncate">{employee.name}</span>
            <Badge tone={employee.is_active ? "success" : "neutral"}>
              {employee.is_active ? "Active" : "Inactive"}
            </Badge>
            <Badge tone="primary">{employee.can_manage_clients ? "Manager" : "Employee"}</Badge>
            {employee.can_quote && <Badge tone="primary">Can quote</Badge>}
          </p>
          <p className="mt-0.5 truncate text-sm text-muted">{employee.email || "No email"}</p>
          <p className="mt-0.5 truncate text-xs text-muted">
            {employee.other_companies ? "Also works for another company" : `Username: ${employee.username}`}
          </p>
        </div>
      </div>
      <ColorPicker
        key={employee.color}
        value={employee.color}
        disabled={busy}
        onChange={(color) => patch({ color }).catch(() => {})}
      />
      <div className="flex flex-wrap gap-2">
        <Button
          variant="secondary"
          size="sm"
          disabled={busy}
          onClick={() => {
            const change = roleChange(employee);
            patch(change.body, change.notice).catch(() => {});
          }}
        >
          {employee.can_manage_clients ? "Make employee" : "Make manager"}
        </Button>
        <Button
          variant="secondary"
          size="sm"
          disabled={busy}
          onClick={() => patch({ can_quote: !employee.can_quote }).catch(() => {})}
        >
          {employee.can_quote ? "Stop quoting" : "Allow quoting on site"}
        </Button>
        <Button
          variant="secondary"
          size="sm"
          disabled={busy}
          aria-expanded={renaming}
          onClick={() => setRenaming((value) => !value)}
        >
          Edit name
        </Button>
        {/* Their login also opens another company, so only they can change its password. */}
        {!employee.other_companies && (
          <Button
            variant="secondary"
            size="sm"
            disabled={busy}
            aria-expanded={resetting}
            onClick={() => setResetting((value) => !value)}
          >
            Reset password
          </Button>
        )}
        {employee.is_active ? (
          // Logs them out everywhere, so it asks first. The card shows any error itself.
          <ConfirmButton
            label="Deactivate"
            confirmLabel={`Deactivate ${employee.name}`}
            busyLabel="Deactivating…"
            warning={deactivateWarning(employee.name, Boolean(employee.other_companies))}
            variant="danger-outline"
            className=""
            disabled={busy}
            row
            onConfirm={() =>
              patch({ is_active: false }, (answer) => deactivatedNotice(employee.name, answer, Boolean(employee.other_companies))).catch(() => {})
            }
          />
        ) : (
          <Button variant="secondary" size="sm" disabled={busy} onClick={() => patch({ is_active: true }).catch(() => {})}>
            Reactivate
          </Button>
        )}
      </div>
      <p className="text-xs text-muted">{ROLE_RULE}</p>
      <Switch
        label="Direct messages"
        description={directMessagesNote(employee, companyDirectMessages)}
        checked={employee.direct_messages !== false}
        disabled={busy || companyDirectMessages === false}
        onChange={(value) => patch({ direct_messages: value }).catch(() => {})}
      />
      {renaming && (
        <NameForm
          person={employee}
          onSubmit={async (body) => {
            await patch(body);
            setRenaming(false);
          }}
          onCancel={() => setRenaming(false)}
        />
      )}
      {resetting && (
        <ResetPasswordForm
          onSubmit={async (password) => {
            await patch({ password }, `New temporary password set. ${employee.name} was logged out.`);
            setResetting(false);
          }}
          onCancel={() => setResetting(false)}
        />
      )}
      {notice && <Alert tone="success">{notice}</Alert>}
      <ErrorMessage error={error} />
      <details className="group rounded-lg border border-border bg-surface-2/60">
        <summary className="flex cursor-pointer list-none items-center gap-2 px-3 py-2.5 text-sm font-medium [&::-webkit-details-marker]:hidden">
          <ChevronRightIcon className="h-4 w-4 text-muted transition-transform group-open:rotate-90" />
          Calendar feed link
        </summary>
        <div className="border-t border-border px-3 py-3">
          <CalendarLinks
            links={employee}
            // ConfirmButton shows any error itself.
            onRegenerate={async () =>
              onChange(await api(`/api/employees/${employee.id}/calendar_token`, { method: "POST" }))
            }
          />
        </div>
      </details>
    </li>
  );
}

export function NameForm({ person, onSubmit, onCancel, submitLabel = "Save name" }) {
  const { error, submitting, handleSubmit } = useSubmit(onSubmit, true);

  return (
    <form
      onSubmit={(event) => {
        const form = new FormData(event.target);
        handleSubmit(event, { first_name: form.get("first_name"), last_name: form.get("last_name") });
      }}
      className="space-y-3 rounded-lg bg-surface-2 p-3"
    >
      <div className="grid grid-cols-2 gap-3">
        <Input label="First name" name="first_name" defaultValue={person.first_name || ""} maxLength={60} required />
        <Input label="Last name" name="last_name" defaultValue={person.last_name || ""} maxLength={60} required />
      </div>
      <div className="flex flex-wrap justify-end gap-2">
        {onCancel && (
          <Button variant="ghost" onClick={onCancel}>
            Cancel
          </Button>
        )}
        <Button type="submit" disabled={submitting}>
          {submitting ? "Saving…" : submitLabel}
        </Button>
      </div>
      <ErrorMessage error={error} />
    </form>
  );
}

function ResetPasswordForm({ onSubmit, onCancel }) {
  const { error, submitting, handleSubmit } = useSubmit(onSubmit, true);

  return (
    <form
      onSubmit={(event) => handleSubmit(event, new FormData(event.target).get("password"))}
      className="flex flex-wrap items-end gap-2 rounded-lg bg-surface-2 p-3"
    >
      <div role="note" className="w-full rounded-lg border border-warning/40 bg-warning-soft px-3 py-2 text-sm text-warning-soft-fg">
        <p className="font-medium">{RESET_REMOVES_NOTE}</p>
        <p className="mt-1">{RESET_INSTEAD_NOTE}</p>
      </div>
      <div className="min-w-48 flex-1">
        <Input
          label="New temporary password"
          name="password"
          type="text"
          autoComplete="off"
          minLength={MIN_PASSWORD}
          required
        />
      </div>
      <Button variant="ghost" onClick={onCancel}>
        Cancel
      </Button>
      <Button type="submit" disabled={submitting}>
        Set password
      </Button>
      <p className="w-full text-xs text-muted">{OWN_PASSWORD_NOTE}</p>
      <div className="w-full">
        <ErrorMessage error={error} />
      </div>
    </form>
  );
}

function BusinessSettings({ business, setData, loadError }) {
  const [saved, setSaved] = useState(false);
  const { error, submitting, handleSubmit } = useSubmit(async (body) => {
    setSaved(false);
    setData(await api("/api/business", { method: "PATCH", body }));
    setSaved(true);
  }, false);
  const zones = timeZoneOptions();

  if (loadError) return <ErrorMessage error={loadError} />;
  if (!business) return null;

  return (
    <Card
      title="Business time zone"
      description="Job times are in this zone. Employee calendar feeds use it so jobs show at the right hour."
    >
      <form
        onSubmit={(event) => handleSubmit(event, { timezone: new FormData(event.target).get("timezone") })}
        className="flex flex-wrap items-end gap-3"
      >
        <div className="min-w-56 flex-1">
          <Input
            key={business.timezone}
            label="Time zone"
            name="timezone"
            list="time-zones"
            defaultValue={business.timezone}
            required
          />
          <datalist id="time-zones">
            {zones.map((zone) => <option key={zone} value={zone} />)}
          </datalist>
        </div>
        <Button type="submit" disabled={submitting}>
          {submitting ? "Saving…" : "Save"}
        </Button>
      </form>
      {saved && <Alert tone="success" className="mt-3">Saved.</Alert>}
      <ErrorMessage error={error} className="mt-3" />
    </Card>
  );
}
