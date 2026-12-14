"use client";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { Icon } from "./icon";

// A row of tabs that scrolls sideways on a phone (its child marked `data-row`): it opens on the item
// you're on, fades where there is more, and has ‹ › to move along it. On a wide screen the wrapper
// is invisible and the arrows never show.
export function ScrollRow({ children, className }: { children: ReactNode; className?: string }) {
  const wrap = useRef<HTMLDivElement>(null);
  const [edges, setEdges] = useState({ left: false, right: false });
  const row = () => wrap.current?.querySelector<HTMLElement>("[data-row]") ?? null;
  useEffect(() => {
    const el = wrap.current?.querySelector<HTMLElement>("[data-row]");
    if (!el) return;
    const update = () => {
      const left = el.scrollLeft > 1;
      const right = el.scrollLeft + el.clientWidth < el.scrollWidth - 1;
      el.dataset.left = String(left);
      el.dataset.right = String(right);
      setEdges({ left, right });
    };
    const here = el.querySelector<HTMLElement>('[aria-current="page"]');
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
  const move = (direction: number) => {
    const el = row();
    el?.scrollBy({ left: direction * el.clientWidth * 0.7, behavior: "smooth" });
  };
  return (
    <div className={className ? `row-wrap ${className}` : "row-wrap"} ref={wrap}>
      {edges.left && (
        <button
          className="btn quiet icon row-arrow prev"
          type="button"
          aria-label="Previous"
          title="Previous"
          onClick={() => move(-1)}
        >
          <Icon name="prev" />
        </button>
      )}
      {children}
      {edges.right && (
        <button
          className="btn quiet icon row-arrow next"
          type="button"
          aria-label="Next"
          title="Next"
          onClick={() => move(1)}
        >
          <Icon name="next" />
        </button>
      )}
    </div>
  );
}
