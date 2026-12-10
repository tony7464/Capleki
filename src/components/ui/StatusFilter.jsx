// A row of pills to pick one filter, as on the Jobs, Invoices, Quotes and Requests lists.
// Each pill is a radio button, so arrow keys move between them. On a narrow screen the row
// scrolls sideways; on touch screens each pill is 44px tall.
// options: [value, label] pairs. name: unique on the page, it groups the radios.
export function StatusFilter({ label = "Status", name, options, value, onChange }) {
  return (
    <div
      role="radiogroup"
      aria-label={label}
      className="-mx-4 flex gap-1.5 overflow-x-auto px-4 pb-1 sm:mx-0 sm:px-0 pointer-coarse:gap-2"
      data-noswipe
    >
      {options.map(([option, text]) => (
        <label
          key={option || "all"}
          className="inline-flex shrink-0 cursor-pointer items-center rounded-full border border-border-strong bg-surface px-3.5 py-1.5 text-sm font-medium text-muted transition-colors hover:bg-surface-2 hover:text-fg has-checked:border-primary has-checked:bg-primary-soft has-checked:text-primary-soft-fg has-focus-visible:ring-4 has-focus-visible:ring-ring pointer-coarse:min-h-11 pointer-coarse:px-4"
        >
          <input
            type="radio"
            name={name}
            value={option}
            checked={value === option}
            onChange={() => onChange(option)}
            className="sr-only"
          />
          {text}
        </label>
      ))}
    </div>
  );
}
