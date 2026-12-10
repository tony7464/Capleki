// Who a new visit is booked for (pages/NewVisitPage.jsx), and how they can be told about it.
import { fieldErrors } from "./requests";
import { mayText, normalizePhone } from "./smsConsent";

// A number on the form that the server cannot text (too short, for example).
const unreachable = (who) => Boolean(who?.phone?.trim()) && normalizePhone(who.phone) === null;

// chosen: an existing client picked on the page; serviceRequest: the request it was started
// from; customer: the new customer typed in. A request linked to a client books that client,
// so the visit's texts and emails go to the client's own name, address, number and email, by
// the client's own consent. A request without one goes by the customer's tick on the form,
// except where the business has a no on record for that number (sms_state, from the server).
export function bookingContact({ chosen, serviceRequest, customer }) {
  if (chosen) return { ...chosen, existing: true, cannot_text: unreachable(chosen) };
  if (!serviceRequest) return customer && { ...customer, cannot_text: unreachable(customer) };
  const linked = serviceRequest.client;
  if (linked) {
    return {
      ...serviceRequest,
      request: true,
      name: linked.name,
      address: linked.address,
      phone: linked.phone,
      email: linked.email,
      sms_consent: linked.sms_consent,
      sms_opt_out: linked.sms_opt_out,
      cannot_text: serviceRequest.sms_state === "no_phone" || unreachable(linked),
    };
  }
  const state = serviceRequest.sms_state;
  return {
    ...serviceRequest,
    request: true,
    sms_consent: Boolean(serviceRequest.sms_consent) && (state === undefined || state === "ok"),
    sms_opt_out: state === "opted_out",
    // A number the form took that cannot get texts.
    cannot_text: state === "no_phone" || unreachable(serviceRequest),
  };
}

// What to ask the server to send: never a text the page says will not go.
export function bookingNotify(notify, who) {
  return { ...notify, sms: Boolean(notify.sms) && mayText(who) };
}

// The boxes each step draws an error beside. An error for anything else has no box to
// sit next to, so it is shown as a message above the step's buttons.
export const CUSTOMER_STEP_FIELDS = ["name", "phone", "address", "email", "notes"];
export const VISIT_STEP_FIELDS = ["date", "time", "duration_minutes", "service_type", "employee_ids", "notes"];

// Where a refused booking is shown. Returns { step, errors, general }:
// - step: the step to show, "customer" when the server faulted the new customer's
//   details and "visit" for everything else.
// - errors: the messages that have a box on that step, by field.
// - general: an error to show as a message on that step (for ErrorMessage), or null when
//   every message already sits beside its box. So a refusal is never silent: an owner who
//   has not verified their email, a billing stop, a lost connection.
export function bookingFailure(error) {
  const nested = error?.data?.errors?.client;
  const aboutCustomer = Boolean(nested) && typeof nested === "object" && !Array.isArray(nested);
  const step = aboutCustomer ? "customer" : "visit";
  const all = aboutCustomer ? fieldErrors({ data: { errors: nested } }) : fieldErrors(error);
  const drawn = aboutCustomer ? CUSTOMER_STEP_FIELDS : VISIT_STEP_FIELDS;
  const errors = Object.fromEntries(Object.entries(all).filter(([field, message]) => drawn.includes(field) && message));
  const others = Object.entries(all).filter(([field, message]) => !drawn.includes(field) && message);
  const shown = Object.keys(errors).length > 0;
  let general = null;
  if (!shown && !aboutCustomer) {
    // Nothing to point at: the server's own message (or the browser's, with no connection).
    general = error;
  } else if (others.length || !shown) {
    const message = others.map(([, text]) => text).join(" ") || "Could not book the visit. Check the details and try again.";
    general = { message, status: error?.status, data: { code: error?.data?.code } };
  }
  return { step, errors, general };
}

// A visit started from a request or a client page (/visits/new?request_id= or ?client_id=):
// where Back on the visit step goes, { to, label }, so the request or client is not dropped
// and typed again. null when the visit was started with nobody picked, or the person has
// since chosen someone else: Back then returns to the customer step.
export function visitBackTarget({ presetRequest, presetClient, serviceRequest, chosen }) {
  if (presetRequest && serviceRequest && String(serviceRequest.id) === String(presetRequest)) {
    return { to: `/requests/${serviceRequest.id}`, label: "Back to the request" };
  }
  if (presetClient && chosen && String(chosen.id) === String(presetClient)) {
    return { to: `/clients/${chosen.id}`, label: "Back to the client" };
  }
  return null;
}

// Whether the customer step is still empty. "Quote a client you already have" is only
// offered then: it goes to a page that searches existing clients, so following it after
// typing a new customer would throw the typing away.
export function nothingTyped(customer) {
  return !Object.values(customer || {}).some((value) => (typeof value === "string" ? value.trim() : value));
}
