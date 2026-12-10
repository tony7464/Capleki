import { FieldLabel } from "@puckeditor/core";
import { useEffect, useId, useRef, useState } from "react";
import { api } from "../api";
import { PANEL_BUTTON, PANEL_INPUT, PANEL_NOTE, PANEL_QUIET } from "./panelStyles";
import { PhotoPick } from "./photoFields";
import { fromTeam, teamName, teamOnList, teamPeople, teamUnnamed } from "./teamPicks";

// The editor's box for a block's list: before and after pairs, the people on a team, a
// license and insurance list. Each item is a few boxes to fill in (text, a longer text, or
// a photo of the site's), and can be moved or removed. Help sits above the list.
//
// field: {
//   label, notes: [words], max (the format's "max" for the list),
//   itemFields: [{ name, label, kind: "text" | "textarea" | "photo", suggestions?, maxLength? }],
//   itemWord: "pair", what one item is called in buttons' names,
//   addLabel: "Add a pair", newItem: { ...what an added item starts as },
//   team: true for "Add from my team" (the Team block)
// }
// Buttons and boxes are 44px tall on a phone, for a finger.

const BUTTON = `${PANEL_BUTTON} max-md:h-11`;
const QUIET = `${PANEL_QUIET} max-md:h-11 max-md:min-w-11`;
const INPUT = `${PANEL_INPUT} max-md:h-11`;
const AREA = "min-h-16 w-full rounded-md border border-slate-300 bg-white px-2 py-1 text-base text-slate-900 placeholder:text-slate-400 md:text-sm focus:border-blue-600 focus:outline-none";
const SMALL_LABEL = "mb-1 block text-xs font-medium text-slate-600";

// The list as a list of items, whatever the data holds.
function itemsOf(value) {
  return Array.isArray(value) ? value.filter((item) => item && typeof item === "object") : [];
}

function ItemBox({ field, item, index, count, readOnly, listId, onItem, onMove, onRemove }) {
  const number = `${field.itemWord} ${index + 1}`;
  return (
    <li className="space-y-2 rounded-lg border border-slate-200 bg-white p-2">
      <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">{number[0].toUpperCase() + number.slice(1)}</p>
      {field.itemFields.map((inner) => {
        const value = typeof item[inner.name] === "string" ? item[inner.name] : "";
        const change = (next) => onItem({ ...item, [inner.name]: next });
        if (inner.kind === "photo") {
          return (
            <div key={inner.name}>
              <span className={SMALL_LABEL}>{inner.label}</span>
              <PhotoPick value={value} onChange={change} readOnly={readOnly} what={`${inner.label.toLowerCase()}, ${number}`} tall />
            </div>
          );
        }
        const Box = inner.kind === "textarea" ? "textarea" : "input";
        return (
          <label key={inner.name} className="block">
            <span className={SMALL_LABEL}>{inner.label}</span>
            <Box
              {...(Box === "input" ? { type: "text" } : { rows: 3 })}
              value={value}
              onChange={(event) => change(event.target.value)}
              maxLength={inner.maxLength}
              list={inner.suggestions ? `${listId}-${inner.name}` : undefined}
              disabled={readOnly}
              className={Box === "input" ? INPUT : AREA}
            />
          </label>
        );
      })}
      <div className="flex flex-wrap">
        <button type="button" className={QUIET} data-move="-1" onClick={() => onMove(-1)} disabled={readOnly || index === 0} aria-label={`Move ${number} earlier`} title="Earlier">↑</button>
        <button type="button" className={QUIET} data-move="1" onClick={() => onMove(1)} disabled={readOnly || index === count - 1} aria-label={`Move ${number} later`} title="Later">↓</button>
        <button type="button" className={QUIET} onClick={onRemove} disabled={readOnly} aria-label={`Remove ${number}`}>Remove</button>
      </div>
    </li>
  );
}

export function ListField({ field, value, onChange, readOnly }) {
  const listId = useId();
  const items = itemsOf(value);
  const room = field.max - items.length;

  const setItem = (index, next) => onChange(items.map((item, at) => (at === index ? next : item)));
  const remove = (index) => onChange(items.filter((_item, at) => at !== index));
  // After a move, keyboard focus follows the item to its new place, on the same button (or
  // the other one when the item reaches the end and that button turns off). The boxes are
  // drawn by position, so without this focus would stay on the item that took its place.
  const listRef = useRef(null);
  const moved = useRef(null);
  const move = (index, by) => {
    const next = [...items];
    [next[index], next[index + by]] = [next[index + by], next[index]];
    moved.current = { index: index + by, by };
    onChange(next);
  };
  useEffect(() => {
    const where = moved.current;
    if (!where || !listRef.current) return;
    moved.current = null;
    const box = listRef.current.children[where.index];
    const same = box?.querySelector(`[data-move="${where.by}"]`);
    const target = same && !same.disabled ? same : box?.querySelector(`[data-move="${-where.by}"]`);
    target?.focus();
  });

  return (
    <FieldLabel label={field.label} el="div" readOnly={readOnly}>
      {field.notes?.length > 0 && (
        <div className="mb-2 space-y-1">
          {field.notes.map((note) => (
            <p key={note} className={PANEL_NOTE}>{note}</p>
          ))}
        </div>
      )}
      {items.length > 0 && (
        <ol ref={listRef} className="space-y-2">
          {items.map((item, index) => (
            <ItemBox
              key={index}
              field={field}
              item={item}
              index={index}
              count={items.length}
              readOnly={readOnly}
              listId={listId}
              onItem={(next) => setItem(index, next)}
              onMove={(by) => move(index, by)}
              onRemove={() => remove(index)}
            />
          ))}
        </ol>
      )}
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <button type="button" className={BUTTON} onClick={() => onChange([...items, { ...field.newItem }])} disabled={readOnly || room <= 0}>
          {field.addLabel}
        </button>
        {field.team && <FromTeam items={items} room={room} readOnly={readOnly} onAdd={(added) => onChange([...items, ...added])} />}
      </div>
      {room <= 0 && <p className={`mt-2 ${PANEL_NOTE}`}>This block holds up to {field.max}.</p>}
      {field.itemFields
        .filter((inner) => inner.suggestions)
        .map((inner) => (
          <datalist key={inner.name} id={`${listId}-${inner.name}`}>
            {inner.suggestions.map((words) => (
              <option key={words} value={words} />
            ))}
          </datalist>
        ))}
    </FieldLabel>
  );
}

// Said when some people on the team have no first name typed, so are not offered.
function unnamedNote(count) {
  return `${count === 1 ? "1 person has" : `${count} people have`} no first name. Add one under Employees to add them here.`;
}

// "Add from my team": the crew list with a tick box for each person, none ticked. Only
// first names, unless the owner ticks "Add last names too".
function FromTeam({ items, room, readOnly, onAdd }) {
  const [open, setOpen] = useState(false);
  const [people, setPeople] = useState(null);
  const [unnamed, setUnnamed] = useState(0);
  const [failed, setFailed] = useState(false);
  const [ticked, setTicked] = useState([]);
  const [withLast, setWithLast] = useState(false);

  async function start() {
    setOpen(true);
    setFailed(false);
    setTicked([]);
    setWithLast(false);
    try {
      const crew = await api("/api/employees");
      setUnnamed(teamUnnamed(crew));
      setPeople(teamPeople(crew));
    } catch {
      setFailed(true);
    }
  }

  const close = () => setOpen(false);
  const toggle = (id) => setTicked((current) => (current.includes(id) ? current.filter((one) => one !== id) : [...current, id]));

  if (!open) {
    return (
      <button type="button" className={BUTTON} onClick={start} disabled={readOnly || room <= 0}>
        Add from my team
      </button>
    );
  }
  return (
    <div className="w-full space-y-2 rounded-lg border border-slate-200 bg-slate-50 p-2" role="group" aria-label="Add from my team">
      {failed ? (
        <p className="text-sm text-red-700">Your team could not be loaded. Try again.</p>
      ) : !people ? (
        <p className={PANEL_NOTE}>Loading your team…</p>
      ) : !people.length ? (
        <p className={PANEL_NOTE}>{unnamed ? unnamedNote(unnamed) : "No one is on your team yet. Add people under Employees."}</p>
      ) : (
        <>
          <p className={PANEL_NOTE}>Tick each person to add. You can add up to {room} more.</p>
          <ul className="space-y-1">
            {people.map((person) => {
              const there = teamOnList(person, items);
              return (
                <li key={person.id}>
                  <label className={`flex min-h-8 items-center gap-2 text-sm text-slate-800 max-md:min-h-11 ${there ? "" : "cursor-pointer"}`}>
                    <input
                      type="checkbox"
                      className="h-4 w-4 accent-blue-600"
                      checked={!there && ticked.includes(person.id)}
                      disabled={there}
                      onChange={() => toggle(person.id)}
                    />
                    {teamName(person, withLast)}
                    {there && <span className={PANEL_NOTE}>(already on the list)</span>}
                  </label>
                </li>
              );
            })}
          </ul>
          {unnamed > 0 && <p className={PANEL_NOTE}>{unnamedNote(unnamed)}</p>}
          <label className="flex min-h-8 cursor-pointer items-center gap-2 text-sm text-slate-800 max-md:min-h-11">
            <input type="checkbox" className="h-4 w-4 accent-blue-600" checked={withLast} onChange={(event) => setWithLast(event.target.checked)} />
            Add last names too
          </label>
        </>
      )}
      <div className="flex flex-wrap gap-2">
        {people?.length > 0 && !failed && (
          <button
            type="button"
            className={BUTTON}
            disabled={!ticked.length}
            onClick={() => {
              onAdd(fromTeam(people, ticked, withLast, room, items));
              close();
            }}
          >
            {!ticked.length ? "Add" : ticked.length > room ? `Add the first ${room}` : ticked.length === 1 ? "Add 1 person" : `Add ${ticked.length} people`}
          </button>
        )}
        {failed && (
          <button type="button" className={BUTTON} onClick={start}>
            Try again
          </button>
        )}
        <button type="button" className={QUIET} onClick={close}>
          Cancel
        </button>
      </div>
    </div>
  );
}
