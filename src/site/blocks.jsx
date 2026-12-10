import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { apiUrl } from "../api";
import { cx } from "../components/ui/styles";
import { onLinkClick, tapKind } from "./countHit";
import { BUSINESS_DETAILS, hoursShown, mapLink, openState, openWords, townsShown, visitorZone, weekRows, zoneName } from "./hours";
import RichText from "./RichText";
import { useSite } from "./SiteContext";
import { isExampleService } from "./trades";
import { HEADING_CLASS, linkProblem, mailHref, paragraphs, photoPath, priceText, requestToken, resolveLink, telHref } from "./siteUtils";

// The request form drawn on the page (RequestQuote with mode "form"). Loaded only by a page
// that has one, so other pages stay as light as before.
const QuoteForm = lazy(() => import("./QuoteForm"));

// The blocks a business's website is made of. Each one draws plain data (see
// server/site_content.py): every piece of text is printed as text, and a link is only
// ever one that resolveLink or safeHref allows. No block uses raw HTML: formatted text
// is drawn piece by piece (RichText.jsx, richParse.js), and a photo is one of the site's own, named
// by its id.
//
// Colors and the font come from CSS variables set on the site's outer element
// (themeVars in siteUtils.js), so the same blocks follow each site's own look.
// --site-color is a background; where the color is used for words it is --site-accent,
// which is the same color made readable on the page. Corners (--site-radius,
// --site-button-radius), the room around bands (--site-space) and the letters of headings
// (HEADING_CLASS) come from there too. Each has a fallback that is the first look.

// A list setting as a list, whatever the data holds.
function listOf(items) {
  return Array.isArray(items) ? items : [];
}

const HEADING = HEADING_CLASS;
// How a link that leaves the site is marked: it opens apart from the site, tells the other
// site nothing, and is the business's own link, not one the app vouches for.
const OUTSIDE_LINK = "noopener noreferrer nofollow ugc";
const ALIGN = { left: "text-left", center: "text-center" };
// Corners of cards and photos, of gallery tiles (a little less), and of buttons.
const ROUND = "rounded-[var(--site-radius,1.4rem)]";
const ROUND_TILE = "rounded-[calc(var(--site-radius,1.4rem)*0.75)]";
const ROUND_BUTTON = "rounded-[var(--site-button-radius,1.05rem)]";
// Room above and below a band: the first look's, times --site-space.
const BAND = "py-[calc(2.5rem*var(--site-space,1))] sm:py-[calc(3.5rem*var(--site-space,1))]";

function Section({ tone = "plain", narrow = false, children }) {
  const style =
    tone === "brand"
      ? { background: "var(--site-color)", color: "var(--site-on-color)" }
      : tone === "alt"
        ? { background: "var(--site-alt)" }
        : undefined;
  return (
    <section className={cx("px-4 sm:px-6", BAND)} style={style}>
      <div className={cx("mx-auto", narrow ? "max-w-3xl" : "max-w-5xl")}>{children}</div>
    </section>
  );
}

function Title({ children, align = "left" }) {
  if (!children) return null;
  return <h2 className={cx(HEADING, "mb-6 text-2xl sm:text-3xl", ALIGN[align])}>{children}</h2>;
}

function Card({ children }) {
  return (
    <div className={cx(ROUND, "border p-5")} style={{ borderColor: "var(--site-border)", background: "var(--site-bg)" }}>
      {children}
    </div>
  );
}

// A button that goes where its action says. In the editor it goes nowhere; on the live
// site a button with nowhere to go is left out, and the editor says so beside it.
// A tap on a phone number, an email address or the request form is counted (countHit.js).
export function SiteButton({ link, label, variant = "solid", onBrand = false }) {
  const context = useSite();
  const { site, editing } = context;
  const target = resolveLink(link, site);
  if (!label || (!target && !editing)) return null;
  const style =
    variant === "outline"
      ? { border: "2px solid currentColor", color: onBrand ? "var(--site-on-color)" : "var(--site-accent)" }
      : onBrand
        ? { background: "var(--site-on-color)", color: "var(--site-color)" }
        : { background: "var(--site-color)", color: "var(--site-on-color)" };
  const className = cx(ROUND_BUTTON, "inline-flex min-h-11 items-center justify-center px-6 py-2.5 text-base font-semibold no-underline");
  if (!target) {
    return (
      <span className="inline-flex max-w-full flex-col items-center gap-1.5">
        <span className={className} style={{ ...style, opacity: 0.5, outline: "2px dashed currentColor", outlineOffset: 3 }}>
          {label}
        </span>
        <span className="rounded-md bg-black/70 px-2 py-1 text-xs font-medium text-white">
          Not on your site yet: {linkProblem(link, site)}
        </span>
      </span>
    );
  }
  if (editing) {
    return (
      <span className={className} style={style}>
        {label}
      </span>
    );
  }
  if (target.internal) {
    return (
      <Link to={target.href} className={className} style={style}>
        {label}
      </Link>
    );
  }
  const web = /^https?:/i.test(target.href);
  return (
    <a
      href={target.href}
      onClick={onLinkClick(context, tapKind(target.href, site))}
      className={className}
      style={style}
      {...(web ? { target: "_blank", rel: OUTSIDE_LINK } : {})}
    >
      {label}
    </a>
  );
}

// Shown in the editor only, where a block has nothing to show yet.
function EditorHint({ children }) {
  const { editing } = useSite();
  if (!editing) return null;
  return (
    <p className="rounded-xl border border-dashed p-4 text-sm" style={{ borderColor: "var(--site-border)", color: "var(--site-muted)" }}>
      {children}
    </p>
  );
}

// Whether id names a photo of this site's collection. Anything else is not drawn.
function useHasPhoto(id) {
  const { site } = useSite();
  return Boolean(id && site.images && Object.hasOwn(site.images, id));
}

// A photo of the site's collection, by its id. Nothing when the site has no such photo.
// small: the smaller copy, for grids and the header. Its real size is given to the
// browser up front, so the page does not jump when the photo arrives.
export function Photo({ id, alt = "", small = false, eager = false, className, style }) {
  const { site } = useSite();
  const has = useHasPhoto(id);
  const src = photoPath(id, small ? "thumb" : undefined);
  if (!src || !has) return null;
  const { width, height } = site.images[id];
  return (
    <img
      src={apiUrl(src)}
      alt={typeof alt === "string" ? alt : ""}
      width={width}
      height={height}
      loading={eager ? "eager" : "lazy"}
      decoding="async"
      className={className}
      style={style}
    />
  );
}

// How formatted text looks: paragraphs apart, lists with their dots and numbers, links in
// the site's color. The same for the editor's own text box and for the live site.
const RICH =
  "[&_p]:min-h-[1em] [&_p]:whitespace-pre-wrap [&_p+p]:mt-4 [&_p+ul]:mt-3 [&_p+ol]:mt-3 [&_ul+p]:mt-4 [&_ol+p]:mt-4 " +
  "[&_ul]:list-disc [&_ol]:list-decimal [&_ul]:pl-6 [&_ol]:pl-6 [&_li]:my-1 [&_li_p]:m-0 [&_li>ul]:mt-1 [&_li>ol]:mt-1 " +
  "[&_strong]:font-semibold [&_a]:underline [&_a]:[color:var(--site-accent)] [&_a]:[overflow-wrap:anywhere]";

// Formatted text from a block's settings. On the live site it is the server's text
// (a string); in the editor it is the editor's own text box, already drawn.
function Rich({ html, className, style }) {
  const { editing } = useSite();
  // Outside the editor only text is ever drawn, and only through RichText.
  const drawn = typeof html === "string" ? html && <RichText html={html} /> : editing ? html : null;
  if (!drawn) return null;
  return (
    <div className={cx(RICH, className)} style={style}>
      {drawn}
    </div>
  );
}

export function Hero({ title, text, buttonLabel, action, href, page, align = "center", tone = "brand", image }) {
  const brand = tone === "brand";
  const photo = useHasPhoto(image);
  return (
    <section
      className={cx(
        "px-4 py-[calc(4rem*var(--site-space,1))] sm:px-6",
        photo ? "relative isolate overflow-hidden sm:py-[calc(8rem*var(--site-space,1))]" : "sm:py-[calc(6rem*var(--site-space,1))]",
      )}
      style={
        photo
          ? { color: "#ffffff", background: "#0f172a" }
          : brand
            ? { background: "var(--site-color)", color: "var(--site-on-color)" }
            : { background: "var(--site-alt)" }
      }
    >
      {photo && (
        <>
          {/* Behind the words, darkened so they read on any photo. */}
          <Photo id={image} eager className="absolute inset-0 -z-20 h-full w-full object-cover" />
          <div aria-hidden="true" className="absolute inset-0 -z-10 bg-black/55" />
        </>
      )}
      <div className={cx("mx-auto max-w-3xl", ALIGN[align])}>
        {title && <h1 className={cx(HEADING, "text-4xl sm:text-5xl")}>{title}</h1>}
        {text && <p className="mt-4 whitespace-pre-line text-lg opacity-90">{text}</p>}
        {buttonLabel && (
          <div className="mt-8">
            <SiteButton link={{ action, href, page }} label={buttonLabel} onBrand={brand && !photo} />
          </div>
        )}
      </div>
    </section>
  );
}

// main: this is the page's main heading (siteUtils.mainHeading), drawn as its h1 at the size picked.
export function Heading({ text, level = 2, align = "left", main = false }) {
  const { editing } = useSite();
  // An emptied heading leaves no empty tag behind on the live site.
  if (!text && !editing) return null;
  const Tag = main ? "h1" : level === 3 ? "h3" : "h2";
  return (
    <div className="px-4 pt-[calc(2.5rem*var(--site-space,1))] sm:px-6">
      <Tag className={cx(HEADING, "mx-auto max-w-5xl", level === 3 ? "text-xl sm:text-2xl" : "text-3xl sm:text-4xl", ALIGN[align])}>{text}</Tag>
    </div>
  );
}

// html: formatted text. text: the plain words of a block made before formatted text,
// shown until the owner next edits the page (the editor moves them to html).
export function Text({ html, text, align = "left", size = "normal" }) {
  const sized = cx("mx-auto max-w-5xl", size === "large" ? "text-lg sm:text-xl" : "text-base", ALIGN[align]);
  const parts = html ? [] : paragraphs(typeof text === "string" ? text : "");
  return (
    <div className="px-4 py-4 sm:px-6">
      {html ? (
        <Rich html={html} className={sized} style={{ color: "var(--site-muted)" }} />
      ) : (
        <div className={cx(sized, "space-y-4")} style={{ color: "var(--site-muted)" }}>
          {parts.length ? parts.map((part, index) => <p key={index} className="whitespace-pre-line">{part}</p>) : <EditorHint>Write something here.</EditorHint>}
        </div>
      )}
    </div>
  );
}

const PHOTO_WIDTH = { small: "max-w-sm", medium: "max-w-2xl", wide: "max-w-5xl" };
const PHOTO_SHAPE = { natural: "h-auto", landscape: "aspect-video object-cover", square: "aspect-square object-cover" };

export function Image({ image, alt, caption, size = "wide", shape = "natural", align = "center" }) {
  const { editing } = useSite();
  const has = useHasPhoto(image);
  if (!has && !editing) return null;
  return (
    <div className="px-4 py-4 sm:px-6">
      <div className="mx-auto max-w-5xl">
        <figure className={cx(PHOTO_WIDTH[size] || PHOTO_WIDTH.wide, align === "center" && "mx-auto")}>
          {has ? (
            <Photo id={image} alt={alt} className={cx("w-full", ROUND, PHOTO_SHAPE[shape] || PHOTO_SHAPE.natural)} />
          ) : (
            <EditorHint>Pick a photo in the panel on the right.</EditorHint>
          )}
          {caption && has && (
            <figcaption className="mt-2 whitespace-pre-line text-sm" style={{ color: "var(--site-muted)" }}>{caption}</figcaption>
          )}
        </figure>
      </div>
    </div>
  );
}

// One photo of a gallery, large, over the page. Arrow keys and the buttons go to the
// next and the last; Escape, the close button, or a click beside the photo closes it.
function BigPhoto({ list, index, onIndex, onClose }) {
  const dialog = useRef(null);
  const item = list[index];
  const step = (by) => onIndex((index + by + list.length) % list.length);

  useEffect(() => {
    const element = dialog.current;
    if (!element.open) element.showModal();
    return () => element.close();
  }, []);

  const button = "inline-flex h-11 min-w-11 items-center justify-center rounded-full bg-white/15 px-3 text-base font-semibold text-white hover:bg-white/25";
  return (
    <dialog
      ref={dialog}
      aria-label="Photo"
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
      onKeyDown={(event) => {
        if (list.length < 2) return;
        if (event.key === "ArrowRight") step(1);
        if (event.key === "ArrowLeft") step(-1);
      }}
      className="m-0 h-dvh max-h-none w-screen max-w-none bg-black/90 p-4 text-white backdrop:bg-black/80"
    >
      <div className="pointer-events-none flex h-full flex-col items-center justify-center gap-3">
        <Photo id={item.image} alt={item.caption} eager className="pointer-events-auto max-h-[78dvh] w-auto max-w-full rounded-lg object-contain" />
        {item.caption && <p className="pointer-events-auto max-w-2xl text-center text-sm">{item.caption}</p>}
        <div className="pointer-events-auto flex items-center gap-3">
          {list.length > 1 && <button type="button" className={button} onClick={() => step(-1)} aria-label="The photo before">‹</button>}
          <button type="button" className={button} onClick={onClose}>Close</button>
          {list.length > 1 && <button type="button" className={button} onClick={() => step(1)} aria-label="The next photo">›</button>}
        </div>
      </div>
    </dialog>
  );
}

const GALLERY = { 2: "grid-cols-2", 3: "grid-cols-2 md:grid-cols-3", 4: "grid-cols-2 md:grid-cols-4" };

export function Gallery({ title, items, columns = 3 }) {
  const { site, editing } = useSite();
  const [open, setOpen] = useState(null);
  // Only photos the site still has. One that was deleted leaves no gap.
  const list = listOf(items).filter((item) => item && site.images && Object.hasOwn(site.images, item.image));
  if (!list.length && !editing) return null;
  return (
    <Section>
      <Title align="center">{title}</Title>
      {list.length ? (
        <ul className={cx("grid gap-3", GALLERY[columns] || GALLERY[3])}>
          {list.map((item, index) => (
            <li key={`${item.image}-${index}`}>
              <button
                type="button"
                onClick={editing ? undefined : () => setOpen(index)}
                aria-label={`Open photo ${index + 1}${item.caption ? `: ${item.caption}` : ""}`}
                className={cx("block aspect-square w-full overflow-hidden", ROUND_TILE)}
              >
                <Photo id={item.image} alt={item.caption} small className="h-full w-full object-cover transition-transform duration-200 hover:scale-105" />
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <EditorHint>Add photos in the panel on the right.</EditorHint>
      )}
      {open !== null && list[open] && <BigPhoto list={list} index={open} onIndex={setOpen} onClose={() => setOpen(null)} />}
    </Section>
  );
}

// One before and after pair: the after photo, with the before photo over it cut off at the
// handle. The handle is a range input laid over the photos, so it works with a finger, a
// mouse, the arrow keys and a screen reader alike. Both photos fill the same box.
// small: the smaller copies, when pairs share the width.
// The input itself is clear, so when it has keyboard focus the whole box gets an outline in
// the site's color: someone moving by keys can see where they are.
const COMPARE_FOCUS = "has-[input:focus-visible]:outline-4 has-[input:focus-visible]:outline-offset-2 has-[input:focus-visible]:outline-(--site-color)";

function Compare({ before, after, caption, small }) {
  const [at, setAt] = useState(50);
  const name = caption ? `: ${caption}` : "";
  return (
    <figure>
      <div className={cx("relative aspect-[4/3] overflow-hidden", ROUND, COMPARE_FOCUS)} style={{ background: "var(--site-alt)" }}>
        <Photo id={after} alt={`After${name}`} small={small} className="absolute inset-0 h-full w-full object-cover" />
        <div className="absolute inset-0" style={{ clipPath: `inset(0 ${100 - at}% 0 0)` }}>
          <Photo id={before} alt={`Before${name}`} small={small} className="absolute inset-0 h-full w-full object-cover" />
        </div>
        <span aria-hidden="true" className="absolute left-2 top-2 rounded-md bg-black/65 px-2 py-1 text-xs font-semibold text-white">Before</span>
        <span aria-hidden="true" className="absolute right-2 top-2 rounded-md bg-black/65 px-2 py-1 text-xs font-semibold text-white">After</span>
        <div aria-hidden="true" className="pointer-events-none absolute inset-y-0 w-0.5 -translate-x-1/2 bg-white shadow" style={{ left: `${at}%` }}>
          <svg viewBox="0 0 44 44" className="absolute left-1/2 top-1/2 h-11 w-11 -translate-x-1/2 -translate-y-1/2 drop-shadow">
            <circle cx="22" cy="22" r="20" fill="#ffffff" />
            <path d="M18 15l-7 7 7 7M26 15l7 7-7 7" fill="none" stroke="#0f172a" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </div>
        <input
          type="range"
          min="0"
          max="100"
          value={at}
          onChange={(event) => setAt(Number(event.target.value))}
          aria-label="Drag to compare before and after"
          aria-valuetext={`${at}% before`}
          title="Drag to compare before and after"
          className="absolute inset-0 h-full w-full cursor-ew-resize opacity-0"
        />
      </div>
      {caption && <figcaption className="mt-2 whitespace-pre-line text-sm" style={{ color: "var(--site-muted)" }}>{caption}</figcaption>}
    </figure>
  );
}

// Before and after photos of a job, each pair with a handle to slide between them. Only
// pairs with both photos still in the site's collection are shown.
export function BeforeAfter({ title, items }) {
  const { site, editing } = useSite();
  const has = (id) => Boolean(id && site.images && Object.hasOwn(site.images, id));
  const list = listOf(items).filter((item) => item && has(item.before) && has(item.after));
  if (!list.length && !editing) return null;
  return (
    <Section>
      <Title align="center">{title}</Title>
      {list.length ? (
        <ul className={cx("grid gap-6", list.length > 1 && "md:grid-cols-2")}>
          {list.map((item, index) => (
            <li key={`${item.before}-${item.after}-${index}`}>
              <Compare before={item.before} after={item.after} caption={typeof item.caption === "string" ? item.caption.trim() : ""} small={list.length > 1} />
            </li>
          ))}
        </ul>
      ) : (
        <EditorHint>Pick a before photo and an after photo in the panel on the right.</EditorHint>
      )}
    </Section>
  );
}

// A photo with words beside it. On a phone the photo comes first.
export function PhotoText({ image, alt, title, html, side = "left", buttonLabel, action, href, page }) {
  const { editing } = useSite();
  const has = useHasPhoto(image);
  return (
    <Section>
      <div className={cx("grid items-center gap-8", (has || editing) && "md:grid-cols-2")}>
        {(has || editing) && (
          <div className={cx(side === "right" && "md:order-2")}>
            {/* A tall photo is cut to a sensible height, so it does not tower over the words beside it. */}
            {has ? <Photo id={image} alt={alt} className={cx("h-auto max-h-[34rem] w-full object-cover", ROUND)} /> : <EditorHint>Pick a photo in the panel on the right.</EditorHint>}
          </div>
        )}
        <div className="min-w-0">
          {title && <h2 className={cx(HEADING, "mb-4 text-2xl sm:text-3xl")}>{title}</h2>}
          <Rich html={html} style={{ color: "var(--site-muted)" }} />
          {buttonLabel && (
            <div className="mt-6">
              <SiteButton link={{ action, href, page }} label={buttonLabel} />
            </div>
          )}
        </div>
      </div>
    </Section>
  );
}

export function Button({ label, action, href, page, align = "left", variant = "solid" }) {
  return (
    <div className="px-4 py-4 sm:px-6">
      <div className={cx("mx-auto max-w-5xl", ALIGN[align])}>
        <SiteButton link={{ action, href, page }} label={label} variant={variant} />
      </div>
    </div>
  );
}

const GRID = { 2: "sm:grid-cols-2", 3: "sm:grid-cols-2 lg:grid-cols-3" };

export function Services({ title, intro, source = "pricebook", items, columns = 3 }) {
  const { site, editing } = useSite();
  const fromBook = source !== "custom";
  const list = listOf(fromBook ? site.services : items);
  if (!list.length && !editing) return null;
  return (
    <Section tone="alt">
      <Title>{title}</Title>
      {intro && <p className="-mt-3 mb-6 whitespace-pre-line" style={{ color: "var(--site-muted)" }}>{intro}</p>}
      {list.length ? (
        <ul className={cx("grid gap-4", GRID[columns] || GRID[3])}>
          {list.map((service, index) => (
            <li key={index}>
              <Card>
                <p className="text-lg font-semibold">{service.name}</p>
                {service.description && (
                  <p className="mt-1.5 line-clamp-6 whitespace-pre-line text-sm" style={{ color: "var(--site-muted)" }}>
                    {service.description}
                  </p>
                )}
                {priceText(service) && <p className="mt-3 font-semibold" style={{ color: "var(--site-accent)" }}>{priceText(service)}</p>}
                {/* An example the guided start put in (trades.js): the owner changes or removes it. */}
                {!fromBook && isExampleService(service) && (
                  <EditorOnly>
                    <div className="mt-3">
                      <EditorHint>Example service. Change or remove it.</EditorHint>
                    </div>
                  </EditorOnly>
                )}
              </Card>
            </li>
          ))}
        </ul>
      ) : (
        <EditorHint>
          {fromBook
            ? "Your price book has no services yet. Add some under Billing, Price book, or switch this block to services typed here."
            : "Add your services in the panel on the right."}
        </EditorHint>
      )}
    </Section>
  );
}

export function Features({ title, items }) {
  const { editing } = useSite();
  const list = listOf(items);
  // Nothing to show on the live site: left out, not an empty band.
  if (!list.length && !editing) return null;
  return (
    <Section>
      <Title align="center">{title}</Title>
      <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {list.map((item, index) => (
          <li key={index}>
            <Card>
              <p className="text-lg font-semibold">{item.title}</p>
              {item.text && <p className="mt-1.5 whitespace-pre-line text-sm" style={{ color: "var(--site-muted)" }}>{item.text}</p>}
            </Card>
          </li>
        ))}
      </ul>
      {!list.length && <EditorHint>Add a few reasons to choose you in the panel on the right.</EditorHint>}
    </Section>
  );
}

export function Reviews({ title, items }) {
  const { editing } = useSite();
  const list = listOf(items);
  if (!list.length && !editing) return null;
  return (
    <Section tone="alt">
      <Title align="center">{title}</Title>
      <ul className="grid gap-4 sm:grid-cols-2">
        {list.map((item, index) => (
          <li key={index}>
            <Card>
              <blockquote className="whitespace-pre-line text-base">“{item.quote}”</blockquote>
              {(item.name || item.place) && (
                <p className="mt-3 text-sm font-semibold" style={{ color: "var(--site-muted)" }}>
                  {[item.name, item.place].filter(Boolean).join(", ")}
                </p>
              )}
            </Card>
          </li>
        ))}
      </ul>
      {!list.length && <EditorHint>Add what your customers say in the panel on the right.</EditorHint>}
    </Section>
  );
}

export function Faq({ title, items }) {
  const { editing } = useSite();
  const list = listOf(items);
  if (!list.length && !editing) return null;
  return (
    <Section narrow>
      <Title>{title}</Title>
      <div className={cx(ROUND, "divide-y border")} style={{ borderColor: "var(--site-border)" }}>
        {list.map((item, index) => (
          <details key={index} style={{ borderColor: "var(--site-border)" }}>
            {/* The whole row opens it, not only the words. list-item, not flex: that is what
                draws the open/close triangle that shows the row can be opened. */}
            <summary className="list-item min-h-11 cursor-pointer p-4 text-base font-semibold">{item.question}</summary>
            <p className="whitespace-pre-line px-4 pb-4 text-sm" style={{ color: "var(--site-muted)" }}>{item.answer}</p>
          </details>
        ))}
      </div>
      {!list.length && <EditorHint>Add questions and answers in the panel on the right.</EditorHint>}
    </Section>
  );
}

function ContactLine({ label, children }) {
  return (
    <div>
      <dt className="text-xs font-semibold uppercase tracking-wide" style={{ color: "var(--site-muted)" }}>{label}</dt>
      <dd className="mt-0.5 whitespace-pre-line text-base">{children}</dd>
    </div>
  );
}

// covers (SiteContext): which of these lines an Hours or ServiceArea block on the same page
// already shows. Those lines are hidden, so nothing shows twice. The editor says why.
export function Contact({ title, text, hours, area }) {
  const context = useSite();
  const { site, editing, covers } = context;
  const hoursElsewhere = Boolean(hours && covers?.hours);
  const areaElsewhere = Boolean(area && covers?.area);
  const { phone, email } = site.settings;
  const call = telHref(phone);
  const mail = mailHref(email);
  return (
    <Section narrow>
      <Title>{title}</Title>
      {text && <p className="-mt-3 mb-6 whitespace-pre-line" style={{ color: "var(--site-muted)" }}>{text}</p>}
      <Card>
        <dl className="grid gap-5 sm:grid-cols-2">
          {call && (
            <ContactLine label="Phone">
              <a href={call} onClick={onLinkClick(context, "call")} className="font-semibold" style={{ color: "var(--site-accent)" }}>{phone}</a>
            </ContactLine>
          )}
          {mail && (
            <ContactLine label="Email">
              <a href={mail} onClick={onLinkClick(context, "email")} className="font-semibold [overflow-wrap:anywhere]" style={{ color: "var(--site-accent)" }}>{email}</a>
            </ContactLine>
          )}
          {hours && !hoursElsewhere && <ContactLine label="Hours">{hours}</ContactLine>}
          {area && !areaElsewhere && <ContactLine label="Where we work">{area}</ContactLine>}
        </dl>
        {!call && !mail && <EditorHint>Add your phone and email under Site settings, and they will show here.</EditorHint>}
        {editing && (hoursElsewhere || areaElsewhere) && (
          <div className="mt-4 space-y-2">
            {hoursElsewhere && <EditorHint>Hours show in your Opening hours block.</EditorHint>}
            {areaElsewhere && <EditorHint>Towns show in your Towns you serve block.</EditorHint>}
          </div>
        )}
        <div className="mt-6">
          {/* The header button's words, but only when that button is the request button too. */}
          <SiteButton link={{ action: "request" }} label={(site.settings.cta === "request" && site.settings.cta_label) || "Request a quote"} />
        </div>
      </Card>
    </Section>
  );
}

function SettingsLink() {
  return (
    <>
      {" "}
      <a href={BUSINESS_DETAILS} target="_blank" rel="noopener noreferrer" className="font-semibold underline" style={{ color: "var(--site-accent)" }}>
        Open Business details
      </a>
    </>
  );
}

// Whether the business is open now, worked out in the visitor's browser on the business's
// clock, and again each minute while the page is open.
function OpenNow({ week, timeZone }) {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 60_000);
    return () => clearInterval(timer);
  }, []);
  const state = openState(week, timeZone, now);
  if (!state) return null;
  return (
    <p className="mb-4 inline-flex items-center gap-2 text-base font-semibold">
      <svg aria-hidden="true" viewBox="0 0 10 10" className="h-2.5 w-2.5 shrink-0">
        <circle cx="5" cy="5" r="5" style={{ fill: state.open ? "#16a34a" : "var(--site-muted)" }} />
      </svg>
      {openWords(state)}
    </p>
  );
}

// Opening hours: from Settings, Business details (read live, like the price book's
// services, so a change there shows without Publish), or typed in the block.
export function Hours({ title, source = "business", custom, show_open_now = "yes", emergency_note }) {
  const context = useSite();
  const { site, editing } = context;
  const fromBusiness = source !== "custom";
  const shown = hoursShown({ source, custom }, site);
  const business = fromBusiness ? site.business : null;
  const timeZone = typeof business?.timezone === "string" ? business.timezone : "";
  const { phone } = site.settings;
  const call = telHref(phone);
  const emergency = Boolean(business?.emergency_calls && call);
  const note = typeof emergency_note === "string" && emergency_note.trim() ? emergency_note : "";
  if (!shown && !emergency && !note && !editing) return null;
  // Said only to a visitor on another clock, who would otherwise read the times as their own.
  const zone = shown?.week && timeZone && visitorZone() !== timeZone ? zoneName(timeZone) : "";
  return (
    <Section narrow>
      <Title>{title}</Title>
      {shown ? (
        <Card>
          {shown.week ? (
            <>
              {show_open_now !== "no" && timeZone && <OpenNow week={shown.week} timeZone={timeZone} />}
              <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-2 text-base">
                {weekRows(shown.week).map((row) => (
                  <div key={row.days} className="contents">
                    <dt className="font-semibold">{row.days}</dt>
                    <dd style={{ color: "var(--site-muted)" }}>{row.times}</dd>
                  </div>
                ))}
              </dl>
              {zone && <p className="mt-3 text-sm" style={{ color: "var(--site-muted)" }}>Times are {zone}.</p>}
            </>
          ) : (
            <p className="whitespace-pre-line text-base">{shown.text}</p>
          )}
        </Card>
      ) : (
        <EditorHint>
          {fromBusiness ? (
            <>
              Add your hours in Settings, Business details.
              <SettingsLink />
            </>
          ) : (
            "Type your hours in the panel on the right."
          )}
        </EditorHint>
      )}
      {emergency && (
        <p className="mt-4 text-base font-semibold">
          Emergency calls:{" "}
          <a href={call} onClick={onLinkClick(context, "call")} style={{ color: "var(--site-accent)" }}>
            {phone}
          </a>
        </p>
      )}
      {note && <p className="mt-2 whitespace-pre-line text-sm" style={{ color: "var(--site-muted)" }}>{note}</p>}
    </Section>
  );
}

// The towns the business works in: from Settings, Business details (read live), or typed
// in the block. Town names only, never an address. With maps_link, each town is a plain
// link to a web map's search for it: no map is put on the page, so no map code loads. The
// links are underlined, since a phone shows no hover text to say they are links.
export function ServiceArea({ title, intro, source = "business", towns, maps_link = "no" }) {
  const { site, editing } = useSite();
  const fromBusiness = source !== "custom";
  const list = townsShown({ source, towns }, site);
  if (!list.length && !editing) return null;
  // The business's state goes with each town, typed ones too, so a map finds the right one.
  const region = typeof site.business?.region === "string" ? site.business.region : "";
  const chip = cx("inline-flex min-h-11 items-center border px-4 py-2 text-base", ROUND_BUTTON);
  return (
    <Section>
      <Title>{title}</Title>
      {intro && <p className="-mt-3 mb-6 whitespace-pre-line" style={{ color: "var(--site-muted)" }}>{intro}</p>}
      {list.length ? (
        <ul className="flex flex-wrap gap-2">
          {list.map((name, index) => (
            <li key={`${name}-${index}`}>
              {maps_link === "yes" && !editing ? (
                <a
                  href={mapLink(name, region)}
                  target="_blank"
                  rel={OUTSIDE_LINK}
                  title="See on a map"
                  aria-label={`${name}: see on a map`}
                  className={cx(chip, "font-semibold underline underline-offset-4")}
                  style={{ borderColor: "var(--site-border)", color: "var(--site-accent)" }}
                >
                  {name}
                </a>
              ) : (
                <span className={chip} style={{ borderColor: "var(--site-border)" }}>{name}</span>
              )}
            </li>
          ))}
        </ul>
      ) : (
        <EditorHint>
          {fromBusiness ? (
            <>
              Add the towns you work in under Settings, Business details.
              <SettingsLink />
            </>
          ) : (
            "Add the towns you work in, in the panel on the right."
          )}
        </EditorHint>
      )}
    </Section>
  );
}

// A setting of a list item as text: words, or "" for anything else.
function said(value) {
  return typeof value === "string" ? value.trim() : "";
}

// The people on the team, as the owner typed them. Nothing is read from the crew list:
// only the people added here show, with only what the owner wrote for each.
export function Team({ title, items }) {
  const { editing } = useSite();
  const list = listOf(items).filter((item) => item && said(item.name));
  if (!list.length && !editing) return null;
  return (
    <Section>
      <Title align="center">{title}</Title>
      {list.length ? (
        <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {list.map((item, index) => (
            <li key={index}>
              <Card>
                <TeamPhoto id={item.photo} name={said(item.name)} />
                <p className="text-lg font-semibold">{said(item.name)}</p>
                {said(item.role) && <p className="text-sm font-semibold" style={{ color: "var(--site-accent)" }}>{said(item.role)}</p>}
                {said(item.text) && <p className="mt-2 whitespace-pre-line text-sm" style={{ color: "var(--site-muted)" }}>{said(item.text)}</p>}
              </Card>
            </li>
          ))}
        </ul>
      ) : (
        <EditorHint>Add the people on your team in the panel on the right.</EditorHint>
      )}
    </Section>
  );
}

function TeamPhoto({ id, name }) {
  const has = useHasPhoto(id);
  if (!has) return null;
  return <Photo id={id} alt={name} small className="mb-4 aspect-square w-24 rounded-full object-cover" />;
}

// License, insurance and the like, each as the owner typed it. Never filled in for them:
// with nothing typed, the live site leaves the block out.
export function Credentials({ title, items }) {
  const list = listOf(items).filter((item) => item && (said(item.label) || said(item.text)));
  if (!list.length) {
    return (
      <EditorOnly>
        <Section narrow>
          <Title>{title}</Title>
          <EditorHint>Add your license number in the panel on the right. Only add what is true.</EditorHint>
        </Section>
      </EditorOnly>
    );
  }
  return (
    <Section narrow>
      <Title>{title}</Title>
      <Card>
        <ul className="grid gap-5 sm:grid-cols-2">
          {list.map((item, index) => (
            <li key={index} className="flex gap-3">
              <svg aria-hidden="true" viewBox="0 0 24 24" className="mt-0.5 h-5 w-5 shrink-0" style={{ color: "var(--site-accent)" }}>
                <path d="M5 12.5l4.5 4.5L19 7.5" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
              <div className="min-w-0">
                {said(item.label) && <p className="font-semibold">{said(item.label)}</p>}
                {said(item.text) && <p className="whitespace-pre-line text-sm [overflow-wrap:anywhere]" style={{ color: "var(--site-muted)" }}>{said(item.text)}</p>}
              </div>
            </li>
          ))}
        </ul>
      </Card>
    </Section>
  );
}

// What only the editor shows. Nothing at all on the live site.
function EditorOnly({ children }) {
  const { editing } = useSite();
  return editing ? children : null;
}

// The heading of a request band that shows the form, when its own was left empty: a form
// always has a heading, so visitors and screen readers know what it is for.
const FORM_TITLE = "Ask for a quote";
// Said in the editor over a band set to show the form while the business's request form is
// turned off: the band shows its button instead, so the owner knows why.
export const FORM_OFF_NOTE = "Your request form is turned off, so this shows a button. Turn it on under Settings to show the form here.";

// mode: "link" (a button to the request form page, as every band had before) or "form" (the
// form itself on the page). A band saved before it had the choice is a link.
export function RequestQuote({ title, text, buttonLabel, mode = "link" }) {
  const { site, editing, preview } = useSite();
  // The form needs the business's request form; without it the band is a link, as before.
  const token = mode === "form" ? requestToken(site.request_url) : null;
  if (token) {
    // The band's own button stands in while the form loads, or when it cannot be used.
    const fallback = <SiteButton link={{ action: "request" }} label={buttonLabel || "Request a quote"} onBrand />;
    return (
      <Section tone="brand" narrow>
        <div className="text-center">
          <h2 className={cx(HEADING, "text-2xl sm:text-3xl")}>{title || FORM_TITLE}</h2>
          {text && <p className="mt-3 whitespace-pre-line text-lg opacity-90">{text}</p>}
        </div>
        <div className="mt-6 text-left">
          <Suspense
            fallback={
              <div className="text-center">
                <p className="text-base opacity-90">Loading the form…</p>
                <div className="mt-4">{fallback}</div>
              </div>
            }
          >
            <QuoteForm token={token} site={site} demo={Boolean(editing || preview)} fallback={fallback} />
          </Suspense>
        </div>
      </Section>
    );
  }
  // A band asking for a request, with nowhere for its button to go (no request form and no
  // phone): left out of the live site. The editor still shows it, with its button marked.
  // A band whose button words were cleared on purpose still shows, as a headline and text.
  if (!editing && buttonLabel && !resolveLink({ action: "request" }, site)) return null;
  return (
    <Section tone="brand" narrow>
      {mode === "form" && (
        <EditorOnly>
          <p className="mb-4 rounded-md bg-black/70 px-3 py-2 text-center text-sm font-medium text-white">{FORM_OFF_NOTE}</p>
        </EditorOnly>
      )}
      <div className="text-center">
        {/* An emptied headline leaves no empty heading behind (it took no room, so nothing moves). */}
        {title && <h2 className={cx(HEADING, "text-2xl sm:text-3xl")}>{title}</h2>}
        {text && <p className="mt-3 whitespace-pre-line text-lg opacity-90">{text}</p>}
        <div className="mt-6">
          <SiteButton link={{ action: "request" }} label={buttonLabel} onBrand />
        </div>
      </div>
    </Section>
  );
}

// first, second, third: what goes in each column, already drawn.
export function Columns({ count = 2, first, second, third }) {
  return (
    <div className="px-4 py-4 sm:px-6">
      <div className={cx("mx-auto grid max-w-5xl gap-6", count === 3 ? "md:grid-cols-3" : "md:grid-cols-2")}>
        <div className="min-w-0">{first}</div>
        <div className="min-w-0">{second}</div>
        {count === 3 && <div className="min-w-0">{third}</div>}
      </div>
    </div>
  );
}

// Columns in the editor, which hands each column over as a component that draws what is in it.
export function EditorColumns({ first: First, second: Second, third: Third, count }) {
  return <Columns count={count} first={<First />} second={<Second />} third={<Third />} />;
}

const SPACE = { small: "h-6", medium: "h-12", large: "h-24" };

export function Spacer({ size = "medium" }) {
  return <div aria-hidden="true" className={SPACE[size] || SPACE.medium} />;
}

export function Divider() {
  return (
    <div className="px-4 py-6 sm:px-6">
      <hr className="mx-auto max-w-5xl" style={{ borderColor: "var(--site-border)" }} />
    </div>
  );
}
