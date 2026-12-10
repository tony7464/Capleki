import { useCallback, useEffect, useId, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../../api";
import ErrorMessage from "../../components/ErrorMessage";
import { Button, ButtonLink } from "../../components/ui/Button";
import { Alert, Spinner } from "../../components/ui/Feedback";
import { CheckIcon, ChevronLeftIcon, PlusIcon } from "../../components/ui/Icons";
import { cx } from "../../components/ui/styles";
import { MAX_TOWN, TRADES, townProblem } from "../../utils/businessProfile";
import { isAppName, withDefaults } from "../siteUtils";
import { applyPreset, PRESETS } from "../styles";
import { tradeCopy } from "../trades";
import { buildSite, firstAnswers, MAX_PICK, STEPS, toggleTown, townChoices } from "./guidedBuild";
import { LookSample } from "./LookDialog";

// The guided start: five short questions, then a finished first site built from the
// business's own name, phone, email, services, hours, towns and job photos. The workings
// are in guidedBuild.js. "Start with a blank site" (onBlank) goes to StartSite instead.
// onCreated(site, { photosFailed }) opens the editor on the new site. onReload: the site
// turned out to exist already (made in another tab), so the page is loaded again.

const CHOICE =
  "tap-target flex min-h-12 items-center gap-2 rounded-xl border-2 px-4 py-2.5 text-left text-base font-medium text-fg transition " +
  "hover:bg-surface-2 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-ring";
const PICKED = "border-primary bg-primary-soft text-primary-soft-fg";
const NOT_PICKED = "border-border bg-surface";

function Choice({ picked, className, children, ...props }) {
  return (
    <button type="button" aria-pressed={picked} className={cx(CHOICE, picked ? PICKED : NOT_PICKED, className)} {...props}>
      {picked && <CheckIcon className="h-4 w-4 shrink-0" />}
      <span className="min-w-0">{children}</span>
    </button>
  );
}

function Help({ id, children }) {
  return (
    <p id={id} className="mt-2 text-sm text-muted">
      {children}
    </p>
  );
}

// "Mar 3, 2026" for a job's date ("2026-03-03"), read as a date and not a moment in time.
function shortDate(text) {
  const [year, month, day] = String(text || "").split("-").map(Number);
  if (!year || !month || !day) return "";
  return new Date(year, month - 1, day).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

const KIND_WORDS = { before: "Before", after: "After", progress: "During the work", issue: "Problem found" };

// Step 1: the trade.
export function TradeStep({ answers, onTrade }) {
  return (
    <div role="group" aria-labelledby="guided-question" className="grid gap-2 sm:grid-cols-2">
      {TRADES.map(([key, label]) => (
        <Choice key={key} picked={answers.trade === key} onClick={() => onTrade(key)}>
          {label}
        </Choice>
      ))}
    </div>
  );
}

// Step 2: towns, and emergency calls.
export function TownsStep({ answers, choices, onTowns, onChoices, onEmergency }) {
  const ids = useId();
  const [text, setText] = useState("");
  const [problem, setProblem] = useState("");
  const picked = (town) => answers.towns.some((item) => item.toLowerCase() === town.toLowerCase());

  // Ticking a town past the most a business may have says so here, not at the last step.
  function toggle(town) {
    const next = toggleTown(answers.towns, town);
    setProblem(next.problem || "");
    if (next.towns) onTowns(next.towns);
  }

  function add() {
    const name = text.split(/\s+/).filter(Boolean).join(" ");
    if (!name) return;
    const offered = choices.find((town) => town.toLowerCase() === name.toLowerCase());
    if (offered) {
      if (!picked(offered)) {
        const next = toggleTown(answers.towns, offered);
        if (next.problem) {
          setProblem(next.problem);
          return;
        }
        onTowns(next.towns);
      }
    } else {
      const why = townProblem(name, answers.towns);
      if (why) {
        setProblem(why);
        return;
      }
      onChoices([...choices, name]);
      onTowns([...answers.towns, name]);
    }
    setText("");
    setProblem("");
  }

  return (
    <div className="space-y-8">
      <div>
        {choices.length > 0 && (
          <div role="group" aria-labelledby="guided-question" aria-describedby={`${ids}-towns`} className="mb-4 flex flex-wrap gap-2">
            {choices.map((town) => (
              <Choice key={town} picked={picked(town)} className="rounded-full py-2" onClick={() => toggle(town)}>
                {town}
              </Choice>
            ))}
          </div>
        )}
        <label htmlFor={`${ids}-add`} className="mb-1.5 block text-sm font-medium text-fg">
          Add a town
        </label>
        <div className="flex gap-2">
          <input
            id={`${ids}-add`}
            value={text}
            onChange={(event) => {
              setText(event.target.value);
              setProblem("");
            }}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault();
                add();
              }
            }}
            maxLength={MAX_TOWN}
            aria-invalid={problem ? true : undefined}
            aria-describedby={problem ? `${ids}-problem` : `${ids}-towns`}
            className={cx("field h-11 min-w-0 flex-1", problem && "border-danger")}
          />
          <Button variant="secondary" className="h-11" onClick={add} disabled={!text.trim()}>
            <PlusIcon />
            Add
          </Button>
        </div>
        {problem && (
          <p id={`${ids}-problem`} className="mt-1.5 text-sm font-medium text-danger">
            {problem}
          </p>
        )}
        <Help id={`${ids}-towns`}>These show on your site. Pick only towns. We never show customer addresses.</Help>
      </div>
      <div>
        <h2 id={`${ids}-emergency`} className="text-lg font-semibold text-fg">
          Do you take emergency calls?
        </h2>
        <div role="group" aria-labelledby={`${ids}-emergency`} aria-describedby={`${ids}-emergency-help`} className="mt-3 flex gap-2">
          <Choice picked={answers.emergency} className="min-w-24 justify-center" onClick={() => onEmergency(true)}>
            Yes
          </Choice>
          <Choice picked={!answers.emergency} className="min-w-24 justify-center" onClick={() => onEmergency(false)}>
            No
          </Choice>
        </div>
        <Help id={`${ids}-emergency-help`}>
          If yes, your site says Emergency calls and shows your phone. It will not say 24/7 unless you type it.
        </Help>
      </div>
    </div>
  );
}

// Step 3: one line about the business, in the owner's own words. Enter (Go on a phone's
// keyboard) moves on, as Next does.
export function LineStep({ answers, onLine, onNext }) {
  const ids = useId();
  return (
    <div>
      <input
        aria-labelledby="guided-question"
        aria-describedby={`${ids}-help`}
        value={answers.line}
        onChange={(event) => onLine(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            event.preventDefault();
            onNext?.();
          }
        }}
        enterKeyHint="next"
        maxLength={160}
        placeholder="e.g. Family run. We clean up before we leave."
        className="field h-11"
      />
      <Help id={`${ids}-help`}>Optional. It goes under the big heading on your home page.</Help>
    </div>
  );
}

// Step 4: job photos, up to MAX_PICK.
export function PhotosStep({ answers, photos, onPhotos }) {
  const ids = useId();
  const pickedIds = answers.photos.map((photo) => photo.id);
  const full = pickedIds.length >= MAX_PICK;

  function toggle(photo) {
    onPhotos(pickedIds.includes(photo.id) ? answers.photos.filter((item) => item.id !== photo.id) : [...answers.photos, photo]);
  }

  if (!photos.length) {
    return <p className="text-base text-muted">No job photos yet. Photos you take on jobs show here, and you can add photos to your site any time.</p>;
  }
  return (
    <div>
      <Help id={`${ids}-help`}>Pick photos you are happy to show. Ask customers before showing their homes.</Help>
      <p className="mt-3 text-sm font-medium text-fg" aria-live="polite">
        {pickedIds.length} of {MAX_PICK} picked
      </p>
      <ul className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3" aria-describedby={`${ids}-help`}>
        {photos.map((photo) => {
          const picked = pickedIds.includes(photo.id);
          const words = [KIND_WORDS[photo.kind] || "Job photo", shortDate(photo.date)].filter(Boolean).join(", ");
          return (
            <li key={photo.id}>
              <button
                type="button"
                aria-pressed={picked}
                aria-label={words}
                disabled={!picked && full}
                onClick={() => toggle(photo)}
                className={cx(
                  "tap-target relative block w-full overflow-hidden rounded-xl border-4 transition focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-ring disabled:opacity-55",
                  picked ? "border-primary" : "border-transparent",
                )}
              >
                <img src={photo.thumb_url} alt="" loading="lazy" className="aspect-square w-full bg-surface-2 object-cover" />
                <span className="absolute inset-x-0 bottom-0 bg-black/60 px-2 py-1 text-left text-xs text-white">{words}</span>
                {picked && (
                  <span className="absolute right-1.5 top-1.5 flex h-7 w-7 items-center justify-center rounded-full bg-primary text-primary-fg">
                    <CheckIcon className="h-4 w-4" />
                  </span>
                )}
              </button>
            </li>
          );
        })}
      </ul>
      {full && <p className="mt-3 text-sm text-muted">You picked {MAX_PICK}, the most for now. You can add more from Photos later.</p>}
    </div>
  );
}

// Step 5: the look, each shown with the business's own name.
export function LookStep({ answers, name, onLook }) {
  const base = withDefaults({});
  return (
    <div role="group" aria-labelledby="guided-question" className="grid grid-cols-2 gap-3 sm:grid-cols-3">
      {PRESETS.map((preset) => {
        const picked = answers.look === preset.id;
        return (
          <button
            key={preset.id}
            type="button"
            aria-pressed={picked}
            onClick={() => onLook(preset.id)}
            className={cx(
              "tap-target block rounded-xl border-2 p-1.5 text-left transition hover:bg-surface-2 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-ring",
              picked ? "border-primary bg-surface-2" : "border-transparent",
            )}
          >
            <LookSample settings={applyPreset(base, preset.id)} name={name} button="Get a quote" />
            <span className="mt-1.5 block text-center text-sm font-medium text-fg">{preset.label}</span>
          </button>
        );
      })}
    </div>
  );
}

const SKIP_WORDS = { 4: "Skip, I will add photos later.", 5: "Skip and build my site" };

const QUESTIONS = {
  1: "What kind of work do you do?",
  2: "Where do you work?",
  3: "In one line, what makes you different?",
  4: "Pick a few photos of your work.",
  5: "Pick a look.",
};

export default function GuidedStart({ onCreated, onBlank, onReload }) {
  const [start, setStart] = useState(null);
  const [step, setStep] = useState(1);
  const [answers, setAnswers] = useState(null);
  const [choices, setChoices] = useState([]);
  // Whether the owner picked a look; until then the look follows the trade's suggestion.
  const [lookPicked, setLookPicked] = useState(false);
  const [building, setBuilding] = useState(false);
  const [error, setError] = useState(null);
  const heading = useRef(null);
  const moved = useRef(false);

  const load = useCallback(() => {
    api("/api/site/start-info")
      .then((data) => {
        // A name that reads as the app's own is not the business's (the server refuses it too).
        const name = isAppName(data.business?.name) ? "" : data.business?.name || "";
        const info = { ...data, business: { ...data.business, name } };
        setStart(info);
        setAnswers(firstAnswers(info));
        setChoices(townChoices(info));
      })
      .catch((err) => setStart({ failed: err }));
  }, []);

  useEffect(load, [load]);

  // Each new step's question gets the keyboard and screen reader, as a new page would.
  useEffect(() => {
    if (moved.current) heading.current?.focus();
  }, [step, building]);

  const go = (next) => {
    moved.current = true;
    setError(null);
    setStep(next);
  };
  const set = (changes) => setAnswers((current) => ({ ...current, ...changes }));

  async function build(final) {
    moved.current = true;
    setBuilding(true);
    setError(null);
    try {
      const { site, photosFailed } = await buildSite(final, start, api);
      onCreated(site, { photosFailed });
    } catch (err) {
      setError(err);
      setBuilding(false);
    }
  }

  // Skip: this step's answer goes back to what the business already had (no photos, no line).
  // On the last step it builds with the look suggested for the trade, the one shown picked
  // before the owner chose, and its button says it builds.
  function skip() {
    const first = firstAnswers(start);
    const back = {
      1: { trade: first.trade, ...(lookPicked ? {} : { look: first.look }) },
      2: { towns: first.towns, emergency: first.emergency },
      3: { line: "" },
      4: { photos: [] },
      5: { look: tradeCopy(answers.trade).look },
    }[step];
    const next = { ...answers, ...back };
    setAnswers(next);
    if (step < STEPS) go(step + 1);
    else build(next);
  }

  const backLink = (
    <Link to="/dashboard" className="mb-6 inline-flex min-h-11 items-center gap-1 text-sm font-medium text-muted hover:text-fg">
      <ChevronLeftIcon /> Back to the app
    </Link>
  );
  const blank = (
    <button type="button" onClick={onBlank} className="tap-target mt-10 text-sm font-medium text-muted underline underline-offset-4 hover:text-fg">
      Start with a blank site
    </button>
  );

  if (!start) {
    return (
      <main className="mx-auto max-w-xl px-4 py-12 sm:px-6" role="status">
        <Spinner />
        <span className="sr-only">Loading…</span>
      </main>
    );
  }
  if (start.failed) {
    return (
      <main className="mx-auto max-w-xl px-4 py-12 sm:px-6">
        {backLink}
        <h1 className="text-3xl font-bold tracking-tight text-fg">Build your website</h1>
        <ErrorMessage error={start.failed} className="mt-6" />
        <Button
          className="mt-4"
          onClick={() => {
            setStart(null);
            load();
          }}
        >
          Try again
        </Button>
        <div>{blank}</div>
      </main>
    );
  }
  if (building) {
    return (
      <main className="mx-auto flex max-w-xl flex-col items-center px-4 py-24 text-center sm:px-6" role="status">
        <Spinner className="h-8 w-8" />
        <h1 ref={heading} tabIndex={-1} className="mt-4 text-2xl font-bold tracking-tight text-fg focus:outline-none">
          Building your site…
        </h1>
      </main>
    );
  }

  const name = start.business?.name || "Your business";
  const siteExists = error?.status === 409 && Boolean(error?.data?.errors?.site);
  return (
    <main className="mx-auto max-w-xl px-4 py-8 sm:px-6 sm:py-12">
      {/* No "Back to the app" link here: on step 1 Back does that, and on later steps a link
          away would drop the answers with no warning. Back walks through the steps instead. */}
      <p className="text-sm font-medium text-muted">
        Step {step} of {STEPS}
      </p>
      <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-surface-3" aria-hidden="true">
        <div className="h-full rounded-full bg-primary transition-all" style={{ width: `${(step / STEPS) * 100}%` }} />
      </div>
      <h1 id="guided-question" ref={heading} tabIndex={-1} className="mt-6 text-2xl font-bold tracking-tight text-fg focus:outline-none sm:text-3xl">
        {QUESTIONS[step]}
      </h1>
      <div className="mt-6">
        {step === 1 && (
          <TradeStep
            answers={answers}
            onTrade={(trade) => set({ trade, ...(lookPicked ? {} : { look: tradeCopy(trade).look }) })}
          />
        )}
        {step === 2 && (
          <TownsStep
            answers={answers}
            choices={choices}
            onTowns={(towns) => set({ towns })}
            onChoices={setChoices}
            onEmergency={(emergency) => set({ emergency })}
          />
        )}
        {step === 3 && <LineStep answers={answers} onLine={(line) => set({ line })} onNext={() => go(step + 1)} />}
        {step === 4 && <PhotosStep answers={answers} photos={start.job_photos || []} onPhotos={(photos) => set({ photos })} />}
        {step === 5 && (
          <LookStep
            answers={answers}
            name={name}
            onLook={(look) => {
              setLookPicked(true);
              set({ look });
            }}
          />
        )}
      </div>
      {error && (
        <div className="mt-6 space-y-3">
          <ErrorMessage error={error} />
          {siteExists && <Button onClick={onReload}>Open my website</Button>}
        </div>
      )}
      <div className="mt-8 flex flex-wrap items-center gap-2">
        {step > 1 ? (
          <Button variant="secondary" size="lg" onClick={() => go(step - 1)}>
            Back
          </Button>
        ) : (
          <ButtonLink to="/dashboard" variant="secondary" size="lg">
            Back
          </ButtonLink>
        )}
        <Button variant="ghost" size="lg" onClick={skip}>
          {SKIP_WORDS[step] || "Skip"}
        </Button>
        <Button size="lg" className="ml-auto" onClick={() => (step < STEPS ? go(step + 1) : build(answers))}>
          {step < STEPS ? "Next" : "Build my site"}
        </Button>
      </div>
      {step === 1 && blank}
      {step === 5 && <Alert tone="info" className="mt-6">Nothing goes live until you press Publish.</Alert>}
    </main>
  );
}
