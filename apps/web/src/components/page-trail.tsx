"use client";
import { usePathname, useSearchParams } from "next/navigation";
import { useEffect } from "react";
import { notePage } from "../lib/reading";

/** Notes each in-app address as the reader reaches it, so a collection's view knows where from. */
export function PageTrail() {
  const path = usePathname();
  const query = useSearchParams().toString();
  useEffect(() => notePage(query ? `${path}?${query}` : path), [path, query]);
  return null;
}
