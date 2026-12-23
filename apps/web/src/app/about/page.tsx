import { webServerConfig } from "@ntumie/config/web-server";
import type { Metadata } from "next";
import { type CSSProperties, Fragment } from "react";
import { SharePopup } from "../../components/share-popup";
import { kitchenGarden, kitchenGardenItems } from "../../lib/kitchen-garden";
import { readSession } from "../../lib/session";

export const metadata: Metadata = {
  title: "About Ntumie",
  description:
    "Put the links worth passing on around one idea, say why each matters, and share one address.",
};
export const dynamic = "force-dynamic";

const host = (url?: string) => (url ? new URL(url).hostname.replace(/^www\./, "") : "");

// The first two sections of the sample collection, shown as loose saved links
// and then as the guide they become.
const guideSections = [
  { heading: kitchenGardenItems[0], links: kitchenGardenItems.slice(1, 3) },
  { heading: kitchenGardenItems[3], links: [kitchenGardenItems[5], kitchenGardenItems[4]] },
];
// The curator's word on Composting, under its link (prototype pub-guide-note).
const notes = new Map([
  [
    kitchenGardenItems[5].id,
    "Start the compost first; it needs a few months before the beds are ready for it.",
  ],
]);
// Each loose card leans and shifts a little, as if dropped (prototype LOOSE).
const scatter: (CSSProperties & Record<"--r" | "--x", string>)[] = [
  { "--r": "-1deg", "--x": "0rem" },
  { "--r": "2deg", "--x": "0.5rem" },
  { "--r": "-1.5deg", "--x": "-0.25rem" },
  { "--r": "1deg", "--x": "0.75rem" },
];
const loose = [
  kitchenGardenItems[5],
  kitchenGardenItems[1],
  kitchenGardenItems[4],
  kitchenGardenItems[2],
];

export default async function Page() {
  return (
    <div className="brand-page pub" data-reader>
      <section className="brand-band" aria-labelledby="about-title">
        <div className="brand-hero brand-hero-about">
          <div className="brand-intro">
            <h1 id="about-title">A guide is more than a pile of links.</h1>
            <p className="brand-lead">
              Most saved links are never opened again. Ntumie is for the ones worth passing on: put
              them around one idea, add a sentence on why each matters, and share an address that
              gets better every time you add to it.
            </p>
            <div className="brand-actions">
              <a className="button band-solid" href="/start">
                Start a collection
              </a>
              <SharePopup
                title="Ntumie"
                url={webServerConfig().publicOrigin}
                text="Ntumie: put the links worth passing on around one idea, and share one address."
                target={(await readSession()) ? { kind: "site" } : undefined}
                label="Share Ntumie"
                icon={false}
                className="button band-ghost"
              />
            </div>
          </div>
          <figure
            className="saved-to-guide"
            aria-label="The same links, saved and forgotten, then arranged into a guide with sections and a reason for each"
          >
            <div className="saved-loose">
              <p className="saved-label">Saved and forgotten</p>
              <ul>
                {loose.map((item, index) => (
                  <li key={item.id} style={scatter[index]}>
                    {item.title}
                    <small>{host(item.url)}</small>
                  </li>
                ))}
              </ul>
            </div>
            <svg
              className="saved-arrow"
              width="48"
              height="32"
              viewBox="0 0 48 32"
              fill="none"
              stroke="currentColor"
              strokeWidth="3"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M4 16h38M30 5l12 11-12 11" />
            </svg>
            <div className="saved-guide">
              <p className="saved-guide-title">{kitchenGarden.title}</p>
              <p className="saved-guide-description">
                What to grow, where, and how to keep it growing.
              </p>
              {guideSections.map(({ heading, links }, index) => (
                <Fragment key={heading.id}>
                  <p className="saved-section">
                    <b aria-hidden="true">{index + 1}</b>
                    {heading.title}
                  </p>
                  <ul>
                    {links.map((item) => (
                      <li key={item.id}>
                        {item.title}
                        <small>{host(item.url)}</small>
                        {notes.has(item.id) && (
                          <span className="saved-why">{notes.get(item.id)}</span>
                        )}
                      </li>
                    ))}
                  </ul>
                </Fragment>
              ))}
            </div>
          </figure>
        </div>
      </section>

      {/* A short letter from Paul to the person reading (owner, 6 December 2026), the longer story
          beside it. */}
      <section className="pub-note" aria-labelledby="note-title">
        <div className="pub-note-text">
          <h2 id="note-title">A note from me</h2>
          <p>
            You probably have links like mine: saved somewhere, sent to yourself in a chat, hard to
            find when you need them.
          </p>
          <p>
            Mine began as bookmarks when I started learning to code in 2022. They grew into a Google
            Doc of 72 pages, then into links I sent myself on WhatsApp. I kept everything, and found
            less and less of it.
          </p>
          <p>
            Ntumie is what I built so you don't have to keep links that way. Put them around one
            idea, say why each one is there, and share one address that gets better every time you
            add to it. The name is what we already say: <i lang="sw">“ntumie link”</i>, send me the
            link.
          </p>
          <p>It's still being built, and I'd like to hear how you use it.</p>
          <div className="pub-story-sig">
            <span className="pub-sign" role="img" aria-label="Paul John's signature" />
            <p>
              <a href="https://namestarlit.com" rel="noopener">
                Paul John
              </a>
            </p>
            <p className="pub-sig-place">
              Dar es Salaam, Tanzania · <time dateTime="2026-12-06">6 December 2026</time>
            </p>
          </div>
        </div>
        <aside className="pub-note-more" aria-labelledby="more-title">
          <h3 id="more-title">The longer story</h3>
          <a className="guide-card" href="https://namestarlit.com/w/ntumie/" rel="noopener">
            <span className="guide-card-text">
              <b>How Ntumie was made</b>
              <span>
                The bookmarks, the 72-page document, the first project and the name, on my site.
              </span>
            </span>
            <em>namestarlit.com</em>
          </a>
          <a
            className="guide-card"
            href="https://www.linkedin.com/posts/namestarlit_i-couldnt-deal-with-browser-bookmarks-so-activity-7152753351460282368-SW-Q"
            rel="noopener"
          >
            <span className="guide-card-text">
              <b>Where it began</b>
              <span>
                “I couldn't deal with browser bookmarks.” My post introducing the first version.
              </span>
            </span>
            <em>LinkedIn</em>
          </a>
        </aside>
      </section>
    </div>
  );
}
