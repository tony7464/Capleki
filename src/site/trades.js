import { TRADES } from "../utils/businessProfile.js";

// Starter words for a new site, by trade (the guided start, site/editor/GuidedStart.jsx).
// The keys are the trades a business can pick (utils/businessProfile.js, the server's
// business_profile.TRADES); "other" is for "Something else" and for no trade at all.
//
// Each trade has:
// - hero: one line saying what the business does, shown under the Services heading
// - reasons: three reasons to choose a business like this
// - faq: four to six questions and answers
// - services: services to start from when the price book and service types are empty.
//   They are marked in the editor as examples (isExampleService). "other" has none.
// - look: the look (styles.js PRESETS) the guided start suggests first
//
// The honesty rule: these words are the same for every business, so they state nothing that
// could be untrue of one. No years, counts, awards, licenses, insurance, guarantees, prices,
// or how fast anyone answers. No answer says "Yes" to work the business may not do: the
// questions say what to send, and "Ask us" for the rest. tests/trades.test.js checks this.

const ASK = {
  question: "How do I get a quote?",
  answer: "Send a request with a few details, and photos if you have them. We will get back to you.",
};
const AREA = {
  question: "Do you work in my town?",
  answer: "See the towns we serve on this site, or ask us when you send a request.",
};

export const TRADE_COPY = {
  plumbing: {
    hero: "Leaks, drains, fixtures and water heaters, fixed with care.",
    reasons: [
      { title: "Easy to reach", text: "Call us or send a request online, with photos if you have them." },
      { title: "Clear quotes", text: "We tell you what the work involves before we start." },
      { title: "A clean job", text: "We protect your floors and tidy up when the work is done." },
    ],
    faq: [
      ASK,
      { question: "What should I do if a pipe bursts?", answer: "Turn off the main water valve, then call us." },
      { question: "What should I tell you about a slow drain?", answer: "Tell us which drain it is and what you have tried so far." },
      { question: "What helps with a water heater request?", answer: "A photo of the label on your heater. Ask us about the work you need." },
      AREA,
    ],
    services: [
      { name: "Leak repair", description: "Dripping taps, leaking pipes and running toilets." },
      { name: "Drain cleaning", description: "Slow or blocked sinks, showers and toilets." },
      { name: "Water heaters", description: "Repair and replacement." },
      { name: "Fixtures", description: "New taps, sinks and toilets put in." },
    ],
    look: "plain",
  },
  electrical: {
    hero: "Wiring, lights, outlets and panels for homes and businesses.",
    reasons: [
      { title: "Easy to reach", text: "Call us or send a request online, with photos if you have them." },
      { title: "Clear quotes", text: "We explain the work and the price before we start." },
      { title: "Safety first", text: "We check the work before we leave." },
    ],
    faq: [
      ASK,
      { question: "What should I do if I smell burning?", answer: "Turn off the power at the breaker if it is safe, then call us." },
      { question: "What should I tell you about new outlets or lights?", answer: "Tell us where you want them. Photos of the room help." },
      { question: "What helps with a panel request?", answer: "A photo of your panel with the door open. Ask us about the work you need." },
      AREA,
    ],
    services: [
      { name: "Lights and fans", description: "New lights, ceiling fans and switches." },
      { name: "Outlets", description: "New outlets and repairs." },
      { name: "Panels", description: "Panel repairs and upgrades." },
      { name: "Troubleshooting", description: "Breakers that trip and lights that flicker." },
    ],
    look: "sharp",
  },
  hvac: {
    hero: "Heating and cooling repair, service and new systems.",
    reasons: [
      { title: "Easy to reach", text: "Call us or send a request online." },
      { title: "Clear quotes", text: "We tell you what is wrong and what it takes to fix it." },
      { title: "Comfort at home", text: "We talk you through what we find, so you can decide." },
    ],
    faq: [
      ASK,
      { question: "How often should my system be serviced?", answer: "Most systems do well with a check before each heating and cooling season. Ask us about yours." },
      { question: "What should I check before I call?", answer: "Check the thermostat setting, its batteries and the air filter." },
      { question: "Can you help with a new system?", answer: "Ask us. Tell us about your home and the system you have now." },
      AREA,
    ],
    services: [
      { name: "Heating repair", description: "Furnaces and heat pumps." },
      { name: "Cooling repair", description: "Air conditioners and heat pumps." },
      { name: "Seasonal service", description: "A check and clean before the hot or cold months." },
      { name: "New systems", description: "Help choosing and putting in a new system." },
    ],
    look: "friendly",
  },
  roofing: {
    hero: "Roof repairs, new roofs and checks after storms.",
    reasons: [
      { title: "Easy to reach", text: "Call us or send a request online, with photos if you have them." },
      { title: "Clear quotes", text: "We show you what we found and what it takes to fix it." },
      { title: "A tidy site", text: "We clean up nails and old shingles when the job is done." },
    ],
    faq: [
      ASK,
      { question: "My roof is leaking. What should I do?", answer: "Catch the water with a bucket, move things out of the way, and call us." },
      { question: "What should I do after a storm?", answer: "Stay off the roof. Send a request and tell us what you have noticed." },
      { question: "Repair or replace?", answer: "It depends on the roof. We look at it and tell you what we see." },
      AREA,
    ],
    services: [
      { name: "Roof repair", description: "Leaks, missing shingles and flashing." },
      { name: "New roofs", description: "Tear off and replace." },
      { name: "Roof checks", description: "A look at your roof after a storm or before a sale." },
      { name: "Gutters", description: "Gutters fixed or replaced along with your roof." },
    ],
    look: "bold",
  },
  landscaping: {
    hero: "Lawn care, planting and yard work to keep your place looking good.",
    reasons: [
      { title: "Easy to reach", text: "Call us or send a request online." },
      { title: "Clear quotes", text: "You know the price before we start." },
      { title: "We clean up", text: "Clippings and leaves are cleared away when we finish." },
    ],
    faq: [
      ASK,
      { question: "Do you come back on a schedule?", answer: "Ask us about regular visits when you send your request." },
      { question: "Do I need to be home?", answer: "Not always. Tell us how to reach the yard and where the gates are." },
      { question: "What should I put in my request?", answer: "Tell us what needs doing in the yard. Photos help." },
      AREA,
    ],
    services: [
      { name: "Lawn mowing", description: "Mowing, edging and trimming." },
      { name: "Yard cleanup", description: "Leaves, branches and beds cleared." },
      { name: "Planting", description: "Shrubs, flowers and mulch." },
      { name: "Hedge trimming", description: "Hedges and bushes shaped and tidied." },
    ],
    look: "classic",
  },
  cleaning: {
    hero: "Home and office cleaning, done the way you like it.",
    reasons: [
      { title: "Easy to book", text: "Call us or send a request online." },
      { title: "Clear quotes", text: "You know the price before we start." },
      { title: "Your way", text: "Tell us what matters to you and we will focus on it." },
    ],
    faq: [
      ASK,
      { question: "Can you use my own supplies?", answer: "Tell us when you book if you want us to use yours." },
      { question: "Do I need to be home?", answer: "No, as long as we can get in. Tell us how when you book." },
      { question: "What should I tell you about a move out clean?", answer: "Tell us the date and the size of the place, and ask us about it." },
      AREA,
    ],
    services: [
      { name: "Home cleaning", description: "Kitchens, bathrooms, floors and dusting." },
      { name: "Deep cleaning", description: "A top to bottom clean." },
      { name: "Move in or move out", description: "An empty home made ready." },
      { name: "Office cleaning", description: "Desks, kitchens and restrooms." },
    ],
    look: "friendly",
  },
  painting: {
    hero: "Inside and outside painting, with clean lines and a tidy finish.",
    reasons: [
      { title: "Easy to reach", text: "Call us or send a request online, with photos if you have them." },
      { title: "Clear quotes", text: "You know what is included before we start." },
      { title: "Careful work", text: "We cover floors and furniture and clean up after." },
    ],
    faq: [
      ASK,
      { question: "What if I have not picked colors yet?", answer: "Tell us when you send your request, and ask us what we suggest." },
      { question: "Do I need to move furniture?", answer: "Move small things and anything fragile. We cover the rest." },
      { question: "Can outside painting be done any time?", answer: "Outside paint needs dry weather. Ask us about timing for your job." },
      AREA,
    ],
    services: [
      { name: "Inside painting", description: "Walls, ceilings, trim and doors." },
      { name: "Outside painting", description: "Siding, trim and decks." },
      { name: "Cabinets", description: "Kitchen and bathroom cabinets." },
      { name: "Repairs before painting", description: "Holes and cracks filled and sanded." },
    ],
    look: "classic",
  },
  handyman: {
    hero: "Repairs and small jobs around the house, done right.",
    reasons: [
      { title: "One call", text: "Send us your list. We can often do several jobs in one visit." },
      { title: "Clear quotes", text: "You know the price before we start." },
      { title: "We clean up", text: "We leave the place as tidy as we found it." },
    ],
    faq: [
      ASK,
      { question: "I have several small jobs. What should I send?", answer: "Send us the whole list with your request." },
      { question: "Do you bring the parts?", answer: "Tell us what you have, and ask us about the rest." },
      { question: "What jobs do you take?", answer: "Ask us. If it is not work we do, we will say so." },
      AREA,
    ],
    services: [
      { name: "Repairs", description: "Doors, drywall, fences and more." },
      { name: "Mounting and hanging", description: "TVs, shelves, pictures and curtains." },
      { name: "Furniture assembly", description: "Flat pack furniture put together." },
      { name: "Odd jobs", description: "Send us your list." },
    ],
    look: "bold",
  },
  pressure_washing: {
    hero: "Driveways, siding, decks and patios washed clean.",
    reasons: [
      { title: "Easy to reach", text: "Call us or send a request online, with photos if you have them." },
      { title: "Clear quotes", text: "You know the price before we start." },
      { title: "Careful work", text: "We use the right pressure for each surface." },
    ],
    faq: [
      ASK,
      { question: "Do I need to be home?", answer: "Not always. We need an outside water tap we can use." },
      { question: "Will it harm my plants?", answer: "We wet and cover plants near where we work." },
      { question: "What should I tell you about the job?", answer: "Tell us what you want washed and roughly how big it is. Photos help." },
      AREA,
    ],
    services: [
      { name: "Driveways and walkways", description: "Dirt, moss and stains washed away." },
      { name: "House washing", description: "Siding washed gently." },
      { name: "Decks and fences", description: "Wood and composite cleaned." },
      { name: "Patios", description: "Stone, brick and concrete." },
    ],
    look: "sharp",
  },
  windows_gutters: {
    hero: "Clean windows and clear gutters, inside and out.",
    reasons: [
      { title: "Easy to book", text: "Call us or send a request online." },
      { title: "Clear quotes", text: "You know the price before we start." },
      { title: "Careful work", text: "We look after your screens, sills and plants." },
    ],
    faq: [
      ASK,
      { question: "Inside, outside or both?", answer: "Tell us which you want when you book." },
      { question: "Do I need to be home?", answer: "Only for inside work." },
      { question: "What happens to what comes out of the gutters?", answer: "Ask us. Tell us if you want it taken away." },
      AREA,
    ],
    services: [
      { name: "Window cleaning", description: "Glass, frames and sills." },
      { name: "Screen cleaning", description: "Screens washed and put back." },
      { name: "Gutter cleaning", description: "Gutters and downspouts cleared." },
      { name: "Gutter repair", description: "Loose or leaking gutters fixed." },
    ],
    look: "plain",
  },
  other: {
    hero: "Tell us what you need. We will get back to you.",
    reasons: [
      { title: "Easy to reach", text: "Call us or send a request online." },
      { title: "Clear quotes", text: "You know the price before we start." },
      { title: "Your questions answered", text: "Ask us anything before the work starts." },
    ],
    faq: [
      ASK,
      { question: "What should I put in my request?", answer: "What you need done, where, and when suits you. Photos help." },
      { question: "What happens after I send a request?", answer: "We read it and get back to you." },
      AREA,
    ],
    // No examples: nothing is known about what "something else" is. The block stays empty,
    // so the editor asks for services and the live site shows none.
    services: [],
    look: "plain",
  },
};

// The starter words for a trade. An unknown trade, or none, gets "other".
export function tradeCopy(trade) {
  return (Object.hasOwn(TRADE_COPY, trade || "") && TRADE_COPY[trade]) || TRADE_COPY.other;
}

// What a trade is called, as the guided start's buttons say it; "" for "other" and none,
// which have no name worth putting in a heading.
export function tradeName(trade) {
  if (!trade || trade === "other") return "";
  return TRADES.find(([key]) => key === trade)?.[1] || "";
}

// Whether a service typed in a Services block is still one of these examples, word for word.
// The editor marks such a service so the owner changes or removes it before Publish.
const EXAMPLES = new Set(
  Object.values(TRADE_COPY).flatMap((copy) => copy.services.map((service) => `${service.name}\n${service.description}`)),
);
export function isExampleService(service) {
  return Boolean(service) && EXAMPLES.has(`${String(service.name ?? "").trim()}\n${String(service.description ?? "").trim()}`);
}
