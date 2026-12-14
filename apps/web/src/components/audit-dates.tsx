"use client";
import { useEffect, useState } from "react";

import { calendarDate } from "../lib/time";
import { useTimeZone } from "./time-zone";

function dateInput(value: string | undefined, timeZone: string) {
  if (!value) return "";
  return /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : calendarDate(value, timeZone);
}

// Custom's two days; a choice applies once both are set and the range reads forward.
export function AuditDates({
  from,
  to,
  onChange,
}: {
  from?: string;
  to?: string;
  onChange?: () => void;
}) {
  const { timeZone } = useTimeZone();
  const zone = timeZone ?? "UTC";
  const [start, setStart] = useState(() => dateInput(from, zone));
  const [end, setEnd] = useState(() => dateInput(to, zone));
  useEffect(() => {
    setStart(dateInput(from, zone));
    setEnd(dateInput(to, zone));
  }, [from, to, zone]);
  return (
    <>
      <label className="mg-date">
        From
        <input
          type="date"
          name="from"
          value={start}
          onChange={(event) => {
            setStart(event.target.value);
            if (end && event.target.value && event.target.value <= end) onChange?.();
          }}
        />
      </label>
      <label className="mg-date">
        To
        <input
          type="date"
          name="to"
          value={end}
          onChange={(event) => {
            setEnd(event.target.value);
            if (start && event.target.value && start <= event.target.value) onChange?.();
          }}
        />
      </label>
    </>
  );
}
