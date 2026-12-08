"use client";
import { usePathname } from "next/navigation";
import { isUuid } from "../lib/validation";
import { Icon } from "./icon";

// The bar's +: Save a link. On a collection, that collection is preselected.
export function SaveLinkButton() {
  const id = /^\/c\/([^/]+)/.exec(usePathname() ?? "")?.[1];
  return (
    <a
      className="btn primary icon new-btn"
      href={isUuid(id) ? `/capture?${new URLSearchParams({ collection: id })}` : "/capture"}
      aria-label="Save a link"
      title="Save a link"
    >
      <Icon name="plus" />
    </a>
  );
}
