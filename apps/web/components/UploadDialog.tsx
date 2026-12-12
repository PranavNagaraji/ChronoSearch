"use client";

import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import { formatValidity, MAX_UPLOAD_MB, uploadDocument } from "@/lib/api";
import { formatLong } from "@/lib/timeline";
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
  "mt-1 w-full rounded-sm border border-rule-strong bg-raised px-3 py-2 text-sm text-ink placeholder:text-ink-3 focus:border-ink";
const fieldLabel = "block text-xs font-medium text-ink-2";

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
      className="m-auto w-[min(38rem,calc(100vw-2rem))] rounded-sm border border-rule-strong bg-paper p-0 text-ink"
    >
      <form onSubmit={handleSubmit}>
        <header className="border-b border-rule px-6 pt-5 pb-4">
          <p className="label">File a document</p>
          <h2 id="upload-title" className="mt-1 truncate font-serif text-xl text-ink">
            {file.name}
          </h2>
          <p className="mt-0.5 font-mono text-[11px] text-ink-3">{formatBytes(file.size)}</p>
          {tooLarge && <p className="mt-1 text-sm text-bad">Files must be {MAX_UPLOAD_MB} MB or smaller.</p>}
        </header>

        <div className="space-y-5 px-6 py-5">
          <fieldset>
            <legend className={fieldLabel}>This file is</legend>
            <div className="mt-2 grid grid-cols-2 gap-2 text-sm">
              {(
                [
                  ["new", "A new document"],
                  ["existing", "A new version of a filed document"],
                ] as const
              ).map(([value, label]) => (
                <label
                  key={value}
                  className={`flex cursor-pointer items-start gap-2 rounded-sm border px-3 py-2 ${
                    mode === value ? "border-ink bg-raised" : "border-rule"
                  } ${value === "existing" && documents.length === 0 ? "cursor-not-allowed opacity-50" : ""}`}
                >
                  <input
                    type="radio"
                    name="upload-mode"
                    className="mt-1 accent-[var(--accent)]"
                    checked={mode === value}
                    onChange={() => selectMode(value)}
                    disabled={value === "existing" && documents.length === 0}
                  />
                  {label}
                </label>
              ))}
            </div>
          </fieldset>

          {mode === "existing" && (
            <div className="space-y-2">
              <label className={fieldLabel} htmlFor="upload-document">
                Document
              </label>
              <select
                id="upload-document"
                value={documentId}
                onChange={(event) => selectDocument(event.target.value)}
                className={inputClass}
              >
                {documents.map((doc) => (
                  <option key={doc.documentId} value={doc.documentId}>
                    {doc.title} ({doc.documentId})
                  </option>
                ))}
              </select>
              {selected && selected.versions.length > 0 && (
                <ul className="space-y-0.5 border-l-2 border-rule pl-3 font-mono text-[11px] text-ink-3">
                  {selected.versions.map((version) => (
                    <li key={version.versionId}>
                      {version.versionId}: {formatValidity(version.validFrom, version.validUntil)}
                    </li>
                  ))}
                </ul>
              )}
              {openVersion && (
                <label className="flex items-start gap-2 text-sm text-ink-2">
                  <input
                    type="checkbox"
                    className="mt-1 accent-[var(--accent)]"
                    checked={closePrevious}
                    onChange={(event) => setClosePrevious(event.target.checked)}
                  />
                  <span>
                    End {openVersion.versionId} (in force since {formatLong(openVersion.validFrom)}) on the day this
                    version starts
                  </span>
                </label>
              )}
            </div>
          )}

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <label className={fieldLabel} htmlFor="upload-title-input">
                Title
              </label>
              <input id="upload-title-input" value={title} onChange={(e) => setTitle(e.target.value)} className={inputClass} />
            </div>
            <div>
              <label className={fieldLabel} htmlFor="upload-source">
                Source
              </label>
              <input
                id="upload-source"
                value={source}
                onChange={(e) => setSource(e.target.value)}
                placeholder="e.g. HR handbook"
                className={inputClass}
              />
            </div>
            <div>
              <label className={fieldLabel} htmlFor="upload-version">
                Version label
              </label>
              <input
                id="upload-version"
                value={versionId}
                onChange={(e) => setVersionId(e.target.value)}
                placeholder="Next free, e.g. v3"
                pattern="[A-Za-z0-9_.]+"
                title="Letters, digits, _ and . only"
                className={`${inputClass} font-mono`}
              />
            </div>
            <div>
              <label className={fieldLabel} htmlFor="upload-valid-from">
                In force from {isJson ? <span className="text-ink-3">(optional for JSON)</span> : <span className="text-accent">*</span>}
              </label>
              <input
                id="upload-valid-from"
                type="date"
                value={validFrom}
                onChange={(e) => setValidFrom(e.target.value)}
                required={!isJson}
                className={`${inputClass} font-mono`}
              />
            </div>
            <div>
              <label className={fieldLabel} htmlFor="upload-valid-until">
                Until, not including
              </label>
              <input
                id="upload-valid-until"
                type="date"
                value={validUntil}
                onChange={(e) => setValidUntil(e.target.value)}
                min={validFrom || undefined}
                className={`${inputClass} font-mono`}
              />
            </div>
            <div>
              <label className={fieldLabel} htmlFor="upload-published">
                Published on
              </label>
              <input
                id="upload-published"
                type="date"
                value={publishedAt}
                onChange={(e) => setPublishedAt(e.target.value)}
                className={`${inputClass} font-mono`}
              />
            </div>
          </div>

          <p className="text-xs leading-5 text-ink-3">
            Answers use this file only for dates from &ldquo;in force from&rdquo; up to, but not including,
            &ldquo;until&rdquo;. Leave &ldquo;until&rdquo; empty while it is still current.
            {isJson && " Empty fields fall back to the values inside the JSON file."}
          </p>

          {datesInvalid && <p className="text-sm text-bad">&ldquo;Until&rdquo; must be after &ldquo;in force from&rdquo;.</p>}
          {conflicts.length > 0 && (
            <p className="text-sm text-bad">
              Overlaps {conflicts.map((v) => `${v.versionId} (${formatValidity(v.validFrom, v.validUntil)})`).join(", ")}.
              Two versions of one document cannot be in force on the same day.
            </p>
          )}
          {error && (
            <p role="alert" className="text-sm text-bad">
              {error}
            </p>
          )}
        </div>

        <footer className="flex justify-end gap-2 border-t border-rule bg-sunk px-6 py-3">
          <button
            type="button"
            onClick={() => dialogRef.current?.close()}
            disabled={uploading}
            className="rounded-sm px-4 py-2 text-sm text-ink-2 hover:bg-paper hover:text-ink disabled:opacity-40"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={!canSubmit}
            className="rounded-sm bg-ink px-4 py-2 text-sm font-medium text-paper hover:bg-ink-2 disabled:opacity-35 disabled:hover:bg-ink"
          >
            {uploading ? "Filing and indexing…" : "File document"}
          </button>
        </footer>
      </form>
    </dialog>
  );
}
