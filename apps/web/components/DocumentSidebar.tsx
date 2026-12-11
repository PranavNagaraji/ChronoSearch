"use client";

import { formatValidity, isValidOn, versionFileUrl } from "@/lib/api";
import type { DocumentSummary, VersionSummary } from "@/lib/api";

interface DocumentSidebarProps {
  documents: DocumentSummary[];
  loading: boolean;
  error: string;
  targetDate: string;
  onRefresh: () => void;
  onUploadClick: () => void;
  onDelete: (document: DocumentSummary, version: VersionSummary) => void;
}

export function DocumentSidebar({
  documents,
  loading,
  error,
  targetDate,
  onRefresh,
  onUploadClick,
  onDelete,
}: DocumentSidebarProps) {
  return (
    <aside className="flex h-full flex-col border-zinc-200 bg-zinc-50 dark:border-zinc-800 dark:bg-zinc-950 md:border-r">
      <div className="flex items-center justify-between gap-2 border-b border-zinc-200 px-4 py-3 dark:border-zinc-800">
        <h2 className="font-semibold">Documents</h2>
        <div className="flex gap-1">
          <button
            type="button"
            onClick={onRefresh}
            className="rounded-md px-2 py-1 text-xs text-zinc-600 hover:bg-zinc-200 dark:text-zinc-300 dark:hover:bg-zinc-800"
          >
            Refresh
          </button>
          <button
            type="button"
            onClick={onUploadClick}
            className="rounded-md bg-zinc-900 px-2.5 py-1 text-xs font-medium text-white dark:bg-zinc-100 dark:text-zinc-900"
          >
            + Upload
          </button>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto px-2 py-3">
        {loading && documents.length === 0 && <p className="px-2 text-sm text-zinc-500">Loading…</p>}
        {error && <p className="px-2 text-sm text-red-600">{error}</p>}
        {!loading && !error && documents.length === 0 && (
          <p className="px-2 text-sm text-zinc-500">No documents yet. Upload one to start asking questions.</p>
        )}

        <ul className="space-y-3">
          {documents.map((doc) => (
            <li key={doc.documentId} className="rounded-lg px-2">
              <p className="truncate text-sm font-medium" title={doc.title}>
                {doc.title}
              </p>
              <p className="truncate text-xs text-zinc-500" title={doc.documentId}>
                {doc.source} · {doc.documentId}
              </p>
              <ul className="mt-1.5 space-y-1">
                {doc.versions.map((version) => {
                  const active = targetDate !== "" && isValidOn(targetDate, version.validFrom, version.validUntil);
                  const url = version.originalFilename ? versionFileUrl(doc.documentId, version.versionId) : null;
                  return (
                    <li
                      key={version.versionId}
                      className={`group flex items-center gap-2 rounded-md border px-2 py-1 text-xs ${
                        active
                          ? "border-emerald-300 bg-emerald-50 dark:border-emerald-800 dark:bg-emerald-950"
                          : "border-transparent"
                      }`}
                      title={active ? `Valid on ${targetDate}` : undefined}
                    >
                      <span className="font-mono">{version.versionId}</span>
                      <span className="flex-1 truncate text-zinc-600 dark:text-zinc-400">
                        {formatValidity(version.validFrom, version.validUntil)}
                      </span>
                      {url && (
                        <a
                          href={url}
                          className="text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100"
                          title={`Download ${version.originalFilename}`}
                          aria-label={`Download ${version.originalFilename}`}
                        >
                          ↓
                        </a>
                      )}
                      <button
                        type="button"
                        onClick={() => onDelete(doc, version)}
                        className="text-zinc-400 hover:text-red-600 focus:opacity-100 md:opacity-0 md:group-hover:opacity-100"
                        aria-label={`Delete ${doc.title} ${version.versionId}`}
                        title="Delete this version"
                      >
                        ✕
                      </button>
                    </li>
                  );
                })}
              </ul>
            </li>
          ))}
        </ul>
      </div>

      <p className="border-t border-zinc-200 px-4 py-2 text-xs text-zinc-500 dark:border-zinc-800">
        Highlighted versions are valid on the selected date.
      </p>
    </aside>
  );
}
