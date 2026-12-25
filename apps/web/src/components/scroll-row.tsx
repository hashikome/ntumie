"use client";
import { type ReactNode, useEffect, useRef } from "react";

// A row of tabs or chips too wide for the screen (its child marked `data-row`) scrolls sideways on
// one line: it opens on the item you're on and fades on the edge where there is more. No arrows and
// no visible scrollbar; without a script it still scrolls.
export function ScrollRow({ children, className }: { children: ReactNode; className?: string }) {
  const wrap = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = wrap.current?.querySelector<HTMLElement>("[data-row]");
    if (!el) return;
    const update = () => {
      el.dataset.left = String(el.scrollLeft > 1);
      el.dataset.right = String(el.scrollLeft + el.clientWidth < el.scrollWidth - 1);
    };
    const here = el.querySelector<HTMLElement>("[aria-current]");
    if (here && el.scrollWidth > el.clientWidth)
      el.scrollLeft +=
        here.getBoundingClientRect().left -
        el.getBoundingClientRect().left -
        (el.clientWidth - here.offsetWidth) / 2;
    update();
    el.addEventListener("scroll", update, { passive: true });
    addEventListener("resize", update);
    return () => {
      el.removeEventListener("scroll", update);
      removeEventListener("resize", update);
    };
  }, []);
  return (
    <div className={className ? `row-wrap ${className}` : "row-wrap"} ref={wrap}>
      {children}
    </div>
  );
}
