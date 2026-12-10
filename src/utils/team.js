// The crew list (Employees page): its order, and what the role buttons do and say.

// The name with accents and case taken off, the same key the server sorts by (name_order in
// server/routes/employees.py). Compared character by character, not by locale, so both sides agree.
function nameKey(name) {
  return (name || "").normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase();
}

// By the name people read, the same way the server orders GET /api/employees, so the list
// does not move between adding someone and reloading.
export function byName(people) {
  return [...people].sort((a, b) => {
    const left = nameKey(a.name);
    const right = nameKey(b.name);
    if (left !== right) return left < right ? -1 : 1;
    return a.id - b.id;
  });
}

// One rule everywhere: making someone a manager also lets them quote on site, and making
// them an employee stops it. The quoting button changes it for one person afterwards.
// The same rule as inviting a manager and approving a join request as one.
export function roleChange(employee) {
  const manager = !employee.can_manage_clients;
  return {
    body: { can_manage_clients: manager, can_quote: manager },
    notice: manager
      ? `${employee.name} is now a manager and can quote on site.`
      : `${employee.name} is now an employee and can no longer quote on site.`,
  };
}

export const ROLE_RULE =
  "Managers can quote on site, employees cannot, unless you change it for one person with the quoting button.";

// What the owner reads after turning someone off. answer: what the server sent back;
// clocked_out is there when that person was on the clock and it was stopped for them.
// otherCompanies: their login also opens another company, which this does not touch.
export function deactivatedNotice(name, answer, otherCompanies = false) {
  const base = otherCompanies
    ? `${name} can no longer open this company. They can still log in to the other company they work for.`
    : `${name} was logged out and can no longer log in.`;
  return answer?.clocked_out ? `${base} They were on the clock, so their clock was stopped. The time so far is kept.` : base;
}

export function deactivateWarning(name, otherCompanies = false) {
  const what = otherCompanies
    ? `${name} can no longer open this company right away. They can still log in to the other company they work for.`
    : `${name} is logged out everywhere right away and cannot log in.`;
  return `${what} If they are on the clock, their clock is stopped. You can turn them back on later.`;
}

export function declineWarning(name) {
  return `This removes ${name}'s account and tells them by email. To join later they would have to sign up again.`;
}

// Runs a send with busy on, so the other buttons on the same card are held back while it
// goes. On success the card is gone, so busy stays on. On a failure busy is let go and the
// error is passed on, for the button that sent it to show.
export async function whileSending(setBusy, send) {
  setBusy(true);
  try {
    return await send();
  } catch (err) {
    setBusy(false);
    throw err;
  }
}
