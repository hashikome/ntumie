"use client";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { Icon } from "./icon";

/**
 * A row of chips that scrolls sideways (Discover's topics, as YouTube's): the chosen one is brought
 * into view, and ‹ › show only when there is more to that side. Without a script the row scrolls by
 * itself.
 */
export function ChipRow({ label, children }: { label: string; children: ReactNode }) {
  const row = useRef<HTMLElement>(null);
  const [more, setMore] = useState({ before: false, after: false });
  useEffect(() => {
    const nav = row.current;
    if (!nav) return;
    const measure = () =>
      setMore({
        before: nav.scrollLeft > 1,
        after: nav.scrollLeft + nav.clientWidth < nav.scrollWidth - 1,
      });
    const on = nav.querySelector<HTMLElement>("[aria-current]");
    if (on && (on.offsetLeft < nav.scrollLeft || on.offsetLeft + on.offsetWidth > nav.clientWidth))
      nav.scrollLeft = on.offsetLeft - (nav.clientWidth - on.offsetWidth) / 2;
    measure();
    nav.addEventListener("scroll", measure, { passive: true });
    window.addEventListener("resize", measure);
    return () => {
      nav.removeEventListener("scroll", measure);
      window.removeEventListener("resize", measure);
    };
  }, []);
  const step = (direction: number) =>
    row.current?.scrollBy({ left: direction * row.current.clientWidth * 0.7, behavior: "smooth" });
  return (
    <div className="d-chipwrap">
      <button
        className="btn quiet icon d-chip-arrow"
        data-side="before"
        type="button"
        aria-label="Previous topics"
        title="Previous"
        hidden={!more.before}
        onClick={() => step(-1)}
      >
        <Icon name="prev" />
      </button>
      <nav className="d-chips" aria-label={label} ref={row}>
        {children}
      </nav>
      <button
        className="btn quiet icon d-chip-arrow"
        data-side="after"
        type="button"
        aria-label="Next topics"
        title="Next"
        hidden={!more.after}
        onClick={() => step(1)}
      >
        <Icon name="next" />
      </button>
    </div>
  );
}
