"use client";

import { usePathname } from "next/navigation";
import type { ManageItem, ManageLink, ManagePage } from "../lib/manage-sections";
import { Icon } from "./icon";
import { ScrollRow } from "./scroll-row";

// Which page an address is: Overview is /manage itself; a page's own pages below it are that page.
function pageAt(path: string, links: ManageLink[]): ManagePage | undefined {
  if (path === "/manage") return "overview";
  return links.find(
    ({ href, page }) => page !== "overview" && (path === href || path.startsWith(`${href}/`)),
  )?.page;
}

// Manage's side list (prototype manage.js): pages, and chevron items that open their pages (one open
// at a time; the one holding this page until another is opened, its name bold). A phone shows one
// row of tabs that scrolls sideways, each group's pages in it.
export function ManageNav({ items }: { items: ManageItem[] }) {
  const pathname = usePathname();
  const links = items.flatMap((item) => ("group" in item ? item.pages : [item]));
  const current = pageAt(pathname, links);
  const link = ({ page, href, label, icon }: ManageLink) => (
    <a key={page} href={href} aria-current={page === current ? "page" : undefined}>
      {icon && <Icon name={icon} />}
      <span>{label}</span>
    </a>
  );
  return (
    <ScrollRow className="home-list">
      <nav className="home-nav" aria-label="Manage" data-row>
        {items.map((item) => {
          if (!("group" in item)) return link(item);
          const here = item.pages.some(({ page }) => page === current);
          return (
            <details key={item.group} className="nav-sect" name="mg-nav" open={here}>
              <summary className={here ? "here" : undefined}>
                <Icon name={item.icon} />
                <span>{item.label}</span>
                <Icon name="next" />
              </summary>
              {/* A group's pages are words only, as the prototype draws them. */}
              <div className="nav-sub">
                {item.pages.map((page) => link({ ...page, icon: undefined }))}
              </div>
            </details>
          );
        })}
      </nav>
    </ScrollRow>
  );
}
