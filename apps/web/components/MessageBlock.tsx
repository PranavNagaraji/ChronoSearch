"use client";

import { Fragment } from "react";
import type { Citation } from "@/lib/api";
import type { AnswerMessage, ChatMessage } from "@/lib/chat";
import { citedRefs, splitCitations } from "@/lib/citations";
import { parseAnswer } from "@/lib/parseAnswer";
import { formatLong, formatShort } from "@/lib/timeline";

interface MessageBlockProps {
  message: ChatMessage;
  isActive: boolean;
  activeRef: number | null;
  onCite: (answerId: string, ref: number) => void;
  onShowEvidence: (answerId: string) => void;
}

function excerpt(text: string, max = 220): string {
  return text.length > max ? `${text.slice(0, max).trimEnd()}…` : text;
}

function CitationMarker({
  answerId,
  refNumber,
  citation,
  active,
  onCite,
}: {
  answerId: string;
  refNumber: number;
  citation: Citation | undefined;
  active: boolean;
  onCite: MessageBlockProps["onCite"];
}) {
  if (!citation) {
    return (
      <sup
        className="mx-px font-mono text-[10px] text-ink-3 line-through"
        title="The answer cites a source number that was not retrieved"
      >
        [{refNumber}]
      </sup>
    );
  }
  const tooltipId = `cite-${answerId}-${refNumber}`;
  return (
    <span className="group/cite relative inline-block">
      <sup>
        <button
          type="button"
          onClick={() => onCite(answerId, refNumber)}
          aria-describedby={tooltipId}
          aria-label={`Source ${refNumber}: ${citation.title}, ${citation.versionId}`}
          aria-pressed={active}
          className={`mx-px inline-block rounded-sm px-1 font-mono text-[11px] leading-4 font-medium ${
            active ? "bg-accent text-on-accent" : "bg-accent-soft text-accent hover:bg-accent hover:text-on-accent"
          }`}
        >
          {refNumber}
        </button>
      </sup>
      <span
        id={tooltipId}
        role="tooltip"
        className="invisible absolute top-full left-1/2 z-20 mt-2 w-72 max-w-[80vw] -translate-x-1/2 rounded-sm border border-rule-strong bg-raised p-3 text-left text-xs leading-relaxed opacity-0 group-focus-within/cite:visible group-focus-within/cite:opacity-100 group-hover/cite:visible group-hover/cite:opacity-100"
      >
        <span className="block font-medium text-ink">
          {citation.title} · <span className="font-mono">{citation.versionId}</span>
        </span>
        <span className="block font-mono text-[10px] text-ink-3">
          in force {formatShort(citation.validFrom)} – {citation.validUntil ? formatShort(citation.validUntil) : "open"}
        </span>
        <span className="mt-1.5 block border-l-2 border-rule-strong pl-2 font-serif text-[13px] text-ink-2 italic">
          {excerpt(citation.text)}
        </span>
      </span>
    </span>
  );
}

function CitedText({
  text,
  message,
  activeRef,
  isActive,
  onCite,
}: {
  text: string;
  message: AnswerMessage;
  activeRef: number | null;
  isActive: boolean;
  onCite: MessageBlockProps["onCite"];
}) {
  const byRef = new Map(message.citations.map((citation) => [citation.ref, citation]));
  return (
    <>
      {splitCitations(text).map((segment, index) =>
        segment.kind === "text" ? (
          <Fragment key={index}>{segment.text}</Fragment>
        ) : (
          <Fragment key={index}>
            {segment.refs.map((ref) => (
              <CitationMarker
                key={ref}
                answerId={message.id}
                refNumber={ref}
                citation={byRef.get(ref)}
                active={isActive && activeRef === ref}
                onCite={onCite}
              />
            ))}
          </Fragment>
        ),
      )}
    </>
  );
}

export function MessageBlock({ message, isActive, activeRef, onCite, onShowEvidence }: MessageBlockProps) {
  if (message.role === "notice") {
    return (
      <p
        role={message.tone === "error" ? "alert" : undefined}
        className={`border-l-2 py-1 pl-3 font-mono text-xs leading-relaxed ${
          message.tone === "error" ? "border-bad text-bad" : "border-good text-ink-2"
        }`}
      >
        {message.text}
      </p>
    );
  }

  if (message.role === "question") {
    return (
      <div className="pt-2">
        <p className="label">Question · as of {formatLong(message.targetDate)}</p>
        <h3 className="mt-1.5 font-serif text-[1.35rem] leading-snug font-normal text-ink">{message.text}</h3>
      </div>
    );
  }

  if (message.retrievedChunks === 0) {
    return (
      <div className="border-l-2 border-rule-strong pl-4 text-[15px] leading-7 text-ink-2">
        <p>
          Nothing in force on <span className="text-ink">{formatLong(message.targetDate)}</span> answers this.
        </p>
        <p className="text-sm text-ink-3">
          Move the date, or add the document that covered that period.
        </p>
      </div>
    );
  }

  const parsed = parseAnswer(message.text);
  const cited = citedRefs(message.text).filter((ref) => message.citations.some((c) => c.ref === ref));
  const hasNotes = Boolean(parsed.evidence || parsed.source);

  return (
    <div className={`border-l-2 pl-4 transition-colors ${isActive ? "border-accent" : "border-transparent"}`}>
      <p className="max-w-[65ch] text-[15px] leading-7 whitespace-pre-wrap text-ink">
        <CitedText text={parsed.answer} message={message} activeRef={activeRef} isActive={isActive} onCite={onCite} />
      </p>

      {parsed.limitations && (
        <p className="mt-3 max-w-[65ch] text-sm leading-6 text-ink-2">
          <span className="label mr-2">Limitations</span>
          <CitedText text={parsed.limitations} message={message} activeRef={activeRef} isActive={isActive} onCite={onCite} />
        </p>
      )}

      {hasNotes && (
        <details className="mt-3 max-w-[65ch] text-sm">
          <summary className="cursor-pointer text-ink-3 hover:text-ink">Supporting notes</summary>
          {parsed.evidence && (
            <p className="mt-2 leading-6 whitespace-pre-wrap text-ink-2">
              <CitedText text={parsed.evidence} message={message} activeRef={activeRef} isActive={isActive} onCite={onCite} />
            </p>
          )}
          {parsed.source && <p className="mt-2 font-mono text-xs leading-5 text-ink-3">{parsed.source}</p>}
        </details>
      )}

      <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-[11px] text-ink-3">
        <span>
          {cited.length} of {message.citations.length || message.retrievedChunks} passages cited
        </span>
        <button
          type="button"
          onClick={() => onShowEvidence(message.id)}
          className="underline decoration-rule-strong underline-offset-2 hover:text-ink hover:decoration-ink"
        >
          Show evidence
        </button>
      </div>
    </div>
  );
}
