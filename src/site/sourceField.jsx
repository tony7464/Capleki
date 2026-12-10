import { FieldLabel } from "@puckeditor/core";
import { BUSINESS_DETAILS } from "./hours";
import { PANEL_NOTE } from "./panelStyles";

// A block's choice between "My business details" and "Type them here", with a few lines
// of help under it and a link to Business details. field: { label, options, notes, link }.
// link: false leaves the link out, for a choice with help that is not about Business
// details (how a request band asks: a link or the form on the page).
// A block saved before it had this setting reads from the business, the first option.
// The choices and the link are 44px tall on a phone, for a finger.
export function SourceField({ field, name, id, value, onChange, readOnly }) {
  const chosen = field.options.some((option) => option.value === value) ? value : field.options[0].value;
  const group = id || name;
  return (
    <FieldLabel label={field.label} el="div" readOnly={readOnly}>
      <div role="radiogroup" aria-label={field.label} className="flex flex-col gap-1">
        {field.options.map((option) => (
          <label key={option.value} className="flex min-h-8 cursor-pointer items-center gap-2 text-sm text-slate-800 max-md:min-h-11">
            <input
              type="radio"
              name={group}
              value={option.value}
              checked={chosen === option.value}
              onChange={() => onChange(option.value)}
              disabled={readOnly}
              className="h-4 w-4 accent-blue-600"
            />
            {option.label}
          </label>
        ))}
      </div>
      <div className="mt-2 space-y-1">
        {field.notes.map((note) => (
          <p key={note} className={PANEL_NOTE}>{note}</p>
        ))}
        {field.link !== false && (
          <a href={BUSINESS_DETAILS} target="_blank" rel="noopener noreferrer" className="inline-flex items-center text-xs font-medium text-blue-700 underline max-md:min-h-11">
            Open Business details
          </a>
        )}
      </div>
    </FieldLabel>
  );
}
