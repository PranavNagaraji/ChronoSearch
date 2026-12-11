"use client";

import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import { formatValidity, MAX_UPLOAD_MB, uploadDocument } from "@/lib/api";
import type { DocumentSummary, UploadResult, VersionSummary } from "@/lib/api";

interface UploadDialogProps {
  file: File;
  documents: DocumentSummary[];
  onClose: () => void;
  onUploaded: (result: UploadResult) => void;
}

function stripExtension(name: string): string {
  return name.replace(/\.[^.]+$/, "");
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/** Same half-open interval rule as the API: [validFrom, validUntil). */
function overlaps(
  aFrom: string,
  aUntil: string | null,
  bFrom: string,
  bUntil: string | null,
): boolean {
  return (aUntil === null || bFrom < aUntil) && (bUntil === null || aFrom < bUntil);
}

const inputClass =
  "w-full rounded-md border border-zinc-300 bg-transparent px-3 py-2 dark:border-zinc-700";

export function UploadDialog({ file, documents, onClose, onUploaded }: UploadDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const isJson = file.name.toLowerCase().endsWith(".json");
  const tooLarge = file.size > MAX_UPLOAD_MB * 1024 * 1024;

  const [mode, setMode] = useState<"new" | "existing">("new");
  const [documentId, setDocumentId] = useState(documents[0]?.documentId ?? "");
  const [title, setTitle] = useState(stripExtension(file.name));
  const [source, setSource] = useState("");
  const [versionId, setVersionId] = useState("");
  const [validFrom, setValidFrom] = useState("");
  const [validUntil, setValidUntil] = useState("");
  const [publishedAt, setPublishedAt] = useState("");
  const [closePrevious, setClosePrevious] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    const dialog = dialogRef.current;
    if (dialog && !dialog.open) dialog.showModal();
  }, []);

  const selected = mode === "existing" ? documents.find((d) => d.documentId === documentId) : undefined;
  const openVersion: VersionSummary | undefined = selected?.versions.find((v) => v.validUntil === null);
  const willClose = Boolean(openVersion && closePrevious && validFrom && openVersion.validFrom < validFrom);

  // Client-side preview of the server's overlap check.
  const conflicts =
    selected && validFrom
      ? selected.versions.filter((version) => {
          const until = willClose && version === openVersion ? validFrom : version.validUntil;
          return overlaps(version.validFrom, until, validFrom, validUntil || null);
        })
      : [];

  const datesInvalid = Boolean(validFrom && validUntil && validUntil <= validFrom);
  const canSubmit =
    !uploading &&
    !tooLarge &&
    (isJson || validFrom.length > 0) &&
    (mode === "new" || documentId.length > 0) &&
    !datesInvalid &&
    conflicts.length === 0;

  function selectDocument(id: string) {
    setDocumentId(id);
    const doc = documents.find((d) => d.documentId === id);
    if (doc) {
      setTitle(doc.title);
      setSource(doc.source);
    }
  }

  function selectMode(next: "new" | "existing") {
    setMode(next);
    if (next === "existing" && documentId) {
      selectDocument(documentId);
    } else if (next === "new") {
      setTitle(stripExtension(file.name));
      setSource("");
    }
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (!canSubmit) return;
    setUploading(true);
    setError("");
    try {
      const result = await uploadDocument(file, {
        documentId: mode === "existing" ? documentId : undefined,
        versionId: versionId.trim() || undefined,
        title: title.trim() || undefined,
        source: source.trim() || undefined,
        validFrom: validFrom || undefined,
        validUntil: validUntil || undefined,
        publishedAt: publishedAt || undefined,
        closePrevious: mode === "existing" && closePrevious,
      });
      onUploaded(result);
      dialogRef.current?.close();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Upload failed.");
      setUploading(false);
    }
  }

  return (
    <dialog
      ref={dialogRef}
      onClose={onClose}
      onCancel={(event) => {
        if (uploading) event.preventDefault();
      }}
      aria-labelledby="upload-title"
      className="m-auto w-[min(36rem,calc(100vw-2rem))] rounded-2xl border border-zinc-200 bg-white p-0 text-zinc-900 shadow-xl backdrop:bg-black/40 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
    >
      <form onSubmit={handleSubmit} className="space-y-4 p-6">
        <div>
          <h2 id="upload-title" className="text-lg font-semibold">
            Upload document
          </h2>
          <p className="mt-1 truncate text-sm text-zinc-500">
            {file.name} · {formatBytes(file.size)}
          </p>
          {tooLarge && (
            <p className="mt-1 text-sm text-red-600">Files must be {MAX_UPLOAD_MB} MB or smaller.</p>
          )}
        </div>

        <fieldset className="flex gap-4 text-sm">
          <legend className="sr-only">Document</legend>
          <label className="flex items-center gap-1.5">
            <input type="radio" checked={mode === "new"} onChange={() => selectMode("new")} />
            New document
          </label>
          <label className="flex items-center gap-1.5">
            <input
              type="radio"
              checked={mode === "existing"}
              onChange={() => selectMode("existing")}
              disabled={documents.length === 0}
            />
            New version of an existing document
          </label>
        </fieldset>

        {mode === "existing" && (
          <div className="space-y-2">
            <select
              value={documentId}
              onChange={(event) => selectDocument(event.target.value)}
              className={inputClass}
              aria-label="Existing document"
            >
              {documents.map((doc) => (
                <option key={doc.documentId} value={doc.documentId}>
                  {doc.title} ({doc.documentId})
                </option>
              ))}
            </select>
            {selected && selected.versions.length > 0 && (
              <ul className="space-y-0.5 rounded-md bg-zinc-50 px-3 py-2 text-xs text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300">
                {selected.versions.map((version) => (
                  <li key={version.versionId}>
                    {version.versionId}: {formatValidity(version.validFrom, version.validUntil)}
                  </li>
                ))}
              </ul>
            )}
            {openVersion && (
              <label className="flex items-start gap-2 text-sm">
                <input
                  type="checkbox"
                  className="mt-1"
                  checked={closePrevious}
                  onChange={(event) => setClosePrevious(event.target.checked)}
                />
                <span>
                  End {openVersion.versionId} (open-ended since {openVersion.validFrom}) on the day this
                  version starts
                </span>
              </label>
            )}
          </div>
        )}

        <div className="grid gap-3 sm:grid-cols-2">
          <label className="text-sm sm:col-span-2">
            Title
            <input value={title} onChange={(e) => setTitle(e.target.value)} className={inputClass} />
          </label>
          <label className="text-sm">
            Source
            <input
              value={source}
              onChange={(e) => setSource(e.target.value)}
              placeholder="e.g. Company HR Policy"
              className={inputClass}
            />
          </label>
          <label className="text-sm">
            Version ID
            <input
              value={versionId}
              onChange={(e) => setVersionId(e.target.value)}
              placeholder="Automatic (v1, v2, …)"
              pattern="[A-Za-z0-9_.]+"
              title="Letters, digits, _ and . only"
              className={inputClass}
            />
          </label>
          <label className="text-sm">
            Valid from {isJson ? "(optional for JSON)" : <span className="text-red-600">*</span>}
            <input
              type="date"
              value={validFrom}
              onChange={(e) => setValidFrom(e.target.value)}
              required={!isJson}
              className={inputClass}
            />
          </label>
          <label className="text-sm">
            Valid until (exclusive)
            <input
              type="date"
              value={validUntil}
              onChange={(e) => setValidUntil(e.target.value)}
              min={validFrom || undefined}
              className={inputClass}
            />
          </label>
          <label className="text-sm">
            Published on
            <input
              type="date"
              value={publishedAt}
              onChange={(e) => setPublishedAt(e.target.value)}
              className={inputClass}
            />
          </label>
        </div>

        <p className="text-xs text-zinc-500">
          Answers only use this document for dates from &ldquo;valid from&rdquo; up to, but not including,
          &ldquo;valid until&rdquo;. Leave &ldquo;valid until&rdquo; empty if it is still in effect.
          {isJson && " Empty fields fall back to the values inside the JSON file."}
        </p>

        {datesInvalid && <p className="text-sm text-red-600">&ldquo;Valid until&rdquo; must be after &ldquo;valid from&rdquo;.</p>}
        {conflicts.length > 0 && (
          <p className="text-sm text-red-600">
            Overlaps {conflicts.map((v) => `${v.versionId} (${formatValidity(v.validFrom, v.validUntil)})`).join(", ")}.
            Versions of one document cannot be valid at the same time.
          </p>
        )}
        {error && (
          <p role="alert" className="text-sm text-red-600">
            {error}
          </p>
        )}

        <div className="flex justify-end gap-2 pt-2">
          <button
            type="button"
            onClick={() => dialogRef.current?.close()}
            disabled={uploading}
            className="rounded-lg px-4 py-2 text-sm hover:bg-zinc-100 disabled:opacity-40 dark:hover:bg-zinc-800"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={!canSubmit}
            className="rounded-lg bg-zinc-900 px-4 py-2 text-sm font-medium text-white disabled:opacity-40 dark:bg-zinc-100 dark:text-zinc-900"
          >
            {uploading ? "Uploading and indexing…" : "Upload"}
          </button>
        </div>
      </form>
    </dialog>
  );
}
