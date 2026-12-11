// Splits the model's "Answer / Evidence / Source / Limitations" output into sections.

export interface ParsedAnswer {
  answer: string;
  evidence?: string;
  source?: string;
  limitations?: string;
}

const SECTION_PATTERN = /^[\s>#*_-]*(Answer|Evidence|Sources?|Limitations)[*_]*\s*:[*_]*\s*/gim;

function clean(text: string): string {
  return text.replace(/\*\*(.+?)\*\*/g, "$1").trim();
}

export function parseAnswer(text: string): ParsedAnswer {
  const matches = [...text.matchAll(SECTION_PATTERN)];
  if (matches.length === 0 || matches[0].index === undefined) {
    return { answer: clean(text) };
  }

  const parsed: ParsedAnswer = { answer: "" };
  const preamble = text.slice(0, matches[0].index).trim();

  matches.forEach((match, i) => {
    const start = (match.index ?? 0) + match[0].length;
    const end = matches[i + 1]?.index ?? text.length;
    const body = clean(text.slice(start, end));
    const label = match[1].toLowerCase();
    if (label === "answer") parsed.answer = body;
    else if (label === "evidence") parsed.evidence = body;
    else if (label.startsWith("source")) parsed.source = body;
    else if (label === "limitations") parsed.limitations = body;
  });

  if (!parsed.answer) {
    parsed.answer = clean(preamble) || clean(text);
  }
  if (parsed.limitations && /^none identified\.?$/i.test(parsed.limitations)) {
    delete parsed.limitations;
  }
  return parsed;
}
