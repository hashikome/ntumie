"use client";
import { usePathname, useSearchParams } from "next/navigation";
import { useEffect } from "react";

// Follows the section being read: marks its link in the side list (the rail and the drawer), and
// points the discussion's "About" at it until the reader chooses something else.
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
      for (const select of document.querySelectorAll<HTMLSelectElement>(
        "select[data-follows-section]",
      )) {
        if (select.dataset.touched || !id) continue;
        if ([...select.options].some((option) => option.value === id)) select.value = id;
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
    for (const section of document.querySelectorAll<HTMLElement>("[data-reader-section]"))
      observer.observe(section);
    const touched = (event: Event) => {
      const target = event.target;
      if (target instanceof HTMLSelectElement && target.dataset.followsSection !== undefined)
        target.dataset.touched = "true";
    };
    // A section chosen in the drawer closes it, so the reader lands on the section.
    const chose = (event: MouseEvent) => {
      const link = (event.target as Element | null)?.closest?.("a[data-section-link]");
      link?.closest<HTMLElement>("[popover]")?.hidePopover();
    };
    document.addEventListener("change", touched);
    document.addEventListener("click", chose);
    return () => {
      observer.disconnect();
      document.removeEventListener("change", touched);
      document.removeEventListener("click", chose);
    };
  }, [pathname, search]);
  return null;
}
