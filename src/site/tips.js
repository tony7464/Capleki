// One short tip for each kind of block, shown at the top of the editor's side panel when a
// block is picked (editor/BlockTip.jsx). Every block in blockSchema.json needs one: a test
// (tests/editorHelp.test.js) fails when a block is added without a tip.
// Plain words, one or two short sentences. Never promise a fact the owner did not give.

export const TIPS = {
  Hero: "Say what you do and where, like Plumber in Omaha. Keep it short.",
  Heading: "A few words that say what the next part of the page is about.",
  Text: "Write like you talk to a customer. Short lines are easier to read on a phone.",
  Image: "Use a clear photo of your own work. Say what it shows, for people who cannot see it.",
  PhotoText: "Put a job photo beside a few words about the work.",
  Gallery: "Pick your best job photos. Ask customers before showing their homes.",
  BeforeAfter: "Use photos from the same spot, taken from the same angle.",
  Services: {
    pricebook: "Pulled from your price book. Change them in Price book, and the site updates.",
    custom: "Name each service the way your customers ask for it.",
  },
  Features: "Give real reasons people pick you, like how you clean up or how fast you call back.",
  Reviews: "Only real reviews. Ask the customer first and use their first name and town.",
  Faq: "Answer the questions customers ask you on the phone.",
  RequestQuote: "Visitors fill in a short form. It lands in your Requests.",
  Contact: "Your phone and email come from Site settings.",
  Hours: {
    business: "Shows Open now or Closed now to visitors in your time zone.",
    custom: "Type your hours the way you would say them on the phone.",
  },
  ServiceArea: {
    business: "Lists the towns from your Business details. Only town names show.",
    custom: "Type only town names. Never a customer's address.",
  },
  Team: "Show the people who come to the door. Ask each one first.",
  Credentials: "Add only what you really have, like your license number. Leave out what you do not.",
  Button: "Say what happens when it is pressed, like Request a quote.",
  Columns: "Put blocks side by side on a computer. On a phone they stack.",
  Spacer: "Adds room between two blocks.",
  Divider: "A thin line between two parts of the page.",
};

// Which "where it comes from" setting picks a block's tip, and what a block saved before the
// setting existed reads from (the first choice, like the blocks themselves).
const SOURCE_DEFAULTS = { Services: "pricebook", Hours: "business", ServiceArea: "business" };

// The tip for a picked block: its type and its settings as the page holds them. "" for none.
export function blockTip(type, props = {}) {
  const tip = TIPS[type];
  if (!tip) return "";
  if (typeof tip === "string") return tip;
  return tip[props?.source] || tip[SOURCE_DEFAULTS[type]] || "";
}

// The tip in Page settings: when the page's title names no town and the business has towns
// (Business details), suggest one. title: the page's title as Google gets it. towns: the
// business's towns; city: its own town. trade: the trade's name ("Plumbing"), or "".
export function pageTip({ title, towns = [], city = "", trade = "" }) {
  const places = [...(towns || []), city].map((town) => (typeof town === "string" ? town.trim() : "")).filter(Boolean);
  if (!places.length) return "";
  const said = ` ${(title || "").toLowerCase()} `;
  if (places.some((town) => said.includes(town.toLowerCase()))) return "";
  const town = places[0];
  return trade ? `Tip: add a town, like ${trade} in ${town}.` : `Tip: add a town to your title, like ${town}.`;
}
