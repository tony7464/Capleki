// "Add from my team" in the Team block's editor box (listField.jsx): which people of the
// crew list to offer, and what is copied for each. Only a name, and only the first name
// unless the owner asks for last names too. Nothing else about a person is ever copied.

// The crew list (GET /api/employees) as people to offer: active ones only, by first name,
// with the last name kept apart. Only the first_name and last_name boxes are read, never
// "name": the server fills that with the login username when a person has no name typed,
// and a login name must never reach the website. Someone with no first name is left out
// (teamUnnamed counts them, so the editor can say why).
function active(employees) {
  return (Array.isArray(employees) ? employees : []).filter((person) => person && person.is_active !== false && !person.pending);
}

function part(value) {
  return typeof value === "string" ? value.trim() : "";
}

export function teamPeople(employees) {
  return active(employees)
    .map((person) => ({ id: person.id, first: part(person.first_name), last: part(person.last_name) }))
    .filter((person) => person.first);
}

// How many active people have no first name, so cannot be offered.
export function teamUnnamed(employees) {
  return active(employees).filter((person) => !part(person.first_name)).length;
}

// The name a person goes by on the site: first name only, unless the owner adds last names.
export function teamName(person, withLast) {
  return withLast && person.last ? `${person.first} ${person.last}` : person.first;
}

// Whether a person is already in the block, by first name or by whole name.
export function teamOnList(person, items) {
  const named = new Set((Array.isArray(items) ? items : []).map((item) => (item && typeof item.name === "string" ? item.name.trim().toLowerCase() : "")));
  return named.has(person.first.toLowerCase()) || named.has(teamName(person, true).toLowerCase());
}

// The ticked people as new items of the Team block, at most room of them. Only a name: the
// owner types each one's role and words. Someone already in the block (items) is skipped,
// so nobody shows twice.
export function fromTeam(people, ticked, withLast, room, items = []) {
  return people
    .filter((person) => ticked.includes(person.id) && !teamOnList(person, items))
    .slice(0, Math.max(0, room))
    .map((person) => ({ name: teamName(person, withLast), role: "", photo: "", text: "" }));
}
