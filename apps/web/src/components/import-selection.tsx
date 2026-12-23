"use client";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { links } from "../lib/import-words";
import { Toast } from "./toast";

const picks = (form: HTMLFormElement | null) => [
  ...(form?.querySelectorAll<HTMLInputElement>('input[name="rowIds"]') ?? []),
];

// A link's collection or section in Review: choosing one changes it at once (without a script, its
// button does). The select belongs to that link's own form, outside the selection's.
export function ImportSelect({
  form,
  id,
  label,
  value,
  emptyChoice = false,
  children,
}: {
  form: string;
  id: string;
  label: string;
  value: string;
  /** Whether the empty option is a choice (Above the sections) rather than a prompt (Choose…). */
  emptyChoice?: boolean;
  children: ReactNode;
}) {
  return (
    <>
      <label className="sr-only" htmlFor={id}>
        {label}
      </label>
      <select
        id={id}
        form={form}
        name="target"
        defaultValue={value}
        onChange={(event) => {
          if (event.currentTarget.value || emptyChoice) event.currentTarget.form?.requestSubmit();
        }}
      >
        {children}
      </select>
      <noscript>
        <button className="btn sm quiet" type="submit" form={form}>
          Change
        </button>
      </noscript>
    </>
  );
}

// The table's first column head: selects every link shown, or none.
export function SelectAll({ form }: { form: string }) {
  const box = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const owner = document.getElementById(form) as HTMLFormElement | null;
    const sync = () => {
      const all = picks(owner),
        on = all.filter((p) => p.checked).length;
      if (!box.current) return;
      box.current.checked = on > 0 && on === all.length;
      box.current.indeterminate = on > 0 && on < all.length;
    };
    owner?.addEventListener("change", sync);
    owner?.addEventListener("reset", () => setTimeout(sync));
    return () => owner?.removeEventListener("change", sync);
  }, [form]);
  return (
    <input
      ref={box}
      type="checkbox"
      aria-label="Select all shown"
      onChange={(event) => {
        for (const pick of picks(document.getElementById(form) as HTMLFormElement | null))
          pick.checked = event.currentTarget.checked;
      }}
    />
  );
}

// "N selected" in the selection bar, which shows only while a link is chosen (globals.css).
export function SelectedCount({ form }: { form: string }) {
  const [count, setCount] = useState(0);
  useEffect(() => {
    const owner = document.getElementById(form) as HTMLFormElement | null;
    const sync = () => setCount(picks(owner).filter((p) => p.checked).length);
    owner?.addEventListener("change", sync);
    owner?.addEventListener("reset", () => setTimeout(sync));
    owner?.addEventListener("click", () => setTimeout(sync));
    return () => owner?.removeEventListener("change", sync);
  }, [form]);
  return <b>{count ? `${count} selected` : "Selected"}</b>;
}

// Leave out acts at once (nothing is added before Import), with Undo putting the links back.
export function ImportLeftOut({
  count,
  restore,
}: {
  count: number;
  restore: { id: string; version: number; rowIds: string[]; status: string; shown: number };
}) {
  const form = useRef<HTMLFormElement>(null);
  return (
    <>
      <form ref={form} action="/forms/import-rows" method="post" hidden>
        <input type="hidden" name="id" value={restore.id} />
        <input type="hidden" name="version" value={restore.version} />
        <input type="hidden" name="status" value={restore.status} />
        <input type="hidden" name="shown" value={restore.shown} />
        <input type="hidden" name="rowAction" value="restore" />
        {restore.rowIds.map((id) => (
          <input key={id} type="hidden" name="rowIds" value={id} />
        ))}
      </form>
      <Toast
        message={`${links(count)} left out of the import.`}
        action={
          restore.rowIds.length
            ? { label: "Undo", run: () => form.current?.requestSubmit() }
            : undefined
        }
      />
    </>
  );
}
