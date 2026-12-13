"use client";
import { usePathname, useSearchParams } from "next/navigation";
import { useEffect } from "react";

// Follows the section being read: marks its link in the side list (the rail and the drawer).
export function SectionSpy() {
  const pathname = usePathname();
  const search = useSearchParams().toString();
  // biome-ignore lint/correctness/useExhaustiveDependencies: watch the sections again after the page changes.
  useEffect(() => {
    let current: string | null = null;
    const mark = (id: string | null) => {
      if (id === current) return;
      current = id;
      for (const link of document.querySelectorAll<HTMLAnchorElement>("a[data-section-link]")) {
        if (link.dataset.sectionLink === id) link.setAttribute("aria-current", "location");
        else link.removeAttribute("aria-current");
      }
    };
    const visible = new Map<string, number>();
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          const id = (entry.target as HTMLElement).dataset.readerSection;
          if (!id) continue;
          if (entry.isIntersecting) visible.set(id, entry.boundingClientRect.top);
          else visible.delete(id);
        }
        // The topmost section in the reading band wins.
        const first = [...visible.entries()].sort((a, b) => a[1] - b[1])[0];
        if (first) mark(first[0]);
      },
      { rootMargin: "-15% 0px -60% 0px" },
    );
    const sections = document.querySelectorAll<HTMLElement>("[data-reader-section]");
    // On arrival the first section is the one being read, until the reading moves on.
    mark(sections[0]?.dataset.readerSection ?? null);
    for (const section of sections) observer.observe(section);
    // A section chosen in the drawer closes it, so the reader lands on the section; a mode chosen
    // in the mode menu closes the menu, which the page keeps across the in-app navigation.
    const chose = (event: MouseEvent) => {
      const link = (event.target as Element | null)?.closest?.("a[data-section-link], a.mode-item");
      link?.closest<HTMLElement>("[popover]")?.hidePopover();
    };
    document.addEventListener("click", chose);
    return () => {
      observer.disconnect();
      document.removeEventListener("click", chose);
    };
  }, [pathname, search]);
  return null;
}
