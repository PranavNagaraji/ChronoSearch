// Date maths for the "as of" timeline. All dates are ISO calendar dates
// (YYYY-MM-DD) handled in UTC so a day never shifts with the user's time zone.

import type { DocumentSummary } from "./api";

const DAY_MS = 86_400_000;

export function toDayNumber(iso: string): number {
  const [year, month, day] = iso.split("-").map(Number);
  return Math.floor(Date.UTC(year, month - 1, day) / DAY_MS);
}

export function fromDayNumber(dayNumber: number): string {
  return new Date(dayNumber * DAY_MS).toISOString().slice(0, 10);
}

export function addDays(iso: string, days: number): string {
  return fromDayNumber(toDayNumber(iso) + days);
}

const longFormat = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "long",
  year: "numeric",
  timeZone: "UTC",
});
const shortFormat = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  year: "numeric",
  timeZone: "UTC",
});

/** "1 June 2025" */
export function formatLong(iso: string): string {
  return longFormat.format(new Date(toDayNumber(iso) * DAY_MS));
}

/** "1 Jun 2025" */
export function formatShort(iso: string): string {
  return shortFormat.format(new Date(toDayNumber(iso) * DAY_MS));
}

/** A date where some document version starts or stops being in force. */
export interface Boundary {
  date: string;
  labels: string[];
}

export interface TimelineDomain {
  start: string;
  end: string;
  /** Number of days from start to end. */
  span: number;
  boundaries: Boundary[];
  years: { year: number; date: string }[];
}

/**
 * The visible range of the timeline: every version boundary, the selected
 * date and today, padded by a quarter before and half a year after.
 */
export function buildDomain(
  documents: DocumentSummary[],
  selected: string,
  today: string,
): TimelineDomain {
  const byDate = new Map<string, string[]>();
  const note = (date: string, label: string) => {
    byDate.set(date, [...(byDate.get(date) ?? []), label]);
  };
  for (const doc of documents) {
    for (const version of doc.versions) {
      note(version.validFrom, `${doc.title} ${version.versionId} starts`);
      if (version.validUntil) note(version.validUntil, `${doc.title} ${version.versionId} ends`);
    }
  }

  const days = [...byDate.keys(), selected, today].map(toDayNumber);
  const startDay = Math.min(...days) - 90;
  const endDay = Math.max(...days) + 180;
  const start = fromDayNumber(startDay);
  const end = fromDayNumber(endDay);

  const years: { year: number; date: string }[] = [];
  for (let year = Number(start.slice(0, 4)) + 1; year <= Number(end.slice(0, 4)); year++) {
    years.push({ year, date: `${year}-01-01` });
  }

  const boundaries = [...byDate.entries()]
    .map(([date, labels]) => ({ date, labels }))
    .sort((a, b) => a.date.localeCompare(b.date));

  return { start, end, span: endDay - startDay, boundaries, years };
}

/** Position of a date along the domain, as a percentage clamped to 0..100. */
export function positionOf(domain: TimelineDomain, iso: string): number {
  if (domain.span <= 0) return 0;
  const offset = toDayNumber(iso) - toDayNumber(domain.start);
  return Math.min(100, Math.max(0, (offset / domain.span) * 100));
}

export function previousBoundary(domain: TimelineDomain, date: string): Boundary | undefined {
  return [...domain.boundaries].reverse().find((boundary) => boundary.date < date);
}

export function nextBoundary(domain: TimelineDomain, date: string): Boundary | undefined {
  return domain.boundaries.find((boundary) => boundary.date > date);
}

/** True when the date falls in [validFrom, validUntil). */
export function isInForce(date: string, validFrom: string, validUntil: string | null): boolean {
  return validFrom <= date && (validUntil === null || date < validUntil);
}
