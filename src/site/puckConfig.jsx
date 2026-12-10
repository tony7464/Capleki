import BlockBoundary from "./BlockBoundary";
import { choices, settingOf } from "./blockSchema.js";
import * as blocks from "./blocks";
import { ListField } from "./listField";
import { PhotoField, PhotosField } from "./photoFields";
import { RichInlineMenu, RichMenu } from "./RichMenu";
import SiteFrame from "./SiteFrame";
import { SourceField } from "./sourceField";
import { SeoDescriptionField, SeoTitleField, SharePhotoField } from "./editor/SearchPreview";
import { SEARCH_PANEL } from "./seo";
import { MAX_PHOTOS } from "../utils/requests";

// The editor's list of blocks: for each one, the settings an owner can change (fields),
// what a new one starts with (defaultProps), and the component that draws it. The same
// components draw the live site (SiteView.jsx), so what is edited is what visitors get.
// The blocks, their settings, and what each choice may be are the page format's
// (blockSchema.json, which the server checks every page against): a choice's values are
// read from it here, with only the words for each written in this file, and a test
// (tests/blockSchema.test.js) fails when a setting is in one and not in the other.

// A choice the owner makes with buttons: the format's values for this block's setting,
// each with its words. labels: [[value, words], ...].
function radio(type, name, label, labels) {
  return { type: "radio", label, options: choices(type, name, Object.fromEntries(labels)) };
}

function align(type) {
  return radio(type, "align", "Line up", [["left", "Left"], ["center", "Center"]]);
}

// A place inside a block where more blocks go, without the blocks the format keeps out of it.
function slot(type, name) {
  return { type: "slot", disallow: settingOf(type, name).disallow || [] };
}

// How the editor draws a photo setting. Made once: the editor keeps the first one it is given.
const drawPhoto = (props) => <PhotoField {...props} />;
const drawPhotos = (props) => <PhotosField {...props} />;

// A setting that holds one of the site's photos, picked from the site's own collection.
function photo(label) {
  return { type: "custom", label, render: drawPhoto };
}

// How the editor draws a list with its own boxes (listField.jsx). Made once.
const drawList = (props) => <ListField {...props} />;

// A list setting drawn by ListField: the boxes of each item, help above it, and the most
// it may hold, which is the format's own "max" for it. more: { itemFields, itemWord,
// addLabel, newItem, notes, team }.
function list(type, name, label, more) {
  return { type: "custom", label, max: settingOf(type, name).max, render: drawList, ...more };
}

// What a "License and insurance" item is often called. Offered, never filled in.
const CREDENTIAL_LABELS = ["License", "Insured", "Bonded", "Warranty"];

// How the editor draws a "where this comes from" choice (sourceField.jsx). Made once.
const drawSource = (props) => <SourceField {...props} />;
// Said under both "where this comes from" choices.
const LIVE_NOTE = "Changes in Business details show on your live site right away.";

// How a request band asks for a request: a button to the request form page (every band
// saved before this choice), or the form itself on the page (site/QuoteForm.jsx).
const ASK_LABEL = "How visitors ask";
// "Button words" of a band set to show the form: the button is shown only when the form is not.
const FORM_BUTTON_LABEL = "Button words, when the form cannot show";
const ASK_CHOICES = { link: "Open the request form page", form: "Show the form on this page" };
// The photo limit is the request form's own (MAX_PHOTOS), so the help never says another number.
const ASK_NOTE = `The form takes name, phone, address, what they need and up to ${MAX_PHOTOS} photos. It lands in your Requests.`;

// A block's choice between reading Settings, Business details and typing it in the block.
// A custom field (for the help and the link under it) with the format's own options.
function source(type, label, notes) {
  return {
    type: "custom",
    label,
    options: choices(type, "source", { business: "My business details", custom: "Type them here" }),
    notes,
    render: drawSource,
  };
}

// Only the settings for where the block reads from: hidden is { business: [...], custom: [...] },
// the settings that make no sense for each.
function bySource(hidden) {
  return (data, { fields }) => {
    const shown = { ...fields };
    for (const name of hidden[data.props?.source === "custom" ? "custom" : "business"]) delete shown[name];
    return shown;
  };
}

// Two facts about where the cursor is, for the Link tool: whether it is on a link, and
// whether a link can be made (words are selected, or the cursor is on a link already).
function linkState({ editor }, readOnly) {
  if (!editor || editor.isDestroyed) return {};
  const isLink = editor.isActive("link");
  return { isLink, canLink: !readOnly && (isLink || !editor.state.selection.empty) };
}

// Formatted text: bold, italic, underline, lists and links, typed on the page itself or
// in the side panel. Everything else the editor could do is switched off, and the server
// keeps nothing else (server/site_rich_text.py).
const RICH_OPTIONS = {
  heading: false,
  blockquote: false,
  code: false,
  codeBlock: false,
  horizontalRule: false,
  strike: false,
  textAlign: false,
  // In the editor a click on a link puts the cursor there; it does not leave the page. And a
  // link is written exactly as the server keeps it (an address, nothing more), so text read
  // back from the server is the editor's own form and it does not re-read it (which would
  // squeeze runs of spaces together).
  link: { openOnClick: false, defaultProtocol: "https", HTMLAttributes: { target: null, rel: null, class: null } },
};

// typeOnPage: whether the words can be typed on the page itself. Not for someone who may only look.
function rich(label, typeOnPage) {
  return {
    type: "richtext",
    label,
    // Has to be said outright, either way.
    contentEditable: typeOnPage,
    options: RICH_OPTIONS,
    tiptap: { selector: linkState },
    renderMenu: RichMenu,
    renderInlineMenu: RichInlineMenu,
  };
}

const ACTIONS = {
  request: "The request a quote form",
  call: "Call us",
  email: "Email us",
  page: "Another page of this site",
  link: "A web address",
};

// The settings for where this block's button goes. Only the ones its action needs are shown.
function linkFields(type, pages) {
  return {
    action: { type: "select", label: "When clicked, go to", options: choices(type, "action", ACTIONS) },
    page: {
      type: "select",
      label: "Which page",
      options: pages.map((page) => ({ label: page.title, value: page.slug })),
    },
    href: { type: "text", label: "Web address (starts with https://)" },
  };
}

function withLink(fields, pages) {
  return (data) => {
    const action = data.props?.action || "request";
    const shown = { ...fields };
    if (action !== "page") delete shown.page;
    if (action !== "link") delete shown.href;
    // A button whose page was deleted: say so, where the box would otherwise show the first page.
    const chosen = data.props?.page || "";
    if (shown.page && !pages.some((page) => page.slug === chosen)) {
      shown.page = { ...shown.page, options: [{ label: "A page that is gone: pick another", value: chosen }, ...shown.page.options] };
    }
    return shown;
  };
}

// How the editor draws the page's own search settings (editor/SearchPreview.jsx). Made once.
const drawSeoTitle = (props) => <SeoTitleField {...props} />;
const drawSeoDescription = (props) => <SeoDescriptionField {...props} />;
const drawSharePhoto = (props) => <SharePhotoField {...props} />;

// The page's own settings, in the side panel under "Search and sharing" when no block is picked:
// how it shows in Google and when its link is texted. page: { slug, title, home }.
function searchFields(page) {
  return {
    seo_title: { type: "custom", label: "Title in Google", page, render: drawSeoTitle },
    seo_description: { type: "custom", label: "Short description", page, render: drawSeoDescription },
    share_image: { type: "custom", label: "Photo when the link is shared", page, render: drawSharePhoto },
  };
}

// A block inside its safety net, so one that cannot be drawn does not take the editor
// with it. Made once per block, so the editor sees the same component every time.
const drawn = new Map();
function draw(Block) {
  if (!drawn.has(Block)) {
    drawn.set(Block, function Drawn(props) {
      return (
        <BlockBoundary editing>
          <Block {...props} />
        </BlockBoundary>
      );
    });
  }
  return drawn.get(Block);
}

// pages: the site's pages ({ slug, title }), for "go to another page". current: the address
// of the page being edited, to mark it in the menu. lookOnly: for someone who may look and
// change nothing (an admin's support view).
export function buildConfig({ pages, current, lookOnly = false }) {
  const shown = pages.find((entry) => entry.slug === current);
  const page = { slug: current || "", title: shown?.title || "", home: !current };
  const words = rich("Words", !lookOnly);
  const heroFields = {
    title: { type: "text", label: "Headline" },
    text: { type: "textarea", label: "Words under it" },
    buttonLabel: { type: "text", label: "Button words (empty for no button)" },
    ...linkFields("Hero", pages),
    align: align("Hero"),
    tone: radio("Hero", "tone", "Background", [["brand", "Your color"], ["plain", "Plain"]]),
    image: photo("A photo behind the words (optional)"),
  };
  const photoTextFields = {
    image: photo("Photo"),
    alt: { type: "text", label: "What the photo shows, for people who cannot see it" },
    side: radio("PhotoText", "side", "Photo on the", [["left", "Left"], ["right", "Right"]]),
    title: { type: "text", label: "Heading" },
    html: words,
    buttonLabel: { type: "text", label: "Button words (empty for no button)" },
    ...linkFields("PhotoText", pages),
  };
  const buttonFields = {
    label: { type: "text", label: "Button words" },
    ...linkFields("Button", pages),
    align: align("Button"),
    variant: radio("Button", "variant", "Style", [["solid", "Filled"], ["outline", "Outline"]]),
  };

  return {
    root: {
      // The side panel's title when no block is picked. The page's name and address are in the
      // Page settings dialog; its search and sharing words are here.
      label: SEARCH_PANEL,
      fields: searchFields(page),
      render: ({ children }) => <SiteFrame current={current}>{children}</SiteFrame>,
    },
    categories: {
      top: { title: "Start of a page", components: ["Hero", "Heading"] },
      content: { title: "Words and lists", components: ["Text", "Services", "Features", "Reviews", "Faq"] },
      photos: { title: "Photos", components: ["Image", "PhotoText", "Gallery", "BeforeAfter"] },
      action: { title: "Getting in touch", components: ["RequestQuote", "Contact", "Button"] },
      business: { title: "Your business", components: ["Hours", "ServiceArea", "Team", "Credentials"] },
      layout: { title: "Layout", components: ["Columns", "Spacer", "Divider"] },
    },
    components: {
      Hero: {
        label: "Big headline",
        fields: heroFields,
        resolveFields: withLink(heroFields, pages),
        defaultProps: {
          title: "A headline that says what you do",
          text: "One or two lines about why people should choose you.",
          buttonLabel: "Request a quote",
          action: "request",
          page: "",
          href: "",
          align: "center",
          tone: "brand",
          image: "",
        },
        render: draw(blocks.Hero),
      },
      Heading: {
        label: "Heading",
        fields: {
          text: { type: "text", label: "Heading" },
          level: radio("Heading", "level", "Size", [[2, "Large"], [3, "Small"]]),
          align: align("Heading"),
        },
        defaultProps: { text: "A heading", level: 2, align: "left" },
        render: draw(blocks.Heading),
      },
      Text: {
        label: "Text",
        fields: {
          html: words,
          align: align("Text"),
          size: radio("Text", "size", "Size", [["normal", "Normal"], ["large", "Large"]]),
        },
        defaultProps: { html: "<p>Write something here.</p>", align: "left", size: "normal" },
        render: draw(blocks.Text),
      },
      Image: {
        label: "Photo",
        fields: {
          image: photo("Photo"),
          alt: { type: "text", label: "What the photo shows, for people who cannot see it" },
          caption: { type: "text", label: "Words under it (optional)" },
          size: radio("Image", "size", "Width", [["wide", "Full"], ["medium", "Medium"], ["small", "Small"]]),
          shape: radio("Image", "shape", "Shape", [["natural", "As it is"], ["landscape", "Wide"], ["square", "Square"]]),
          align: align("Image"),
        },
        defaultProps: { image: "", alt: "", caption: "", size: "wide", shape: "natural", align: "center" },
        render: draw(blocks.Image),
      },
      PhotoText: {
        label: "Photo with words",
        fields: photoTextFields,
        resolveFields: withLink(photoTextFields, pages),
        defaultProps: {
          image: "",
          alt: "",
          side: "left",
          title: "A little about us",
          html: "<p>Say something about the photo, or about your business.</p>",
          buttonLabel: "",
          action: "request",
          page: "",
          href: "",
        },
        render: draw(blocks.PhotoText),
      },
      Gallery: {
        label: "Photo gallery",
        fields: {
          title: { type: "text", label: "Heading" },
          items: { type: "custom", label: "Photos", render: drawPhotos },
          columns: radio("Gallery", "columns", "Across the page", [[2, "2"], [3, "3"], [4, "4"]]),
        },
        defaultProps: { title: "Our work", items: [], columns: 3 },
        render: draw(blocks.Gallery),
      },
      BeforeAfter: {
        label: "Before and after",
        fields: {
          title: { type: "text", label: "Heading" },
          items: list("BeforeAfter", "items", "Before and after photos", {
            notes: ["Pick a before photo and an after photo from the same job. Ask your customer before you post photos of their home."],
            itemFields: [
              { name: "before", label: "Before photo", kind: "photo" },
              { name: "after", label: "After photo", kind: "photo" },
              { name: "caption", label: "A few words about the job (optional)", kind: "text", maxLength: 200 },
            ],
            itemWord: "pair",
            addLabel: "Add a pair",
            newItem: { before: "", after: "", caption: "" },
          }),
        },
        defaultProps: { title: "Before and after", items: [] },
        render: draw(blocks.BeforeAfter),
      },
      Services: {
        label: "Services",
        fields: {
          title: { type: "text", label: "Heading" },
          intro: { type: "textarea", label: "Words under the heading" },
          source: radio("Services", "source", "Which services", [["pricebook", "From my price book"], ["custom", "Typed here"]]),
          items: {
            type: "array",
            label: "Services typed here",
            arrayFields: {
              name: { type: "text", label: "Service" },
              description: { type: "textarea", label: "About it" },
            },
            defaultItemProps: { name: "A service", description: "" },
            getItemSummary: (item) => item.name || "A service",
          },
          columns: radio("Services", "columns", "Across the page", [[2, "2"], [3, "3"]]),
        },
        resolveFields: (data, { fields }) => {
          if (data.props?.source === "custom") return fields;
          const shown = { ...fields };
          delete shown.items;
          return shown;
        },
        defaultProps: { title: "What we do", intro: "", source: "pricebook", items: [], columns: 3 },
        render: draw(blocks.Services),
      },
      Features: {
        label: "Reasons to choose you",
        fields: {
          title: { type: "text", label: "Heading" },
          items: {
            type: "array",
            label: "Reasons",
            arrayFields: {
              title: { type: "text", label: "In a few words" },
              text: { type: "textarea", label: "A line or two more" },
            },
            defaultItemProps: { title: "A reason", text: "" },
            getItemSummary: (item) => item.title || "A reason",
          },
        },
        defaultProps: {
          title: "Why people choose us",
          items: [
            { title: "Local and trusted", text: "We live and work in the community we serve." },
            { title: "Fair, clear prices", text: "You get a written quote before any work starts." },
            { title: "On time", text: "We show up when we say we will." },
          ],
        },
        render: draw(blocks.Features),
      },
      Reviews: {
        label: "Reviews",
        fields: {
          title: { type: "text", label: "Heading" },
          items: {
            type: "array",
            label: "Reviews",
            arrayFields: {
              quote: { type: "textarea", label: "What they said" },
              name: { type: "text", label: "Who said it" },
              place: { type: "text", label: "Where they are (optional)" },
            },
            defaultItemProps: { quote: "They did a great job.", name: "A happy customer", place: "" },
            getItemSummary: (item) => item.name || "A review",
          },
        },
        defaultProps: {
          title: "What customers say",
          items: [{ quote: "They did a great job.", name: "A happy customer", place: "" }],
        },
        render: draw(blocks.Reviews),
      },
      Faq: {
        label: "Questions and answers",
        fields: {
          title: { type: "text", label: "Heading" },
          items: {
            type: "array",
            label: "Questions",
            arrayFields: {
              question: { type: "text", label: "Question" },
              answer: { type: "textarea", label: "Answer" },
            },
            defaultItemProps: { question: "A question people ask", answer: "Your answer." },
            getItemSummary: (item) => item.question || "A question",
          },
        },
        defaultProps: {
          title: "Common questions",
          items: [{ question: "Do you give free quotes?", answer: "Yes. Send a request and we will get back to you." }],
        },
        render: draw(blocks.Faq),
      },
      RequestQuote: {
        label: "Request a quote band",
        fields: {
          title: { type: "text", label: "Headline" },
          text: { type: "textarea", label: "Words under it" },
          mode: {
            type: "custom",
            label: ASK_LABEL,
            options: choices("RequestQuote", "mode", ASK_CHOICES),
            notes: [ASK_NOTE],
            link: false,
            render: drawSource,
          },
          buttonLabel: { type: "text", label: "Button words" },
        },
        // The form has its own Send button. The band's button still shows while the form
        // loads, when it cannot load, and when the request form is turned off, so its words
        // stay here, named for when they are used.
        resolveFields: (data, { fields }) => {
          if (data.props?.mode !== "form") return fields;
          return { ...fields, buttonLabel: { ...fields.buttonLabel, label: FORM_BUTTON_LABEL } };
        },
        defaultProps: {
          title: "Ready to get started?",
          text: "Send us a few details and we will be in touch.",
          mode: "link",
          buttonLabel: "Request a quote",
        },
        render: draw(blocks.RequestQuote),
      },
      Contact: {
        label: "Contact details",
        fields: {
          title: { type: "text", label: "Heading" },
          text: { type: "textarea", label: "Words under the heading" },
          hours: { type: "textarea", label: "Hours" },
          area: { type: "textarea", label: "Where you work" },
        },
        defaultProps: {
          title: "Get in touch",
          text: "Call, email, or send a request and we will get back to you.",
          hours: "Monday to Friday, 8 AM to 5 PM",
          area: "",
        },
        render: draw(blocks.Contact),
      },
      Hours: {
        label: "Opening hours",
        fields: {
          title: { type: "text", label: "Heading" },
          source: source("Hours", "Where hours come from", [LIVE_NOTE]),
          custom: { type: "textarea", label: "Your hours" },
          show_open_now: radio("Hours", "show_open_now", "Show if you are open now", [["yes", "Yes"], ["no", "No"]]),
          emergency_note: { type: "textarea", label: "A note under your hours (optional)" },
        },
        resolveFields: bySource({ business: ["custom"], custom: ["show_open_now"] }),
        defaultProps: { title: "Opening hours", source: "business", custom: "", show_open_now: "yes", emergency_note: "" },
        render: draw(blocks.Hours),
      },
      ServiceArea: {
        label: "Towns you serve",
        fields: {
          title: { type: "text", label: "Heading" },
          intro: { type: "textarea", label: "Words under the heading" },
          source: source("ServiceArea", "Where towns come from", ["Only town names show. Never a customer's address.", LIVE_NOTE]),
          towns: {
            type: "array",
            label: "Towns typed here",
            arrayFields: { name: { type: "text", label: "Town" } },
            defaultItemProps: { name: "" },
            getItemSummary: (item) => item.name || "A town",
          },
          maps_link: radio("ServiceArea", "maps_link", "Link each town to a map", [["yes", "Yes"], ["no", "No"]]),
        },
        resolveFields: bySource({ business: ["towns"], custom: [] }),
        defaultProps: { title: "Towns we serve", intro: "", source: "business", towns: [], maps_link: "no" },
        render: draw(blocks.ServiceArea),
      },
      Team: {
        label: "Your team",
        fields: {
          title: { type: "text", label: "Heading" },
          items: list("Team", "items", "People", {
            notes: ["Only people you add here show. You choose what each one says."],
            itemFields: [
              { name: "name", label: "Name", kind: "text", maxLength: 80 },
              { name: "role", label: "What they do (optional)", kind: "text", maxLength: 80 },
              { name: "photo", label: "Photo (optional)", kind: "photo" },
              { name: "text", label: "A line or two about them (optional)", kind: "textarea", maxLength: 500 },
            ],
            itemWord: "person",
            addLabel: "Add a person",
            newItem: { name: "", role: "", photo: "", text: "" },
            team: true,
          }),
        },
        defaultProps: { title: "Meet the team", items: [] },
        render: draw(blocks.Team),
      },
      Credentials: {
        label: "License and insurance",
        fields: {
          title: { type: "text", label: "Heading" },
          items: list("Credentials", "items", "What you hold", {
            notes: ["Only add what is true. You may be asked to show proof."],
            itemFields: [
              { name: "label", label: "What it is, like License or Insured", kind: "text", maxLength: 80, suggestions: CREDENTIAL_LABELS },
              { name: "text", label: "The details, like your license number", kind: "text", maxLength: 200 },
            ],
            itemWord: "line",
            addLabel: "Add a line",
            newItem: { label: "", text: "" },
          }),
        },
        defaultProps: { title: "License and insurance", items: [] },
        render: draw(blocks.Credentials),
      },
      Button: {
        label: "Button",
        fields: buttonFields,
        resolveFields: withLink(buttonFields, pages),
        defaultProps: { label: "Request a quote", action: "request", page: "", href: "", align: "left", variant: "solid" },
        render: draw(blocks.Button),
      },
      Columns: {
        label: "Columns",
        fields: {
          count: radio("Columns", "count", "How many", [[2, "2"], [3, "3"]]),
          first: slot("Columns", "first"),
          second: slot("Columns", "second"),
          third: slot("Columns", "third"),
        },
        defaultProps: { count: 2, first: [], second: [], third: [] },
        render: draw(blocks.EditorColumns),
      },
      Spacer: {
        label: "Empty space",
        fields: {
          size: radio("Spacer", "size", "How much", [["small", "A little"], ["medium", "Some"], ["large", "A lot"]]),
        },
        defaultProps: { size: "medium" },
        render: draw(blocks.Spacer),
      },
      Divider: {
        label: "Line across the page",
        fields: {},
        defaultProps: {},
        render: draw(blocks.Divider),
      },
    },
  };
}
