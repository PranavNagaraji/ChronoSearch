import { describe, expect, it } from "vitest";
import { citedRefs, splitCitations, stripCitations } from "@/lib/citations";

describe("splitCitations", () => {
  it("separates text from single markers", () => {
    expect(splitCitations("Allowance is $300 [1].")).toEqual([
      { kind: "text", text: "Allowance is $300 " },
      { kind: "cite", refs: [1] },
      { kind: "text", text: "." },
    ]);
  });

  it("reads grouped and adjacent markers", () => {
    expect(splitCitations("A [1, 3][2]")).toEqual([
      { kind: "text", text: "A " },
      { kind: "cite", refs: [1, 3] },
      { kind: "cite", refs: [2] },
    ]);
  });

  it("keeps [0] as plain text", () => {
    expect(splitCitations("index [0]")).toEqual([
      { kind: "text", text: "index " },
      { kind: "text", text: "[0]" },
    ]);
  });

  it("returns plain text unchanged when there are no markers", () => {
    expect(splitCitations("No sources.")).toEqual([{ kind: "text", text: "No sources." }]);
    expect(splitCitations("")).toEqual([]);
  });
});

describe("citedRefs", () => {
  it("lists distinct refs in order of first use", () => {
    expect(citedRefs("x [2] y [1, 2] z [3]")).toEqual([2, 1, 3]);
  });
});

describe("stripCitations", () => {
  it("removes markers and the space before punctuation", () => {
    expect(stripCitations("Allowance is $300 [1]. Two days [2, 3].")).toBe("Allowance is $300. Two days.");
  });
});
