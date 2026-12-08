"use client";
import { useEffect } from "react";

// On a phone the side list is one strip of questions; it opens on the page you're on.
export function HelpStrip() {
  useEffect(() => {
    const nav = document.querySelector<HTMLElement>(".sp-nav");
    const here = nav?.querySelector<HTMLElement>('[aria-current="page"]');
    if (!nav || !here || nav.scrollWidth <= nav.clientWidth) return;
    nav.scrollLeft = here.offsetLeft - nav.offsetLeft - (nav.clientWidth - here.offsetWidth) / 2;
  }, []);
  return null;
}
