import { useCallback, useEffect, useRef, useState } from "react";
import { useParams, useSearchParams } from "react-router-dom";
import { api } from "../api";
import { sentence } from "../utils/format";
import { Input, Select, TextArea } from "../components/Field";
import PhotoPicker from "../components/PhotoPicker";
import { BusinessHeading as BusinessHeadingBase, PublicShell, StatusCard } from "../components/PublicPage";
import RequestContactFields from "../components/RequestContactFields";
import { Button } from "../components/ui/Button";
import { Alert, Spinner } from "../components/ui/Feedback";
import { CheckIcon, PlusIcon, XIcon } from "../components/ui/Icons";
import { EMPTY_REQUEST, TRAP_FIELD, fieldValue, loadFailedWords, onlyCameFromRefused, requestBody, validateRequest } from "../utils/requestForm";
import { MAX_NOTES, MAX_PREFERRED_WINDOWS, TIME_WINDOWS, fieldErrors, localToday } from "../utils/requests";

const FALLBACK_TITLE = "Request a service";
// The server treats a submit sooner than REQUEST_MIN_SECONDS (default 3) after the
// form loaded as a bot. People who fill in a form that fast (with autofill) wait a moment.
const MIN_FILL_MS = 3500;
const FIELD_ORDER = ["name", "contact", "phone", "email", "address", "service_type", "preferred_windows", "photos"];

function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// Wait until at least MIN_FILL_MS have passed since loadedAt.
function waitForMinimumTime(loadedAt) {
  const early = MIN_FILL_MS - (Date.now() - loadedAt);
  return early > 0 ? wait(early) : Promise.resolve();
}

function fetchForm(token) {
  return api(`/api/public/requests/${encodeURIComponent(token)}`, { skipAuth: true });
}

function dayAfter(days) {
  const date = new Date();
  date.setDate(date.getDate() + days);
  const pad = (value) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function Shell({ title, children }) {
  return (
    <PublicShell title={title} footer="Request form by Capleki">
      {children}
    </PublicShell>
  );
}

function BusinessHeading({ name, subtitle }) {
  return <BusinessHeadingBase name={name} fallback={FALLBACK_TITLE} subtitle={subtitle} />;
}

function Section({ title, children }) {
  return (
    <fieldset className="space-y-4 border-t border-border pt-5 first:border-t-0 first:pt-0">
      <legend className="float-left mb-1 w-full text-xs font-semibold uppercase tracking-wide text-muted">{title}</legend>
      {children}
    </fieldset>
  );
}

// A field's label with "(optional)" after it, as Photos and Preferred days have. Name,
// Address and Service carry no mark: every field without one is needed.
function Optional({ label }) {
  return (
    <>
      {label} <span className="font-normal text-muted">(optional)</span>
    </>
  );
}

function PreferredWindows({ rows, onChange, error, disabled }) {
  const today = localToday();
  const last = dayAfter(365);

  function update(index, patch) {
    onChange(rows.map((row, i) => (i === index ? { ...row, ...patch } : row)));
  }

  return (
    <div>
      <p className="mb-1.5 text-sm font-medium text-fg">
        Preferred days <span className="font-normal text-muted">(optional, up to {MAX_PREFERRED_WINDOWS})</span>
      </p>
      {rows.length > 0 && (
        <ul className="space-y-2">
          {rows.map((row, index) => (
            <li key={row.key} className="flex items-center gap-2">
              <input
                type="date"
                value={row.date}
                min={today}
                max={last}
                onChange={(event) => update(index, { date: event.target.value })}
                aria-label={`Preferred day ${index + 1}`}
                aria-invalid={error && !row.date ? true : undefined}
                disabled={disabled}
                className="field min-w-0 flex-[3]"
              />
              <select
                value={row.window}
                onChange={(event) => update(index, { window: event.target.value })}
                aria-label={`Time of day for preferred day ${index + 1}`}
                disabled={disabled}
                className="field min-w-0 flex-[2]"
              >
                {TIME_WINDOWS.map(([value, label]) => (
                  <option key={value} value={value}>{label}</option>
                ))}
              </select>
              <Button
                variant="ghost"
                size="icon"
                onClick={() => onChange(rows.filter((_, i) => i !== index))}
                aria-label={`Remove preferred day ${index + 1}`}
                disabled={disabled}
              >
                <XIcon className="h-4 w-4" />
              </Button>
            </li>
          ))}
        </ul>
      )}
      {rows.length < MAX_PREFERRED_WINDOWS && (
        <Button
          variant="soft"
          size="sm"
          className={rows.length ? "mt-2" : undefined}
          disabled={disabled}
          onClick={() =>
            onChange([...rows, { key: `${Date.now()}-${rows.length}`, date: "", window: "any" }])
          }
        >
          <PlusIcon />
          {rows.length ? "Add another day" : "Add a preferred day"}
        </Button>
      )}
      {error && <p className="mt-1.5 text-xs font-medium text-danger">{error}</p>}
    </div>
  );
}

export default function PublicRequestPage() {
  const { token } = useParams();
  // Opened from a button on the business's website (siteUtils.requestHref adds "from=website"):
  // the request is sent with came_from "website", so it counts in the owner's website Results.
  const [params] = useSearchParams();
  const cameFrom = params.get("from") === "website" ? "website" : undefined;
  return <PublicRequest key={token} token={token} cameFrom={cameFrom} />;
}

function PublicRequest({ token, cameFrom }) {
  // status: loading | missing | closed | open | sent | failed
  const [status, setStatus] = useState("loading");
  const [form, setForm] = useState(null);
  // What was sent, for the thanks ("by phone or email").
  const [sent, setSent] = useState(EMPTY_REQUEST);
  // Bumped by "Send another request", so the form starts empty again.
  const [round, setRound] = useState(0);
  // Why the form could not load, when the server said (a wait after too many tries).
  const [loadError, setLoadError] = useState(null);

  const applyForm = useCallback((data) => {
    setForm(data);
    setStatus(data.accepting ? "open" : "closed");
  }, []);
  const applyLoadError = useCallback((err) => {
    setLoadError(loadFailedWords(err));
    setStatus(err.status === 404 ? "missing" : "failed");
  }, []);

  // Load again (after "Send another", or when the form changed while open).
  async function load() {
    try {
      const data = await fetchForm(token);
      applyForm(data);
      return data;
    } catch (err) {
      applyLoadError(err);
      return null;
    }
  }

  useEffect(() => {
    let cancelled = false;
    fetchForm(token)
      .then((data) => {
        if (!cancelled) applyForm(data);
      })
      .catch((err) => {
        if (!cancelled) applyLoadError(err);
      });
    return () => {
      cancelled = true;
    };
  }, [token, applyForm, applyLoadError]);

  useEffect(() => {
    const name = form?.business_name;
    document.title = name ? `${name} · Request a service` : FALLBACK_TITLE;
    return () => {
      document.title = "Capleki";
    };
  }, [form?.business_name]);

  async function sendAnother() {
    setSent(EMPTY_REQUEST);
    setRound((value) => value + 1);
    setStatus("loading");
    await load();
  }

  if (status === "loading") {
    return (
      <Shell>
        <div role="status" className="flex items-center justify-center gap-3 py-24 text-sm text-muted">
          <Spinner />
          Loading the form…
        </div>
      </Shell>
    );
  }
  if (status === "missing") {
    return (
      <Shell title={<BusinessHeading name={null} />}>
        <StatusCard title="This link does not work">
          The request form may have moved to a new link. Ask the business for their current link.
        </StatusCard>
      </Shell>
    );
  }
  if (status === "failed") {
    return (
      <Shell title={<BusinessHeading name={null} />}>
        <StatusCard title="The form could not load">
          <p>{loadError}</p>
          <Button className="mt-4" variant="secondary" onClick={() => { setStatus("loading"); load(); }}>
            Try again
          </Button>
        </StatusCard>
      </Shell>
    );
  }
  if (status === "closed") {
    return (
      <Shell title={<BusinessHeading name={form.business_name} />}>
        <StatusCard title="Not accepting requests right now">
          {form.business_name || "This business"} is not taking new requests through this form at the moment. Please
          check back later, or contact them directly.
        </StatusCard>
      </Shell>
    );
  }
  if (status === "sent") {
    return (
      <Shell title={<BusinessHeading name={form?.business_name} />}>
        <StatusCard icon={CheckIcon} tone="success" title="Thanks, your request was sent">
          <p>
            {form?.business_name || "The business"} will get back to you
            {sent.email.trim() && sent.phone.trim() ? " by phone or email" : sent.email.trim() ? " by email" : " by phone"}{" "}
            soon.
          </p>
          <Button className="mt-5" variant="secondary" onClick={sendAnother}>
            Send another request
          </Button>
        </StatusCard>
      </Shell>
    );
  }

  return (
    <Shell title={<BusinessHeading name={form.business_name} subtitle="Tell us about the job and we will get back to you." />}>
      <RequestForm
        key={round}
        token={token}
        form={form}
        cameFrom={cameFrom}
        onReload={load}
        onSent={(values) => {
          setSent(values);
          setStatus("sent");
          window.scrollTo({ top: 0 });
        }}
      />
    </Shell>
  );
}

// The request form itself: on the request page above, and on a business's own website
// (site/QuoteForm.jsx), so both ask for the same things in the same words, with the same
// box for consent to texts.
// token: the form's link token. form: what GET /api/public/requests/<token> gave
// ({ business_name, service_types, form_token }); its time is when the form loaded, for the
// server's too-fast check. onReload() loads the form again and answers its new data (or null)
// after the server says it changed. onSent(values) is told what was sent.
// cameFrom: "website" from the business's website. demo: drawn to look at only (the website
// editor and the owner's preview): nothing can be typed or sent.
// className: the form's box. sendStyle: the Send button's colors and corners (a website's own).
export function RequestForm({ token, form, onReload, onSent, cameFrom, demo = false, className, sendStyle }) {
  const [values, setValues] = useState(EMPTY_REQUEST);
  const [windows, setWindows] = useState([]);
  const [photos, setPhotos] = useState([]);
  const [errors, setErrors] = useState({});
  const [formError, setFormError] = useState(null);
  const [notice, setNotice] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const [blockedUntil, setBlockedUntil] = useState(0);
  const loadedAt = useRef(0);
  const formRef = useRef(null);

  // A newly loaded form starts the too-fast clock again.
  useEffect(() => {
    loadedAt.current = Date.now();
  }, [form]);

  // After a 429, keep Send off until the wait is over.
  useEffect(() => {
    if (!blockedUntil) return undefined;
    const id = setTimeout(() => setBlockedUntil(0), Math.max(0, blockedUntil - Date.now()));
    return () => clearTimeout(id);
  }, [blockedUntil]);

  function setValue(name) {
    return (event) => {
      const value = fieldValue(event);
      setValues((current) => ({ ...current, [name]: value }));
      setErrors((current) => {
        if (!current[name] && !(current.contact && (name === "phone" || name === "email"))) return current;
        const next = { ...current, [name]: undefined };
        if (name === "phone" || name === "email") next.contact = undefined;
        return next;
      });
    };
  }

  // Check one field when the person leaves it, so mistakes show before Send.
  function checkField(name) {
    return () => {
      // Empty fields are only flagged on Send, so tabbing past one is not an error.
      if (!values[name].trim()) return;
      const found = validateRequest(values, windows);
      setErrors((current) => ({ ...current, [name]: found[name] }));
    };
  }

  function focusFirstError(found) {
    const first = FIELD_ORDER.find((key) => found[key]);
    if (!first) return;
    const name = first === "contact" ? "phone" : first;
    const element = formRef.current?.querySelector(`[name="${name}"]`);
    element?.focus();
  }

  async function submit(event) {
    event.preventDefault();
    if (demo) return;
    setFormError(null);
    setNotice(null);
    const found = validateRequest(values, windows);
    if (Object.values(found).some(Boolean)) {
      setErrors(found);
      focusFirstError(found);
      return;
    }
    setErrors({});
    setSubmitting(true);
    const send = (from) =>
      api(`/api/public/requests/${encodeURIComponent(token)}`, {
        method: "POST",
        skipAuth: true,
        body: requestBody(values, { windows, photos, formToken: form.form_token, cameFrom: from }),
      });
    try {
      await waitForMinimumTime(loadedAt.current);
      try {
        await send(cameFrom);
      } catch (err) {
        // A server from before came_from refuses it as unknown. Send again without it, so the
        // request still lands (it is then not marked as from the website).
        if (!cameFrom || !onlyCameFromRefused(err)) throw err;
        await send(undefined);
      }
      // 201 (saved) and 202 both mean "sent" here.
      photos.forEach((photo) => URL.revokeObjectURL(photo.previewUrl));
      onSent(values);
    } catch (err) {
      handleError(err);
    } finally {
      setSubmitting(false);
    }
  }

  async function handleError(err) {
    const found = fieldErrors(err);
    if (err.status === 429) {
      setBlockedUntil(Date.now() + (err.retryAfter || 60) * 1000);
      setFormError(err.message);
      return;
    }
    if (err.status === 404) {
      // The form was turned off or its link replaced while this page was open.
      await onReload();
      return;
    }
    if (err.status === 413) {
      setErrors({ photos: found.body || "The photos are too large. Remove one or two and try again." });
      return;
    }
    if (found.form_token) {
      // An old form: get a fresh one, keep everything typed, and ask to send again.
      const fresh = await onReload();
      if (fresh?.accepting) setNotice("This form had been open a long time, so it was refreshed. Press Send request again.");
      return;
    }
    if (err.status === 400 && Object.keys(found).length) {
      const known = Object.fromEntries(FIELD_ORDER.filter((key) => found[key]).map((key) => [key, found[key]]));
      setErrors(known);
      const other = Object.entries(found).filter(([key]) => !FIELD_ORDER.includes(key));
      if (other.length) setFormError(other.map(([, message]) => message).join(" "));
      else setFormError("Please fix the highlighted fields.");
      focusFirstError(known);
      return;
    }
    setFormError(err.status ? err.message : "Could not send. Check your connection and try again.");
  }

  const sendDisabled = demo || submitting || blockedUntil > 0;

  return (
    <form
      ref={formRef}
      onSubmit={submit}
      noValidate
      className={className || "space-y-5 rounded-2xl border border-border bg-surface p-4 shadow-card sm:p-6"}
    >
      {/* demo: every box is there to see, and none can be used. */}
      <fieldset disabled={demo} className="min-w-0 space-y-5">
        <Section title="Your details">
          <Input
            label="Name"
            name="name"
            autoComplete="name"
            value={values.name}
            onChange={setValue("name")}
            onBlur={checkField("name")}
            error={errors.name}
            maxLength={120}
            required
          />
          <RequestContactFields
            businessName={form.business_name}
            values={values}
            errors={errors}
            onChange={setValue}
            onBlur={checkField}
          />
        </Section>

        <Section title="The job">
          <Input
            label="Address"
            name="address"
            autoComplete="street-address"
            value={values.address}
            onChange={setValue("address")}
            onBlur={checkField("address")}
            error={errors.address}
            maxLength={300}
            required
          />
          <Select
            label="Service"
            name="service_type"
            value={values.service_type}
            onChange={setValue("service_type")}
            error={errors.service_type}
            required
          >
            <option value="" disabled>
              Pick a service
            </option>
            {(form.service_types || []).map((service) => (
              <option key={service} value={service}>{service}</option>
            ))}
          </Select>
        </Section>

        <Section title="When works for you">
          <PreferredWindows
            rows={windows}
            onChange={(rows) => {
              setWindows(rows);
              setErrors((current) => ({ ...current, preferred_windows: undefined }));
            }}
            error={errors.preferred_windows}
            disabled={submitting || demo}
          />
          <Input
            label={<Optional label="Other timing" />}
            name="preferred_text"
            value={values.preferred_text}
            onChange={setValue("preferred_text")}
            placeholder="For example: weekday evenings after 5"
            maxLength={300}
          />
        </Section>

        <Section title="Anything else">
          <TextArea
            label={<Optional label="Notes" />}
            name="notes"
            rows="4"
            value={values.notes}
            onChange={setValue("notes")}
            placeholder="What needs doing, access, pets, parking…"
            maxLength={MAX_NOTES}
            hint={values.notes.length > MAX_NOTES - 200 ? `${MAX_NOTES - values.notes.length} characters left` : undefined}
          />
          <PhotoPicker
            photos={photos}
            onChange={(next) => {
              setPhotos(next);
              setErrors((current) => ({ ...current, photos: undefined }));
            }}
            error={errors.photos}
            disabled={submitting || demo}
          />
        </Section>
      </fieldset>

      {/* A trap for bots: hidden from people and screen readers, never focused. Its name and
          label are made up, so autofill and password managers leave it alone (TRAP_FIELD). */}
      <div aria-hidden="true" className="absolute -left-[10000px] top-auto h-px w-px overflow-hidden">
        <label>
          {TRAP_FIELD.label}
          <input
            type="text"
            name={TRAP_FIELD.name}
            tabIndex={-1}
            autoComplete="off"
            value={values.website}
            onChange={setValue("website")}
          />
        </label>
      </div>

      {notice && <Alert tone="info">{notice}</Alert>}
      {formError && <Alert tone="danger">{formError}</Alert>}
      <Button type="submit" size="lg" block disabled={sendDisabled} style={sendStyle}>
        {submitting ? (
          <>
            <Spinner className="h-4 w-4 text-current" />
            Sending…
          </>
        ) : (
          "Send request"
        )}
      </Button>
      <p className="text-center text-xs text-muted">
        {sentence(`Your details go only to ${form.business_name || "this business"}`)}
      </p>
    </form>
  );
}
