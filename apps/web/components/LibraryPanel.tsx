"use client";

import { versionFileUrl } from "@/lib/api";
import type { DocumentSummary, VersionSummary } from "@/lib/api";
import type { TimelineDomain } from "@/lib/timeline";
import { formatShort, isInForce, positionOf } from "@/lib/timeline";
import { DownloadIcon, PaperclipIcon, TrashIcon } from "./icons";

interface LibraryPanelProps {
  documents: DocumentSummary[];
  loading: boolean;
  error: string;
  asOf: string;
  domain: TimelineDomain;
  health: "checking" | "ok" | "down";
  onUpload: () => void;
  onRefresh: () => void;
  onDelete: (document: DocumentSummary, version: VersionSummary) => void;
}

function VersionRange({ domain, version, asOf }: { domain: TimelineDomain; version: VersionSummary; asOf: string }) {
  const left = positionOf(domain, version.validFrom);
  const right = version.validUntil ? positionOf(domain, version.validUntil) : 100;
  return (
    <div className="relative mt-1.5 h-1 bg-sunk" aria-hidden="true">
      <span className="absolute inset-y-0 bg-ink-3" style={{ left: `${left}%`, width: `${Math.max(right - left, 0.5)}%` }} />
      <span className="absolute -inset-y-1 w-px bg-accent" style={{ left: `${positionOf(domain, asOf)}%` }} />
    </div>
  );
}

export function LibraryPanel({
  documents,
  loading,
  error,
  asOf,
  domain,
  health,
  onUpload,
  onRefresh,
  onDelete,
}: LibraryPanelProps) {
  const versionCount = documents.reduce((sum, doc) => sum + doc.versions.length, 0);

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex items-baseline justify-between gap-2 px-5 pt-5 pb-3">
        <h2 className="label">Library</h2>
        <span className="font-mono text-[11px] text-ink-3">
          {documents.length} docs · {versionCount} versions
        </span>
      </div>

      <div className="px-5 pb-4">
        <button
          type="button"
          onClick={onUpload}
          className="flex w-full items-center justify-center gap-2 rounded-sm border border-ink bg-ink px-3 py-2 text-sm font-medium text-paper hover:bg-ink-2"
        >
          <PaperclipIcon />
          Add a document
        </button>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto border-t border-rule px-5 py-4">
        {loading && documents.length === 0 && <p className="text-sm text-ink-3">Loading the library…</p>}
        {error && (
          <div className="text-sm text-bad">
            <p>{error}</p>
            <button type="button" onClick={onRefresh} className="mt-1 underline underline-offset-2">
              Try again
            </button>
          </div>
        )}
        {!loading && !error && documents.length === 0 && (
          <p className="text-sm leading-relaxed text-ink-2">
            Nothing filed yet. Add a policy, contract or handbook with the dates it was in force.
          </p>
        )}

        <ul className="space-y-6">
          {documents.map((doc) => (
            <li key={doc.documentId}>
              <h3 className="font-serif text-[15px] leading-snug font-medium text-ink">{doc.title}</h3>
              <p className="mt-0.5 truncate font-mono text-[11px] text-ink-3" title={`${doc.source} · ${doc.documentId}`}>
                {doc.source} · {doc.documentId}
              </p>
              <ul className="mt-2.5 space-y-2.5">
                {doc.versions.map((version) => {
                  const inForce = isInForce(asOf, version.validFrom, version.validUntil);
                  const fileUrl = version.originalFilename ? versionFileUrl(doc.documentId, version.versionId) : null;
                  return (
                    <li key={version.versionId} className="group">
                      <div className="flex items-center gap-2 text-xs">
                        <span className={`font-mono font-medium ${inForce ? "text-accent" : "text-ink-2"}`}>
                          {version.versionId}
                        </span>
                        <span className="font-mono text-ink-3">
                          {formatShort(version.validFrom)} – {version.validUntil ? formatShort(version.validUntil) : "open"}
                        </span>
                        {inForce && <span className="sr-only">(in force on the selected date)</span>}
                        <span className="ml-auto flex items-center gap-0.5">
                          {fileUrl && (
                            <a
                              href={fileUrl}
                              className="rounded-sm p-1 text-ink-3 hover:bg-sunk hover:text-ink"
                              aria-label={`Download ${version.originalFilename}`}
                              title={`Download ${version.originalFilename}`}
                            >
                              <DownloadIcon width={14} height={14} />
                            </a>
                          )}
                          <button
                            type="button"
                            onClick={() => onDelete(doc, version)}
                            className="rounded-sm p-1 text-ink-3 hover:bg-bad-soft hover:text-bad md:opacity-0 md:group-focus-within:opacity-100 md:group-hover:opacity-100"
                            aria-label={`Delete ${doc.title} ${version.versionId}`}
                            title="Delete this version"
                          >
                            <TrashIcon width={14} height={14} />
                          </button>
                        </span>
                      </div>
                      <VersionRange domain={domain} version={version} asOf={asOf} />
                    </li>
                  );
                })}
              </ul>
            </li>
          ))}
        </ul>
      </div>

      <div className="flex items-center gap-2 border-t border-rule px-5 py-3 text-[11px] text-ink-3">
        <span
          className={`inline-block size-1.5 rounded-full ${health === "ok" ? "bg-good" : health === "down" ? "bg-bad" : "bg-rule-strong"}`}
          aria-hidden="true"
        />
        <span title={health === "down" ? "Start the Express API and check NEXT_PUBLIC_API_URL." : undefined}>
          {health === "ok" ? "Connected to the API" : health === "down" ? "API unreachable" : "Connecting…"}
        </span>
        <button type="button" onClick={onRefresh} className="ml-auto hover:text-ink">
          Refresh
        </button>
      </div>
    </div>
  );
}
