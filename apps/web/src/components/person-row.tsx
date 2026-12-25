"use client";
import { type ReactNode, useState } from "react";
import { Icon } from "./icon";

/** One open row at a time in a people list: the key of the open one, and how to open or close one. */
export function useOpenRow() {
  const [open, setOpen] = useState<string | null>(null);
  return {
    isOpen: (key: string) => open === key,
    toggle: (key: string) => setOpen((current) => (current === key ? null : key)),
  };
}

/**
 * A person or an invitation in a people list (Hub › People, Team), never a table row: the name, one
 * quiet line under it (the role first), and the actions at the right. On a computer the row stays
 * flat, as that line and the actions fit; narrower, it opens instead (`useOpenRow`, one at a time):
 * its details as label beside value, then its actions. Without a script a narrow row shows open.
 */
export function PersonRow({
  rowKey,
  label,
  face,
  name,
  line,
  notice,
  details,
  actions,
  open,
  onToggle,
}: {
  rowKey: string;
  /** Who the row is, for the button that opens it. */
  label: string;
  face: ReactNode;
  name: ReactNode;
  line: ReactNode;
  /** Something said on this row (why a role didn't change). */
  notice?: ReactNode;
  details: [term: string, value: ReactNode][];
  actions?: ReactNode;
  open: boolean;
  onToggle: () => void;
}) {
  const id = `pr-${rowKey}`;
  return (
    <li className={open ? "mg-row pr open" : "mg-row pr"}>
      {face}
      <span className="mg-who">
        <b>{name}</b>
        <small className="pr-line">{line}</small>
        {notice}
      </span>
      <button
        className="btn quiet icon pr-toggle"
        type="button"
        aria-expanded={open}
        aria-controls={id}
        aria-label={`Details for ${label}`}
        onClick={onToggle}
      >
        <Icon name="down" />
      </button>
      <div className="pr-more" id={id}>
        <dl className="pr-facts">
          {details.map(([term, value]) => (
            <div key={term}>
              <dt>{term}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
        {actions && <div className="mg-acts">{actions}</div>}
      </div>
    </li>
  );
}
