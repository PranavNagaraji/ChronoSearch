"use client";

import type { ChatMessage } from "@/lib/chat";
import { formatValidity, versionFileUrl } from "@/lib/api";
import type { AnswerSource } from "@/lib/api";
import { parseAnswer } from "@/lib/parseAnswer";

interface MessageBubbleProps {
  message: ChatMessage;
  /** "documentId/versionId" keys of versions that have a stored original file. */
  downloadableVersions: Set<string>;
}

function SourceChip({ source, downloadable }: { source: AnswerSource; downloadable: boolean }) {
  const url = downloadable ? versionFileUrl(source.documentId, source.versionId) : null;
  const label = (
    <>
      <span className="font-medium">{source.title}</span>
      <span className="text-zinc-500 dark:text-zinc-400">
        {" "}
        · {source.versionId} · {formatValidity(source.validFrom, source.validUntil)}
      </span>
    </>
  );
  const className =
    "inline-flex max-w-full items-center gap-1 truncate rounded-full border border-zinc-200 bg-zinc-50 px-3 py-1 text-xs dark:border-zinc-700 dark:bg-zinc-800";
  return url ? (
    <a href={url} className={`${className} hover:border-zinc-400`} title="Download the original file">
      {label}
    </a>
  ) : (
    <span className={className}>{label}</span>
  );
}

export function MessageBubble({ message, downloadableVersions }: MessageBubbleProps) {
  if (message.role === "system") {
    return (
      <div
        className={`mx-auto max-w-xl rounded-lg px-4 py-2 text-center text-sm ${
          message.tone === "error"
            ? "bg-red-50 text-red-700 dark:bg-red-950 dark:text-red-300"
            : "bg-emerald-50 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300"
        }`}
      >
        {message.text}
      </div>
    );
  }

  if (message.role === "user") {
    return (
      <div className="flex flex-col items-end gap-1">
        <div className="max-w-[85%] whitespace-pre-wrap rounded-2xl rounded-br-sm bg-zinc-900 px-4 py-2.5 text-white dark:bg-zinc-100 dark:text-zinc-900">
          {message.text}
        </div>
        <span className="text-xs text-zinc-500">as of {message.targetDate}</span>
      </div>
    );
  }

  const noEvidence = message.retrievedChunks === 0;
  const parsed = parseAnswer(message.text);
  const hasDetails = Boolean(parsed.evidence || parsed.source);

  return (
    <div className="flex flex-col items-start gap-2">
      <div className="max-w-[85%] rounded-2xl rounded-bl-sm border border-zinc-200 bg-white px-4 py-3 dark:border-zinc-700 dark:bg-zinc-900">
        {noEvidence ? (
          <p className="text-zinc-600 dark:text-zinc-300">
            No document was valid on <strong>{message.targetDate}</strong> that answers this. Try another
            date or upload the relevant document.
          </p>
        ) : (
          <>
            <p className="whitespace-pre-wrap">{parsed.answer}</p>

            {parsed.limitations && (
              <p className="mt-3 rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:bg-amber-950 dark:text-amber-200">
                <span className="font-medium">Limitations: </span>
                {parsed.limitations}
              </p>
            )}

            {hasDetails && (
              <details className="mt-3 text-sm">
                <summary className="cursor-pointer text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200">
                  Evidence and citation
                </summary>
                {parsed.evidence && (
                  <p className="mt-2 whitespace-pre-wrap">
                    <span className="font-medium">Evidence: </span>
                    {parsed.evidence}
                  </p>
                )}
                {parsed.source && (
                  <p className="mt-2 whitespace-pre-wrap">
                    <span className="font-medium">Source: </span>
                    {parsed.source}
                  </p>
                )}
              </details>
            )}
          </>
        )}
      </div>

      {message.sources.length > 0 && (
        <div className="flex max-w-[85%] flex-wrap gap-1.5">
          {message.sources.map((source) => {
            const key = `${source.documentId}/${source.versionId}`;
            return (
              <SourceChip key={key} source={source} downloadable={downloadableVersions.has(key)} />
            );
          })}
        </div>
      )}
      <span className="text-xs text-zinc-500">
        as of {message.targetDate} · {message.retrievedChunks} chunk{message.retrievedChunks === 1 ? "" : "s"}
      </span>
    </div>
  );
}
