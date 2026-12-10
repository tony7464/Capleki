import { SearchIcon } from "./Icons";

// A search box with the magnifier inside it, as on the Jobs, Invoices, Quotes and Requests
// lists. label is read out by screen readers; placeholder says what it searches.
export function SearchInput({ label, value, onChange, placeholder, maxLength = 100, className = "md:w-72 lg:shrink-0" }) {
  return (
    <label className={`relative block ${className}`}>
      <span className="sr-only">{label}</span>
      <SearchIcon className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-subtle" />
      <input
        type="search"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder={placeholder}
        maxLength={maxLength}
        className="field pl-9"
      />
    </label>
  );
}
