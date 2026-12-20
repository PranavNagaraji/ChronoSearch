"use client";

import type { TimelineDomain } from "@/lib/timeline";
import {
  formatLong,
  fromDayNumber,
  nextBoundary,
  positionOf,
  previousBoundary,
  toDayNumber,
} from "@/lib/timeline";
import { ChevronLeftIcon, ChevronRightIcon } from "./icons";

interface TimeScrubberProps {
  domain: TimelineDomain;
  value: string;
  today: string;
  onChange: (date: string) => void;
}

const stepButton =
  "inline-flex size-7 items-center justify-center rounded-sm text-ink-2 hover:bg-sunk hover:text-ink disabled:opacity-30 disabled:hover:bg-transparent";

/** The "as of" control: a draggable timeline plus exact date entry. */
export function TimeScrubber({ domain, value, today, onChange }: TimeScrubberProps) {
  const previous = previousBoundary(domain, value);
  const next = nextBoundary(domain, value);
  const startDay = toDayNumber(domain.start);

  return (
    <div className="flex flex-col gap-1">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <span className="label" id="as-of-label">
          As of
        </span>
        <p className="font-serif text-lg leading-none text-ink" aria-live="polite">
          {formatLong(value)}
        </p>
        <div className="ml-auto flex items-center gap-1">
          <button
            type="button"
            className={stepButton}
            onClick={() => previous && onChange(previous.date)}
            disabled={!previous}
            aria-label={previous ? `Previous change: ${formatLong(previous.date)}` : "No earlier change"}
            title={previous ? `${formatLong(previous.date)}: ${previous.labels.join("; ")}` : undefined}
          >
            <ChevronLeftIcon />
          </button>
          <label className="sr-only" htmlFor="as-of-date">
            Exact date
          </label>
          <input
            id="as-of-date"
            type="date"
            value={value}
            onChange={(event) => event.target.value && onChange(event.target.value)}
            className="h-7 rounded-sm border border-rule bg-raised px-2 font-mono text-xs text-ink"
          />
          <button
            type="button"
            className={stepButton}
            onClick={() => next && onChange(next.date)}
            disabled={!next}
            aria-label={next ? `Next change: ${formatLong(next.date)}` : "No later change"}
            title={next ? `${formatLong(next.date)}: ${next.labels.join("; ")}` : undefined}
          >
            <ChevronRightIcon />
          </button>
          <button
            type="button"
            onClick={() => onChange(today)}
            disabled={value === today}
            className="h-7 rounded-sm px-2 text-xs font-medium text-ink-2 hover:bg-sunk hover:text-ink disabled:opacity-30 disabled:hover:bg-transparent"
          >
            Today
          </button>
        </div>
      </div>

      <div className="relative">
        {/* Version boundaries and year marks, behind the range input. */}
        <div className="pointer-events-none absolute inset-x-0 top-1/2 h-0" aria-hidden="true">
          {domain.years.map(({ year, date }) => (
            <span key={year} className="absolute top-2 -translate-x-1/2 font-mono text-[10px] text-ink-3" style={{ left: `${positionOf(domain, date)}%` }}>
              {year}
            </span>
          ))}
          {domain.boundaries.map((boundary) => (
            <span
              key={boundary.date}
              className={`absolute -top-1.5 h-3 w-px ${boundary.date <= value ? "bg-ink-2" : "bg-rule-strong"}`}
              style={{ left: `${positionOf(domain, boundary.date)}%` }}
            />
          ))}
        </div>
        <input
          type="range"
          className="time-range relative"
          min={0}
          max={domain.span}
          step={1}
          value={toDayNumber(value) - startDay}
          onChange={(event) => onChange(fromDayNumber(startDay + Number(event.target.value)))}
          aria-labelledby="as-of-label"
          aria-valuetext={formatLong(value)}
        />
        <div className="h-3" aria-hidden="true" />
      </div>
    </div>
  );
}
