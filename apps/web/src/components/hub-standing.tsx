"use client";
import { type HubProfile, hubDeletionDays } from "@ntumie/types";
import { type FormEvent, useEffect, useState } from "react";
import { submitForm } from "../lib/http";
import { navigateInApp } from "../lib/navigation";
import { longDate } from "../lib/time";
import { plural } from "../lib/words";
import { AppForm } from "./app-form";
import { ConfirmPopup, sayInPopup } from "./confirm-popup";
import type { Confirmed } from "./confirm-step";

const failure = (code?: string) =>
  code === "hub_handle_mismatch"
    ? "Type the handle exactly."
    : code === "forbidden"
      ? "Only the hub's owner can do that."
      : "That didn't work. Try again in a moment.";

/**
 * The owner's part of Manage › Hub › Profile (prototype settings.js hubSection): Hide hub, or Hidden
 * with Show hub; Delete hub (its handle typed), or "Deleted on …" with Restore hub. Each is a plain
 * form to /forms/hub-state without a script; with one, it answers in place.
 */
export function HubStanding({ hub }: { hub: HubProfile }) {
  const [enhanced, setEnhanced] = useState(false);
  useEffect(() => setEnhanced(true), []);
  const things = plural(hub.collectionCount, "collection");
  const its = hub.collectionCount === 1 ? "its collection" : `its ${things}`;
  const send = async (
    fields: Record<string, string>,
    done: string,
    form: HTMLFormElement,
    confirmed?: Confirmed,
  ) => {
    const attempt = () =>
      submitForm("/forms/hub-state", new URLSearchParams({ hubId: hub.id, ...fields }));
    const result = await (confirmed ? confirmed(attempt) : attempt());
    // Deleted, it is no longer the hub Manage is about (another live one is): its own page restores it.
    if (result.ok)
      return navigateInApp(
        fields.op === "delete" ? `/h/${hub.id}?notice=${done}` : `/manage/hub?notice=${done}`,
        true,
      );
    if (result.status === 401)
      return navigateInApp(`/sign-in?returnTo=${encodeURIComponent("/manage/hub")}`);
    sayInPopup(form, failure(result.code));
  };
  const plain =
    (op: string, done: string) => (event: FormEvent<HTMLFormElement>, confirmed?: Confirmed) => {
      if (!enhanced) return;
      event.preventDefault();
      void send({ op }, done, event.currentTarget, confirmed);
    };
  const deleteAfter = hub.state.deleteAfter;
  if (deleteAfter)
    return (
      <section className="set-card">
        <div>
          <b>Deleted on {longDate(deleteAfter)}</b>
          <p className="set-hint">
            {hub.name} and {its} are out of sight for everyone else until then. Restore brings them
            back as they were.
          </p>
        </div>
        <div>
          <AppForm
            action="/forms/hub-state"
            method="post"
            onSubmit={plain("restore", "hub-restored")}
          >
            <input type="hidden" name="hubId" value={hub.id} />
            <input type="hidden" name="op" value="restore" />
            <button className="btn" type="submit">
              Restore hub
            </button>
            <p className="share-error act-err" role="alert" hidden />
          </AppForm>
        </div>
      </section>
    );
  // The date the hub would go, were it deleted now.
  const until = longDate(Date.now() + hubDeletionDays * 86_400_000);
  return (
    <>
      <section className="set-card">
        <div>
          <b>{hub.state.hidden ? "Hidden" : "Hide hub"}</b>
          <p className="set-hint">
            {hub.state.hidden
              ? `Only its people can open ${hub.name} and its collections. Show it again whenever you like.`
              : `Takes ${hub.name} and its collections out of sight for everyone but its owner, managers and editors, including people you shared a collection with; nothing is deleted, and you can show it again whenever you like.`}
          </p>
        </div>
        <div>
          {hub.state.hidden ? (
            <AppForm action="/forms/hub-state" method="post" onSubmit={plain("show", "hub-shown")}>
              <input type="hidden" name="hubId" value={hub.id} />
              <input type="hidden" name="op" value="show" />
              <button className="btn primary" type="submit">
                Show hub
              </button>
              <p className="share-error act-err" role="alert" hidden />
            </AppForm>
          ) : (
            <ConfirmPopup
              id="hub-hide"
              opener="Hide hub"
              openerClass="btn mg-danger"
              action="/forms/hub-state"
              question={`Hide ${hub.name}?`}
              text="Its page and every collection disappear for everyone but its owner, managers and editors, including people you shared a collection with, until you show it again. Nothing is deleted; its managers and editors keep working on it, and they're told."
              verb="Hide hub"
              danger
              fields={{ hubId: hub.id, op: "hide" }}
              onSubmit={plain("hide", "hub-hidden")}
            />
          )}
        </div>
      </section>
      <section className="set-card">
        <div>
          <b>Delete hub</b>
          <p className="set-hint">
            Deletes {hub.name} with {its}, after {hubDeletionDays} days; you can restore it until
            then. <a href="/manage/export">Export</a> first to keep a copy.
          </p>
        </div>
        <div>
          <ConfirmPopup
            id="hub-delete"
            opener="Delete hub"
            openerClass="btn mg-danger"
            action="/forms/hub-state"
            question={`Delete ${hub.name}?`}
            text={`Its page and handle, ${hub.subscriberCount ? "" : "and "}${hub.collectionCount === 1 ? "its collection with its" : `its ${things} with their`} links and discussion${hub.subscriberCount ? `, and its ${hub.subscriberCount === 1 ? "subscriber" : `${hub.subscriberCount.toLocaleString("en")} subscribers`}` : ""} go. It's deleted on ${until}; until then you can restore it. Its managers and editors are told.`}
            verb="Delete hub"
            danger
            fields={{ hubId: hub.id, op: "delete" }}
            focus="input[name=handle]"
            onSubmit={(event, confirmed) => {
              if (!enhanced) return;
              event.preventDefault();
              const form = event.currentTarget;
              const typed = String(new FormData(form).get("handle") ?? "").replace(/^@/, "");
              if (typed !== hub.handle) return sayInPopup(form, `Type @${hub.handle} exactly.`);
              void send({ op: "delete", handle: typed }, "hub-deleted", form, confirmed);
            }}
          >
            <label className="act-field">
              <span>Type its handle, @{hub.handle}, to confirm</span>
              <input
                name="handle"
                autoComplete="off"
                spellCheck={false}
                autoCapitalize="off"
                required
              />
            </label>
          </ConfirmPopup>
        </div>
      </section>
    </>
  );
}
