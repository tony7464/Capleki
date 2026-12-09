import { useEffect, useRef, useState } from "react";
import { useLocation } from "react-router-dom";
import { api } from "../api";
import ErrorMessage from "../components/ErrorMessage";
import { ResendVerification } from "../components/VerifyEmail";
import { FormActions, Input } from "../components/Field";
import { Avatar } from "../components/ui/Avatar";
import { Badge } from "../components/ui/Badge";
import { Button } from "../components/ui/Button";
import { Card } from "../components/ui/Card";
import { Alert } from "../components/ui/Feedback";
import { MonitorIcon, MoonIcon, SunIcon } from "../components/ui/Icons";
import { PageHeader } from "../components/ui/PageHeader";
import { useAuth } from "../context/useAuth";
import { useTheme } from "../context/useTheme";
import { useSubmit } from "../hooks";
import { PASSWORD_MISMATCH, emailChangeNote, passwordsMatch } from "../utils/authFlow";
import { prettyTimeZone } from "../utils/format";
import { isOwner, roleLabel } from "../utils/roles";
import CompaniesCard from "./AccountCompanies";
import NotificationsCard from "./AccountNotifications";
import { NameForm } from "./EmployeesPage";

const MIN_PASSWORD = 8;

const THEMES = [
  ["light", "Light", SunIcon],
  ["dark", "Dark", MoonIcon],
  ["system", "Match system", MonitorIcon],
];

function AppearanceCard() {
  const { preference, setPreference } = useTheme();
  return (
    <Card title="Appearance" description="Saved on this device. Match system follows your phone or computer setting.">
      <div role="radiogroup" aria-label="Theme" className="grid grid-cols-3 gap-2">
        {THEMES.map(([value, label, Icon]) => (
          <label
            key={value}
            className="flex cursor-pointer flex-col items-center gap-2 rounded-lg border border-border-strong bg-surface px-2 py-3 text-center text-sm font-medium transition-colors hover:bg-surface-2 has-checked:border-primary has-checked:bg-primary-soft has-checked:text-primary-soft-fg has-focus-visible:ring-4 has-focus-visible:ring-ring"
          >
            <input
              type="radio"
              name="theme"
              value={value}
              checked={preference === value}
              onChange={() => setPreference(value)}
              className="sr-only"
            />
            <Icon className="h-5 w-5" />
            {label}
          </label>
        ))}
      </div>
    </Card>
  );
}

function NameCard() {
  const { user, refresh } = useAuth();
  const [saved, setSaved] = useState(false);
  return (
    <Card
      title="Your name"
      description="Your team sees it on jobs and notes, and customers see your first name in visit texts."
    >
      <NameForm
        key={`${user.first_name}-${user.last_name}`}
        person={user}
        onSubmit={async (body) => {
          setSaved(false);
          await api("/api/me/name", { method: "PATCH", body });
          await refresh();
          setSaved(true);
        }}
      />
      {saved && <Alert tone="success" className="mt-3">Saved.</Alert>}
    </Card>
  );
}

function EmailCard() {
  const { user, refresh, setVerification } = useAuth();
  const owner = isOwner(user);
  const [email, setEmail] = useState(user.email || "");
  const [password, setPassword] = useState("");
  const [saved, setSaved] = useState(false);
  const { error, submitting, handleSubmit } = useSubmit(async (body) => {
    setSaved(false);
    const next = await api("/api/me/email", { method: "PATCH", body });
    // A new email starts unverified; the server sends it a link.
    setVerification(next.verification || null);
    await refresh();
    setPassword("");
    setSaved(true);
  }, false);
  const unchanged = email.trim().toLowerCase() === (user.email || "");
  // What changing or removing the email does, said before it is saved. An owner cannot
  // remove theirs at all (the server refuses it too).
  const note = emailChangeNote(user, email);

  return (
    <Card
      title="Email"
      description={
        owner
          ? "New requests from your request form are emailed here."
          : "Optional. Your business owner can see it."
      }
    >
      {owner && !user.email && (
        <Alert tone="warning" className="mb-4">
          Add an email to get notified when a client sends a request. Without one, requests still show up in
          Requests, but no email is sent.
        </Alert>
      )}
      <form
        onSubmit={(event) => handleSubmit(event, { email: email.trim() || null, current_password: password })}
        className="flex flex-col gap-3 sm:flex-row sm:items-end"
      >
        <Input
          label="Email address"
          name="email"
          type="email"
          autoComplete="email"
          value={email}
          onChange={(event) => {
            setEmail(event.target.value);
            setSaved(false);
          }}
          maxLength={254}
          className="flex-1"
        />
        {!unchanged && (
          <Input
            label="Current password"
            name="email_current_password"
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            required
            className="flex-1"
          />
        )}
        <Button type="submit" disabled={submitting || unchanged || Boolean(note?.blocked)}>
          {submitting ? "Saving…" : user.email && !email.trim() && !note?.blocked ? "Remove email" : "Save email"}
        </Button>
      </form>
      {!unchanged && <p className="mt-2 text-xs text-muted">Enter your current password to change your email.</p>}
      {note && <Alert tone={note.tone} className="mt-3">{note.text}</Alert>}
      <ErrorMessage error={error} className="mt-3" />
      {saved && <Alert tone="success" className="mt-3">{user.email ? "Email saved." : "Email removed."}</Alert>}
      {user.email && (
        <div className="mt-3 flex flex-wrap items-center gap-2 text-sm">
          <Badge tone={user.email_verified ? "success" : "warning"}>
            {user.email_verified ? "Verified" : "Not verified"}
          </Badge>
          {!user.email_verified && (
            <span className="text-muted">
              {owner
                ? "Open the link we emailed you (see the banner above) to add clients, jobs, quotes, and invoices."
                : "Open the link we emailed you to confirm it."}
            </span>
          )}
        </div>
      )}
      {/* Owners get Resend and the send result in the banner at the top of every page. */}
      {!owner && user.email && !user.email_verified && (
        <div className="mt-3">
          <ResendVerification />
        </div>
      )}
    </Card>
  );
}

// Someone logged in who has forgotten the password they use now: the reset link is
// emailed from here, so they do not have to log out to reach "Forgot your password?".
export function ForgotCurrentPassword({ email }) {
  const [sent, setSent] = useState(false);
  const { error, submitting, handleSubmit } = useSubmit(async () => {
    await api("/api/password/forgot", { method: "POST", body: { email }, skipAuth: true });
    setSent(true);
  }, false);
  // The link can only go to the email on the account.
  if (!email) return null;
  if (sent) {
    return (
      <Alert tone="success" title="Check your email">
        A link to choose a new password is on its way to {email}. It works once and expires in 1 hour.
      </Alert>
    );
  }
  return (
    // The normal gap above keeps the link's 44px tap area off the password field.
    <div className="text-sm">
      <span className="text-muted">Forgot your current password? </span>
      <button type="button" className="link tap-target" disabled={submitting} onClick={(event) => handleSubmit(event, {})}>
        {submitting ? "Sending…" : "Email me a reset link"}
      </button>
      <ErrorMessage error={error} className="mt-2" />
    </div>
  );
}

export default function AccountPage() {
  const { user, refresh } = useAuth();
  const [done, setDone] = useState(false);
  const { error, submitting, handleSubmit } = useSubmit(async (body) => {
    setDone(false);
    if (!passwordsMatch(body.new_password, body.confirm)) throw new Error(PASSWORD_MISMATCH);
    try {
      await api("/api/me/password", {
        method: "PATCH",
        body: { current_password: body.current_password, new_password: body.new_password },
      });
    } catch (err) {
      // The server's own sentence about the new password (such as "Choose a password
      // different from the one you were given."), without the field name in front.
      const refused = err?.data?.errors?.new_password;
      if (refused) throw new Error([].concat(refused).join(" "), { cause: err });
      throw err;
    }
    setDone(true);
    // Now they have their own password, direct messages open up: read the session again.
    await refresh();
  }, true);

  // The chat list links here (/account#change-password): bring the form into view.
  const passwordCard = useRef(null);
  const { hash } = useLocation();
  useEffect(() => {
    if (hash === "#change-password") passwordCard.current?.scrollIntoView({ block: "start" });
    // A join link for someone who already has an account, and the company switcher.
    if (hash === "#companies") document.getElementById("companies")?.scrollIntoView({ block: "start" });
  }, [hash]);

  function onSubmitForm(event) {
    const form = new FormData(event.target);
    handleSubmit(event, {
      current_password: form.get("current_password"),
      new_password: form.get("new_password"),
      confirm: form.get("confirm"),
    });
  }

  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader title="Account" />
      <div className="space-y-6">
        <Card>
          <div className="flex items-center gap-4">
            <Avatar person={user} size="lg" />
            <div className="min-w-0">
              <p className="flex flex-wrap items-center gap-2 text-lg font-semibold">
                {user.name}
                <Badge tone="primary">{roleLabel(user)}</Badge>
              </p>
              {user.business_name && <p className="text-sm text-fg">{user.business_name}</p>}
              <p className="text-sm text-muted">
                {user.email ? `${user.email} · ` : ""}Times in {prettyTimeZone(user.timezone)}
              </p>
            </div>
          </div>
        </Card>
        <NameCard />
        <CompaniesCard />
        <EmailCard />
        <NotificationsCard />
        <AppearanceCard />
        <div id="change-password" ref={passwordCard} className="scroll-mt-24">
        <Card title="Change password" description="Other devices are logged out; this one stays logged in.">
          {user.needs_own_password && (
            <Alert tone="info" className="mb-4">
              Choose your own password to use direct messages. Until then only group conversations work.
            </Alert>
          )}
          <form onSubmit={onSubmitForm} className="space-y-4">
            <Input
              label="Current password"
              name="current_password"
              type="password"
              autoComplete="current-password"
              required
            />
            <ForgotCurrentPassword email={user.email} />
            <div className="grid gap-4 sm:grid-cols-2">
              <Input
                label="New password"
                name="new_password"
                type="password"
                autoComplete="new-password"
                minLength={MIN_PASSWORD}
                hint={`At least ${MIN_PASSWORD} characters.`}
                required
              />
              <Input
                label="Confirm new password"
                name="confirm"
                type="password"
                autoComplete="new-password"
                minLength={MIN_PASSWORD}
                required
              />
            </div>
            <ErrorMessage error={error} />
            {done && <Alert tone="success">Password changed. Other devices were logged out; this one stays logged in.</Alert>}
            <FormActions>
              <Button type="submit" disabled={submitting}>
                {submitting ? "Saving…" : "Change password"}
              </Button>
            </FormActions>
          </form>
        </Card>
        </div>
      </div>
    </div>
  );
}
