// Splits answer text into plain text and [n] citation markers.

export type Segment =
  | { kind: "text"; text: string }
  | { kind: "cite"; refs: number[] };

// [1], [2, 3] — the same marker shapes the API recognises.
const MARKER_PATTERN = /\[(\d+(?:\s*,\s*\d+)*)\]/g;

export function splitCitations(text: string): Segment[] {
  const segments: Segment[] = [];
  let last = 0;
  for (const match of text.matchAll(MARKER_PATTERN)) {
    const index = match.index ?? 0;
    if (index > last) segments.push({ kind: "text", text: text.slice(last, index) });
    const refs = match[1]
      .split(",")
      .map((part) => Number(part.trim()))
      .filter((ref) => Number.isInteger(ref) && ref > 0);
    if (refs.length > 0) {
      segments.push({ kind: "cite", refs });
    } else {
      segments.push({ kind: "text", text: match[0] });
    }
    last = index + match[0].length;
  }
  if (last < text.length) segments.push({ kind: "text", text: text.slice(last) });
  return segments;
}

/** Distinct refs in order of first appearance. */
export function citedRefs(text: string): number[] {
  const refs: number[] = [];
  for (const segment of splitCitations(text)) {
    if (segment.kind !== "cite") continue;
    for (const ref of segment.refs) if (!refs.includes(ref)) refs.push(ref);
  }
  return refs;
}

/** Removes [n] markers, for places that show plain text (e.g. titles). */
export function stripCitations(text: string): string {
  return text.replace(MARKER_PATTERN, "").replace(/\s+([.,;:])/g, "$1").replace(/\s{2,}/g, " ").trim();
}
