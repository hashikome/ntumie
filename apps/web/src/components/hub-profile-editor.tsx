"use client";

import {
  type HandleAvailability,
  type HubProfile,
  handleChangeDays,
  maxHubDescriptionLength,
  maxHubNameLength,
} from "@ntumie/types";
import { type ReactNode, useEffect, useId, useRef, useState } from "react";
import { browserRead } from "../lib/browser-api";
import { type ApiPath, submitForm } from "../lib/http";
import { longDate } from "../lib/time";
import { AppForm } from "./app-form";
import { FakeDoor } from "./fake-door";
import { HubMark } from "./hub-mark";

type Field = "name" | "description";
type Check = HandleAvailability["status"] | "checking" | "error" | "";
const fieldLabel: Record<Field, string> = { name: "Hub name", description: "Description" };
const handleHint = `Your hub's address. You can change it once every ${handleChangeDays} days; links that use the hub's ID keep working, and an old handle is retired, never reused.`;
const handleErrors: Partial<Record<Check, string>> = {
  invalid:
    "Use 3 to 60 lowercase letters, numbers and hyphens, starting and ending with a letter or number.",
  reserved: "That handle is reserved.",
  retired: "That handle was used before. Old handles are retired, never reused.",
  taken: "That handle is taken.",
  error: "We couldn't check that handle. Try again in a moment.",
};
const failed = (code: string) =>
  code === "handle_change_cooldown"
    ? `You can change your hub's handle once every ${handleChangeDays} days.`
    : code === "handle_unavailable"
      ? "That handle is taken."
      : code === "unauthorized"
        ? "Your session ended. Sign in again to save."
        : "Couldn't save. Try again.";
// Manage › Hub › Profile (prototype settings.js hubSection): the hub's picture with Shuffle and
// Upload (a fake door), then its name and description, saved as each is left, and the handle, checked
// as it is typed and changed with its button. Without a script each part is a form of its own.
export function HubProfileEditor({ hub, host }: { hub: HubProfile; host: string }) {
  const [saved, setSaved] = useState(hub);
  const [field, setField] = useState<{ saved?: Field; error?: [Field, string] }>({});
  const [said, setSaid] = useState("");
  const [busy, setBusy] = useState(false);
  // Until the script runs, the handle's button submits its form as it is.
  const [enhanced, setEnhanced] = useState(false);
  useEffect(() => setEnhanced(true), []);
  const [handle, setHandle] = useState(hub.handle);
  const [check, setCheck] = useState<Check>("");
  const [handleError, setHandleError] = useState("");
  const handleInput = useRef<HTMLInputElement>(null);
  const id = useId().replace(/:/g, "");
  const say = (text: string) => setSaid((was) => (was === text ? `${text}​` : text));

  const send = (fields: Record<string, string>) =>
    submitForm<HubProfile>(
      "/forms/hub-profile",
      new URLSearchParams({ hubId: saved.id, ...fields }),
    );

  // A field saves when it is left (its change event), as the prototype's do.
  async function saveField(key: Field, raw: string) {
    const value = raw.trim();
    if (key === "name" && !value) {
      setField({ error: [key, "Enter a name for your hub."] });
      say("Enter a name for your hub.");
      return;
    }
    if ((saved[key] ?? "") === value) return;
    setField({});
    const result = await send({ [key]: value });
    if (!result.ok) {
      setField({ error: [key, failed(result.code)] });
      say(failed(result.code));
      return;
    }
    setSaved(result.data);
    setField({ saved: key });
    say(`${fieldLabel[key]} saved`);
  }

  // The button keeps its focus while the next picture is drawn; a second press waits for it.
  const shuffling = useRef(false);
  async function onShuffle() {
    if (shuffling.current) return;
    shuffling.current = true;
    const result = await send({ shuffle: "1" });
    shuffling.current = false;
    if (!result.ok) return say(failed(result.code));
    setSaved(result.data);
    say("New picture");
  }

  // The handle is checked as it is typed: its format here, the rest by the API.
  const typed = handle.trim().toLowerCase();
  useEffect(() => {
    if (typed === saved.handle) return setCheck("");
    if (!/^[a-z0-9](?:[a-z0-9-]{1,58}[a-z0-9])$/.test(typed) || typed.includes("--"))
      return setCheck("invalid");
    setCheck("checking");
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      const result = await browserRead<HandleAvailability>(
        `/api/v1/hubs/${saved.id}/handle-availability?${new URLSearchParams({ handle: typed })}` as ApiPath,
        AbortSignal.any([controller.signal, AbortSignal.timeout(5000)]),
      );
      if (!controller.signal.aborted) setCheck(result.ok ? result.data.status : "error");
    }, 300);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [typed, saved.handle, saved.id]);

  async function changeHandle() {
    if (check !== "available") return;
    setBusy(true);
    const result = await send({ handle: typed });
    setBusy(false);
    if (!result.ok) {
      setHandleError(failed(result.code));
      say(failed(result.code));
      return;
    }
    setSaved(result.data);
    setHandle(result.data.handle);
    setHandleError("");
    handleInput.current?.focus();
    say(`Handle changed to @${result.data.handle}`);
  }

  const error = (key: Field) => (field.error?.[0] === key ? field.error[1] : "");
  const input = (key: Field, hint: string, control: (describedBy: string) => ReactNode) => (
    <div className="set-field" data-field={key}>
      <label htmlFor={`hub-${key}`}>
        {key === "name" ? (
          "Name"
        ) : (
          <>
            Description <span className="set-opt">(optional)</span>
          </>
        )}
        {field.saved === key && (
          <span className="set-saved" aria-hidden="true">
            Saved
          </span>
        )}
      </label>
      {control(error(key) ? `hub-${key}-err` : `hub-${key}-hint`)}
      <p className="set-hint" id={`hub-${key}-hint`} hidden={Boolean(error(key))}>
        {hint}
      </p>
      <p className="set-err" id={`hub-${key}-err`} hidden={!error(key)}>
        {error(key)}
      </p>
    </div>
  );
  const handleProblem = handleError || handleErrors[check] || "";
  const waiting = saved.handleChangeAvailableAt;
  return (
    <>
      <p className="sr-only" role="status">
        {said}
      </p>
      <section className="set-card" aria-label="Your hub">
        <div className="set-pic">
          <span className="set-hubpic" aria-hidden="true">
            <HubMark hubId={saved.id} seed={saved.pictureSeed} size={64} />
          </span>
          <div>
            <b>Your hub's picture</b>
            <p className="set-hint">Generated for your hub. Shuffle draws another.</p>
            <div className="set-pic-acts">
              <AppForm
                action="/forms/hub-profile"
                method="post"
                onSubmit={(event) => {
                  event.preventDefault();
                  void onShuffle();
                }}
              >
                <input type="hidden" name="hubId" value={saved.id} />
                <input type="hidden" name="shuffle" value="1" />
                <button className="btn" type="submit">
                  Shuffle
                </button>
              </AppForm>
              <FakeDoor feature="hub_picture" returnTo="/manage/hub" className="btn">
                Upload
              </FakeDoor>
            </div>
          </div>
        </div>
        <AppForm
          action="/forms/hub-profile"
          method="post"
          onSubmit={(event) => event.preventDefault()}
        >
          <input type="hidden" name="hubId" value={saved.id} />
          {input("name", "Shown on your hub, beside your collections and in Discover.", (by) => (
            <input
              id="hub-name"
              name="name"
              required
              maxLength={maxHubNameLength}
              defaultValue={saved.name}
              aria-describedby={by}
              aria-invalid={Boolean(error("name")) || undefined}
              onChange={() => setField({})}
              onBlur={(event) => void saveField("name", event.currentTarget.value)}
            />
          ))}
          {input(
            "description",
            `A line or two on what your hub keeps, under its name. Up to ${maxHubDescriptionLength} characters.`,
            (by) => (
              <textarea
                id="hub-description"
                name="description"
                rows={3}
                maxLength={maxHubDescriptionLength}
                defaultValue={saved.description ?? ""}
                aria-describedby={by}
                aria-invalid={Boolean(error("description")) || undefined}
                onChange={() => setField({})}
                onBlur={(event) => void saveField("description", event.currentTarget.value)}
              />
            ),
          )}
          <noscript>
            <button className="btn" type="submit">
              Save
            </button>
          </noscript>
        </AppForm>
        {saved.role !== "owner" && saved.ownerName && (
          <div className="set-field" data-field="handle">
            <label htmlFor={`${id}-handle`}>Handle</label>
            <div className="set-at">
              <span aria-hidden="true">{host}/@</span>
              <input
                id={`${id}-handle`}
                value={saved.handle}
                readOnly
                aria-describedby={`${id}-handle-hint`}
              />
            </div>
            <p className="set-hint" id={`${id}-handle-hint`}>
              Only the owner, {saved.ownerName}, changes the handle.
            </p>
          </div>
        )}
        {saved.role === "owner" && (
          <AppForm
            action="/forms/hub-profile"
            method="post"
            onSubmit={(event) => {
              event.preventDefault();
              void changeHandle();
            }}
          >
            <input type="hidden" name="hubId" value={saved.id} />
            <div className="set-field" data-field="handle">
              <label htmlFor={`${id}-handle`}>Handle</label>
              {waiting ? (
                <div className="set-at">
                  <span aria-hidden="true">{host}/@</span>
                  <input
                    id={`${id}-handle`}
                    value={saved.handle}
                    readOnly
                    aria-describedby={`${id}-handle-hint`}
                  />
                </div>
              ) : (
                <div className="set-handle">
                  <div className="set-at">
                    <span aria-hidden="true">{host}/@</span>
                    <input
                      ref={handleInput}
                      id={`${id}-handle`}
                      name="handle"
                      spellCheck={false}
                      autoCapitalize="none"
                      autoComplete="off"
                      value={handle}
                      onChange={(event) => {
                        setHandle(event.currentTarget.value);
                        setHandleError("");
                      }}
                      aria-describedby={`${id}-handle-hint${handleProblem ? ` ${id}-handle-err` : ""}`}
                      aria-invalid={Boolean(handleProblem) || undefined}
                    />
                  </div>
                  <button
                    className="btn"
                    type="submit"
                    disabled={enhanced && (busy || check !== "available")}
                  >
                    Change handle
                  </button>
                </div>
              )}
              <p className="set-hint" id={`${id}-handle-hint`} aria-live="polite">
                {waiting
                  ? `You changed it on ${longDate(Date.parse(waiting) - handleChangeDays * 86_400_000)}. You can change it again on ${longDate(waiting)}.`
                  : check === "available"
                    ? `Available. After you change it, the next change waits ${handleChangeDays} days.`
                    : handleHint}
              </p>
              <p
                className="set-err"
                id={`${id}-handle-err`}
                hidden={!handleProblem}
                aria-live="polite"
              >
                {handleProblem}
              </p>
            </div>
          </AppForm>
        )}
      </section>
    </>
  );
}
