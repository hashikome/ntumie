"use client";
import { useEffect, useState } from "react";

// On this page: a link to each heading of the answer; the marker follows the reading (the last
// heading past the top third, the last one at the page's end).
export function HelpToc({ sections }: { sections: Array<{ id: string; title: string }> }) {
  const [current, setCurrent] = useState<string | undefined>(sections[0]?.id);
  useEffect(() => {
    const follow = () => {
      let here: string | undefined = sections[0]?.id;
      for (const { id } of sections) {
        const heading = document.getElementById(id);
        if (heading && heading.getBoundingClientRect().top < innerHeight / 3) here = id;
      }
      if (innerHeight + scrollY >= document.documentElement.scrollHeight - 4)
        here = sections.at(-1)?.id;
      setCurrent(here);
    };
    follow();
    addEventListener("scroll", follow, { passive: true });
    return () => removeEventListener("scroll", follow);
  }, [sections]);
  return (
    <aside className="sp-toc" aria-label="On this page">
      <p className="sp-group">On this page</p>
      {sections.map(({ id, title }) => (
        <a key={id} href={`#${id}`} aria-current={id === current ? "true" : undefined}>
          {title}
        </a>
      ))}
    </aside>
  );
}
