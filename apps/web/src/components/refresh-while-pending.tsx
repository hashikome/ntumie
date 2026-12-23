"use client";
import { useRouter } from "next/navigation";
import { useEffect } from "react";

// Reloads the page's data every few seconds while something on it is being prepared, so it turns
// ready without a reload; never while the person is typing in a field.
export function RefreshWhilePending({ pending }: { pending: boolean }) {
  const router = useRouter();
  useEffect(() => {
    if (!pending) return;
    const timer = setInterval(() => {
      if (
        document.visibilityState !== "visible" ||
        document.activeElement?.matches("input,textarea,select")
      )
        return;
      router.refresh();
    }, 5000);
    return () => clearInterval(timer);
  }, [pending, router]);
  return null;
}
