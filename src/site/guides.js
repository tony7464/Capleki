// Short how-to guides for the website editor, shown in the "How to" drawer
// (editor/GuidesDrawer.jsx). Plain text: a title and 4 to 6 short steps each. The words name
// the editor's own buttons and blocks as the owner sees them, so keep them in step when those change.

export const GUIDES_TITLE = "How to";

export const GUIDES = [
  {
    key: "home",
    title: "Make your home page in 5 minutes",
    steps: [
      "Pick Home in the Page list at the top.",
      "Click the big headline on the page and type what you do and where, like Plumber in Omaha.",
      "Drag the blocks you need from the list on the left: Services, Reviews and Contact details are a good start.",
      "Click any block to change it in the panel on the right.",
      "Press the phone button over the page to see it the way most visitors will.",
      "Press Publish when it looks right.",
    ],
  },
  {
    key: "photos",
    title: "Add photos from your jobs",
    steps: [
      "Press Photos at the top of the editor.",
      "Open From my jobs and pick the photos your crew took, or add new ones.",
      "Drag a Photo gallery or Before and after block onto your page.",
      "Click the block and pick your photos in the panel on the right.",
      "Ask customers before showing their homes.",
      "Press Publish.",
    ],
  },
  {
    key: "look",
    title: "Change the look",
    steps: [
      "Press Look at the top of the editor.",
      "Pick a look. The page behind shows it right away.",
      "Change the color, letters or corners if you like.",
      "Press Use this look, then Publish.",
    ],
  },
  {
    key: "google",
    title: "Get found on Google",
    needs: "business",
    steps: [
      "Open Business details in Settings and add your hours and the towns you work in.",
      "Add the Opening hours and Towns you serve blocks to your home page.",
      "Click a blank part of the page to open Search and sharing in the side panel.",
      "Write a title with your work and your town, like Plumber in Omaha, and a short description.",
      "Press Publish. Google can take days or weeks to show changes.",
    ],
  },
  {
    key: "domain",
    title: "Connect your own web address",
    needs: "domain",
    steps: [
      "You need to own the address already, like www.smithplumbing.com.",
      "Open Site settings and press Set it up under Your own web address. Type the www address.",
      "Where you bought it, add the two records shown. Pick the company for its own steps.",
      "Press Check now. Changes can take up to an hour to show.",
      "Once both are found, we turn on the secure lock within 1 business day and email you. Your old address keeps working too.",
    ],
  },
  {
    key: "quotes",
    title: "Get more quote requests",
    steps: [
      "Put a Request a quote band on your home page.",
      "In Site settings, set Button in the header to Request a quote form.",
      "Also in Site settings, turn on the Call and Get a quote bar at the bottom of phones.",
      "Share your site link in texts, on your cards and on your truck.",
      "Requests land in Requests in the app. Answer them fast.",
    ],
  },
];

// The guides that fit this site. domain: whether own web addresses are switched on.
// business: whether Business details (hours and towns) are in the app; it is, since track 4 piece 3.
export function guidesFor({ domain = false, business = true } = {}) {
  return GUIDES.filter((guide) => (guide.needs === "domain" ? domain : guide.needs === "business" ? business : true));
}
