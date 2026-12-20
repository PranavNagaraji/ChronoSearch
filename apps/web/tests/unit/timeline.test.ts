import { describe, expect, it } from "vitest";
import type { DocumentSummary } from "@/lib/api";
import {
  addDays,
  buildDomain,
  formatLong,
  formatShort,
  fromDayNumber,
  isInForce,
  nextBoundary,
  positionOf,
  previousBoundary,
  toDayNumber,
} from "@/lib/timeline";

const version = (versionId: string, validFrom: string, validUntil: string | null) => ({
  versionId,
  title: "Remote Work Policy",
  publishedAt: null,
  validFrom,
  validUntil,
  chunkCount: 1,
  originalFilename: null,
  mimeType: null,
  sizeBytes: null,
  uploadedAt: null,
});

const documents: DocumentSummary[] = [
  {
    documentId: "remote-work-policy",
    title: "Remote Work Policy",
    source: "HR",
    versions: [version("v1", "2024-01-01", "2026-01-01"), version("v2", "2026-01-01", null)],
  },
];

describe("day arithmetic", () => {
  it("round-trips ISO dates through day numbers", () => {
    for (const iso of ["1970-01-01", "2024-02-29", "2026-12-31"]) {
      expect(fromDayNumber(toDayNumber(iso))).toBe(iso);
    }
  });

  it("adds days across month, leap-day and year boundaries", () => {
    expect(addDays("2024-02-28", 1)).toBe("2024-02-29");
    expect(addDays("2025-02-28", 1)).toBe("2025-03-01");
    expect(addDays("2025-12-31", 1)).toBe("2026-01-01");
    expect(addDays("2026-01-01", -1)).toBe("2025-12-31");
  });

  it("formats dates without shifting by time zone", () => {
    expect(formatLong("2025-06-01")).toBe("1 June 2025");
    expect(formatShort("2026-01-01")).toBe("1 Jan 2026");
  });
});

describe("isInForce", () => {
  it("treats validFrom as inclusive and validUntil as exclusive", () => {
    expect(isInForce("2024-01-01", "2024-01-01", "2026-01-01")).toBe(true);
    expect(isInForce("2025-12-31", "2024-01-01", "2026-01-01")).toBe(true);
    expect(isInForce("2026-01-01", "2024-01-01", "2026-01-01")).toBe(false);
    expect(isInForce("2023-12-31", "2024-01-01", "2026-01-01")).toBe(false);
  });

  it("treats a null validUntil as still in force", () => {
    expect(isInForce("2099-01-01", "2026-01-01", null)).toBe(true);
  });
});

describe("buildDomain", () => {
  const domain = buildDomain(documents, "2025-06-01", "2026-12-12");

  it("merges boundaries that fall on the same day and sorts them", () => {
    expect(domain.boundaries.map((b) => b.date)).toEqual(["2024-01-01", "2026-01-01"]);
    expect(domain.boundaries[1].labels).toEqual([
      "Remote Work Policy v1 ends",
      "Remote Work Policy v2 starts",
    ]);
  });

  it("pads the range around the earliest and latest dates", () => {
    expect(domain.start).toBe(addDays("2024-01-01", -90));
    expect(domain.end).toBe(addDays("2026-12-12", 180));
    expect(domain.span).toBe(toDayNumber(domain.end) - toDayNumber(domain.start));
  });

  it("lists the new year marks inside the range", () => {
    expect(domain.years.map((y) => y.year)).toEqual([2024, 2025, 2026, 2027]);
  });

  it("still works with an empty library", () => {
    const empty = buildDomain([], "2026-12-12", "2026-12-12");
    expect(empty.boundaries).toEqual([]);
    expect(empty.span).toBe(270);
  });
});

describe("positions and navigation", () => {
  const domain = buildDomain(documents, "2025-06-01", "2026-12-12");

  it("maps dates to a clamped percentage", () => {
    expect(positionOf(domain, domain.start)).toBe(0);
    expect(positionOf(domain, domain.end)).toBe(100);
    expect(positionOf(domain, "1990-01-01")).toBe(0);
    expect(positionOf(domain, "2100-01-01")).toBe(100);
  });

  it("finds the previous and next change around a date", () => {
    expect(previousBoundary(domain, "2025-06-01")?.date).toBe("2024-01-01");
    expect(nextBoundary(domain, "2025-06-01")?.date).toBe("2026-01-01");
    expect(nextBoundary(domain, "2026-01-01")).toBeUndefined();
    expect(previousBoundary(domain, "2024-01-01")).toBeUndefined();
  });
});
