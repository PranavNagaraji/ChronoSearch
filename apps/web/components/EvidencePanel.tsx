"use client";

import { useEffect, useRef } from "react";
import { versionFileUrl } from "@/lib/api";
import type { Citation, DocumentSummary } from "@/lib/api";
import type { AnswerMessage } from "@/lib/chat";
import { formatLong, formatShort, isInForce } from "@/lib/timeline";
import { DownloadIcon, QuoteIcon } from "./icons";

interface EvidencePanelProps {
  answer: AnswerMessage | undefined;
  activeRef: number | null;
  documents: DocumentSummary[];
  onSelectRef: (ref: number) => void;
}

function PassageCard({
  citation,
  active,
  downloadable,
  onSelect,
}: {
  citation: Citation;
  active: boolean;
  downloadable: boolean;
  onSelect: () => void;
}) {
  const ref = useRef<HTMLElement>(null);
  useEffect(() => {
    if (active) ref.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [active]);
  const fileUrl = downloadable ? versionFileUrl(citation.documentId, citation.versionId) : null;

  return (
    <article
      ref={ref}
      id={`passage-${citation.ref}`}
      aria-current={active ? "true" : undefined}
      className={`rounded-sm border bg-raised p-3.5 ${active ? "border-accent" : "border-rule"}`}
    >
      <header className="flex items-start gap-2.5">
        <button
          type="button"
          onClick={onSelect}
          className={`mt-0.5 rounded-sm px-1.5 font-mono text-[11px] font-medium ${
            active ? "bg-accent text-on-accent" : "bg-accent-soft text-accent"
          }`}
          aria-label={`Highlight source ${citation.ref}`}
        >
          {citation.ref}
        </button>
        <div className="min-w-0 flex-1">
          <h3 className="font-serif text-[15px] leading-snug text-ink">{citation.title}</h3>
          <p className="font-mono text-[11px] text-ink-3">
            {citation.versionId} · {formatShort(citation.validFrom)} – {citation.validUntil ? formatShort(citation.validUntil) : "open"}
          </p>
        </div>
        {fileUrl && (
          <a
            href={fileUrl}
            className="rounded-sm p-1 text-ink-3 hover:bg-sunk hover:text-ink"
            aria-label={`Download the original file for ${citation.title} ${citation.versionId}`}
          >
            <DownloadIcon width={14} height={14} />
          </a>
        )}
      </header>
      <blockquote className="mt-2.5 border-l-2 border-rule-strong pl-3 font-serif text-[14px] leading-6 text-ink-2 italic">
        {citation.text}
      </blockquote>
      <p className="mt-2 font-mono text-[10px] text-ink-3">
        similarity {citation.score.toFixed(2)} · {citation.source}
      </p>
    </article>
  );
}

function VersionHistory({ doc, asOf }: { doc: DocumentSummary; asOf: string }) {
  return (
    <div>
      <h4 className="font-serif text-sm text-ink">{doc.title}</h4>
      <ol className="mt-2 border-l border-rule-strong">
        {doc.versions.map((version) => {
          const inForce = isInForce(asOf, version.validFrom, version.validUntil);
          return (
            <li key={version.versionId} className="relative pb-2.5 pl-4 last:pb-0">
              <span
                className={`absolute top-1.5 -left-[4.5px] size-2 rounded-full border ${
                  inForce ? "border-accent bg-accent" : "border-rule-strong bg-paper"
                }`}
                aria-hidden="true"
              />
              <p className="text-xs">
                <span className={`font-mono font-medium ${inForce ? "text-accent" : "text-ink-2"}`}>{version.versionId}</span>
                <span className="ml-2 font-mono text-ink-3">
                  {formatShort(version.validFrom)} – {version.validUntil ? formatShort(version.validUntil) : "open"}
                </span>
                {inForce && <span className="ml-2 text-[11px] text-accent">in force</span>}
              </p>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

export function EvidencePanel({ answer, activeRef, documents, onSelectRef }: EvidencePanelProps) {
  if (!answer) {
    return (
      <div className="px-5 py-5">
        <h2 className="label">Evidence</h2>
        <p className="mt-3 text-sm leading-6 text-ink-2">
          Passages behind each answer appear here. Every numbered marker in an answer points to one of them.
        </p>
        <div className="mt-6 flex items-start gap-2 text-xs leading-5 text-ink-3">
          <QuoteIcon className="mt-0.5 shrink-0" />
          <p>Only versions in force on the date you ask about are searched, so an answer about 2025 never quotes a 2026 revision.</p>
        </div>
      </div>
    );
  }

  const cited = answer.citations.filter((citation) => citation.cited);
  const uncited = answer.citations.filter((citation) => !citation.cited);
  const downloadable = new Set(
    documents.flatMap((doc) =>
      doc.versions.filter((v) => v.originalFilename).map((v) => `${doc.documentId}/${v.versionId}`),
    ),
  );
  const citedDocIds = [...new Set(cited.map((citation) => citation.documentId))];
  const citedDocs = documents.filter((doc) => citedDocIds.includes(doc.documentId));

  const card = (citation: Citation) => (
    <PassageCard
      key={citation.ref}
      citation={citation}
      active={activeRef === citation.ref}
      downloadable={downloadable.has(`${citation.documentId}/${citation.versionId}`)}
      onSelect={() => onSelectRef(citation.ref)}
    />
  );

  return (
    <div className="px-5 py-5">
      <h2 className="label">Evidence</h2>
      <p className="mt-2 font-serif text-[15px] leading-snug text-ink">{answer.question}</p>
      <p className="mt-1 font-mono text-[11px] text-ink-3">as of {formatLong(answer.targetDate)}</p>

      {answer.citations.length === 0 ? (
        <p className="mt-4 text-sm text-ink-2">No passages were in force on this date.</p>
      ) : (
        <>
          <section className="mt-5 space-y-3" aria-label="Cited passages">
            {cited.length > 0 ? (
              cited.map(card)
            ) : (
              <p className="text-sm text-ink-2">The answer did not cite a specific passage.</p>
            )}
          </section>

          {uncited.length > 0 && (
            <details className="mt-4">
              <summary className="cursor-pointer text-xs text-ink-3 hover:text-ink">
                {uncited.length} more retrieved, not cited
              </summary>
              <div className="mt-3 space-y-3">{uncited.map(card)}</div>
            </details>
          )}
        </>
      )}

      {citedDocs.length > 0 && (
        <section className="mt-7 space-y-4 border-t border-rule pt-5" aria-label="Version history">
          <h3 className="label">Version history</h3>
          {citedDocs.map((doc) => (
            <VersionHistory key={doc.documentId} doc={doc} asOf={answer.targetDate} />
          ))}
        </section>
      )}
    </div>
  );
}
