"use client";

import { useRef, useState, type KeyboardEvent, type PointerEvent } from "react";

import { calendarDate, type ShowcaseCalendar } from "@/lib/github-feed/showcase";

// The contribution calendar with the real number behind each square: hover or
// tap a square, or focus the calendar and move with the arrow keys. One tab
// stop, not one per day. Dates come from the data (UTC, fixed locale), never
// from the current time, so server and browser render the same text.

const CELL = 11;
const GAP = 3;
const STEP = CELL + GAP;
const LABEL_H = 16;
// Intensity 0-4, theme-aware: the empty cell follows the text colour, the rest the accent.
export const FILL = ["fill-current opacity-[0.08]", "fill-bICON opacity-30", "fill-bICON opacity-55", "fill-bICON opacity-80", "fill-bICON"];

const dateFmt = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
const monthFmt = new Intl.DateTimeFormat("en-US", { month: "long", year: "numeric", timeZone: "UTC" });
const fmtDate = (iso: string) => dateFmt.format(new Date(`${iso}T00:00:00Z`));
const num = (n: number) => n.toLocaleString("en-US");
const contributions = (count: number) => `${count === 0 ? "No" : num(count)} contribution${count === 1 ? "" : "s"}`;

type Cell = { week: number; weekday: number };

export default function ContributionCalendar({ calendar, label }: { calendar: ShowcaseCalendar; label: string }) {
  const [active, setActive] = useState<Cell | null>(null);
  const svg = useRef<SVGSVGElement>(null);
  const width = calendar.weeks.length * STEP - GAP;
  const height = LABEL_H + 7 * STEP - GAP;
  const has = (cell: Cell) => typeof calendar.counts[cell.week]?.[cell.weekday] === "number";

  const show = (cell: Cell, scroll: boolean) => {
    setActive(cell);
    if (scroll) svg.current?.querySelector(`[data-cell="${cell.week}-${cell.weekday}"]`)?.scrollIntoView({ block: "nearest", inline: "nearest" });
  };

  const onPointer = (event: PointerEvent<SVGSVGElement>) => {
    const [week, weekday] = ((event.target as Element).getAttribute?.("data-cell") ?? "").split("-").map(Number);
    if (Number.isInteger(week) && Number.isInteger(weekday)) show({ week, weekday }, false);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const move: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
    const lastWeek = calendar.weeks.length - 1;
    // First key press starts at the newest day.
    const latest = { week: lastWeek, weekday: calendar.counts[lastWeek].findLastIndex((count) => count !== null) };
    let next: Cell | null = null;
    if (event.key === "Home") next = { week: 0, weekday: calendar.counts[0].findIndex((count) => count !== null) };
    else if (event.key === "End") next = latest;
    else if (move[event.key]) {
      const [dx, dy] = move[event.key];
      next = active ? { week: active.week + dx, weekday: active.weekday + dy } : latest;
    }
    if (!next) return;
    event.preventDefault();
    if (has(next)) show(next, true);
  };

  const activeCount = active ? (calendar.counts[active.week]?.[active.weekday] ?? null) : null;

  return (
    <figure className="min-w-0">
      {/* Scrolls sideways on narrow screens, newest weeks in view first. */}
      <div
        className="-mx-1 overflow-x-auto px-1 pb-1 [direction:rtl] focus-visible:outline-2 focus-visible:outline-offset-2"
        tabIndex={0}
        role="group"
        aria-label={`${label}. Use the arrow keys to read each day.`}
        aria-describedby="contribution-day"
        onKeyDown={onKeyDown}
      >
        <svg
          ref={svg}
          viewBox={`0 0 ${width} ${height}`}
          width={width}
          height={height}
          className="block max-w-none [direction:ltr] lg:h-auto lg:w-full"
          role="img"
          aria-label={`${num(calendar.total)} contributions from ${fmtDate(calendar.from)} to ${fmtDate(calendar.to)}`}
          onPointerOver={onPointer}
          onPointerDown={onPointer}
          onPointerLeave={(event) => {
            if (event.pointerType === "mouse") setActive(null);
          }}
        >
          {calendar.months.map((month) => (
            <text key={`${month.label}-${month.week}`} x={month.week * STEP} y={10} className="fill-current text-[10px] opacity-60">
              {month.label}
            </text>
          ))}
          {calendar.weeks.map((week, x) =>
            week.map((level, y) =>
              level === null ? null : (
                <rect
                  key={`${x}-${y}`}
                  data-cell={`${x}-${y}`}
                  x={x * STEP}
                  y={LABEL_H + y * STEP}
                  width={CELL}
                  height={CELL}
                  rx={2.5}
                  className={FILL[level]}
                />
              )
            )
          )}
          {active && activeCount !== null ? (
            <rect
              x={active.week * STEP - 1}
              y={LABEL_H + active.weekday * STEP - 1}
              width={CELL + 2}
              height={CELL + 2}
              rx={3.5}
              className="pointer-events-none fill-none stroke-current"
              strokeWidth={1.5}
            />
          ) : null}
        </svg>
      </div>
      <figcaption className="mt-3 flex flex-wrap items-center justify-between gap-x-6 gap-y-2 text-xs">
        <span id="contribution-day" aria-live="polite" className="tabular-nums">
          {active && activeCount !== null ? (
            <>
              <strong className="font-semibold">{contributions(activeCount)}</strong>
              <span className="opacity-60"> on {fmtDate(calendarDate(calendar, active.week, active.weekday))}</span>
            </>
          ) : (
            <span className="opacity-60">Point at a day, or focus the calendar and use the arrow keys, to see its count.</span>
          )}
        </span>
        <span className="flex items-center gap-1.5 opacity-60" aria-hidden="true">
          Less
          {FILL.map((fill) => (
            <svg key={fill} width={CELL} height={CELL} className="block">
              <rect width={CELL} height={CELL} rx={2.5} className={fill} />
            </svg>
          ))}
          More
        </span>
      </figcaption>
      {/* The same numbers as text, month by month, for a screen reader. */}
      <ul className="sr-only">
        {calendar.monthTotals.map(({ month, count }) => (
          <li key={month}>
            {monthFmt.format(new Date(`${month}-01T00:00:00Z`))}: {contributions(count).toLowerCase()}
          </li>
        ))}
      </ul>
    </figure>
  );
}
