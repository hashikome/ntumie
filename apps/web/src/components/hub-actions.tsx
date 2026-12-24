"use client";
import { type HubOperationAction, hubDeletionDays, type OperatorHub } from "@ntumie/types";
import type { ReactNode } from "react";
import { longDate } from "../lib/time";
import { BlockedPopup } from "./confirm-popup";
import { OperationPopup } from "./operation-popup";

const roleLabel = { manager: "Manager", editor: "Editor" } as const;

/**
 * A hub's actions in Manage › Hubs (prototype service.js hubsPage): Hold hub or Release hub; on a
 * held hub the admin also hands it over or closes it, and reopens a closed one. Each is an
 * OperationPopup.
 */
export function HubActions({ hub, href }: { hub: OperatorHub; href: string }) {
  const offered = new Set<HubOperationAction>(hub.availableActions);
  const popup = (
    action: HubOperationAction,
    done: string | ((toUserId: string) => string),
    opener: string,
    openerClass: string,
    question: string,
    text: string,
    { danger = false, choice }: { danger?: boolean; choice?: ReactNode } = {},
  ) => (
    <OperationPopup
      key={action}
      action={action}
      targetId={hub.id}
      version={hub.version}
      href={href}
      done={done}
      opener={opener}
      openerClass={openerClass}
      question={question}
      text={text}
      danger={danger}
      choice={choice}
    />
  );
  const newOwner = (
    <fieldset className="tf-radios">
      <legend>New owner</legend>
      {hub.members.map((m, i) => (
        <label key={m.id}>
          <input type="radio" name="toUserId" value={m.id} defaultChecked={i === 0} required />
          <span>
            {m.name} <small>{roleLabel[m.role]}</small>
          </span>
        </label>
      ))}
    </fieldset>
  );
  return (
    <div className="op-acts">
      {offered.has("hub.hold") &&
        popup(
          "hub.hold",
          `${hub.name} held. The hub is out of sight until released.`,
          "Hold hub",
          "btn sm mg-danger",
          `Hold ${hub.name}?`,
          "Its page and every collection disappear for everyone outside the hub until it's released. Its owner, managers and editors are told, with your reason, and keep working on it. Nothing is deleted.",
          { danger: true },
        )}
      {offered.has("hub.release") &&
        popup(
          "hub.release",
          `${hub.name} released. The hub is back as it was.`,
          "Release hub",
          "btn sm primary",
          `Release ${hub.name}?`,
          "Its page and collections are back as they were, except any collection held on its own. Its owner, managers and editors are told.",
        )}
      {offered.has("hub.hand_over") &&
        (hub.members.length ? (
          popup(
            "hub.hand_over",
            (to: string) =>
              `${hub.name} handed to ${hub.members.find((m) => m.id === to)?.name ?? "its new owner"}`,
            "Hand over",
            "btn sm",
            `Hand ${hub.name} to someone else?`,
            `They become its owner, and ${hub.owner.name} leaves the hub. The hold stays until you release it. Both are told, with your reason.`,
            { choice: newOwner },
          )
        ) : (
          <BlockedPopup
            id={`op-hub-hand_over-${hub.id}`}
            opener="Hand over"
            openerClass="btn sm"
            question={`No one else runs ${hub.name}`}
            text="A hub is handed to one of its managers or editors, and it has none. Close it instead."
          />
        ))}
      {offered.has("hub.close") &&
        popup(
          "hub.close",
          `${hub.name} closed. It's deleted in ${hubDeletionDays} days unless it's reopened.`,
          "Close hub",
          "btn sm mg-danger",
          `Close ${hub.name}?`,
          `Its page and every collection are gone for everyone, its people included, and deleted for good on ${longDate(Date.now() + hubDeletionDays * 86_400_000)}. Until then you can reopen it. Its owner, managers and editors are told, with your reason.`,
          { danger: true },
        )}
      {offered.has("hub.reopen") &&
        popup(
          "hub.reopen",
          `${hub.name} reopened. It stays held until it's released.`,
          "Reopen hub",
          "btn sm primary",
          `Reopen ${hub.name}?`,
          "It's back as it was before it was closed, still held until you release it. Its owner, managers and editors are told.",
        )}
    </div>
  );
}
