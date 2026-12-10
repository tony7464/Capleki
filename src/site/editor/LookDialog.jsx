import { useEffect, useRef, useState } from "react";
import { api } from "../../api";
import ErrorMessage from "../../components/ErrorMessage";
import { Checkbox, FormActions, Select } from "../../components/Field";
import { Button } from "../../components/ui/Button";
import { Alert } from "../../components/ui/Feedback";
import { Modal } from "../../components/ui/Modal";
import { cx } from "../../components/ui/styles";
import ConflictNotice from "../ConflictNotice";
import { ifMatch, isConflict, SETTINGS_CHANGED } from "../saveConflict";
import { DEFAULT_COLOR, HEADING_CLASS, themeVars, withDefaults } from "../siteUtils";
import { applyPreset, hardOnButtons, keepColorChange, LOOK_CHOICES, LOOK_FIELDS, LOOK_KEYS, lookOf, ownColor, PRESETS } from "../styles";
import { fieldError } from "./editorBits";

const LOOK_LABELS = { font: "Letters", mode: "Background", shape: "Corners", spacing: "Space", header: "Header" };

// One look as a small sample: the header bar with the name, a heading, and a button, in the
// look's own colors, letters and corners. Only for seeing: the card around it is the button.
export function LookSample({ settings, name, button }) {
  const centered = settings.header === "center";
  return (
    <span
      aria-hidden="true"
      className="block overflow-hidden rounded-lg border border-border"
      style={{ ...themeVars(settings), background: "var(--site-bg)", color: "var(--site-fg)" }}
    >
      <span className={cx("block truncate border-b px-2 py-1.5 text-xs", HEADING_CLASS, centered && "text-center")} style={{ borderColor: "var(--site-border)" }}>
        {name}
      </span>
      <span className="block px-2 py-2.5" style={{ background: "var(--site-alt)" }}>
        <span className={cx("block text-sm leading-tight", HEADING_CLASS)}>Our work</span>
        <span
          className="mt-2 inline-block rounded-[var(--site-button-radius)] px-2 py-1 text-[11px] font-semibold"
          style={{ background: "var(--site-color)", color: "var(--site-on-color)" }}
        >
          {button}
        </span>
      </span>
    </span>
  );
}

// What is inside the Look dialog: the five looks, "Keep my color", and the fine-tune choices.
// look: the look's settings as they are now (see styles.js). mine: the owner's own color, which
// the samples show while "Keep my color" is ticked. name and button: the site's name and header
// button words, for the samples. onPick(id) picks a look; onSet(key, value) changes one
// setting; onKeepColor(on) ticks or unticks "Keep my color". errors: the server's, by setting.
// disabled: while the look is being saved, nothing in here can be changed.
// From 1024 px up the dialog is a narrow panel at the right (Modal seeThrough), so the cards
// and choices take fewer columns there.
export function LookPicker({ look, mine, keepColor, name, button, error, disabled = false, onPick, onSet, onKeepColor }) {
  const color = /^#[0-9a-fA-F]{6}$/.test(look.color) ? look.color : DEFAULT_COLOR;
  return (
    <fieldset disabled={disabled} className="min-w-0 space-y-5">
      <p className="text-sm text-muted">Pick a look. Your words and photos stay the same. Only colors, letters and shapes change.</p>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-5 lg:grid-cols-3">
        {PRESETS.map((preset) => {
          const picked = look.style === preset.id;
          return (
            <button
              key={preset.id}
              type="button"
              data-look-card=""
              aria-pressed={picked}
              onClick={() => onPick(preset.id)}
              className={cx(
                "tap-target block rounded-xl border-2 p-1.5 text-left transition hover:bg-surface-2",
                picked ? "border-primary bg-surface-2" : "border-transparent",
              )}
            >
              <LookSample settings={applyPreset(look, preset.id, { keepColor, mine })} name={name} button={button} />
              <span className="mt-1.5 block text-center text-sm font-medium text-fg">{preset.label}</span>
            </button>
          );
        })}
      </div>
      <Checkbox label="Keep my color" checked={keepColor} onChange={(event) => onKeepColor(event.target.checked)} />
      <div className="space-y-3 border-t border-border pt-4">
        <h3 className="text-sm font-semibold text-fg">Fine-tune</h3>
        <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-2">
          <label className="block">
            <span className="mb-1.5 block text-sm font-medium text-fg">Color</span>
            <input
              type="color"
              value={color}
              onChange={(event) => onSet("color", event.target.value)}
              className="h-11 w-full cursor-pointer rounded-lg border border-border-strong bg-surface p-1"
            />
            {fieldError(error, "color") && <span className="mt-1.5 block text-xs font-medium text-danger">{fieldError(error, "color")}</span>}
          </label>
          {Object.entries(LOOK_LABELS).map(([key, label]) => (
            <Select key={key} label={label} value={look[key]} onChange={(event) => onSet(key, event.target.value)} error={fieldError(error, key)}>
              {LOOK_CHOICES[key].map(([value, words]) => (
                <option key={value} value={value}>{words}</option>
              ))}
            </Select>
          ))}
        </div>
        {hardOnButtons(color) && (
          <Alert tone="info" inline>This color is hard to read on buttons. We darkened it for words.</Alert>
        )}
      </div>
    </fieldset>
  );
}

// The Look dialog: pick one of the five looks, then fine-tune it. The page behind it changes
// as the owner clicks (onPreview(look), or null for the look the site has). "Use this look"
// saves it as a change waiting for Publish; Cancel, Escape or the X put back what was there.
export default function LookDialog({ site, businessName, onPreview, onSaved, onReload, onClose }) {
  const all = withDefaults(site.settings, businessName);
  const start = lookOf(all);
  const [look, setLook] = useState(start);
  // The owner's own color: the site's, or one they pick by hand in Fine-tune.
  const [mine, setMine] = useState(all.color);
  // On when the site's color is the owner's own, not one a look brought.
  const [keepColor, setKeepColor] = useState(() => ownColor(all.color));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const changed = LOOK_KEYS.some((key) => look[key] !== start[key]);
  const formRef = useRef(null);

  // Keyboard focus starts on the picked look, or on the first one: the main choice here.
  // Not on a touch screen, where it would only draw a ring. (Runs after Modal has opened.)
  useEffect(() => {
    if (window.matchMedia?.("(pointer: coarse)").matches) return;
    const cards = formRef.current?.querySelectorAll("[data-look-card]") || [];
    ([...cards].find((card) => card.getAttribute("aria-pressed") === "true") || cards[0])?.focus();
  }, []);

  // The page behind shows the look being tried, and the site's own again once the dialog closes.
  useEffect(() => {
    onPreview(changed ? look : null);
  }, [look, changed, onPreview]);
  useEffect(() => () => onPreview(null), [onPreview]);

  const pick = (id) => setLook((current) => applyPreset(current, id, { keepColor, mine }));
  const set = (key, value) => {
    // A color picked by hand is the owner's own: the next look picked keeps it.
    if (key === "color") {
      setMine(value);
      setKeepColor(true);
    }
    setLook((current) => ({ ...current, [key]: value }));
  };
  // Ticking the box brings the owner's color back at once; unticking brings the look's.
  const keep = (on) => {
    setKeepColor(on);
    setLook((current) => keepColorChange(current, on, mine));
  };
  // While the look is being saved it cannot be cancelled: the save would still land, unseen.
  const close = () => {
    if (!busy) onClose();
  };

  async function save(event) {
    event.preventDefault();
    if (!changed) return onClose();
    setBusy(true);
    setError(null);
    try {
      // Settings are saved whole: everything else stays as it is.
      const body = { settings: { ...all, ...look } };
      onSaved((await api("/api/site", { method: "PATCH", body, headers: ifMatch(site.revision) })).site);
      onClose();
    } catch (err) {
      setError(err);
      setBusy(false);
    }
  }

  // A refusal shown under its own field; any other (style) shows as the general message.
  const shownInPicker = LOOK_FIELDS.some((key) => fieldError(error, key));
  return (
    <Modal title="Look" onClose={close} size="lg" dirty={changed && !busy} seeThrough focusField={false}>
      <form ref={formRef} onSubmit={save} className="space-y-4">
        <LookPicker
          look={look}
          mine={mine}
          keepColor={keepColor}
          name={all.name || "Your business"}
          button={all.cta_label || "Request a quote"}
          error={error}
          disabled={busy}
          onPick={pick}
          onSet={set}
          onKeepColor={keep}
        />
        {isConflict(error) ? (
          <ConflictNotice message={SETTINGS_CHANGED} onReload={async () => { await onReload(); onClose(); }} />
        ) : (
          error && !shownInPicker && <ErrorMessage error={error} />
        )}
        <FormActions>
          <Button variant="ghost" onClick={close} disabled={busy}>Cancel</Button>
          <Button type="submit" disabled={busy}>{busy ? "Saving…" : "Use this look"}</Button>
        </FormActions>
      </form>
    </Modal>
  );
}
