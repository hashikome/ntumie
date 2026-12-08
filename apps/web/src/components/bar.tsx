"use client";
import type { SessionView } from "@ntumie/types";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { AccountMenu } from "./account-menu";
import { Icon } from "./icon";
import { SaveLinkButton } from "./save-link-button";

// Where the hero already offers Start a collection, the bar leaves it out.
const offersStart = (path: string) =>
  path === "/" || path === "/about" || path.startsWith("/start");

// The bar on every page (DESIGN.md, Layout): the wordmark signed out, the icon signed in; then
// what the page adds (a collection's title, Discussion, its people and Share: the @bar slot);
// then Discover, About, Sign in and Start a collection, or Discover, Save a link and your picture.
export function Bar({ session, page }: { session: SessionView | null; page?: ReactNode }) {
  const path = usePathname() ?? "/";
  const current = (href: string) => (path === href ? "page" : undefined);
  const home = session ? (session.hubId ? `/h/${session.hubId}` : "/hub") : "/";
  return (
    <header className="bar">
      <div className="bar-brand">
        {session ? (
          <a className="mark" href={home} aria-label="ntumie. home" title="Home">
            {/* biome-ignore lint/performance/noImgElement: the app icon is a static SVG. */}
            <img src="/icon.svg" alt="" width={28} height={28} />
          </a>
        ) : (
          <a className="wordmark" href="/" aria-label="ntumie. home">
            ntumie<span aria-hidden="true">.</span>
          </a>
        )}
      </div>
      {page}
      <nav className="bar-end" aria-label="Main navigation">
        <a
          className="btn quiet bar-discover"
          href="/discover"
          aria-current={current("/discover")}
          title="Discover"
        >
          <Icon name="compass" />
          <span className="lbl">Discover</span>
        </a>
        {session ? (
          <>
            <SaveLinkButton />
            <AccountMenu session={session} />
          </>
        ) : (
          <>
            <a className="btn quiet bar-text" href="/about" aria-current={current("/about")}>
              About
            </a>
            <a className="btn quiet bar-text" href="/sign-in" aria-current={current("/sign-in")}>
              Sign in
            </a>
            {!offersStart(path) && (
              <a className="btn primary bar-start" href="/start">
                Start a collection
              </a>
            )}
          </>
        )}
      </nav>
    </header>
  );
}
