"use client";
import { maxSearchLength } from "@ntumie/types";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef } from "react";
import { type HubListQuery, hubListParams } from "../lib/hub-page";
import { Icon } from "./icon";
import { SlashFocus } from "./slash-key";

/** Find in a hub (prototype home-q): the list narrows as you type, by title and description. The
 * words go in the address, so the server lists the matches a page at a time and a reload keeps them. */
export function HubFind({ hubName, list }: { hubName: string; list: HubListQuery }) {
  const router = useRouter();
  const path = usePathname();
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const narrow = (q: string) => {
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      const params = new URLSearchParams(hubListParams({ ...list, q: q.trim() }));
      router.replace(params.size ? `${path}?${params}` : path, { scroll: false });
    }, 250);
  };
  return (
    <div className="home-q">
      <Icon name="search" />
      <label className="sr-only" htmlFor="hub-find">
        Find in {hubName}
      </label>
      <input
        id="hub-find"
        type="search"
        placeholder={`Find in ${hubName}`}
        defaultValue={list.q}
        maxLength={maxSearchLength}
        autoComplete="off"
        onChange={(event) => narrow(event.currentTarget.value)}
      />
      <kbd>/</kbd>
      <SlashFocus target="#hub-find" />
    </div>
  );
}
