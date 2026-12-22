"use client";
import type { ReaderCount } from "@ntumie/types";
import { useRef, useState } from "react";
import { readerNumber } from "../lib/words";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "6 Dec" from a UTC date (YYYY-MM-DD). */
const dayLabel = (day: string) => {
  const [, month, date] = day.split("-").map(Number);
  return `${date} ${MONTHS[month - 1]}`;
};

// A day under five is drawn halfway to five: the chart says "fewer than 5", never the number.
const height = (value: ReaderCount) => (value === "few" ? 2.5 : value);

/**
 * One series by day (prototype analytics.js chart): thin bars from the baseline, a recessive grid, a
 * tooltip over a day's column, and the same numbers as a table.
 */
export function AnalyticsChart({
  days,
  values,
  name,
}: {
  days: string[];
  values: ReaderCount[];
  name: string;
}) {
  const [on, setOn] = useState<number | null>(null);
  const [left, setLeft] = useState(0);
  const box = useRef<HTMLDivElement>(null);
  const tip = useRef<HTMLDivElement>(null);
  const W = 720;
  const H = 180;
  const L = 36;
  const B = 22;
  const max = Math.max(4, ...values.map(height));
  const magnitude = 10 ** Math.floor(Math.log10(max));
  const scaled = max / magnitude;
  const step = magnitude / (scaled > 5 ? 0.5 : scaled > 2 ? 1 : 2);
  const top = Math.ceil(max / step) * step;
  const y = (v: number) => H - B - ((H - B - 8) * v) / top;
  const bw = (W - L) / values.length;
  const w = Math.max(2, bw - 2);
  const grid = Array.from({ length: Math.floor(top / step) + 1 }, (_, i) => i * step);
  const ticks = [0, Math.floor(values.length / 2), values.length - 1];
  const words = name.toLowerCase();
  const say = (i: number) => `${dayLabel(days[i])}: ${readerNumber(values[i])} ${words}`;
  const show = (i: number, target: Element) => {
    setOn(i);
    const b = box.current?.getBoundingClientRect();
    const r = target.getBoundingClientRect();
    if (!b) return;
    const width = tip.current?.offsetWidth ?? 0;
    setLeft(Math.min(b.width - width, Math.max(0, r.left - b.left + r.width / 2 - width / 2)));
  };
  return (
    <>
      <div className="an-chart" ref={box} onPointerLeave={() => setOn(null)}>
        <svg
          viewBox={`0 0 ${W} ${H}`}
          role="img"
          aria-label={`${name} by day, ${dayLabel(days[0])} to ${dayLabel(days[days.length - 1])}`}
        >
          {grid.map((g) => (
            <g key={g}>
              <line className="an-grid" x1={L} x2={W} y1={y(g)} y2={y(g)} />
              <text className="an-ax" x={L - 6} y={y(g) + 4} textAnchor="end">
                {g.toLocaleString("en")}
              </text>
            </g>
          ))}
          <g className="an-marks">
            {values.map((value, i) => {
              const v = height(value);
              if (!v) return null;
              const x = L + i * bw + (bw - w) / 2;
              const y0 = H - B;
              const y1 = y(v);
              const r = Math.min(4, w / 2, y0 - y1);
              return (
                <path
                  key={days[i]}
                  className={value === "few" ? "few" : undefined}
                  d={`M${x},${y0}V${y1 + r}Q${x},${y1} ${x + r},${y1}H${x + w - r}Q${x + w},${y1} ${x + w},${y1 + r}V${y0}Z`}
                />
              );
            })}
          </g>
          {ticks.map((i) => (
            <text key={i} className="an-ax" x={L + i * bw + bw / 2} y={H - 4} textAnchor="middle">
              {dayLabel(days[i])}
            </text>
          ))}
          {values.map((_, i) => (
            <rect
              key={days[i]}
              className={`an-hit${on === i ? " on" : ""}`}
              x={L + i * bw}
              y={0}
              width={bw}
              height={H - B}
              onPointerMove={(event) => show(i, event.currentTarget)}
            />
          ))}
        </svg>
        <div className="an-tip" role="status" ref={tip} hidden={on === null} style={{ left }}>
          {on === null ? "" : say(on)}
        </div>
      </div>
      <details className="an-tablev">
        <summary>Show as a table</summary>
        <div className="mg-scroll">
          <table className="mg-table an-table">
            <thead>
              <tr>
                <th scope="col">Day</th>
                <th scope="col">{name}</th>
              </tr>
            </thead>
            <tbody>
              {values.map((value, i) => (
                <tr key={days[i]}>
                  <td>{dayLabel(days[i])}</td>
                  <td>{readerNumber(value)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </>
  );
}
