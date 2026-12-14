"use client";

import { type CaptureDestination, maxNoteLength, maxTags, type Visibility } from "@ntumie/types";
import { type KeyboardEvent, useCallback, useEffect, useRef, useState } from "react";
import { submitForm } from "../lib/http";
import {
  premiumLine,
  premiumSetting,
  premiumTag,
  readSettings,
  visibilityOrder,
} from "../lib/read-settings";
import { AppForm } from "./app-form";
import { Icon, type IconName } from "./icon";
import { LinkField, linkProblem, type PreviewStatus } from "./link-field";
import { ReadSettingChoice } from "./read-setting-choice";
import { SaveLinkDismiss } from "./save-link-frame";
import { Toast } from "./toast";

type Option = {
  value: string;
  label: string;
  sub?: string;
  icon?: IconName;
  add?: boolean;
  quiet?: boolean;
  name?: string;
};
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;
const untitled = (title: string, fallback: string) => title.trim() || fallback;

// Where a collection's panel starts: the section last saved into there, else its last section, else
// above the sections.
const startSection = (choice?: CaptureDestination) =>
  !choice
    ? "above"
    : choice.lastSection &&
        (choice.lastSection === "above" || choice.sections.some((s) => s.id === choice.lastSection))
      ? choice.lastSection
      : (choice.sections.at(-1)?.id ?? "above");

// Save a link, as the prototype's save.js: the link with its preview, then where it goes (a Collection
// field and a Section field, each opening a step of its own in the panel, never a list over it), a new
// collection's audience pill, and a note and tags only when asked for. Without JavaScript the same
// choices post as radios and a select.
export function SaveLinkPanel({
  draftId,
  here,
  collections,
  selected,
  fresh,
  section: initialSection,
  newSection: initialNewSection,
  url,
  tags: initialTags,
  note: initialNote,
  visibility: initialVisibility,
  free,
  error: initialError,
  origin,
  dialog,
  cancel,
}: {
  draftId: string;
  here?: string;
  collections: CaptureDestination[];
  selected: string;
  fresh: "new" | "first";
  section?: string;
  newSection?: string;
  url?: string;
  tags: string;
  note: string;
  visibility: Visibility;
  /** On the free plan: Only people with access is premium (the Upgrade fake door). */
  free: boolean;
  error?: string;
  origin: string;
  dialog: boolean;
  cancel: string;
}) {
  const [enhanced, setEnhanced] = useState(false);
  const [door, setDoor] = useState(0);
  // What was typed or chosen before the page was ready is adopted, not reset.
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs once, on hydration.
  useEffect(() => {
    const plain = form.current;
    const value = (name: string) =>
      plain?.querySelector<HTMLInputElement | HTMLTextAreaElement>(
        `[name="${name}"]:not([type="hidden"])`,
      )?.value ?? "";
    const typedNote = value("note"),
      typedTags = value("tags");
    if (typedNote) setNote(typedNote);
    if (typedTags) setTags(typedTags);
    if (typedNote || typedTags) setMore(true);
    // The field the person was typing in keeps the caret, in its new form.
    const typing = document.activeElement as HTMLInputElement | HTMLTextAreaElement | null;
    if (typing?.form === plain && (typing.name === "note" || typing.name === "tags")) {
      focusAfter.current = `#sv-${typing.name}`;
      caret.current = [
        typing.selectionStart ?? typing.value.length,
        typing.selectionEnd ?? typing.value.length,
      ];
    }
    const picked = plain?.querySelector<HTMLInputElement>(
      'input[name="destination"]:checked',
    )?.value;
    if (picked && picked !== dest) {
      setDest(picked);
      setSec(startSection(collections.find((c) => c.id === picked)));
    }
    setEnhanced(true);
  }, []);
  const [dest, setDest] = useState(selected);
  const chosen = collections.find((c) => c.id === dest);
  const [sec, setSec] = useState(() =>
    initialNewSection
      ? "new"
      : initialSection &&
          (initialSection === "above" || chosen?.sections.some((s) => s.id === initialSection))
        ? initialSection
        : startSection(chosen),
  );
  const [secName, setSecName] = useState(initialNewSection ?? "");
  const [vis, setVis] = useState(initialVisibility);
  const [audPick, setAudPick] = useState(initialVisibility);
  const [step, setStep] = useState<"form" | "dest" | "sec" | "aud">("form");
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const [more, setMore] = useState(Boolean(initialNote || initialTags));
  const [note, setNote] = useState(initialNote);
  const [tags, setTags] = useState(initialTags);
  const [error, setError] = useState(initialError ?? "");
  const [secError, setSecError] = useState(false);
  const [unreachable, setUnreachable] = useState(false);
  const [anyway, setAnyway] = useState(false);
  const [pending, setPending] = useState(false);
  const preview = useRef<{ status: PreviewStatus; url: string }>({ status: null, url: "" });
  const onPreview = useCallback((status: PreviewStatus, url: string) => {
    if (url !== preview.current.url) {
      setUnreachable(false);
      setAnyway(false);
    }
    preview.current = { status, url };
  }, []);
  const form = useRef<HTMLFormElement>(null);
  const focusAfter = useRef<string | null>(null);
  const caret = useRef<[number, number] | null>(null);
  useEffect(() => {
    if (!focusAfter.current) return;
    const target = form.current?.querySelector<HTMLElement>(focusAfter.current);
    if (!target) return; // not drawn yet (hydration's own render comes next)
    target.focus();
    if (
      caret.current &&
      (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement)
    )
      target.setSelectionRange(...caret.current);
    caret.current = null;
    focusAfter.current = null;
  });
  const isNew = dest === fresh;

  const options = (kind: "dest" | "sec", typed = query): Option[] => {
    const q = typed.trim().toLowerCase();
    const has = (text: string) => !q || text.toLowerCase().includes(q);
    if (kind === "dest")
      return [
        { value: fresh, label: "New collection", icon: "plus", add: true },
        ...collections
          .filter((c) => has(untitled(c.title, "Untitled collection")))
          .map((c) => ({
            value: c.id,
            label: untitled(c.title, "Untitled collection"),
            sub: c.here ? "You are here" : c.lastUsed ? "Last used" : plural(c.links, "link"),
          })),
      ];
    const sections = chosen?.sections ?? [];
    const exact = sections.some((s) => s.title.toLowerCase() === q);
    const named = q && !exact ? typed.trim() : "";
    return [
      {
        value: "new",
        label: named ? `New section “${named}”` : "New section",
        icon: "plus",
        add: true,
        name: named,
      },
      ...sections
        .map((s) => ({
          value: s.id,
          label: untitled(s.title, "Untitled section"),
          sub: plural(s.links, "link"),
        }))
        .filter((o) => has(o.label)),
      ...(q ? [] : [{ value: "above", label: "Above the sections", quiet: true }]),
    ];
  };
  const openPick = (kind: "dest" | "sec") => {
    setQuery("");
    const current = kind === "dest" ? dest : sec;
    setActive(
      Math.max(
        0,
        options(kind).findIndex((o) => o.value === current),
      ),
    );
    setStep(kind);
    focusAfter.current = "#sv-q";
  };
  const closePick = (kind: "dest" | "sec") => {
    setStep("form");
    setQuery("");
    focusAfter.current = `#sv-${kind}`;
  };
  const choose = (kind: "dest" | "sec", option?: Option) => {
    if (!option) return;
    setStep("form");
    setQuery("");
    if (kind === "dest") {
      setDest(option.value);
      setSec(startSection(collections.find((c) => c.id === option.value)));
      setSecName("");
      focusAfter.current = "#sv-dest";
    } else if (option.value === "new") {
      setSec("new");
      setSecName(option.name ?? "");
      focusAfter.current = "#sv-secname";
    } else {
      setSec(option.value);
      focusAfter.current = "#sv-sec";
    }
  };
  const listKeys = (kind: "dest" | "sec") => (event: KeyboardEvent<HTMLInputElement>) => {
    const list = options(kind);
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      closePick(kind);
    } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      setActive((at) => (at + (event.key === "ArrowDown" ? 1 : list.length - 1)) % list.length);
    } else if (event.key === "Enter") {
      event.preventDefault();
      choose(kind, list[Math.min(active, list.length - 1)]);
    }
  };

  const submit = (event: React.FormEvent<HTMLFormElement>) => {
    if (!enhanced) return;
    const typed = form.current?.querySelector<HTMLInputElement>("#capture-url")?.value.trim() ?? "";
    if (step !== "form") return event.preventDefault();
    if (!typed) {
      event.preventDefault();
      setError("Paste the link you want to save.");
      focusAfter.current = "#capture-url";
      return;
    }
    const problem = linkProblem(typed, origin);
    if (problem) {
      event.preventDefault();
      setError(problem);
      focusAfter.current = "#capture-url";
      return;
    }
    if (!isNew && sec === "new" && !secName.trim()) {
      event.preventDefault();
      setSecError(true);
      focusAfter.current = "#sv-secname";
      return;
    }
    // The page can't be reached: say so, with a way on (save.js).
    if (preview.current.status === "no_domain" && !anyway) {
      event.preventDefault();
      setUnreachable(true);
      focusAfter.current = "#sv-unreach";
      return;
    }
    setPending(true);
  };

  const pickerField = (kind: "dest" | "sec") => {
    const label = kind === "dest" ? "Collection" : "Section";
    const value =
      kind === "dest"
        ? isNew
          ? "New collection"
          : untitled(chosen?.title ?? "", "Untitled collection")
        : sec === "above"
          ? "Above the sections"
          : untitled(chosen?.sections.find((s) => s.id === sec)?.title ?? "", "Untitled section");
    return (
      <div className="sv-pickwrap">
        <label className="sv-lbl" htmlFor={`sv-${kind}`}>
          {label}
        </label>
        <button
          type="button"
          className="sv-box sv-pick"
          id={`sv-${kind}`}
          aria-haspopup="listbox"
          aria-expanded="false"
          onClick={() => openPick(kind)}
        >
          <b>{value}</b>
          <Icon name="down" />
        </button>
      </div>
    );
  };
  const pickerStep = (kind: "dest" | "sec") => {
    const list = options(kind);
    const at = Math.min(active, list.length - 1);
    const current = kind === "dest" ? dest : sec;
    const heading = kind === "dest" ? "Choose a collection" : "Choose a section";
    return (
      <section className="sv-pop sv-step" aria-label={heading}>
        <div className="sv-audhead">
          <button
            className="btn quiet icon"
            type="button"
            aria-label="Back"
            title="Back"
            onClick={() => closePick(kind)}
          >
            <Icon name="back" />
          </button>
          <h3>{heading}</h3>
        </div>
        <div className="sv-box sv-find">
          <Icon name="search" />
          <input
            id="sv-q"
            role="combobox"
            aria-expanded="true"
            aria-controls="sv-list"
            aria-activedescendant={`sv-o${at}`}
            aria-autocomplete="list"
            autoComplete="off"
            placeholder={kind === "dest" ? "Find a collection" : "Find or name a section"}
            value={query}
            onChange={(event) => {
              // The first match (or the new section) is active, from the list as it now reads.
              const typed = event.target.value;
              setQuery(typed);
              setActive(typed.trim() && options(kind, typed).length > 1 ? 1 : 0);
            }}
            onKeyDown={listKeys(kind)}
          />
        </div>
        <div
          className="sv-list"
          id="sv-list"
          role="listbox"
          aria-label={kind === "dest" ? "Collection" : "Section"}
        >
          {list.map((option, index) => (
            // biome-ignore lint/a11y/useKeyWithClickEvents: the search box handles the keys (combobox).
            <div
              key={option.value}
              role="option"
              tabIndex={-1}
              id={`sv-o${index}`}
              aria-selected={option.value === current}
              className={`sv-opt${option.add ? " add" : ""}${option.quiet ? " quiet" : ""}${index === at ? " active" : ""}`}
              onClick={() => choose(kind, option)}
            >
              {option.icon && <Icon name={option.icon} />}
              <span>
                <b>{option.label}</b>
                {option.sub && <small>{option.sub}</small>}
              </span>
              {option.value === current && <Icon name="check" />}
            </div>
          ))}
          {kind === "dest" && query.trim() && list.length === 1 && (
            <p className="sv-none" aria-hidden="true">
              No collection matches “{query.trim()}”
            </p>
          )}
        </div>
      </section>
    );
  };
  const audienceStep = () => (
    <div className="sv-audstep">
      <div className="sv-audhead">
        <button
          className="btn quiet icon"
          type="button"
          aria-label="Back"
          title="Back"
          onClick={() => {
            setStep("form");
            focusAfter.current = "#sv-aud";
          }}
        >
          <Icon name="back" />
        </button>
        <h3 id="sv-aud-h" tabIndex={-1}>
          Who can read it?
        </h3>
      </div>
      <p className="sv-hint sv-audlead">Your new collection's readers. You can change it later.</p>
      <fieldset className="sv-audlist">
        <legend className="sr-only">Who can read it</legend>
        {visibilityOrder.map((setting) => (
          <label key={setting} className="sv-audrow">
            <span className="sv-aud-ic" aria-hidden="true">
              <Icon name={readSettings[setting].icon} />
            </span>
            <span className="sv-audtxt">
              <b>
                {readSettings[setting].label}
                {free && premiumSetting(setting) && (
                  <span className="premium-tag">{premiumTag}</span>
                )}
              </b>
              <small>{readSettings[setting].line}</small>
            </span>
            <input
              type="radio"
              name="sv-aud"
              value={setting}
              checked={audPick === setting}
              onChange={() => {
                // On the free plan, choosing private is the Upgrade fake door: the interest is
                // recorded and the choice stays as it was.
                if (free && premiumSetting(setting)) {
                  const body = new URLSearchParams({
                    feature: "private_collections",
                    returnTo: window.location.pathname,
                  });
                  void submitForm("/forms/interest", body);
                  setDoor((n) => n + 1);
                  return;
                }
                setAudPick(setting);
              }}
            />
          </label>
        ))}
      </fieldset>
      <div className="share-foot">
        <span />
        <span className="foot-end">
          <button
            className="btn primary"
            type="button"
            onClick={() => {
              setVis(audPick);
              setStep("form");
              focusAfter.current = "#sv-aud";
            }}
          >
            Done
          </button>
        </span>
      </div>
    </div>
  );

  const sections = chosen?.sections ?? [];
  const read = readSettings[vis];
  return (
    <AppForm
      ref={form}
      action="/forms/capture-save"
      method="post"
      className="sv-form"
      noValidate={enhanced}
      onSubmit={submit}
      onKeyDown={(event) => {
        if (event.key === "Escape" && step === "aud") {
          event.preventDefault();
          event.stopPropagation();
          setStep("form");
        }
      }}
    >
      <input type="hidden" name="draftId" value={draftId} />
      {here && <input type="hidden" name="here" value={here} />}
      {/* The choices, posted as they stand (the steps above only change them). */}
      {enhanced && (
        <>
          <input type="hidden" name="destination" value={dest} />
          {chosen && <input type="hidden" name="sectionsFor" value={chosen.id} />}
          {!isNew && sec !== "new" && (
            <input type="hidden" name="sectionId" value={sec === "above" ? "" : sec} />
          )}
          {!isNew && sec === "new" && <input type="hidden" name="newSection" value="1" />}
          {isNew && <input type="hidden" name="visibility" value={vis} />}
          {!more && note && <input type="hidden" name="note" value={note} />}
          {!more && tags && <input type="hidden" name="tags" value={tags} />}
        </>
      )}
      <div hidden={step !== "form"} className="sv-fields">
        <LinkField
          id="capture-url"
          label="Link"
          initial={url}
          origin={origin}
          boxed
          error={error}
          onPreview={onPreview}
          onEdit={() => setError("")}
        />
        {unreachable && (
          <div className="sv-unreach" role="alert" tabIndex={-1} id="sv-unreach">
            <p>
              <b>Not saved.</b> The page could not be reached. Check the address, or save it without
              a preview.
            </p>
            <button
              className="btn"
              type="submit"
              onClick={() => {
                setAnyway(true);
                preview.current = { ...preview.current, status: "untitled" };
              }}
            >
              Save without a preview
            </button>
          </div>
        )}
        {enhanced ? (
          <>
            {collections.length > 0 ? (
              pickerField("dest")
            ) : (
              <div className="sv-pickwrap">
                <span className="sv-lbl">Collection</span>
                <p className="sv-box sv-pick">
                  <b>New collection</b>
                </p>
              </div>
            )}
            {isNew ? (
              <>
                <p className="sv-audline">
                  <button
                    type="button"
                    className="btn sv-aud"
                    id="sv-aud"
                    aria-haspopup="dialog"
                    aria-label={`Who can read it: ${read.label}`}
                    onClick={() => {
                      setAudPick(vis);
                      setStep("aud");
                      focusAfter.current = "#sv-aud-h";
                    }}
                  >
                    <Icon name={read.icon} />
                    {read.label}
                    <Icon name="down" />
                  </button>
                  <span className="sv-hint">{read.line}</span>
                </p>
                <p className="sv-hint">You'll name it and describe it on the collection itself.</p>
              </>
            ) : sec === "new" ? (
              <div className="sv-pickwrap">
                <label className="sv-lbl" htmlFor="sv-secname">
                  Section
                </label>
                <div className="sv-box sv-newsec">
                  <input
                    id="sv-secname"
                    name="newSectionTitle"
                    autoComplete="off"
                    maxLength={255}
                    placeholder="Name the new section"
                    value={secName}
                    aria-invalid={secError || undefined}
                    aria-describedby={secError ? "sv-secname-error" : undefined}
                    onChange={(event) => {
                      setSecName(event.target.value);
                      setSecError(false);
                    }}
                  />
                  <button
                    className="btn quiet icon"
                    type="button"
                    aria-label="Keep the last section instead"
                    title="Keep the last section instead"
                    onClick={() => {
                      setSec(startSection(chosen));
                      setSecName("");
                      setSecError(false);
                      focusAfter.current = sections.length ? "#sv-sec" : "#sv-new-sec";
                    }}
                  >
                    <Icon name="x" />
                  </button>
                </div>
                {secError && (
                  <p className="sv-err" id="sv-secname-error" role="alert">
                    Name the new section.
                  </p>
                )}
              </div>
            ) : sections.length ? (
              pickerField("sec")
            ) : (
              <p className="sv-nosecs">
                No sections yet ·{" "}
                <button
                  className="linkish"
                  type="button"
                  id="sv-new-sec"
                  onClick={() => {
                    setSec("new");
                    focusAfter.current = "#sv-secname";
                  }}
                >
                  + New section
                </button>
              </p>
            )}
            {more ? (
              <>
                <label className="sv-lbl" htmlFor="sv-note">
                  Note
                </label>
                <textarea
                  id="sv-note"
                  name="note"
                  rows={2}
                  maxLength={maxNoteLength}
                  placeholder="Why it's here"
                  value={note}
                  onChange={(event) => setNote(event.target.value)}
                />
                <label className="sv-lbl" htmlFor="sv-tags">
                  Tags
                </label>
                <div className="sv-box">
                  <input
                    id="sv-tags"
                    name="tags"
                    autoComplete="off"
                    placeholder="planning, shade"
                    value={tags}
                    onChange={(event) => setTags(event.target.value)}
                  />
                </div>
              </>
            ) : (
              <button
                className="linkish sv-more"
                type="button"
                onClick={() => {
                  setMore(true);
                  focusAfter.current = "#sv-note";
                }}
              >
                Add a note or tags
              </button>
            )}
          </>
        ) : (
          <PlainChoices
            collections={collections}
            selected={selected}
            fresh={fresh}
            section={sec}
            visibility={vis}
            free={free}
            note={note}
            tags={tags}
          />
        )}
        <p className="sr-only" role="status">
          {pending ? "Saving…" : ""}
        </p>
        <div className="share-foot">
          <span />
          <span className="foot-end">
            <SaveLinkDismiss dialog={dialog} cancel={cancel} className="btn quiet">
              Cancel
            </SaveLinkDismiss>
            <button className="btn primary" type="submit" aria-busy={pending || undefined}>
              {pending ? "Saving…" : "Save"}
            </button>
          </span>
        </div>
      </div>
      {step === "dest" && pickerStep("dest")}
      {step === "sec" && pickerStep("sec")}
      {step === "aud" && audienceStep()}
      {door > 0 && <Toast key={door} message={premiumLine} tone="info" />}
    </AppForm>
  );
}

// Without JavaScript: the same choices as plain controls. A collection's sections belong to the one
// they were listed for (`sectionsFor`), so changing the collection drops a section chosen for another.
function PlainChoices({
  collections,
  selected,
  fresh,
  section,
  visibility,
  free,
  note,
  tags,
}: {
  collections: CaptureDestination[];
  selected: string;
  fresh: string;
  section: string;
  visibility: Visibility;
  free: boolean;
  note: string;
  tags: string;
}) {
  const chosen = collections.find((c) => c.id === selected);
  return (
    <>
      <fieldset className="sv-plain">
        <legend className="sv-lbl">Collection</legend>
        <label className="sv-plain-row">
          <input
            type="radio"
            name="destination"
            value={fresh}
            defaultChecked={selected === fresh}
          />
          New collection
        </label>
        {collections.map((c) => (
          <label key={c.id} className="sv-plain-row">
            <input
              type="radio"
              name="destination"
              value={c.id}
              defaultChecked={selected === c.id}
            />
            {untitled(c.title, "Untitled collection")}
            <small>
              {c.here ? "You are here" : c.lastUsed ? "Last used" : plural(c.links, "link")}
            </small>
          </label>
        ))}
      </fieldset>
      {chosen && (
        <>
          <input type="hidden" name="sectionsFor" value={chosen.id} />
          <label className="sv-lbl" htmlFor="capture-section">
            Section in {untitled(chosen.title, "Untitled collection")}
          </label>
          <select
            id="capture-section"
            name="sectionId"
            defaultValue={section === "above" || section === "new" ? "" : section}
          >
            {chosen.sections.map((s) => (
              <option key={s.id} value={s.id}>
                {untitled(s.title, "Untitled section")}
              </option>
            ))}
            <option value="">Above the sections</option>
          </select>
          <label className="sv-lbl" htmlFor="capture-new-section">
            Or a new section
          </label>
          <input id="capture-new-section" name="newSectionTitle" maxLength={255} />
        </>
      )}
      <ReadSettingChoice value={visibility} free={free}>
        <p className="sv-hint">
          For a new collection. You'll name it and describe it on the collection itself.
        </p>
      </ReadSettingChoice>
      <label className="sv-lbl" htmlFor="capture-note">
        Note
      </label>
      <textarea
        id="capture-note"
        name="note"
        rows={2}
        maxLength={maxNoteLength}
        defaultValue={note}
        placeholder="Why it's here"
      />
      <label className="sv-lbl" htmlFor="capture-tags">
        Tags <small>(at most {maxTags})</small>
      </label>
      <input id="capture-tags" name="tags" defaultValue={tags} placeholder="planning, shade" />
    </>
  );
}
